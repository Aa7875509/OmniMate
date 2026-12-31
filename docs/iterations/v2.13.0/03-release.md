# omni-mate-daughter-v2.13.0 · 发布说明（Release）

| 项目 | 内容 |
| --- | --- |
| **期号 / 版本** | `omni-mate-daughter-v2.13.0`（女儿底座） |
| **Git Tag** | `v2.13.0` |
| **发布日期** | `2026-12-31` |
| **涉及工程** | `OmniMate/`（独立仓库） |
| **关联文档** | [`00-plan.md`](00-plan.md) · [`01a-character-design.md`](01a-character-design.md) · [`01-prd.md`](01-prd.md) · [`gate-report.md`](gate-report.md) · [`02-test-cases.md`](02-test-cases.md) |

---

## 一、核心交付内容（P0 主线全量落地）

1. **独立全本地优先架构**：彻底清理旧账号登录页及云端后端调用（已移除 `auth.js`、`omniClient.js`、`session.js`、`LoginView.vue`），回归无云端后端依赖的本地桌面陪伴软件。
2. **三层进程隔离与未成年人内容安全**：
   - 渲染进程保持 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`，仅通过 `window.omni` 白名单 IPC 通信。
   - 重型推理与语音管线隔离在 Electron `utilityProcess`（[`electron/aiWorker.mjs`](../../../electron/aiWorker.mjs)），支持崩溃退避重启与 `generation` 代次打断。
   - 表演协议严格钳制（[`electron/dialogueGuard.js`](../../../electron/dialogueGuard.js)），未成年人内容安全前后双道防线不可被提示词或养成值覆盖。
3. **本地语音对话闭环**：
   - 集成 `Silero VAD` + `SenseVoiceSmall-int8` ASR + `Qwen3-4B / 1.7B` 流式对话 + `Kokoro-82M v1.1-zh`（39 号软萌女声、情绪语速微调、补充读音与数字日期读法）+ 实时音频口型驱动 + 严格半双工防回声。
   - 支持按住说话（PTT，`<300ms` 误触丢弃、`25s` 上限截句）、持续监听（VAD）与仅文字/静音模式（`Cmd/Ctrl+K` 输入，`Esc` 思考态/说话态双态打断并过滤旧代次）。
4. **桌宠窗口与交互体验**：
   - 2D 过渡舞台（[`src/components/Mochi2DStage.vue`](../../../src/components/Mochi2DStage.vue)）：呼吸、眨眼、视线跟随、像素 alpha 动态点击穿透、直接拖动、拔屏自动复位。
   - 支持 macOS 全屏 Space 兼容、系统托盘（语音模式切换、重置位置、退出）与老板键（`Cmd/Ctrl+Shift+H`）。
5. **首次领养与加密存储（解锁 `v2.14.0` 硬前置）**：
   - 3 步「领养起名」向导与 `<userData>/OmniMate/daughters/<daughterId>/profile.json` 持久化、独立「档案与聊天记录」设置小窗。
   - SQLite Schema v1：标准 `better-sqlite3`（经 `@electron/rebuild` 对齐 Electron 33 ABI 130）+ `safeStorage` 托管主密钥 + HKDF 子密钥 + 字段级 AES-256-GCM 加密 + Online Backup API + 最近 10 轮短期记忆跨重启恢复。
6. **模型治理与商用合规**：
   - 落地 [`models-manifest.json`](../../../models-manifest.json)、异步流式 SHA256 校验缓存引擎（[`electron/modelManifest.js`](../../../electron/modelManifest.js)）、模型缺失/损坏引导页（`ModelMissingView.vue`）及 `SettingsView.vue`「模型与关于」Tab（置顶 SenseVoiceSmall §2.2 商用署名）。
   - 全部入选运行时与模型均已核实原文许可证，100% 开源可商用，禁用非商用/受限权重。
7. **自定义大模型 API（D19，默认关闭）**：
   - 独立「大模型设置」小窗，支持主人自填 OpenAI 兼容地址、Key 与模型名并测试连接。
   - 仅外发对话文字（录音不外发），Key 以 `safeStorage` 密文落盘且不回传渲染进程、不写日志、不进搬家包，失败明确提示不静默切换。
8. **本机试用打包配置**：
   - 新增 `npm run pack` 与 `build/icon.icns`，支持打包 macOS arm64 未签名 `.app`（模型外置不入安装包）。

---

## 二、门禁与 QA 验收结论

- **技术门禁（G1–G4、G6 全部通过）**：
  - G1 渲染与穿透：平均 100.1 FPS，穿透切换 0.03–0.07ms。
  - G2 听觉（Silero VAD + SenseVoiceSmall-int8）：CER 2.97%、CPU RTF 0.0109。
  - G3 语音合成（Kokoro-82M v1.1-zh 39 号女声）：首段平均约 470ms、P95 约 747ms（符合主人同意放宽后的 800ms 标准），主人试听定版（代替 5 人听评）。
  - G4 本地大脑（Qwen3-4B / 1.7B）：200 轮 JSON 合法率 100%、人设 0 崩坏。
  - G6 并发与 ABI：Kokoro 39 + Qwen3-4B + SenseVoiceSmall-int8 + Silero VAD + Electron 全应用峰值内存 **4675.2 MB（≈ 4.57 GB）≤ 8 GB**；定版标准 `better-sqlite3` + 字段级 AES-256-GCM、`enableExternalBuffer: false`。
- **QA 回归与缺陷修复（已签字）**：
  - 修复 AC-11（`Esc` 思考态打断与旧代次过滤）与 AC-12（静音模式透传 `silent` 跳过 TTS 并展示文字气泡与表情）。
  - `npm test` **61/61** 通过，`npm run build` 构建成功。
  - 隔离环境 Electron 端到端通过 AC-03 / 05 / 06 / 11 / 12 / 13 / 16 / 17，控制台 0 报错、退出无残留进程。
  - `2026-12-31` 主人明确签字放行 `v2.13.0` 发布（AC-08/10、AC-19/20 已覆盖单测/逻辑，按本版签字放行，详见 [`02-test-cases.md`](02-test-cases.md)）。

---

## 三、已知限制与顺延项

- **正式 VRM 1.0 原创美术资产**：本版经主人确认先按 2D 过渡形象（`Mochi2DStage.vue`）验收，正式 VRM 1.0 资产与 `@pixiv/three-vrm` 舞台替换顺延至后续版本。
- **P1 扩展**：唤醒词（KWS）、耳机回声消除语音插话打断、房间模式顺延。
- **分发与跨平台补测**：Windows / 低配机实机性能复测、正式签名公证安装包与模型自动下载器归入收尾期。
- **本地模型外置**：模型权重约 3GB 不入 Git，新环境需另行放置模型目录并通过引导页 SHA256 校验。
- **旧本机试用包提醒**：`~/Applications/Omni Mate.app` 为 AC-11/12 修复前打包产物，如需试用最新修复可执行 `npm run pack` 重打。

---

## 四、部署与回滚说明

- **后端/后台影响**：`vipthree-api` 与 `vipthree-console` 均不改，全部逻辑在本机运行。
- **数据路径**：`<userData>/OmniMate/`（含档案与 AES-256-GCM 加密的 `memory.db`）。
- **回滚方式**：代码回退至前序提交 `6ff6cea` 即可；本机 `memory.db`（Schema v1）与 `profile.json` 保持兼容，不受代码回退影响。
