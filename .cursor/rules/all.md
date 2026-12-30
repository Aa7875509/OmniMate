# omni-mate 开发规则与产品基线（v2）

本文件取代旧版直播数字人（UE5 / MetaHuman / OBS / `/v1/omni`）PRD，作为 `omni-mate/` 的唯一工程与产品约束入口。
完整设计文档见：
- 长期基线：[`docs/product-and-tech-design.md`](../../docs/product-and-tech-design.md)
- 当前迭代规划：[`docs/iterations/v2.13.0/00-plan.md`](../../docs/iterations/v2.13.0/00-plan.md)
- 角色设计单：[`docs/iterations/v2.13.0/01a-character-design.md`](../../docs/iterations/v2.13.0/01a-character-design.md)
- 当前 PRD：[`docs/iterations/v2.13.0/01-prd.md`](../../docs/iterations/v2.13.0/01-prd.md)
- 项目进度台账：[`docs/PROGRESS.md`](../../docs/PROGRESS.md)

## 1. 产品定位与独立仓库约束

- **定位**：全本地优先的 3D 二次元 AI 养成女儿桌面端（Windows + macOS Apple Silicon），形象为软萌 Q 版小女孩（设计代号「小糯米 / Mochi」，领养可改名）。
- **无后端依赖**：独立仓库运行，严禁请求外部云端 LLM/TTS 接口或旧版后台（`/v1/omni`），唯一例外是主人自填并启用的大模型 API（D19，默认关闭，约束见 `AGENTS.md` 第 3 节）；严禁重新引入账号登录页。
- **已作废旧方向**：禁止恢复 UE5、MetaHuman、OBS 推流、弹幕礼物队列、以及旧人设中任何成人化/性感描述。

## 2. 进程架构与安全红线

- **三层严格隔离**：
  1. 渲染进程（`src/`）：Vue 3 + Three.js + `@pixiv/three-vrm`，必须保持 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`。只能通过 `window.omni` 白名单 IPC 交互，禁止暴露 Node API 或文件系统透传。
  2. 主进程（`electron/`）：窗口/托盘/快捷键、点击穿透（`setIgnoreMouseEvents(true, { forward: true })`）、内容安全规则层、表演协议钳制、SQLite 读写、模型 SHA256 校验。**禁止在主进程直接跑重型推理。**
  3. 守护子进程（`utilityProcess`）：承载 `sherpa-onnx`（VAD/ASR/TTS/KWS）与 `node-llama-cpp`（LLM/VLM/Embedding），通过 `MessagePort` 与主进程通信，支持崩溃退避重启。
- **未成年形象内容安全红线（不可覆盖）**：
  - 严格禁止任何恋爱、暧昧、性暗示、自伤或辱骂内容；
  - 必须保留前置规则拦截与输出后过滤，命中即替换固定温柔拒答句（`emotion: 'relaxed', motion: 'none'`），养成数值无权覆盖。
- **隐私红线**：
  - 对话记录与记忆仅存 `<userData>/OmniMate/daughters/<daughterId>/`；
  - 摄像头（v2.16.0）默认关闭、画面仅存内存不落盘不上传；禁止人脸身份库；
  - 屏幕感知（v2.16.0，D14）默认关闭、需主人显式开启：截图仅存内存不落盘不入库不上传不写日志，黑名单应用（密码/金融/私人通讯）与会议共享期间不截取，只保留脱敏后的一句话描述且短期自动过期；她据此说的话与备份副本须同步过期，且不进长期事实与搬家包；禁止读取窗口标题、网址、剪贴板、键盘输入与屏幕录像（详见 `docs/screen-awareness-design.md`）；
  - `.omnimate` 搬家包严禁直接打包受本机 `safeStorage` 加密的 DB 文件，必须经 SQLite Backup API 导出快照再用用户口令（Argon2id/scrypt + AES-256-GCM）重加密。
- **日志规范**：禁止把密钥、完整敏感对话原文、摄像头帧、屏幕截图及其描述、窗口标题写入日志。

## 3. 模型许可证与资产红线

- **仅允许可商用开源模型**：候选包括 `Qwen3-1.7B/4B`（Apache-2.0）、`Kokoro-82M v1.1-zh`（Apache-2.0）、`MeloTTS 中文`（MIT）、`Whisper-small`（MIT）、`sherpa-onnx` / `MediaPipe`（Apache-2.0）、`@pixiv/three-vrm`（MIT）等；所有权重须经 SHA256 校验与许可证原文复核后入清单。
- **禁用清单（非商用 / 限制商用）**：ChatTTS、F5-TTS 官方权重、Fish-Speech / OpenAudio、XTTS-v2、Qwen2.5-3B、Qwen2.5-VL-3B、MiniCPM-V（未登记商用前）。
- **美术资产**：VRM 1.0 格式，AI 概念图仅作内部评审参考；正式商用发布资产须取得画师/建模师书面著作权转让协议。

## 4. 音频与性能基线

- **音频防回声**：P0 为严格半双工（`Speaking` 期间暂停 VAD 触发 + 尾音缓冲）并开启采集侧 AEC/NS/AGC；P1 语音插话打断仅限耳机或回声消除验证通过后启用。
- **渲染与延迟**：推荐档 1080p ≥ 60 FPS（推理时 ≥ 30 FPS），低配档 ≥ 30 FPS；开口延迟 P95 ≤ 2.0s（推荐档）。
- **打断与代次**：每次打断递增 `generation`，丢弃一切旧代次 LLM/TTS 响应。

## 5. 进度台账与勾选规范

- 唯一进度台账：[`docs/PROGRESS.md`](../../docs/PROGRESS.md)。
- 勾选符号（严格按实证状态维护）：
  - `[x]`：仅限已落地并验证通过的条目，须注明完成日期与实证文件；**严禁未落地先打钩**。
  - `[ ]`：未开始或进行中（部分完成也必须保持 `[ ]`，并在括号内注明「进行中：已完成 X，待补 Y」）。
  - `[-]`：已取消或顺延，须注明原因与目标期号。
- **强制更新时机**：
  1. 每次完成任一阶段文档（`00-plan.md` / `01-prd.md` / `gate-report.md` / `02-test-cases.md` / `03-release.md`）、门禁验证或功能开发并通过验证后，必须同步更新 `docs/PROGRESS.md`，对已完成条目打 `[x]`，并刷新顶部「最后核查日期」与尾部「进度核查日志」。
  2. 每次用户要求检查或盘点进度时，必须先核对真实文件、代码与测试结果，同步将已完成条目打 `[x]`（或修正状态），再汇报当前进度与下一步建议。

## 6. 变更后验证命令

```bash
npm test && npm run build
```
