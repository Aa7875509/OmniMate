# AGENTS.md — Omni Mate

本文件为所有 AI 编码助手（Cursor / Codex / Claude Code / Antigravity 等）在 **Omni Mate** 独立仓库的统一指引入口。详细产品定义与工程约束见 [`.cursor/rules/all.md`](.cursor/rules/all.md)。

## 1. 产品定位

- **产品**：全本地优先的 3D 二次元 AI 养成女儿桌面陪伴软件（Windows 10/11 + macOS Apple Silicon），形象为软萌 Q 版小女孩（设计代号「小糯米 / Mochi」，领养时可改名）。
- **技术栈**：Electron 33 + Vue 3 + Vite 6 + Three.js（`@pixiv/three-vrm`）+ 本地语音/LLM（`sherpa-onnx`、`node-llama-cpp`、SQLite）。
- **独立仓库**：无云端后端依赖，严禁接入外部未授权 LLM/TTS 或重新引入登录页。唯一例外（D19）：主人在「大模型设置」里自填地址、Key 与模型名后启用的 LLM 接口，默认关闭。

## 2. 先文档后代码（五阶段硬约束）

除纯笔误、格式化或紧急修复外，所有功能按迭代归档在 `docs/iterations/<期号>/`，依次经历：
1. **迭代规划（Plan）**：`00-plan.md`
2. **产品需求文档（PRD）**：`01-prd.md`（并同步更新 `docs/product-and-tech-design.md`）
3. **开发实现（Dev）**：先过技术门禁，再严格按 PRD 编码与补单测
4. **测试验证（QA）**：`02-test-cases.md` + 回归验证
5. **版本发布（Release）**：`03-release.md` + Git Tag

## 3. 核心红线

- **进程隔离**：渲染进程保持 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，只经 `window.omni` 白名单 IPC 通信；重型推理必须在 `utilityProcess` 中运行，严禁阻塞主进程。
- **未成年形象内容安全**：禁止任何恋爱、暧昧、性暗示、自伤或辱骂内容；前置规则拦截 + 输出后过滤不可被养成值覆盖。
- **隐私与搬家安全**：记忆仅存本机，摄像头与屏幕感知默认关闭且画面仅在内存处理、不落盘不上传（屏幕感知另需黑名单、会议暂停与描述脱敏，见 `docs/screen-awareness-design.md`）；`.omnimate` 搬家包严禁直接打包本机 `safeStorage` 加密的 DB 文件，必须经 SQLite Backup API 导出快照后用用户口令重加密。
- **模型许可证红线**：只允许可商用开源模型与权重（须记录 SHA256 与许可证原文复核结果），禁用 ChatTTS / F5-TTS / Fish-Speech / XTTS-v2 / Qwen2.5-3B / Qwen2.5-VL-3B 等非商用或受限模型。
- **自定义大模型 API（D19）**：只外发对话文字，录音、摄像头与屏幕内容不得外发；内容安全前后双过滤始终在本机执行；Key 仅以 `safeStorage` 密文落盘，不得回传渲染进程、写日志或进搬家包；接口失败时明确提示，不静默切换。
- **密钥与运行数据**：`.env`、日志、`*.omnimate`、本地模型权重严禁入 Git。

## 4. 进度台账与勾选规则

- 唯一进度台账：[`docs/PROGRESS.md`](docs/PROGRESS.md)。
- 勾选符号（严格按实证状态维护）：
  - `[x]`：仅限已落地并验证通过的条目，须注明完成日期与实证文件；**严禁未落地先打钩**。
  - `[ ]`：未开始或进行中（部分完成也必须保持 `[ ]`，并在括号内注明「进行中：已完成 X，待补 Y」）。
  - `[-]`：已取消或顺延，须注明原因与目标期号。
- **强制更新时机**：
  1. 每次完成任一阶段文档（`00-plan.md` / `01-prd.md` / `gate-report.md` / `02-test-cases.md` / `03-release.md`）、门禁验证或功能开发并通过验证后，必须同步更新 `docs/PROGRESS.md`，对已完成条目打 `[x]`，并刷新顶部「最后核查日期」与尾部「进度核查日志」。
  2. 每次用户要求检查或盘点进度时，必须先核对真实文件、代码与测试结果，同步将已完成条目打 `[x]`（或修正状态），再汇报当前进度与下一步建议。

## 5. 变更后验证命令

```bash
npm test && npm run build
```
