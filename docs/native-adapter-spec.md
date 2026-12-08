# DSH native LLM adapter contract

Engineering spec for a third-party plugin that contributes a provider to DeepSeek Harness.
Everything below was read out of the shipped desktop build; every claim carries a
`<path>:<line>` citation. Where the code does not decide something, the text says so
explicitly instead of guessing.

## 0. Where the code lives, and how to read the citations

Citations are paths **relative to the asar root** of `D:/Program Files/DSH NEXT/resources/app.asar`.
Two readable faces exist for every module and both are usable:

- `node_modules/@deepseek-ai/<pkg>/src/*.ts` - hand-written TypeScript, what this spec cites.
- `node_modules/@deepseek-ai/<pkg>/lib/**` - compiled JS. `lib/index.js` is one bundle of the
  whole package (so its line numbers differ from `src`); `lib/types/*.js` are per-module.

Extraction (already done in this workspace, repeatable):

```
cd C:/Users/admin/AppData/Local/Temp
python asar_extract.py "D:/Program Files/DSH NEXT/resources/app.asar" <outdir> <paths...>
# writes flattened filenames: dir/sep -> __ , e.g.
# node_modules__@deepseek-ai__dsh-llm__src__types.ts
```

Packages that matter:

| Package | Role |
|---|---|
| `@deepseek-ai/dsh-llm` | the contract: `LlmAdapter`, `LlmRuntime` (service `llm`), message/stream vocabulary, `LlmError`, `BlockAssembler` |
| `@deepseek-ai/dsh-agent-loop` | the consumer: assembles chunks, settles the message, acts on `finish` |
| `@deepseek-ai/dsh-llm-pi-ai` | reference adapter: multi-route, settings-driven, credentials, discovery |
| `@deepseek-ai/dsh-llm-deepseek` | reference adapter: single route, direct fetch |
| `@deepseek-ai/dsh-api-session-controller` | builds the browser model catalog from the registry |
| `@deepseek-ai/dsh-client-ui-model-selection` / `...-settings-models` | the picker and the Models settings page |
| `@deepseek-ai/dsh-settings`, `@deepseek-ai/dsh-credentials` | optional config and credential seams |

Reference plugin shape (this is the whole plugin ABI, not an adapter detail):
`export const name`, `export const inject = ['llm']`, `export function apply(ctx, config)` -
`node_modules/@deepseek-ai/dsh-llm-pi-ai/src/index.ts:96-97` and `:175`.

---

## 1. The `LlmAdapter` base class

Defined at `node_modules/@deepseek-ai/dsh-llm/src/index.ts:223`:

```ts
export abstract class LlmAdapter {
  providerInfo(provider: string): LlmProviderInfo
  providerRetryPolicy(_provider: string): ResolvedRetryPolicy | undefined
  imageRequestPricing(_provider: string, _model: string): LlmImageRequestPricing | undefined
  imageRequestTarget(_provider: string, _model: string, image: ImageAttachmentRef): ImageRequestTarget
  listModels(_provider: string): Promise<readonly LlmModelInfo[]>
  resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo>
  async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall>
  abstract stream(options: GenerateOptions): AsyncIterable<StreamChunk>
}
```

