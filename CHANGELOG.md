# Changelog

## 1.1.0 — 2026-12-14

适配 DeepSeek Harness **0.3.0-rc.2**（1214 版本）。

- 重新生成 `cordis.patch.yml`：预设快照跟随 0.3.0-rc.2 的 `standard.patch.yml`，包含新增的 `planning` / `compaction` / `delegation` 组行（`cordis:group` + `isolate`），`tool-office` 改为 `tool-document`，并带上 `tool-cordis`。当前共 24 个顶层标准行。
- 计划模式段在 0.3 拆成 `plan:policy` 与 `plan:status`；插件的段名匹配本来就覆盖两者，行为不变（首轮保留计划策略与状态，并把 `exit_plan_mode` 加入核心集）。
- 新增 `scripts/check-api.mjs`：断言插件依赖的 DSH 契约仍然存在（`agentPresets` 服务与 `presetForSession`、`AssembleContext.agent/modelSelection`、`agent/inbox/inserted`、`tools/pre-execute`、`PreToolDecision` 的 deny 结构、`system-prompt/assemble`、`getSectionOrder`、`suppressRuntimeContext`、`plan:policy`、`exit_plan_mode`），升级后先跑它再判断是"只刷新快照"还是"改代码"。
- README 增加「升级 DSH 之后」的适配步骤与版本对应表。

## 1.0.0 — 2026-12-09

首个版本，面向 DeepSeek Harness **0.2.2-rc.5**：首轮只暴露 shell + `read`（修复类加 `edit`、构建类加 `write`）、单段任务匹配人格、清空运行时上下文；首个工具调用或回复后恢复完整工具目录与标准提示段。以 `cordis.patch.yml` 同时插入预设声明与根级行为行，不使用参考插件的 `~/.dsh/.agent-presets/` 目录（DSH 不读取）。
