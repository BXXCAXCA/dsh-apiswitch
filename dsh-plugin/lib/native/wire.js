// Harness conversation → OpenAI Chat Completions wire messages.
//
// The harness hands an adapter a provider-neutral history: a request-level
// `system` string plus messages whose `content` is an array of typed blocks.
// Upstreams speak Chat Completions, so this module lowers one to the other and
// nothing more: this plugin forwards a request, it does not translate
// protocols. Images are not forwarded — the route declares text input only.

/** Placeholder that keeps an image-bearing turn readable for a text-only route. */
export const IMAGE_PLACEHOLDER = '[image omitted: this route forwards text only]'

/** Join the text blocks of one harness message. */
export function textOf(message) {
  const blocks = Array.isArray(message?.content) ? message.content : []
  let text = ''
  for (const block of blocks) {
    if (block?.type === 'text' && typeof block.text === 'string') text += block.text
    else if (block?.type === 'image') text += text.length > 0 ? `\n${IMAGE_PLACEHOLDER}` : IMAGE_PLACEHOLDER
  }
  return text
}

/** True when any image block rides along (so the route can be declared text-only). */
export function hasImage(message) {
  const blocks = Array.isArray(message?.content) ? message.content : []
  return blocks.some((block) => block?.type === 'image')
}

/** Serialize one assistant tool-call block's arguments as the wire string. */
function wireArguments(value) {
  if (typeof value === 'string') return value.length > 0 ? value : '{}'
  try {
    return JSON.stringify(value ?? {})
  } catch {
    return '{}'
  }
}

/** Convert one harness assistant message, dropping reasoning the wire cannot carry. */
function assistantMessage(message) {
  const toolCalls = []
  let text = ''
  for (const block of Array.isArray(message?.content) ? message.content : []) {
    if (block?.type === 'text' && typeof block.text === 'string') text += block.text
    else if (block?.type === 'tool-call' && typeof block.name === 'string' && block.name.length > 0) {
      toolCalls.push({
        id: typeof block.id === 'string' && block.id.length > 0 ? block.id : `call_${toolCalls.length}`,
        type: 'function',
        function: { name: block.name, arguments: wireArguments(block.arguments) }
      })
    }
  }
  if (text.length === 0 && toolCalls.length === 0) return undefined
  return {
    role: 'assistant',
    content: text.length > 0 ? text : null,
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {})
  }
}

/**
 * Lower a harness request into wire messages.
 *
 * Leading system messages fold into the request-level system prompt, exactly
 * like the harness's own adapters do, so an upstream sees one system turn.
 *
 * @param options - harness GenerateOptions (system, messages).
 * @returns the wire `messages` array, never empty.
 */
export function toWireMessages(options) {
  const systemParts = []
  if (typeof options?.system === 'string' && options.system.trim().length > 0) systemParts.push(options.system)
  const messages = []
  let leading = true
  for (const message of Array.isArray(options?.messages) ? options.messages : []) {
    const role = message?.role
    if (role === 'system' && leading) {
      const text = textOf(message)
      if (text.length > 0) systemParts.push(text)
      continue
    }
    leading = false
    if (role === 'system') {
      const text = textOf(message)
      if (text.length > 0) messages.push({ role: 'system', content: text })
      continue
    }
    if (role === 'developer') {
      // Tool add/remove blocks only restate the request-level tool list, which
      // every call already carries; only their prose survives the lowering.
      const text = textOf(message)
      if (text.length > 0) messages.push({ role: 'system', content: text })
      continue
    }
    if (role === 'user') {
      const content = textOf(message)
      messages.push({ role: 'user', content: content.length > 0 ? content : '(empty message)' })
      continue
    }
    if (role === 'assistant') {
      const converted = assistantMessage(message)
      if (converted !== undefined) messages.push(converted)
      continue
    }
    if (role === 'tool') {
      const content = textOf(message)
      const toolCallId = typeof message?.toolCallId === 'string' ? message.toolCallId : ''
      if (toolCallId.length === 0) continue
      messages.push({ role: 'tool', tool_call_id: toolCallId, content: content.length > 0 ? content : '(no output)' })
    }
  }
  if (systemParts.length > 0) messages.unshift({ role: 'system', content: systemParts.join('\n\n') })
  if (messages.length === 0) messages.push({ role: 'user', content: '(empty message)' })
  return messages
}

/**
 * Lower the harness tool declarations into wire `tools`.
 *
 * Tools still waiting for activation (`deferLoading`) are withheld so the
 * model cannot call something the turn has not published yet.
 *
 * @param tools - harness tool declarations.
 * @returns wire tools, or undefined when none are callable.
 */
export function toWireTools(tools) {
  if (!Array.isArray(tools)) return undefined
  const converted = []
  for (const tool of tools) {
    if (tool?.deferLoading === true) continue
    if (typeof tool?.name !== 'string' || tool.name.length === 0) continue
    converted.push({
      type: 'function',
      function: {
        name: tool.name,
        description: typeof tool.description === 'string' ? tool.description : '',
        parameters: tool.parameters ?? { type: 'object', properties: {} }
      }
    })
  }
  return converted.length > 0 ? converted : undefined
}