Only `stream` is abstract (`index.ts:312-317`: *"Stream one model call as raw chunks. The only
required method."*). Compiled twin: `lib/index.js:1776`. Everything else has a working default,
so a minimal adapter is `stream` alone.

### 1.1 Members, defaults, and what the harness does with each value

| Member | Default (`src/index.ts`) | Consumed by |
|---|---|---|
| `providerInfo(provider)` | `{ id: provider, name: provider }` - `:229-231` | Called once per route at registration. `registerAdapter` rejects the whole set unless `info.id === provider` **and** `info.name` is a non-empty string, else `INVALID_ADAPTER` (`:460-463`). The frozen `{id,name}` is stored on the registration (`:467-471`) and returned by `listProviders()` (`:497-500`), which is the provider list the GUI catalog starts from (`dsh-api-session-controller/src/catalog.ts:24`). `name` is the label every selector shows. |
| `providerRetryPolicy(provider)` | `undefined` - `:238-240` | Captured **once, at registration**: `adapter.providerRetryPolicy(provider) ?? resolveRetryPolicy(undefined, ...)` (`:465-466`). Read back by `LlmRuntime.providerRetryPolicy()` (`:683-685`) and handed to the `agent/request-error` waterfall as `retryPolicy` when a step fails (`dsh-agent-loop/src/agent.ts:560`). Changing it requires re-registering the route (`registration.replace`) - `dsh-llm-deepseek/src/host.ts:83-90` does exactly that. |
| `imageRequestPricing(provider, model)` | `undefined` - `:251-253` | *"must answer synchronously without I/O"* (`:245-246`); the token meter resolves it per measurement (`:696-698`). `undefined` = fall back to the consumer's neutral estimate. Shape: `LlmImageRequestPricing.priceImages(images) => LlmImageRequestPrice[]` (`src/types.ts:206-227`). |
| `imageRequestTarget(provider, model, image)` | identity `{width, height, maxBytes: image.bytes}` - `:263-265` | Request serialization / image projection; `imageRequestTarget()` (`:707-709`). Override only if the adapter resizes or re-encodes before sending. |
| `listModels(provider)` | `Promise.resolve([])` - `:275-277` | The **model-picker catalog**. Normalized and deduplicated in `LlmRuntime.listModels` (`:733-764`), throwing `INVALID_CATALOG` on bad or duplicate entries (`:748`). Base-class comment is explicit that an empty catalog *"offers no GUI selection"* (`:267-271`). |
| `resolveModel(provider, model, signal?)` | `Promise.resolve({ provider, id: model, name: model })` - `:288-294` | Exact-route capability lookup, validated by `normalizeModelInfo` (`:793-901`). Supplies context window, `defaultMaxTokens`, reasoning efforts, and the `toolUpdate`/`systemPromptUpdate` projection modes. Called by `resolveModelInfo()` (`:775-781`), `resolveCallConfig()` (`:913-915`), `prepareCall()` (`:983`) and, per listed model, by the GUI catalog builder. |
| `prepareCall(provider, model, signal?)` | `{ model: await this.resolveModel(...), stream: o => this.stream(o) }` - `:305-310` | See section 2. |
| `stream(options)` | *(abstract)* - `:317` | See sections 3-5. |

There is no `dispose`, no `initialize`, and no model-registration hook. Lifetime is the
plugin's: routes are released when the registration is disposed, which is bound to the
plugin fiber (`ctx.effect`, `:423-432`).

### 1.2 Registration rules (`registerAdapter`)

`node_modules/@deepseek-ai/dsh-llm/src/index.ts:416-445`:

```ts
registerAdapter(providers: string[], adapter: LlmAdapter): AdapterRegistrationHandle
```

- `providers` is the complete route set this instance serves; the adapter may own many routes.
- Empty list -> `LlmError('an adapter must register at least one provider', 'INVALID_ADAPTER')` (`:424`).
- Empty provider string -> `INVALID_ADAPTER` (`:456`).
- Route already owned by another adapter -> `DUPLICATE_ADAPTER` (`:457-459`).
- Registration is all-or-nothing: `prepareRoutes` validates every route before
  `commitRoutes` mutates the map (`:452-474`, `:483-491`).
- The handle is callable (release) and carries `replace(providers)` (`:324-342`). `replace`
  after release throws `REGISTRATION_DISPOSED` (`:439-441`); `replace([])` is legal and keeps
  the registration alive with zero routes (`:327-341`).
- Every commit emits `llm/adapters-updated` (`:483-491`, declared `src/types.ts:24`);
  `llm/models-updated(provider)` is the catalog-change notification adapters emit themselves
  (`src/types.ts:30`, emitted in `dsh-llm-deepseek/src/host.ts:32`).

---

## 2. `prepareCall`: what it returns and why

```ts
// node_modules/@deepseek-ai/dsh-llm/src/index.ts:210-215
export interface PreparedAdapterCall {
  /** Exact model metadata from the same adapter generation as {@link stream}. */
  readonly model: LlmResolvedModelInfo
  /** Dispatch through that generation without re-reading dynamic connection facts. */
  readonly stream(options: GenerateOptions): AsyncIterable<StreamChunk>
}
```

The method exists so capability lookup and dispatch cannot straddle a settings change:
*"Bind exact model metadata and the eventual request dispatch to one adapter generation.
Dynamic adapters override this so settings changes between preparation and dispatch cannot
combine one generation's capabilities with another's endpoint."* (`:296-304`). The reference
adapter closes over an immutable snapshot taken before any `await`:
`dsh-llm-pi-ai/src/adapter.ts:395-401`.

Default implementation (`:305-310`) resolves the model and delegates to `stream`; the returned
`stream` is **not** bound to a one-shot - that guard lives in the runtime copy below.

### 2.1 Runtime side

`LlmRuntime.prepareCall(config, signal?, configure?)` (`:975-1033`) returns `PreparedLlmCall`
(`:184-207`): `{ config, retryPolicy, context?, inputModalities?, systemPromptUpdate?, toolUpdate?,
adapterDefaults, stream(options) }`. Its `stream` (`:1014-1031`) enforces:

- dispatch at most once -> else `LlmError(..., 'INVALID_PREPARED_CALL')` (`:1015-1017`);
- `callConfigEquals(options, resolvedConfig)` must hold -> else `INVALID_PREPARED_CALL` (`:1018-1023`).
  The compared fields are exactly `provider, model, reasoningEffort, temperature, maxTokens, stop`
  (`src/call-config.ts:67-77`).

The unprepared path (`ctx.llm.stream(options)`) still calls `adapter.prepareCall(...)` internally
before dispatch (`:1095-1098`), so `prepareCall` runs on every request either way. There is no
way to reach `stream()` around it from outside the adapter.

### 2.2 What the adapter's stream actually receives

Not the caller's object verbatim. Before dispatch the runtime:

1. folds in materialized defaults (`:1110-1114`);
2. replaces every `file` block with deterministic handle text - *"Files are never dispatched
   natively: every route receives handle text"* (`:1115-1119`);
3. projects images to text when `resolveModel` did not declare the `image` modality
   (`:1120-1124`);
4. projects tool additions/removals according to the model's `toolUpdate` mode (`:1126-1136`);
5. strips `replayState` from assistant history whose `source.provider` is owned by a **different**
   adapter instance (`:1042-1056`, applied at `:1137`).

---

## 3. `GenerateOptions` - the argument handed to `stream`

`node_modules/@deepseek-ai/dsh-llm/src/types.ts:564-606`. `provider`, `model` and `messages` are
the only non-optional fields.

| Field | Type | Req | Meaning (`src/types.ts`) |
|---|---|---|---|
| `provider` | `string` | yes | Registered route that selects the adapter instance (`:565-566`). |
| `model` | `string` | yes | Exact model id, exactly as `resolveModel` receives it (`:567`). |
| `reasoningEffort` | `ReasoningEffortId` | no | Adapter-owned effort id already validated against `resolveModel().reasoning` (`:568-569`); the runtime materializes the adapter's `defaultEffort` when the caller omitted it (`src/index.ts:942-953`). |
| `messages` | `RequestMessage[]` | yes | *"Ordered conversation messages, exactly as the provider sees them. A loop-built request passes the derived history (dsh-agent-loop), whose leading system-role message carries the system prompt; a hand-built one-shot may include identity-free user inputs."* (`:570-576`). |
| `system` | `string` | no | System prompt text for one-shot callers; adapters put it in the provider's system slot ahead of `messages`. Loop-built requests leave it undefined (`:577-581`). |
| `tools` | `ToolSchema[]` | no | Tool declarations; adapters map to the provider's `tools` field (`:582-583`). |
| `toolHistory` | `ToolHistory` | no | *"Session-folded tool history used for route projection; omission sends complete declarations without tool updates"* (`:584-585`). Already applied by the runtime for registered routes (`src/index.ts:1126`); a simple adapter can ignore it. |
| `temperature` | `number` | no | `:586`. |
| `maxTokens` | `number` | no | `:587`. The runtime substitutes `resolveModel().defaultMaxTokens` first (`src/index.ts:931-933`). |
| `stop` | `string[]` | no | *"generation halts as soon as the model produces any one of these strings (adapters map to the provider's stop field, e.g. OpenAI stop). The stop string itself is not included in the output."* (`:588-593`). Support is optional - see below. |
| `signal` | `AbortSignal` | no | Cancellation. *"implementations must honor `options.signal`"* (`src/index.ts:314`; field at `:594`). |
| `sessionId` | `Branded<'SessionId'>` | no | *"Session identity stamped by the loop for request routing... adapters may map it to model-hidden transport metadata"* (`:595-599`). pi-ai forwards it as a string (`dsh-llm-pi-ai/src/adapter.ts:479`). |
| `purpose` | `Purpose extends string` | no | Provider-neutral classification of an auxiliary call (`:600-605`). `LlmRequestPurposeMap` is **empty in core** (`:555`); only packages that augment it define values, so treat it as opaque. |

`ToolSchema` (`:517-528`): `{ name: string; description: string; parameters: Record<string, unknown>;
deferLoading?: true }` - `parameters` is a JSON Schema object.

`RequestMessage = Message | RequestUserInput` (`:539`); `RequestUserInput` is
`{ role: 'user'; content; id?: never; source?: never }` (`:531-536`) - a request-local user turn
with no durable identity.

Handling `stop` is genuinely optional, but refusing is better than silently dropping it: pi-ai
throws `LlmError('llm-pi-ai does not support GenerateOptions.stop', 'UNSUPPORTED_OPTION')`
(`dsh-llm-pi-ai/src/adapter.ts:411-413`).

---

## 4. The provider-neutral message model

### 4.1 Roles

`node_modules/@deepseek-ai/dsh-llm/src/message.ts:187-196` - closed map; every role has a durable
session event and an adapter projection:

| Role | Type | Extra fields |
|---|---|---|
| `system` | `SystemMessage` (`:151-154`) | `source: { kind: 'system-prompt' }` |
| `developer` | `DeveloperMessage` (`:157-159`) | carries tool-addition / tool-removal blocks |
| `user` | `UserMessage` (`:162-164`) | `source` is any producer kind |
| `assistant` | `AssistantMessage` (`:167-170`) | `source: { kind: 'model', provider, model, replayState? }` |
| `tool` | `ToolResultMessage` (`:173-180`) | `toolCallId`, `isError?`, `source: { kind: 'tool', callId }` |

Shared base (`:139-148`): `{ id: MessageId; content: readonly ContentBlock[]; source: MessageSource }`.
`id` is durable identity - adapters never invent or rewrite it.

Tool results are first-class `tool`-role messages, not user content:
`createToolResultMessage({ callId, content, isError })` (`:299-307`). Correlation key is
`toolCallId` on the message and `id` on the tool-call block.

### 4.2 Content blocks (`src/types.ts:69-152`)

| `type` | Shape | Notes |
|---|---|---|
| `text` | `{ type: 'text'; text: string }` | visible output (`:69-72`) |
| `reasoning` | `{ type: 'reasoning'; text: string }` | thinking, distinct from visible text (`:75-78`) |
| `image` | `{ type: 'image'; attachment: ImageAttachmentRef; offloaded?: true }` | durable ref, never bytes (`:86-96`) |
| `file` | `{ type: 'file'; attachment: FileAttachmentRef }` | verbatim file ref; **never dispatched to a provider natively** (`:105-109`) |
| `tool-call` | `{ type: 'tool-call'; id: ToolCallId; name: string; arguments: string }` | `arguments` is a **raw JSON string** as produced by the model (`:112-119`) |
| `tool-addition` | `{ type: 'tool-addition'; toolName: string; tool?: never }` | developer messages only; activates a tool declared in the referenced historical header (`:122-131`) |
| `tool-removal` | `{ type: 'tool-removal'; toolName: string }` | developer messages only (`:134-137`) |

`ContentBlockMap` is merge-extensible (`:144-157`), and consumers are told to switch on `type` and
fall through unknown values (`:155-157`). Two consequences for an adapter author:

- An unknown block closed by `block-end` survives assembly untouched - `BlockAssembler` stores
  `chunk.block` as-is (`assembler.ts:77-83`).
- An unknown block that was only streamed as deltas and never closed throws in assembly:
  `cannot assemble incomplete block of type "..."` (`assembler.ts:119`).

Tool-call identity: `id` is the provider-issued call id correlated with the matching `tool`
message; `arguments` stays a string end to end. The assembler concatenates `argumentsDelta`
verbatim (`assembler.ts:69-76`) and even for a never-closed tool-call still yields
`{ id, name, arguments }` from the deltas, defaulting `id` to `call-<index>` and `name` to `''`
(`assembler.ts:113-118`). The reference adapter re-serializes parsed arguments back to JSON:
`arguments: JSON.stringify(event.toolCall.arguments)` (`dsh-llm-pi-ai/src/stream.ts:219-222`).

Image/file projection belongs to the runtime, not the adapter: `file` blocks become deterministic
handle text (`src/index.ts:1115-1119`) and images become text when `resolveModel` did not declare
the `image` modality (`:1120-1124`). Adapters that do accept images resolve them through the
attachment service (`resolveImageAttachmentAccess`, exported from `dsh-llm`). `ModelModality` is
currently `'text' | 'image'` and merge-extensible (`types.ts:238-244`).

---

## 5. The chunk union an adapter's `stream` must yield

`node_modules/@deepseek-ai/dsh-llm/src/types.ts:496-508`, exhaustively:

```ts
export type StreamChunk =
  | { type: 'block-start'; index: number; blockType: ContentBlockType }
  | { type: 'text-delta'; index: number; text: string }
  | { type: 'reasoning-delta'; index: number; text: string }
  | { type: 'tool-call-delta'; index: number; id: ToolCallId; name?: string; argumentsDelta: string }
  | { type: 'block-end'; index: number; block: ContentBlock }
  | { type: 'usage'; usage: TokenUsage }
  | { type: 'finish'; reason: FinishReason; replayState?: ReplayEnvelope }
```

There are exactly seven variants and **no `error` variant**: failures are delivered either by
throwing or as a `finish` whose reason is `error`/`aborted`. The protocol comment above the union
(`:488-495`) states the ordering contract:

> *"Raw streaming protocol emitted by adapters. Block indexes correlate interleaved deltas, and
> `block-end` carries the assembled block. Adapters emit usage before the terminal finish and
> nothing afterward; tool arguments remain raw JSON strings. An adapter implementation may throw,
> but `LlmRuntime.stream()` normalizes that failure to a terminal `error` or `aborted` finish
> before exposing it to consumers."*

### 5.1 Variant semantics and assembler behaviour

`BlockAssembler.push` (`assembler.ts:49-96`) is the only in-tree consumer of the order:

| Chunk | Fields | Assembly effect |
|---|---|---|
| `block-start` | `index`, `blockType` | Opens the index. **Optional** - `ensure()` creates a partial lazily on the first delta (`assembler.ts:98-106`), so delta-only protocols work (`:34-37`). |
| `text-delta` | `index`, `text` | Appends to the text partial (`:62-68`); ignored if that index was already closed by `block-end` (`:65`). |
| `reasoning-delta` | `index`, `text` | Same, for a `reasoning` partial (`:63-67`). |
| `tool-call-delta` | `index`, `id` (required, may be `''`), `name?` (last non-empty wins), `argumentsDelta` | Appends raw JSON text; sets id/name on the partial (`:69-76`). |
| `block-end` | `index`, `block: ContentBlock` | Authoritative: *"First close wins"*; the block replaces anything accumulated (`:77-83`). This is how you emit a block the assembler cannot synthesize (e.g. `image`, or a plugin block type). |
| `usage` | `usage: TokenUsage` | Last `usage` chunk wins (`:85-88`); may arrive more than once. |
| `finish` | `reason: FinishReason`, `replayState?` | Last one wins (`:89-93`); terminal by convention - return right after yielding it. |

### 5.2 `TokenUsage`

`src/types.ts:182-196`:

```ts
export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  totalTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}
```

Counts are **disjoint** (`:174-181`): `inputTokens` is uncached input only; cached input is
`cacheReadTokens`/`cacheWriteTokens`; billed input is the sum of the three. Adapters whose provider
folds cache hits into a prompt total subtract them out. `totalTokens` is the exact full-call total,
omitted when unavailable or inconsistent. Reference mapping: `dsh-llm-pi-ai/src/stream.ts:24-32`.

### 5.3 `finish.reason`

`src/types.ts:163-172`, merge-extensible:

| `kind` | Payload | Meaning | Downstream action |
|---|---|---|---|
| `stop` | - | normal completion | `agent.ts:590-593`: not `max-tokens`, so if the message holds no `tool-call` block the step ends `completed`. |
| `tool-calls` | - | model stopped to call tools | Declarative: the loop does **not** branch on it. It executes whatever `tool-call` blocks the assembled message contains (`agent.ts:592-599`). Emit it anyway - it is the correct vocabulary and other consumers read it. |
| `max-tokens` | - | output cap reached | `agent.ts:590` returns `{ kind: 'max-tokens' }`; `assembler.ts:137-140` drops every `tool-call` block, because a truncated call cannot be executed safely. |
| `aborted` | `failure: LlmFailure` | cancelled | Treated like `error` (`agent.ts:549`), except the runtime itself uses it when `options.signal` aborted (`index.ts:1207-1208`). |
| `error` | `failure: LlmFailure` | provider/transport failure | `agent.ts:548-570`: settle the attempt, run the `agent/request-error` waterfall (`:554-564`), retry if a listener returns `{kind:'retry'}`, else `throw LlmError.fromFailure(finish.failure)` (`:567`). |

`LlmFailure` (`src/types.ts:48-66`): `{ message, code, status?, providerRetryAfterMs?, requestId?,
offloadImages? }`. `code` is a free string at the type level, but only `HarnessError`-derived codes
survive normalization - see section 10.

### 5.4 `replayState` - optional, with one hard alignment rule

`src/types.ts:474-486`:

```ts
export interface ReplayEnvelope {
  /** Response-level adapter-private metadata (ids, native stop reason). */
  response: unknown
  /** Per-block adapter-private metadata, one entry per emitted block in first-seen stream order. */
  blocks?: readonly unknown[]
}
```

- **Not required.** Omit it and the assembled assistant message simply carries no `replayState`
  (`agent.ts:577` only spreads it when present), and later requests forward that message unchanged
  (`index.ts:1046` returns early when `source.replayState === undefined`).
- When present it is stored on the message's model source (`message.ts:10-21`) and handed back to
  an adapter **only if that same adapter instance owns both the historical and the target provider**
  (`message.ts:15-19`, enforced by `forAdapter`, `index.ts:1042-1056`).
- If `blocks` is present and its length does not equal the number of emitted blocks, the **whole**
  envelope is discarded (`assembler.ts:141-149`). When `max-tokens` drops tool-calls, the matching
  positions are dropped from `blocks` (`:144-149`). An adapter whose metadata is block-independent
  must omit `blocks` (`types.ts:481-485`).
- Both halves are opaque to the harness; only the `response`/`blocks` split is shared vocabulary
  (`types.ts:467-473`).

### 5.5 What happens to a stream that ends without a terminal `finish`

This is decided by two places, and neither one invents a finish:

1. `LlmRuntime.adapterStream` returns normally on `iterator.next() -> { done: true }` -
   `if (item.done) { completed = true; return }` (`index.ts:1158-1161`). No finish is synthesized.
   Throws from `prepareCall`, dispatch or iteration are the only things converted into a terminal
   chunk: `adapterFailureChunk` -> `finish` with `aborted` (signal aborted / code `ABORTED`) or
   `error` (`index.ts:1139-1142`, `:1153-1157`, `:1203-1211`).
2. `BlockAssembler.finish` defaults: *"`{kind: 'stop'}` when the stream ended without one"*
   (`assembler.ts:186-189`).

Net effect: a silent end is indistinguishable from `stop`. Whatever deltas arrived are assembled
(`blocks()` assembles open partials), and if nothing arrived the loop records an *empty* assistant
message and completes the step (`agent.ts:572-593`) - the runtime does not raise `EMPTY_RESPONSE`.
That classification is deliberately the adapter's job: *"Providers occasionally emit a degenerate
completion (a terminal stop with zero output); adapters classify it as this failure instead of
yielding an empty assistant message, because an empty message silently ends the turn"*
(`src/error.ts:91-100`), implemented at `dsh-llm-pi-ai/src/stream.ts:103-115`. A third-party adapter
that can see a truncated upstream must throw (pi-ai does: `STREAM_CLOSED`, `stream.ts:253`) rather
than return quietly.

If the *consumer* stops early, the runtime closes the iterator (`await close()`, `index.ts:1166-1171`)
and the loop settles an interrupted message from `interruptedBlocks()` - text/reasoning only, tool
calls omitted, empty blocks dropped (`assembler.ts:169-179`, `agent.ts:508-531`).

---

## 6. `ModelInfo`: what `listModels` and `resolveModel` must return

Two different types; both are validated by the runtime.

### 6.1 `listModels` entries - `LlmModelInfo` (`src/types.ts:369-385`)

| Field | Type | Req | Meaning |
|---|---|---|---|
| `provider` | `string` | yes | Must equal the route being listed (`:370-371`; enforced `index.ts:739-740`). |
| `id` | `string` | yes | Non-empty, unique within the provider (`:372-373`; enforced `:741-746`). |
| `name` | `string` | yes | Non-empty display name (`:374-375`; enforced `:743-745`). |
| `description` | `string` | no | User-facing distinction (`:376-377`). |
| `inputModalities` | `readonly ModelModality[]` | no | *"absent means unknown, while an explicit omission is negative capability"* (`:378-379`). Drives image preflight (`index.ts:1120-1124`). |
| `badge` | `{ text: LocalizedText; tone: 'neutral'\|'info'\|'success'\|'warning' }` | no | Selector label; **listModels only** - `normalizeModelInfo` does not copy it (`index.ts:847-857`). |

Catalog membership is advisory: *"Core routing accepts unlisted model ids; catalog-driven entry
points such as the GUI may require membership"* (`index.ts:267-271`).

### 6.2 `resolveModel` result - `LlmResolvedModelInfo` (`src/types.ts:454-465`)

Everything in `LlmModelInfo`, plus:

| Field | Type | Req | Meaning / validation |
|---|---|---|---|
| `context.contextWindow` | `number` | no | Positive integer, else `INVALID_MODEL_CONTEXT` (`index.ts:813-819`). Feeds memory compaction and overflow handling. |
| `defaultMaxTokens` | `number` | no | Positive safe integer, else `INVALID_MODEL_MAX_TOKENS` (`:839-846`). Materialized into a request that omitted `maxTokens` (`:931-933`) and flagged in `PreparedLlmCall.adapterDefaults` (`:995-1002`). |
| `reasoning.efforts[]` | `{ id, name, description? }[]` | no | Ordered **least to greatest** (":424-432"); must be non-empty, ids unique and non-empty -> `INVALID_MODEL_REASONING` (`index.ts:858-893`). |
| `reasoning.defaultEffort` | `ReasoningEffortId` | no | Must be one of `efforts` (`index.ts:888-893`); materialized when the caller omits an effort (`:945-955`). |
| `systemPromptUpdate` | `'in-history'` | no | The model reads the latest `system` message at any position (`types.ts:434-440`). Any other value -> `INVALID_MODEL_INFO` (`index.ts:824-830`). |
| `toolUpdate` | `'in-history' \| 'addition-only'` | no | How mid-conversation tool declarations are read (`types.ts:442-451`); anything else -> `INVALID_MODEL_INFO` (`index.ts:832-838`). Absent means every request declares the complete tool list. |

Identity is strict: `resolved.provider` must equal the route and `resolved.id` must equal the
requested model, else `INVALID_MODEL_INFO` (`index.ts:799-812`). So `resolveModel` must not
canonicalize or alias a model id.

An unsupported explicit `reasoningEffort` is rejected before any provider I/O with
`UNSUPPORTED_REASONING_EFFORT` (`index.ts:938-943`, `:946-951`); no clamping or aliasing happens.

### 6.3 How the UI consumes it

The browser picker never sees these types. The Host builds `ModelCatalog` for it
(`dsh-api-session-controller/src/catalog.ts:20-73`):

```ts
const providers = ctx.llm.listProviders()                       // :24
const models = await ctx.llm.listModels(provider.id)            // :27
const resolved = await ctx.llm.resolveModelInfo(provider.id, model.id)   // :29, per model
```

- Group per provider: `{ id: provider.id, name: provider.name, models: [...] }` (`:50-53`); a group
  with **zero** models is filtered out - *"an empty catalog offers no GUI selection"* (`:65-66`).
- Per-model entry: `id`, `name`, optional `description`, optional `reasoning` (from
  `resolveModelInfo`, `:30-41`), optional `badge` (from `listModels`, `:47`).
- A provider whose `listModels` throws becomes an isolated `failures[]` entry with the thrown
  message; its group is omitted (`:54-63`, `:71`). This is how `MISSING_CREDENTIAL` turns into a
  visible per-provider row instead of an empty picker.
- `routableProviders` is just the surviving group ids (`:69`).
- Cost note: the catalog does **one `resolveModel` per listed model**, every build. Keep
  `resolveModel` synchronous-ish and free of network I/O.

`modelAvailable()` (`:81-91`) checks a saved selection with `listModels` only. The client keeps a
map of last-known reasoning metadata keyed `[provider, model]` (`dsh-client-ui-model-selection/src/client/catalog.ts:23-32`, populated `:60-65`) so the effort caption survives a model leaving the catalog.

The Models settings page works from the configurable-provider directory instead - see section 7.

---

## 7. `ctx.llm.registerConfigurableProviders(entries)`

```ts
// node_modules/@deepseek-ai/dsh-llm/src/index.ts:510
registerConfigurableProviders(entries: readonly LlmConfigurableProvider[]): DirectoryRegistrationHandle
```

*"Declare provider routes an adapter plugin can activate through configuration
whether or not the route is currently registered"* (`src/types.ts:246-251`). This registry is
**independent of `registerAdapter`**: it publishes metadata for configuration surfaces and
dispatches nothing.

### 7.1 Entry shape (`src/types.ts:252-285`)

| Field | Type | Req | Meaning |
|---|---|---|---|
| `provider` | `string` | yes | Route key the entry activates when configured; non-empty (`index.ts:524-526`). |
| `displayName` | `string` | yes | Human-readable name for configuration surfaces; non-empty. |
| `settingsNs` | `string` | yes | User-settings namespace whose section configures this provider; non-empty. |
| `settingsPath` | `readonly string[]` | yes | Path from that section root to this provider's profile object; `[]` means the whole section is the profile; empty segments are refused (`index.ts:527-529`). |
| `declared` | `boolean` | no | *"Whether the owning adapter knows this route only because configuration declared it."* Absent = the adapter draws no distinction; `false` = shipped route (`:264-272`). |
| `defaultBaseURL` | `string` | no | Endpoint used when the profile sets no `baseURL` (`:273-278`). |
| `baseURLEnv` | `readonly string[]` | no | Environment variables used to construct an endpoint (`:279-280`). |
| `nativeAuth` | `LlmNativeAuth` = `{ env: readonly string[]; oauth: boolean }` | no | Authentication performed without a credential reference in the profile (`:281-282`, `:288-293`). |
| `error` | `string` | no | Configuration diagnostic for repair; other models may remain serviceable (`:283-284`). |

### 7.2 Registration rules (`src/index.ts:510-563`)

- Empty list -> `INVALID_DIRECTORY` (`:543-545`).
- Empty `provider`/`displayName`/`settingsNs` -> `INVALID_DIRECTORY` (`:524-526`).
- Route already declared by another registration, or twice in the candidate set ->
  `DUPLICATE_DIRECTORY` (`:530-533`).
- All-or-nothing commit; `handle.replace(entries)` swaps atomically and throws
  `REGISTRATION_DISPOSED` after disposal (`:556-561`).
- Entries are copied on the way in (`detachDirectoryEntry`, `:1214-1222`), so mutation after
  registration has no effect.
- `listConfigurableProviders()` returns the declared set in declaration order, registered or
  dormant (`:569-572`).

### 7.3 What makes an entry appear in Settings -> Models

`dsh-client-ui-settings-models/src/client/store.ts:40-70` joins two sources:

1. every directory entry, in declaration order (`:50-61`), carrying `settingsNs`, `settingsPath`,
   `declared`, `defaultBaseURL`, `baseURLEnv`, `nativeAuth`;
2. every **registered** route not present in the directory, appended with `settingsNs: ''` and
   `settingsPath: []` (`:64-69`).

So a route appears in the Models page if it is either declared here or registered with
`registerAdapter`; only a directory entry gives it a settings address, endpoint defaults and
credential hints. The row's configured/overridden state comes from `settings.describe(...)` and
the declared path: the page skips a row whose namespace is missing or whose `settingsPath` does
not resolve (`:252-258`), and reads `apiKeyEnv` at that path (`:263`).

The same entry powers the credential check `hasProviderApiKey`
(`dsh-api-session-controller/src/catalog.ts:98-116`): it walks `settingsPath`, reads the string
field `apiKeyEnv`, and asks `credentials.describe(credentialRef(ref)).configured` (`:112-114`).
An entry with no `apiKeyEnv`, or a wrong `settingsPath`, silently never counts as configured.

### 7.4 Relation to `registerAdapter` and to stored settings

- **Directory != route.** `registerAdapter` (`index.ts:416`) makes calls routable;
  `registerConfigurableProviders` only advertises. pi-ai keeps a live route set and a directory in
  step and calls both: directory at `dsh-llm-pi-ai/src/index.ts:280-283`, routes at `:332-335`.
- **The Host never hands settings to the adapter.** The adapter reads its own plugin config
  (`config.providers.get()`, pi-ai `:189-196`); `settingsNs`/`settingsPath` exist so other surfaces
  (Models page, credential checks) address the same section. Conventionally `settingsNs` is the
  plugin's own entry id: `const settingsNs = ctx.fiber.entry?.options.id ?? NS` (pi-ai `:177`).
- A plugin that reads its config directly but still wants a Models row must still declare an entry
  whose `settingsPath` resolves in its own section - otherwise the row is display-only.

---

## 8. `ctx.llm.registerModelDiscovery(settingsNs, discover)`

```ts
// node_modules/@deepseek-ai/dsh-llm/src/index.ts:584-590
registerModelDiscovery(
  settingsNs: string,
  discover: (request: LlmModelDiscoveryRequest, signal?: AbortSignal)
    => Promise<readonly LlmDiscoveredModel[]>,
): () => void
```

*"Offer to interrogate provider endpoints on behalf of the settings namespace this plugin owns.
The namespace is the key because that is what a configuration surface already holds from the
configurable-provider directory, and because a provider being added has no route to name yet."*
(`:574-583`).

### 8.1 Request the callback receives (`src/types.ts:301-324`)

| Field | Type | Req | Meaning |
|---|---|---|---|
| `provider` | `string` | no | Route the draft is editing, when it edits an existing one. A route the adapter already knows should be answered from local knowledge, with no network call (`:302-308`). |
| `baseURL` | `string` | no | Endpoint to interrogate; required by the runtime when `provider` is absent (`index.ts:627-629`). |
| `api` | `string` | no | Wire protocol the draft names (`:314-315`). |
| `apiKey` | `string` | no | One-shot credential for this interrogation; *"the harness never stores it"* (`:316-317`). |
| `signal` | `AbortSignal` | no | Operation-local cancellation, injected by the runtime into a `LlmModelDiscoveryOperation` (`:321-324`). *"implementations must settle promptly after it aborts"*. |

### 8.2 Response shape (`src/types.ts:341-352`)

| Field | Type | Req | Meaning |
|---|---|---|---|
| `id` | `string` | yes | Model id the endpoint accepts; empty strings are dropped and duplicates collapsed (`index.ts:636-637`). |
| `name` | `string` | no | Display name when the endpoint supplies one. |
| `contextWindow` | `number` | no | Maximum combined request+response context. |
| `maxTokens` | `number` | no | Maximum output tokens. |
| `inputModalities` | `readonly ModelModality[]` | no | Accepted input types; absent means unknown. |

The runtime copies only these five fields, in endpoint order (`index.ts:633-645`), so extra
provider-specific keys are not preserved.

### 8.3 Runtime and transport behaviour

- Empty namespace -> `INVALID_DISCOVERY` (`:592-594`); second registration for the same namespace
  -> `DUPLICATE_DISCOVERY` (`:595-597`); no registration -> `NO_DISCOVERY` (`:621-624`); neither
  `provider` nor `baseURL` -> `INVALID_DISCOVERY` (`:627-629`).
- `discoverModels(settingsNs, request, signal?)` (`:616-647`) is the Host-side entry point.
- The Remote face wraps any failure into `RemoteError('llm/model-discovery-rejected', message,
  { settingsNs, baseURL? }, { cause })` (`:657-676`; error type `src/types.ts:326-334`).
- The settings page calls it as `ctx.remote.llm.discoverModels(settingsNs, request)`
  (`dsh-client-ui-settings-models/src/client/operations.ts:92-93`).
- Reference implementation: `dsh-llm-pi-ai/src/index.ts:288-308` - it resolves the stored profile's
  headers and credential inside the Host rather than widening the request (`:299-304`), because the
  curated UI accepts neither.

---

## 9. Practical recipe: one OpenAI-Chat-Completions upstream

Target: one route, a static `baseURL`, one API key, models known in advance, `stream` translating
OpenAI SSE into harness chunks. Everything in 9.1-9.3 is required; 9.4-9.6 are what make it look
native in the GUI.

### 9.1 Order of operations

1. Export `name`, `inject = ['llm']`, `apply(ctx, config)` (`dsh-llm-pi-ai/src/index.ts:96-97`, `:175`).
2. Construct one adapter instance; keep it stable for the plugin's life.
3. `ctx.llm.registerAdapter([PROVIDER], adapter)` - this alone makes calls routable (`src/index.ts:416`).
4. `ctx.llm.registerConfigurableProviders([{ provider, displayName, settingsNs, settingsPath }])` -
   this is what puts a row in Settings -> Models (`:510`, section 7).
5. `ctx.llm.registerModelDiscovery(settingsNs, discover)` - optional; only for an "add provider"
   flow that interrogates a draft endpoint (`:584`, section 8).
6. `ctx.llm.registerModelDiscovery` / `registerConfigurableProviders` return disposers; all
   registrations are bound to the plugin fiber, so nothing needs explicit teardown.

At most two registries are strictly needed for the picker: `registerAdapter` + `listModels`.

### 9.2 Adapter skeleton (illustrative - not copied from the app)

```ts
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { attributionHeaders, LlmAdapter, LlmError } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo,
  StreamChunk, ToolCallId,
} from '@deepseek-ai/dsh-llm'

export const name = 'llm-acme'
export const inject = ['llm']

const PROVIDER = 'acme'

interface AcmeConfig { baseURL: string; apiKey: string; models: Record<string, { name: string; contextWindow: number; maxTokens: number }> }

class AcmeAdapter extends LlmAdapter {
  constructor(private readonly cfg: () => AcmeConfig) { super() }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: 'Acme' }          // id MUST equal the route (src/index.ts:461)
  }

  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve(Object.entries(this.cfg().models).map(([id, m]) => ({
      provider, id, name: m.name, inputModalities: ['text'],   // omit 'image' unless you send images
    })))
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    const m = this.cfg().models[model]
    if (m === undefined) return Promise.reject(new LlmError(`acme has no model "${model}"`, 'UNKNOWN_MODEL'))
    return Promise.resolve({
      provider, id: model, name: m.name,          // id MUST equal the requested model (:803)
      inputModalities: ['text'],
      context: { contextWindow: m.contextWindow },
      defaultMaxTokens: m.maxTokens,
    })
  }

  override async *stream(options: GenerateOptions): AsyncGenerator<StreamChunk> {
    const { baseURL, apiKey } = this.cfg()
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
        ...attributionHeaders(),                 // required by the contract (src/index.ts:217-222)
      },
      body: JSON.stringify(toOpenAI(options)),
      signal: options.signal,
    })
    if (response.body === null) throw new LlmError(`acme HTTP ${response.status}`, 'SERVER', { status: response.status })
    if (!response.ok) throw new LlmError(`acme HTTP ${response.status}`, classify(response.status), { status: response.status })

    const open = new Set<number>()
    const calls = new Map<number, { id: string; name: string }>()
    let next = 0
    let sawBlock = false
    let usage: TokenUsage | undefined

    for await (const event of parseSSE(response.body)) {
      const choice = event.choices?.[0]
      if (choice === undefined) { if (event.usage !== undefined) usage = mapUsage(event.usage); continue }
      const delta = choice.delta ?? {}

      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content !== '') {
        const index = 0                                   // one stable reasoning block
        if (!open.has(index)) { open.add(index); sawBlock = true; yield { type: 'block-start', index, blockType: 'reasoning' } }
        yield { type: 'reasoning-delta', index, text: delta.reasoning_content }
      }
      if (typeof delta.content === 'string' && delta.content !== '') {
        const index = open.has(0) ? 1 : 0
        if (!open.has(index)) { open.add(index); sawBlock = true; yield { type: 'block-start', index, blockType: 'text' } }
        yield { type: 'text-delta', index, text: delta.content }
      }
      for (const call of delta.tool_calls ?? []) {
        const index = next++                                // one block per tool call, in arrival order
        if (!open.has(index)) {
          open.add(index); sawBlock = true
          calls.set(index, { id: call.id ?? `call-${index}`, name: call.function?.name ?? '' })
          yield { type: 'block-start', index, blockType: 'tool-call' }
        }
        const known = calls.get(index)!
        yield {
          type: 'tool-call-delta', index,
          id: brandString<ToolCallId>(known.id),
          ...(known.name.length > 0 ? { name: known.name } : {}),
          argumentsDelta: call.function?.arguments ?? '',   // raw JSON text, never an object
        }
      }
      if (choice.finish_reason !== null && choice.finish_reason !== undefined) {
        for (const index of open) yield { type: 'block-end', index, block: closeBlock(index) }
        if (usage !== undefined) yield { type: 'usage', usage }
        if (!sawBlock) throw new LlmError('acme returned a completed response with no content', 'EMPTY_RESPONSE')
        yield { type: 'finish', reason: mapFinish(choice.finish_reason) }   // e.g. { kind: 'stop' }
        return
      }
    }
    throw new LlmError('acme stream ended without a finish_reason', 'STREAM_CLOSED')
  }
}

export function apply(ctx: Context, config: Config): void {
  const adapter = new AcmeAdapter(() => ({
    baseURL: config.baseURL.get(),
    apiKey: config.apiKey.get(),
    models: config.models.get(),
  }))
  ctx.llm.registerAdapter([PROVIDER], adapter)
  ctx.llm.registerConfigurableProviders([{
    provider: PROVIDER, displayName: 'Acme',
    settingsNs: 'llm-acme', settingsPath: [],       // whole section is this provider's profile
    ...(config.baseURL.get() === undefined ? {} : { defaultBaseURL: config.baseURL.get() }),
  }])
}
```

The excerpt is a shape, not a validated build: it omits `parseSSE`, `toOpenAI`, `closeBlock`,
`mapUsage`, `mapFinish`, `classify`, the `TokenUsage` import, and the `Config` type in `apply`. Two details are contract, not
style: `id` must be the exact route and the exact requested model, and `argumentsDelta` must be
raw JSON text.

### 9.3 Where the API key comes from

Three legitimate seams; the first is what both shipped adapters do.

1. **Credential service** - `ctx.get('credentials')` returns a store keyed by a `CredentialRef`
   string name. Resolve, then validate for header safety:

   ```ts
   // dsh-llm-pi-ai/src/index.ts:209-232, condensed
   const credentials = ctx.get('credentials')
   const hit = credentials !== undefined
     ? (await credentials.resolve(ref))?.value
     : launchEnvironmentOf(ctx).get(ref)?.value          // no seam mounted: the launch env is the plane
   if (hit !== undefined && hit.length > 0) return assertUsableApiKey(hit, 'llm-pi-ai', ref)
   throw new LlmError(`... no credential for provider route "${provider}"`, 'MISSING_CREDENTIAL')
   ```

   Same shape, single-route: `dsh-llm-deepseek/src/credential.ts:15-23`. `assertUsableApiKey`
   (`dsh-llm/src/index.ts:166-181`) trims, rejects blank/header-hostile values with
   `INVALID_CREDENTIAL`, and never echoes the key. The reference name in the profile is
   conventionally `apiKeyEnv` - a *name*, never the key (`catalog.ts:112-114`).

2. **Your own plugin config** - read the key (or the env var name) from your schema and use it
   directly. No harness service involved, and the Host never sees it.

3. **Provider-native ambient discovery** - defer entirely to the upstream SDK. pi-ai does this only
   when the profile names no credential at all, deliberately: *"handing pi-ai `undefined` would let
   it pick up an unrelated ambient key (OPENAI_API_KEY and friends), billing another tenant"*
   (`dsh-llm-pi-ai/src/index.ts:214-219`).

Resolve the key inside `stream` (and inside `listModels` if listing needs it), not at registration:
a changed key must reach the next request without a restart (`:5-10`).

`listModels` should swallow `MISSING_CREDENTIAL` and return `[]`, so the provider shows no models
instead of the picker failing: `dsh-llm-pi-ai/src/adapter.ts:346-355`.

### 9.4 What you may skip when the plugin owns its config

| Optional piece | Reference | What you lose by skipping |
|---|---|---|
| `dsh-settings` integration: `ctx.inject(['settings'], c => c.settings.configure({auto:false}, ctx.fiber))` and the `internal/config` interceptor | `dsh-llm-pi-ai/src/index.ts:176`, `:198-207` | nothing functional - the Host reads no adapter settings itself; only the generated settings form and its validation |
| `registerConfigurableProviders` | `:280-283` | no row in Settings -> Models with endpoint/credential hints, and `hasProviderApiKey` cannot see your key (`catalog.ts:98-116`) |
| `registerModelDiscovery` | `:305-308` | no "add provider" interrogation from the Models page |
| `providerRetryPolicy` | `src/index.ts:238-240` | the default policy (`retry-policy.ts:15-25`) applies: 5 retries, 500 ms initial, 10 s cap, jitter 0.1, retrying `EMPTY_RESPONSE, RATE_LIMIT, SERVER, TIMEOUT, TRANSPORT` |
| `imageRequestTarget` / `imageRequestPricing` | `src/index.ts:251-265` | images are sent unmodified; no provider-specific image pricing |
| `registration.replace(...)` | `:324-342` | route set is fixed for the plugin's life (fine for a static config) |
| `prepareCall` override | `:305-310` | the default resolves then delegates; fine for a static endpoint, wrong if config can change mid-request |

`inject` stays `['llm']`. Nothing in `registerAdapter`/`listModels`/`stream` requires `settings`,
`credentials`, `fs` or `attachments` to be mounted.

---

## 10. Failure behaviour

### 10.1 Which codes an adapter is expected to raise

From `LLM_FAILURE_CODES` (`dsh-llm/src/error.ts:17-71`), the ones a third-party adapter actually
owns:

| Code | `error.ts` | Raise it when | Reference |
|---|---|---|---|
| `UNKNOWN_MODEL` | `:66` | `resolveModel`/`stream` gets a model the route does not serve | `dsh-llm-pi-ai/src/adapter.ts:330` |
| `NO_ADAPTER` | `:52` | the adapter does not own the route it was asked about | pi-ai `:317`; the runtime raises it for an unregistered route, `src/index.ts:1037` |
| `MISSING_CREDENTIAL` | `:49` | a credential is named but resolves to nothing | pi-ai `index.ts:226-231` |
| `INVALID_CREDENTIAL` | `:37` | a credential exists but is blank/header-hostile | produced by `assertUsableApiKey`, `src/index.ts:166-181`, constant `error.ts:109` |
| `INVALID_CONFIG` | `:36` | the route's own configuration is unusable | pi-ai `adapter.ts:327` |
| `MALFORMED_RESPONSE` | `:48` | the provider response cannot be parsed | pi-ai `stream.ts:227-229` (invalid tool arguments) |
| `STREAM_CLOSED` | `:62` | the upstream stream ended without its terminal event | pi-ai `stream.ts:253` |
| `EMPTY_RESPONSE` | `:31` | normal completion with zero content blocks | pi-ai `stream.ts:107-115`; rationale `error.ts:91-100` |
| `UNSUPPORTED_OPTION` | `:69` | a requested option is not implemented (e.g. `stop`) | pi-ai `adapter.ts:411-413` |
| `UNSUPPORTED_CONTENT` | `:68` | content the route cannot send (image to a text model) | pi-ai `adapter.ts:445-452` |
| `ABORTED` | `:18` | caller cancellation | pi-ai `adapter.ts:507-509` |
| `AUTH` / `RATE_LIMIT` / `QUOTA` / `SERVER` / `TIMEOUT` / `TRANSPORT` / `CONTEXT_WINDOW_EXCEEDED` | `:22`, `:57`, `:56`, `:61`, `:63`, `:64`, `:25` | classify the upstream failure | `classifyPiAiError`, pi-ai `stream.ts:49-76`; shared text classifiers `isContextWindowExceededError` (`error.ts:141-147`) and `isQuotaExceededError` (`:155-161`) |
| `UNSUPPORTED_REASONING_EFFORT` | `:70` | not the adapter's job - the runtime rejects it before dispatch (`src/index.ts:938-951`) |

Retryable-by-policy codes (the `retryChoice` set, `error.ts:31,48,56-64`, list at `:77-80`):
`EMPTY_RESPONSE, MALFORMED_RESPONSE, QUOTA, RATE_LIMIT, SERVER, STREAM_CLOSED, TIMEOUT, TRANSPORT`.
Being a choice does not make a code retried by default (`:12-16`).

### 10.2 Throw `LlmError`, not your own class

`normalizeLlmFailure` (`dsh-llm/src/adapter-failure.ts:17-29`) turns anything thrown inside adapter
dispatch/iteration into a `LlmFailure`. Two rules make the difference between a diagnosable failure
and `UNKNOWN`:

- **Code**: only `HarnessError` instances keep their `code`; anything else becomes `UNKNOWN`
  (*"Trust only Harness-owned codes; third-party SDK codes are not our taxonomy"*, `:105-108`).
  A cross-package `LlmError` copy still works if its own `failure` and `code` properties agree
  after validation (`:21-24`, `:64-92`).
- **Facts**: `status`, `providerRetryAfterMs`, `requestId`, `offloadImages` survive only through a
  validated `failure` snapshot (`:64-92`); pass them as `new LlmError(msg, code, { status })`
  (`src/index.ts:100-165`; the constructor rejects an empty message/code and validates `status`, `providerRetryAfterMs` and `requestId` - compiled twin `lib/index.js:1717-1733`).

### 10.3 Two delivery styles, one outcome

| Style | Adapter does | Runtime does |
|---|---|---|
| throw (from `prepareCall`, dispatch, or mid-iteration) | `throw new LlmError(...)` | catches and emits one terminal chunk: `finish` with `{kind:'aborted', failure}` when `options.signal` is aborted or the code is `ABORTED`, else `{kind:'error', failure}` - `src/index.ts:1139-1142`, `:1153-1157`, `:1203-1211` |
| yield in-band | `yield { type: 'finish', reason: { kind: 'error', failure: {...} } }` | passes it through untouched |

Either way the loop settles the attempt, offers the failure to `agent/request-error` with the
route's retry policy, and either retries the step or throws `LlmError.fromFailure(finish.failure)`
(`dsh-agent-loop/src/agent.ts:548-570`).

### 10.4 Stream ends without a terminal `finish`

Recap of 5.5, because it is the one silent failure mode: the runtime synthesizes nothing
(`src/index.ts:1158-1161`), the assembler defaults to `{kind:'stop'}` (`assembler.ts:186-189`), and
an empty stream therefore completes the step with an empty assistant message. It is **not** an
error and does not surface as `STREAM_CLOSED`; that code is raised by an adapter that notices its
upstream was truncated (`dsh-llm-pi-ai/src/stream.ts:253`).

---

## 11. Genuinely undecidable from the code

Stated so nobody implements a guess as fact:

1. **`attributionHeaders()` enforcement.** The doc comment says *"Every provider HTTP request must
   include `attributionHeaders()`; prove the headers are added in the wire request or library
   header hook"* (`dsh-llm/src/index.ts:217-222`), but no runtime check exists in `dsh-llm`,
   `dsh-agent-loop` or the adapters: both shipped adapters do it voluntarily. Treat it as a
   contract requirement with review-time verification, not a runtime assertion.
2. **Whether `block-start` is mandatory.** Not enforced - `BlockAssembler.ensure` creates partials
   from deltas (`assembler.ts:98-106`) and the class is documented as *"Tolerant of delta-only
   protocols"* (`:34-37`). The reference adapter always emits it (`stream.ts:169-194`); emit it.
3. **`GenerateOptions.purpose`.** `LlmRequestPurposeMap` is empty in core (`types.ts:555`), and no
   consumer of `options.purpose` exists in the two adapter packages or the agent loop. What a
   plugin-defined value means downstream is undecided by this code.
4. **`toolHistory` projection detail.** It is consumed inside `projectToolUpdates`
   (`src/index.ts:1126`), whose body this spec did not read. If your adapter declares no
   `toolUpdate`, the runtime sends complete declarations and the question does not arise.
5. **`ReplayEnvelope.response` content.** Opaque by design (`types.ts:467-473`): no schema, no
   validation, no consumer inside the harness. Only the `blocks` length-alignment rule is real.
6. **Image pricing consumers.** `LlmImageRequestPricing` is documented as resolved by "the token
   meter" (`types.ts:213-218`), but that consumer was not traced here; the adapter-side obligation
   (synchronous, no I/O, index-aligned) is clear.

---

## Appendix A. One call, end to end

```
ctx.llm.stream(options)                       src/index.ts:1185
  -> ctx.waterfall('llm/stream', options, ..) src/index.ts:1189-1199, event decl :76
     -> adapterStream(options)                src/index.ts:1083
        -> adapter.prepareCall(provider, model, signal)      :1095
        -> normalizeModelInfo(...)                           :1096, :793
        -> resolveCallWithInfo(options, modelInfo)           :1097, :927
        -> project files / images / tool updates             :1115-1136
        -> dispatch(forAdapter(projectedOptions, adapter))   :1137
        -> for each chunk: yield                             :1164
     -> BlockAssembler.push(chunk)            assembler.ts:49
  -> live.finish                              agent.ts:548
```

## Appendix B. Files worth reading in full

| File | Why |
|---|---|
| `node_modules/@deepseek-ai/dsh-llm/src/types.ts` | the vocabulary: `GenerateOptions`, `StreamChunk`, `TokenUsage`, `FinishReasonMap`, `LlmModelInfo`, `LlmConfigurableProvider`, discovery types |
| `node_modules/@deepseek-ai/dsh-llm/src/index.ts` | `LlmAdapter`, `LlmRuntime`, validation and projection |
| `node_modules/@deepseek-ai/dsh-llm/src/assembler.ts` | exact chunk-assembly rules |
| `node_modules/@deepseek-ai/dsh-llm/src/error.ts` | failure codes |
| `node_modules/@deepseek-ai/dsh-llm/src/adapter-failure.ts` | thrown-value normalization |
| `node_modules/@deepseek-ai/dsh-llm/src/message.ts` | roles and message sources |
| `node_modules/@deepseek-ai/dsh-llm/src/retry-policy.ts` | retry schema and defaults |
| `node_modules/@deepseek-ai/dsh-llm/src/call-config.ts` | `LlmCallConfig`, `callConfigEquals` |
| `node_modules/@deepseek-ai/dsh-llm/src/attribution.ts` | `attributionHeaders`, `userAgent` |
| `node_modules/@deepseek-ai/dsh-llm-pi-ai/src/{index,adapter,stream}.ts` | the complete reference adapter |
| `node_modules/@deepseek-ai/dsh-llm-deepseek/src/{host,credential}.ts` | single-route wiring, credential resolution |
| `node_modules/@deepseek-ai/dsh-api-session-controller/src/catalog.ts` | registry -> picker catalog |
| `node_modules/@deepseek-ai/dsh-client-ui-settings-models/src/client/store.ts` | directory -> Models page rows |
| `node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts` | what happens to each finish kind |

## Appendix C. Checklist

- [ ] `LlmAdapter` subclass with `stream`; `providerInfo().id === route`.
- [ ] `listModels` returns `provider`/`id`/`name`, ids unique, non-empty names.
- [ ] `resolveModel` echoes `provider` and `id` exactly; `context.contextWindow` a positive integer.
- [ ] `stream` honors `options.signal` and yields `block-start`/deltas/`block-end` with stable indices.
- [ ] `tool-call-delta.argumentsDelta` is raw JSON text; `id` is the provider call id.
- [ ] `usage` before `finish`; `finish` exactly once, then return.
- [ ] Empty completion classified as `EMPTY_RESPONSE`; truncated upstream throws `STREAM_CLOSED`.
- [ ] All failures thrown as `LlmError` with a code from `LLM_FAILURE_CODES` and `{ status }` when known.
- [ ] `attributionHeaders()` merged into every provider request.
- [ ] `registerAdapter([route], adapter)` called; `registerConfigurableProviders` added for a Models row.