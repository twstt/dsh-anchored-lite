# dsh-anchored-lite · 首轮锚定模式

> 中文（默认） · [English summary](#english-summary)

仿照 [`xiaobright/dsh-anchored-standard`](https://github.com/xiaobright/dsh-anchored-standard) 编写的 DSH 插件（MIT），针对 **DeepSeek Harness 0.3.0-rc.2** 适配（1.0.x 支持 0.2.2-rc.5）。

**一句话行为**：使用「锚定模式」预设的会话，**第一轮请求**只暴露 shell + 读文件工具（修复类任务加 `edit`、构建类任务加 `write`，计划模式下再加 `exit_plan_mode`），并且系统提示里只有一段任务匹配的人格（计划模式下额外保留 `plan:policy`）；**首个工具调用（或回复）之后**，完整工具目录、标准系统提示段与运行时上下文全部恢复。

```text
首轮：persona + shell + read [+edit|+write] [+exit_plan_mode]   ← 少 schema、少探索
  │   首个 tool/call 或 assistant/message
  ▼
后续：完整工具目录 + 标准提示段 + 运行时上下文
```

**场景化用法**（只读会话、打开即干活、首轮 A/B 实验、不适合的场景、如何验证收益）：见 [USAGE.md](USAGE.md)。

## 为什么不能直接照搬参考插件

参考插件的安装逻辑（`index.js`）把预设文件复制到 `~/.dsh/.agent-presets/<id>/`，靠 DSH 的预设目录自动发现来生效。实测 0.2.x 与 0.3.x 都**不读取**该目录（应用内没有任何扫描 `.agent-presets` 的代码），所以参考插件在这些版本里是惰性的、从不触发。

本插件改用 DSH 支持的打包方式：

- `cordis.patch.yml` 同时做两件事（一个 patch、两条 insert）：
  1. 插入 `@deepseek-ai/dsh-agent-preset` 声明行（`config.id: anchored-lite`，`config.plugins` 是 standard 预设的完整快照，`order: 40`）；
  2. 插入根级行为行 `anchored-lite`（本包 `anchor.mjs`）。
- 行为行挂在**根作用域**，因此 `system-prompt/assemble`、`tools/pre-execute`、`agent/inbox/inserted` 都能收到；它只对 `agentPresets.presetForSession(session) === presetId` 的会话动作，其他会话（standard / minimal / 自定义）零影响。

## 行为时间线

| 阶段 | 系统提示段 | 上下文 | 工具目录 |
| --- | --- | --- | --- |
| 首轮请求（无 `tool/call`、无 `assistant/message`） | 只有 `anchored-lite-persona`；计划模式下额外保留 `plan:policy` 与 `plan:status` | 清空（`bootstrapContexts: none`） | 核心集：shell + `read`（+ 模式附加项；计划模式下再加 `exit_plan_mode`） |
| 首个工具调用之后 | 标准段恢复，`persona` 段被替换为锚定人格 | 恢复 | 完整目录 |
| 已推进的会话 / 续跑会话 | 同上一行 | 恢复 | 完整目录 |

- **任务分类**：首条用户消息匹配构建类中文/英文关键词（`实现|开发|创建|构建|新增|重构|迁移|写一个|…|implement|build|create|add|refactor|migrate|write`）→ `build`；匹配修复类关键词（`修复|修一下|报错|错误|异常|崩溃|失败|不工作|无效|…|fix|bug|error|crash|broken|fails|wrong`）→ `fix`；否则 `neutral`。
- **shell 自动识别**：`bash` 存在则用 `bash`，否则用 `pwsh`；两者都不存在时退回不裁剪工具目录，避免把工具全禁掉。
- **promotion 判定**：会话持久事件里出现 `tool/call`，或 `promoteOnReply: true` 时出现 `assistant/message`。续跑/已推进的会话天然处于恢复态，不会二次锚定。
- **双语拒绝理由**：`enforceToolFilter` 拦截越界调用时返回中英双语提示，日志里能直接看到"首轮锚定模式"。

## 配置

行为行 `anchored-lite` 的 `config` 支持（未知字段忽略，非法值回退默认）：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `presetId` | `anchored-lite` | 只作用于该预设的会话；改成 `standard` 可模拟参考插件的"全局生效"（会影响所有标准会话）。 |
| `promoteOnReply` | `true` | 首轮只回复、不调用工具时也解除锚定。 |
| `enforceToolFilter` | `true` | 首轮额外用 `tools/pre-execute` 拒绝核心集以外的工具调用（目录级过滤本身只是 schema 提示）。 |
| `bootstrapContexts` | `none` | `none` 清空运行时上下文；`all` 原样保留。 |
| `respectPlanMode` | `true` | 计划模式激活时，首轮保留 `plan:policy` / `plan:status` 段并把 `exit_plan_mode` 加入核心集；设为 `false` 则首轮仍然只有人格。 |
| `coreTools.fix` / `.build` / `.neutral` | `['edit']` / `['write']` / `[]` | 在 shell + `read` 之上追加的核心工具名。 |
| `personas.fix` / `.build` / `.neutral` | 内置英文短人格 | 锚定阶段使用的 persona 文本。 |
| `flashAppend` | 内置一句 | 模型 id 含 `flash` 时追加到人格末尾。 |
| `debug` | `false` | 在会话日志里输出一次决策摘要（`console.debug`）。 |

预设行来自 `standard` 快照，`config.id/name/description/order` 可自由改；预设的 `name` 与 `description` 就是会话新建菜单里显示的名字（默认「锚定模式」）。

## 安装

### 从 GitHub 安装（推荐）

```text
dsh plugin add github:twstt/dsh-anchored-lite
```

或在 Web 界面：**插件市场 → 添加插件 → 粘贴仓库地址**。安装后请**重启应用**：Host 侧模块按进程缓存，代码改动不会热更新（bundle 本身是 junction，不需要重装）。

### 从本地目录安装（开发用）

```text
plugin_manager({ action: "install_bundle", target: "<本仓库目录的绝对路径>" })
plugin_manager({ action: "list_plugins", offset: 0, limit: 100 })
```

安装会把本包加入 `~/.dsh/profiles/desktop/package.json`（`dependencies` + `dsh.profile.bundles`），不需要手改 profile YAML。

### 卸载

```text
plugin_manager({ action: "remove_bundle", target: "dsh-anchored-lite" })
```

## 目录

| 文件 | 用途 |
| --- | --- |
| `anchor.mjs` | 行为插件：`inject = ['systemPrompt', 'agentPresets']`，纯函数导出供测试。 |
| `cordis.patch.yml` | 两条 insert：预设声明 + 根级行为行（由 `scripts/gen-patch.mjs` 生成）。 |
| `USAGE.md` | 场景化使用指南：只读会话、打开即干活、首轮 A/B 实验，含配置片段与验证方法。 |
| `scripts/gen-patch.mjs` | 从已安装的 `dsh-web-app/presets/standard.patch.yml` 重新生成预设快照（升级 DSH 后运行）。 |
| `scripts/check-yaml.mjs` | 用 js-yaml 解析 patch 并断言结构（行数、核心行、快照逐字节一致）。 |
| `scripts/check-api.mjs` | 断言插件依赖的 DSH 契约仍在（`agentPresets` 服务、`agent/inbox/inserted`、`tools/pre-execute`、`PreToolDecision`、`system-prompt/assemble`、`plan:policy`、`exit_plan_mode`），升级后先跑它。 |
| `scripts/probe.mjs` | 39 项纯函数断言（分类、人格选择、核心集、phase、applyPersona、keepContexts、计划模式、配置归一化）。 |
| `scripts/probe-wiring.mjs` | 9 项接线断言：用假 ctx 挂载插件并驱动 `system-prompt/assemble` / `tools/pre-execute`，覆盖首轮裁剪、计划模式例外、promotion、其他预设不受影响。 |
| `scripts/lib/dsh-paths.mjs` | 定位 DSH 安装目录（`DSH_ROOT`）与 profile（`DSH_HOME`/`DSH_PROFILE`），不写死用户路径。 |
| `locale/*.json`、`icon.svg` | 插件市场/插件页展示元数据（中文 `zh.json` + 英文 `en.json`）。 |

脚本需要 profile 里的 `js-yaml` 和当前安装的 preset 快照：

```powershell
# 有独立 node
node scripts\probe.mjs
node scripts\check-yaml.mjs

# 只有 DSH 桌面版（Windows）：用 Electron 自带的 Node
$env:ELECTRON_RUN_AS_NODE = '1'
& "<DSH 安装目录>\DeepSeek Harness.exe" scripts\probe.mjs
& "<DSH 安装目录>\DeepSeek Harness.exe" scripts\probe-wiring.mjs
& "<DSH 安装目录>\DeepSeek Harness.exe" scripts\check-api.mjs
& "<DSH 安装目录>\DeepSeek Harness.exe" scripts\check-yaml.mjs
```

## 如何核对真实会话

会话日志位于 `%USERPROFILE%\.dsh\sessions\<workspace>\session-<id>\session.v4.jsonl.zstd`，是**多帧拼接**的 zstd（按 magic `28 B5 2F FD` 切帧后逐帧解压）。首轮请求的核对点：

- `system/message`（`seq` 最小的一条）的 `content[0].text` 应以锚定人格开头，且不含 `You are a coding agent powered by`；
- `developer/message` 中 `content` 为 `[{ type: 'tool-addition', toolName }]`，首轮的 `toolName` 集合应等于核心集；计划模式下再多一个 `exit_plan_mode`，`system/message` 里同时保留 `plan:policy` 段；
- 出现第一个 `tool/call` 之后，下一条 `system/message` 恢复完整提示段，`developer/message` 恢复完整工具补充。

## 兼容性与收录

- **DSH 版本**：0.3.0-rc.2（桌面版 / `dsh web`）；1.0.x 对应 0.2.2-rc.5。预设快照与 0.3.0-rc.2 的 `standard.patch.yml` 逐字节一致（含 `planning` / `compaction` / `delegation` 三个组与 `tool-document` 行）。
- **零运行时依赖**：不依赖任何 `@deepseek-ai/*` 包，因此没有 `peerDependencies`；`package.json` 声明了 `dsh.bundle.patch`，安装器可直接识别。
- **作用范围**：只有使用「锚定模式」预设的会话受影响，standard / minimal / 自定义预设零影响。
- **分类**：`agi`（AGI Architecture Exploration）；仓库 topic：`dsh-plugin`。
- **维护**：DSH 升级后按下面「升级 DSH 之后」的步骤处理。

### 升级 DSH 之后

1. `scripts/gen-patch.mjs`：从新安装的 `dsh-web-app/presets/standard.patch.yml` 重新生成快照（`tool-office` → `tool-document`、组行等增删都会被带上）；
2. `scripts/check-api.mjs`：确认 `anchor.mjs` 依赖的契约没变；有 FAIL 就说明要改代码，而不是只刷新快照；
3. `scripts/check-yaml.mjs`、`scripts/probe.mjs`、`scripts/probe-wiring.mjs`：结构与行为自检；
4. **重启应用**：Host 侧模块按进程缓存，preset 行只在启动时挂载。

## 已知限制

- 工具裁剪是 schema 级（模型看不到被裁掉的工具）；`enforceToolFilter` 是额外的执行期兜底，不是安全边界。
- 计划模式不再被裁掉：`respectPlanMode: true`（默认）时，首轮保留 `plan:policy` / `plan:status` 段并把 `exit_plan_mode` 加入核心集，因此计划模式下可以第一轮就提交计划；若目录里没有 `exit_plan_mode`（预设未包含 plan-mode 行），则放弃本次锚定、整轮保持完整提示，避免把会话困在计划模式里。设为 `false` 可恢复"首轮一律只有人格"的行为。
- 唯一漏判：0.3.x 允许在回合进行中切换计划模式（意图先排队，真实 `plan/mode` 事件在下一次 pre-step 才落盘）。若在首轮请求发出前用这种"排队"方式进入计划模式，首轮会按非计划模式处理（保留人格、不暴露 `exit_plan_mode`），首个工具调用后自动恢复；正常方式（回合空闲时 `/plan`）不受影响。
- `cordis.patch.yml` 里的预设快照是 0.3.0-rc.2 的 standard 内容；DSH 升级后运行 `gen-patch.mjs` 重新生成并重启，否则新版本新增/改名的预设行不会出现。
- 参考插件保留安装也无冲突（它的行仍 active 但惰性）；如需清理可单独卸载。

## English summary

`dsh-anchored-lite` anchors a session's **first** request: it exposes only the shell tool plus `read` (plus `edit` for fix-style asks, `write` for build-style asks, and `exit_plan_mode` in plan mode), keeps a single task-matched persona section (plus `plan:policy` / `plan:status` in plan mode), and drops the runtime-context snapshots. After the first tool call (or first assistant reply when `promoteOnReply` is on) the full tool catalog, the standard prompt sections, and the runtime contexts come back. It ships as a normal DSH bundle: `cordis.patch.yml` inserts an `@deepseek-ai/dsh-agent-preset` declaration (`anchored-lite`, a byte-identical snapshot of the 0.3.0-rc.2 `standard` preset) plus a root-scope behavior row; the behavior only touches sessions whose `agentPresets` reports `anchored-lite`, so every other preset is unaffected. Zero runtime dependencies, MIT.

## License

MIT © 2026 twstt
