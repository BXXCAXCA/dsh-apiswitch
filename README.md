# DSH APISwitch

DSH APISwitch 是面向 DeepSeek Harness（DSH）的本地供应商路由插件。它在 DSH 中提供一个稳定的 `apiswitch` 供应商，将多个上游模型组合成统一模型；当前候选发生可重试的故障时，按配置切换到其他候选。

项目地址：[github.com/BXXCAXCA/dsh-apiswitch](https://github.com/BXXCAXCA/dsh-apiswitch) · npm 包名：`dsh-apiswitch` · 当前插件版本：`1.0.6`

## 功能

- **供应商管理**：添加 OpenAI Chat Completions 兼容接口，或从 DSH 导入已有供应商和模型。导入的供应商继续由 DSH 管理连接与凭据。
- **供应商复制**：复制配置和模型供 APISwitch 使用，副本不会自动加入 DSH 模型列表。DSH 供应商的副本可选择使用独立 API Key；启用后会优先带入可读取的原接口地址，并由 APISwitch 直接连接。
- **统一模型与故障转移**：将多个“供应商 / 模型”组成候选列表，支持按顺序或轮询选择。请求不会被固定限制为最多三个候选。
- **限流冷却**：对确认的 429 / RATE_LIMIT 逐步延长冷却时间，减少持续撞限流的请求。
- **日志与统计**：查看请求结果、候选尝试和故障转移；通过侧边栏的 **APISwitch** 查看中转用量、供应商用量及故障转移统计。

插件原生运行在 DSH 中，不依赖 Python 服务或独立前端。直接连接上游时使用 OpenAI Chat Completions 兼容协议；本路由不补充图像能力，图像内容会转为文本占位提示。

## 安装

要求 DSH `>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.3.1-0`。项目声明验证版本为 `0.2.2-rc.5`；`0.3.0-rc.1` 已通过 LLM 运行时冒烟测试，完整桌面界面尚待验证。DSH 运行环境需提供 Node.js 20 或更高版本。

从 GitHub 安装到桌面配置：

```powershell
dsh plugin --profile desktop add "https://github.com/BXXCAXCA/dsh-apiswitch.git#path:/dsh-plugin"
```

重启 DSH，在 **设置 → APISwitch** 配置插件；也可通过左侧 **APISwitch** 进入统计页面。若需要检查插件层是否已加载：

```powershell
dsh --profile desktop --dump-config | Select-String apiswitch
```

卸载插件：

```powershell
dsh plugin --profile desktop remove dsh-apiswitch
```

从 npm 安装：`dsh plugin --profile desktop add dsh-apiswitch@latest`（npm 发布后可用）。

## 快速配置

1. 在 **设置 → APISwitch → 供应商** 中点击“导入 DSH 供应商与模型”，或手动添加兼容接口地址、API Key 和模型。重新导入会更新同源供应商名称和同 ID 模型的可读取信息，并添加新模型。
2. 在 **统一模型** 中新建一个模型，为它添加候选供应商和模型，调整顺序并选择策略。
3. 在 DSH 模型选择器中选择 `apiswitch` 下的统一模型，发起一次请求。
4. 在 **日志** 查看请求日期、时间、实际使用的上游与切换明细；在 **故障转移统计** 查看汇总。

DSH 导入的模型会读取原模型支持的推理强度。手动添加的兼容接口可在供应商模型中填写逗号分隔的强度 ID（如 `low, medium, high`），统一模型会使用可用候选共同支持的强度。

如果还没有配置统一模型，插件会列出已启用供应商的直通模型；仅供 APISwitch 内部使用的副本不会出现在直通模型列表中。

名为 `DeepSeek-V4.1-Flash-1017` 的模型默认使用 1,048,576 token 上下文并提供 low、high、max 思考强度；`DeepSeek-V4.1-Flash-1214` 默认识别 low、medium、high、xhigh、max 强度，包括未保存强度配置的独立 API Key 副本。已配置的模型强度及 DSH 上游能力优先。

### 给副本设置不同的 API Key

在供应商卡片点击 **复制 → 编辑**。如果副本来自 DSH 供应商，勾选 **使用独立 API Key**，确认自动填入的接口地址，再填写新密钥并保存。如果无法读取原地址，请手动填写。

独立连接需要对应上游提供 OpenAI Chat Completions 兼容接口。原 DSH 供应商的配置不会被修改；新密钥保存在 APISwitch 本机配置中。

## 重试与冷却

- 输出开始前，可重试的失败会在同一候选上立即重试最多 3 次，即最多 4 次尝试，然后才切换到下一个可用候选。429 也遵循这条规则。
- 不适合重试的请求错误、调用取消等情况不会按上述方式反复重试；输出开始后发生的错误会直接返回，避免拼接不同回答。
- 同一供应商 / 模型连续确认限流后，冷却依次为：**1 分钟 → 5 分钟 → 30 分钟 → 1 小时 → 5 小时 → 下一个本地午夜 → 24 小时 → 7 天**，之后上限为 7 天。成功调用会重置该候选的限流计数。
- 非 429 故障使用配置的失败阈值和冷却时间；普通冷却候选在健康候选之后尝试，429 冷却中的候选会跳过。健康状态保存在内存中，重启后重置。

## 用量与日志

侧边栏中有两个独立的用量页面：

| 页面 | 统计范围 |
| --- | --- |
| **中转用量** | APISwitch 保留日志中记录到用量的请求，按最终上游归集。 |
| **供应商用量** | DSH 直接调用用量加上 APISwitch 中转用量，按原供应商归集。中转用量已包含在此页面中，两个页面的数字不要相加。 |

供应商用量由 APISwitch 直接读取并统计本机 DSH 会话，无需安装其他统计插件。内容分类参考 [dsh-profile-stats](https://github.com/Lovenndme/dsh-profile-stats) 基于会话内容的估算方法；APISwitch 只对能够可靠匹配的记录补充项目和分类，因此历史数据可能不完整。费用数字依赖模型价格和供应商计费设置，并非供应商账单。

**故障转移统计**支持本日、本周、本月及自定义日期范围，范围保存在当前设备。统计和日志仅覆盖仍保留的 APISwitch 请求记录：当前日志及最多两个轮转文件，单个文件在达到约 2 MB 后轮转。旧记录可能缺少用量或候选明细；已轮转删除的记录不会计入。

## 数据与安全

- 配置和请求日志位于 `APISWITCH_HOME` 指定目录；否则优先使用 `DSH_HOME/apiswitch`，再使用系统本地应用数据目录。
- 直接连接供应商的密钥保存在本机配置中，浏览器接口不会返回密钥或自定义请求头的明文。通过 DSH 导入且未改为独立连接的供应商继续使用 DSH 管理的凭据。
- 可选的 OpenAI 兼容网关仅监听 `127.0.0.1`；可在插件设置中配置令牌。
- 内容分类需要读取本机会话以进行估算，不会把会话正文放进统计接口返回的数据。统计缓存与计费设置保存在 APISwitch 数据目录的 `profile-stats` 子目录中。首次启用时，若本机留有旧版 dsh-profile-stats 缓存和设置，会复制一份用于迁移，不修改原文件。

## 开发与测试

```powershell
Set-Location dsh-plugin
node --test
```

构建项目安装归档：

```powershell
.\scripts\package-plugin.ps1 -Clean
```

插件实现位于 [`dsh-plugin/`](dsh-plugin/)，适配器设计说明见 [`docs/native-adapter-spec.md`](docs/native-adapter-spec.md)。仓库中的旧版 Python / Vue 组件不参与当前 DSH 原生插件运行。第三方代码许可见 [`dsh-plugin/THIRD_PARTY_NOTICES.md`](dsh-plugin/THIRD_PARTY_NOTICES.md)。
