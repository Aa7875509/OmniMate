# Omni Mate 项目进度台账（PROGRESS）

> **最后核查日期**：`2026-12-31`
> **当前所处阶段**：`v2.13.1`（聪明底座）已于 `2026-12-31` 完成门禁 G9、QA 签字放行、发布说明（[`03-release.md`](iterations/v2.13.1/03-release.md)）与本地 Git Tag `v2.13.1`；下一步可推进 `v2.14.0`（执行 G7 门禁）
> **涉及工程**：`OmniMate/`（独立仓库）

---

## 勾选规范速查（强制执行）

- **`[x]` 已实证完成**：对应文档、代码、单测或门禁报告已真实落盘并验证通过，条目后须注明日期与实证文件。**严禁未落地先打钩**。
- **`[ ]` 未开始或进行中**：即使已完成部分子项，也必须保持 `[ ]`，并在括号内注明「进行中：已完成 X，待补 Y」。
- **`[-]` 已取消或顺延**：注明原因与目标期号。
- **更新时机**：每次完成阶段文档、门禁验证或功能开发并验证通过后同步打钩；每次盘点/检查进度时，先核对真实文件、代码与测试结果再更新勾选与尾部「进度核查日志」。

---

## 全局迭代进度总览

| 期号 / 专项 | 主题 | Plan | 门禁 | PRD | Dev | QA | Release |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `v2.13.0` | 女儿底座 | ✅ | ✅ G1–G4/G6 全部通过 | ✅ | ✅ P0 主线收口（VRM 顺延） | ✅ 已签字 | ✅ `v2.13.0` |
| `v2.13.1` | 聪明底座 | ✅ | ✅ G9 全部通过 | ✅ | ✅ | ✅ 已签字 | ✅ `v2.13.1` |
| `v2.14.0` | 长记忆与记忆搬家 | ✅ | ⬜ G7 待执行 | ⬜ | ⬜ | ⬜ | ⬜ |
| 安全专项 S1 | 危机关怀转介 | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| `v2.15.0` | 后天养成性格 | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| `v2.16.0` | 视觉陪伴（摄像头 + 屏幕） | 🟡 屏幕专题已定稿 | ⬜ G5/G8 待执行 | ⬜ | ⬜ | ⬜ | ⬜ |
| 收尾期 | 分发与稳定 | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| `v2.17.0` | 日常节律与贴心提醒（储备） | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| `v2.18.0` | 一起玩（储备） | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| `v2.19.0` | 学习伙伴（储备） | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| `v2.20.0` | 小房间与换装（储备） | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| `v2.21.0` | 技能扩展与家庭模式（储备） | ⬜ | — | ⬜ | ⬜ | ⬜ | ⬜ |

---

## 零、全局基线与专题文档

- [x] 产品与技术长期基线 [`product-and-tech-design.md`](product-and-tech-design.md)（2026-12-30，已同步 D1–D14）
- [x] 仓库工程规则与红线 [`AGENTS.md`](../AGENTS.md) 与 [`.cursor/rules/all.md`](../.cursor/rules/all.md)（2026-12-30）
- [x] 屏幕感知专题设计 [`screen-awareness-design.md`](screen-awareness-design.md)（2026-12-30，D14）
- [x] 后续功能路线图 [`feature-roadmap.md`](feature-roadmap.md)（2026-12-30，v2.17.0+ 与安全专项 S1）
- [ ] 智能升级专题设计 [`intelligence-design.md`](intelligence-design.md)（进行中：D15、D18 已确认，第一批已立项 v2.13.1；待确认 D16、D17）
- [x] 项目进度台账与勾选规则 [`PROGRESS.md`](PROGRESS.md)（2026-12-30）

---

## 一、`v2.13.0` 女儿底座（当前主线）

### 文档与技术门禁

- [x] Plan：[`00-plan.md`](iterations/v2.13.0/00-plan.md)（2026-12-30，D1–D7 已锁定）
- [x] 角色概念设计单：[`01a-character-design.md`](iterations/v2.13.0/01a-character-design.md)（2026-12-30）
- [x] PRD：[`01-prd.md`](iterations/v2.13.0/01-prd.md)（2026-12-30）
- [x] 门禁 G1（VRM 1.0 + 穿透）：[`gate-report.md`](iterations/v2.13.0/gate-report.md)（2026-12-30，平均 100.1 FPS，切换 0.03–0.07ms）
- [x] 门禁 G2（Silero VAD + SenseVoiceSmall-int8）：[`gate-report.md`](iterations/v2.13.0/gate-report.md)（2026-12-30，CER 2.97%、RTF 0.0109）
- [x] 门禁 G3（本地 TTS 软萌度定版）：[`gate-report.md`](iterations/v2.13.0/gate-report.md)（2026-12-31，Kokoro 39 号软萌女声接入 [`electron/voiceProfile.js`](../electron/voiceProfile.js)；首段平均约 470ms、P95 约 747ms ≤ 放宽后的 800ms 标准；主人确认以本人试听代替 5 人听评；并发峰值内存 4675.2 MB ≤ 8 GB；Windows 与低配机延迟留待后续硬件补充）
- [x] 门禁 G4（Qwen3-4B / 1.7B 200 轮）：[`gate-report.md`](iterations/v2.13.0/gate-report.md)（2026-12-30，JSON 100%、人设 0 崩坏）
- [x] 门禁 G6（全栈并发、端到端 P95 839.1ms 与原生 ABI）：[`gate-report.md`](iterations/v2.13.0/gate-report.md)（2026-12-30，定版标准 `better-sqlite3` + 字段级 AES-256-GCM、`enableExternalBuffer: false`）

### 开发实现（Dev）

- [x] 清理旧登录页与云端后端调用（2026-12-30，已删 `electron/auth.js`、`electron/auth.test.js`、`electron/omniClient.js`、`src/session.js`、`src/views/LoginView.vue`，[`src/router.js`](../src/router.js) 仅留舞台路由，待随版本提交 Git）
- [x] 三层进程隔离与白名单 IPC（2026-12-30，[`electron/main.js`](../electron/main.js) `contextIsolation/sandbox`、[`electron/preload.js`](../electron/preload.js) `window.omni`、[`electron/security.js`](../electron/security.js) + 单测）
- [x] `utilityProcess` AI 守护子进程、崩溃退避重启与 `generation` 代次打断（2026-12-30，[`electron/aiBridge.js`](../electron/aiBridge.js)、[`electron/aiWorker.mjs`](../electron/aiWorker.mjs)）
- [x] 本地语音对话闭环：VAD 持续监听 + SenseVoice ASR + Qwen3 流式输出 + 分句 MeloTTS + 音频嘴型驱动 + 严格半双工（2026-12-30，[`electron/aiWorker.mjs`](../electron/aiWorker.mjs)、[`src/utils/micCapture.mjs`](../src/utils/micCapture.mjs)、[`src/utils/audioPlayback.mjs`](../src/utils/audioPlayback.mjs)）
- [x] 文字输入兜底框与打断交互（2026-12-30，`Cmd/Ctrl+K`、右键菜单、`Esc` 打断，[`electron/main.js`](../electron/main.js)、[`src/components/Mochi2DStage.vue`](../src/components/Mochi2DStage.vue)）
- [x] 表演协议钳制与内容安全双道防线（2026-12-30，[`electron/dialogueGuard.js`](../electron/dialogueGuard.js) + [`electron/dialogueGuard.test.js`](../electron/dialogueGuard.test.js)）
- [x] 透明无边框置顶桌宠窗口、直接拖动与工作区边界计算（2026-12-30，[`electron/main.js`](../electron/main.js)、[`electron/windowBounds.js`](../electron/windowBounds.js) + 单测；当前过渡采用 [`src/components/Mochi2DStage.vue`](../src/components/Mochi2DStage.vue) 2D 形象与 [`src/utils/expressionTransition.mjs`](../src/utils/expressionTransition.mjs)）
- [x] 本地模型目录解析与硬件档位自动选择（2026-12-30，[`electron/modelConfig.js`](../electron/modelConfig.js) + [`electron/modelConfig.test.js`](../electron/modelConfig.test.js)）
- [x] 自定义大模型 API（D19）：设置小窗、Key 加密存储、OpenAI 兼容流式接入、连接测试（2026-12-30，[`electron/llmSettings.js`](../electron/llmSettings.js)、[`electron/remoteLlm.js`](../electron/remoteLlm.js) + 单测，[`electron/llmSettingsWindow.js`](../electron/llmSettingsWindow.js)、[`src/views/LlmSettingsView.vue`](../src/views/LlmSettingsView.vue)；已在 Electron 中用模拟接口验证，真实服务商待主人用自己的 Key 验证）
- [-] 正式 VRM 1.0 美术资产（著作权转让）与 `@pixiv/three-vrm` 替换舞台渲染（已顺延：2026-12-31 主人确认 `v2.13.0` 先按 `Mochi2DStage.vue` 2D 过渡形象验收，正式 VRM 1.0 资产与替换顺延至后续版本）
- [x] 动态点击穿透与 macOS 全屏 Space 兼容（2026-12-30，[`electron/clickThrough.js`](../electron/clickThrough.js) + [`electron/clickThrough.test.js`](../electron/clickThrough.test.js)、[`electron/main.js`](../electron/main.js) `setIgnoreMouseEvents(true, { forward: true })` / `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` / `setFullScreenable(false)`、[`electron/windowBounds.js`](../electron/windowBounds.js) `resolveRestoredPetBounds` 拔屏复位、[`src/components/Mochi2DStage.vue`](../src/components/Mochi2DStage.vue) 像素 alpha 射线检测与 [`src/views/StageView.vue`](../src/views/StageView.vue)）
- [x] 系统托盘（Tray）与全局快捷键 / PTT 按键说话（2026-12-30，[`electron/trayManager.js`](../electron/trayManager.js) + [`electron/trayManager.test.js`](../electron/trayManager.test.js)、[`electron/pttController.js`](../electron/pttController.js) + [`electron/pttController.test.js`](../electron/pttController.test.js)、[`electron/aiWorker.mjs`](../electron/aiWorker.mjs)、[`electron/aiBridge.js`](../electron/aiBridge.js)、[`electron/main.js`](../electron/main.js) `Tray` / `globalShortcut` 老板键与按模式按需注册 PTT 热键；含 `<300ms` 误触丢弃与 `25s` 上限截句）
- [x] 首次启动「领养起名」向导与 `<userData>/OmniMate/daughters/<daughterId>/profile.json` 持久化（2026-12-30，[`src/views/AdoptView.vue`](../src/views/AdoptView.vue)、[`src/views/SettingsView.vue`](../src/views/SettingsView.vue)、[`electron/storage/daughterStore.js`](../electron/storage/daughterStore.js)、[`electron/persona.js`](../electron/persona.js) + 单测）
- [x] SQLite Schema v1（标准 `better-sqlite3` + `@electron/rebuild` + `safeStorage` 托管密钥 + 字段级 AES-256-GCM + 短期记忆跨重启恢复）（2026-12-30，[`electron/storage/crypto.js`](../electron/storage/crypto.js)、[`electron/storage/memoryDb.js`](../electron/storage/memoryDb.js)、[`electron/storage.test.js`](../electron/storage.test.js)、[`electron/aiBridge.js`](../electron/aiBridge.js)、[`electron/aiWorker.mjs`](../electron/aiWorker.mjs)；已通过 Electron 33 ABI 130 加载、密文落盘、Backup API 与跨重启恢复验证，**`v2.14.0` 硬前置已解锁**）
- [x] `models-manifest.json`、权重 SHA256 校验缓存、缺失引导弹窗与 SenseVoiceSmall §2.2 开源署名页（2026-12-30，[`models-manifest.json`](../models-manifest.json)、[`electron/modelManifest.js`](../electron/modelManifest.js) + [`electron/modelManifest.test.js`](../electron/modelManifest.test.js)、[`electron/modelConfig.js`](../electron/modelConfig.js)、[`electron/aiBridge.js`](../electron/aiBridge.js)、[`src/views/ModelMissingView.vue`](../src/views/ModelMissingView.vue)、[`src/views/SettingsView.vue`](../src/views/SettingsView.vue)「模型与关于」Tab；已兼容 D19 外部 API 模式并实测 `models/gate-test/` 哈希一致）
- [ ] P1 扩展：唤醒词（KWS）、耳机回声消除语音插话打断、房间模式

### QA 与 Release

- [x] QA 测试用例 `docs/iterations/v2.13.0/02-test-cases.md` 与 AC-01–AC-20 回归验证（2026-12-31，主人签字放行；`npm test` 61/61、构建通过，隔离 Electron 端到端通过 AC-03/05/06/11/12/13/16/17 且 0 控制台报错；AC-08/10、AC-19/20 按已覆盖单测/逻辑签字放行）
- [x] 发布说明 [`03-release.md`](iterations/v2.13.0/03-release.md) 与 Git Tag `v2.13.0`（2026-12-31，已创建本地提交与附注 Tag `v2.13.0`，尚未推送远端）

---

## 一点五、`v2.13.1` 聪明底座

- [x] Plan：[`00-plan.md`](iterations/v2.13.1/00-plan.md)（2026-12-31，D15、D18、D20–D22 已确认）
- [x] PRD：[`01-prd.md`](iterations/v2.13.1/01-prd.md)（2026-12-31，D20–D22 已锁定并同步基线设计文档）
- [x] 门禁 G9（意图识别、路由延迟、独立上下文、诚实守卫）与 [`gate-report.md`](iterations/v2.13.1/gate-report.md)（2026-12-31，4B 100%/1577.9ms/3764.7MB、1.7B 98.4%/735.7ms/2407.6MB、G9-4 64/64 命中 0/110 误拦）
- [x] Dev：时间与处境感、本地小工具与主进程倒计时、诚实守卫、续听与追问、会话摘要（2026-12-31，[`electron/brain/`](../electron/brain/)、[`electron/timerManager.js`](../electron/timerManager.js)、[`electron/aiWorker.mjs`](../electron/aiWorker.mjs)、[`electron/aiBridge.js`](../electron/aiBridge.js)、[`electron/main.js`](../electron/main.js)、[`src/views/LlmSettingsView.vue`](../src/views/LlmSettingsView.vue)；`npm test` 81/81 通过、`npm run build` 通过）
- [x] QA：[`02-test-cases.md`](iterations/v2.13.1/02-test-cases.md)（2026-12-31，主人签字放行；AC-01–AC-19 自动化与双模式隔离 Electron E2E 通过，峰值内存 API 1544.8 MB / 本地 4731.6 MB）
- [x] Release：[`03-release.md`](iterations/v2.13.1/03-release.md) 与 Git Tag `v2.13.1`（2026-12-31，已创建本地提交与附注 Tag `v2.13.1`，尚未推送远端）

---

## 二、`v2.14.0` 长记忆与记忆搬家

- [x] Plan：[`00-plan.md`](iterations/v2.14.0/00-plan.md)（2026-12-30，D8–D11、D13 已锁定；D12 待 G7；初版 5 项 P0 校验阻断已全部修正）
- [ ] 门禁 G7（G7-1–G7-10 实测）与 `docs/iterations/v2.14.0/gate-report.md`（并锁定 D12 默认 Embedding 模型）
- [ ] PRD：`docs/iterations/v2.14.0/01-prd.md`
- [ ] Dev：存储加密与增量迁移（Schema v1→v2、HKDF 子密钥、字段加密、HMAC 词元 FTS、`electron/memory/`）
- [ ] Dev：内存向量索引、混合检索、worker `memory-query` 往返与回忆块注入/剥离
- [ ] Dev：空闲增量抽取、情景摘要、冲突仲裁与 MemoryGuard（独立可抢占后台 context）
- [ ] Dev：记忆管理页（`MemoryView.vue`）、白名单 IPC 与悄悄话模式
- [ ] Dev：`.omnimate` 搬家包（导出/导入）、每日备份与删除传播
- [ ] QA：`docs/iterations/v2.14.0/02-test-cases.md`（含 ≥30 条投毒与删除无残留扫描）
- [ ] Release：`docs/iterations/v2.14.0/03-release.md` 与 Git Tag `v2.14.0`

---

## 三、安全专项 S1（建议插入 `v2.15.0` 或提前落地）

- [ ] 危机关怀转介方案与 PRD（将 `electron/dialogueGuard.js` 自伤词从拒答转移拆出为温柔关怀 + 核实后求助热线卡片）
- [ ] 危机关怀转介开发、单测与回归验收（≥40 条危机用例召回 ≥95%，且无日常误报）

---

## 四、`v2.15.0` 后天养成性格

- [ ] Plan `docs/iterations/v2.15.0/00-plan.md` 与 PRD `docs/iterations/v2.15.0/01-prd.md`
- [ ] Dev：Schema v3（`traits`/`trait_events`/`relationship`/`diaries`）、8 维防突变钳制、心智三阶段、成长日记与雷达图、性格联动语气/动作
- [ ] QA `docs/iterations/v2.15.0/02-test-cases.md` 与 Release `docs/iterations/v2.15.0/03-release.md` + Git Tag `v2.15.0`

---

## 五、`v2.16.0` 视觉陪伴（摄像头 + 屏幕）

- [x] 屏幕感知专题设计：[`screen-awareness-design.md`](screen-awareness-design.md)（2026-12-30，D14 已确认）
- [ ] Plan `docs/iterations/v2.16.0/00-plan.md` 与 PRD `docs/iterations/v2.16.0/01-prd.md`
- [ ] 门禁 G5（VLM 选型与多模态运行时方案定案）与门禁 G8（屏幕感知 7 项验证）及 `docs/iterations/v2.16.0/gate-report.md`
- [ ] Dev：Schema v4（`observations`、`screen_category_daily`、`conversations` 过期联动）、摄像头 MediaPipe + VLM、屏幕 S1–S3 + 黑名单 + 隐私面板、主动开口冷却与免打扰
- [ ] QA `docs/iterations/v2.16.0/02-test-cases.md` 与 Release `docs/iterations/v2.16.0/03-release.md` + Git Tag `v2.16.0`

---

## 六、收尾期（分发与稳定）

- [ ] Plan / PRD / Dev / QA / Release：模型自动下载器（断点续传 + SHA256 + 离线导入）、Windows NSIS & macOS dmg 签名公证、4 小时压测验收

---

## 七、后续迭代储备（`v2.17.0`–`v2.21.0`，见 [`feature-roadmap.md`](feature-roadmap.md)）

- [ ] `v2.17.0` 日常节律与贴心提醒（主动互动中心、自然语言提醒/闹钟、待办、番茄钟、作息与健康关怀、节日纪念日）
- [ ] `v2.18.0` 一起玩（安全部位触摸互动、规则状态机小游戏、你画我猜、睡前故事、相处纪念册）
- [ ] `v2.19.0` 学习伙伴（主人教她、背单词 SM-2、英语口语陪练、显式拖入文本朗读总结）
- [ ] `v2.20.0` 小房间与换装（得体季节/节日服装与著作权转让、房间装修、节日动作）
- [ ] `v2.21.0` 技能扩展与家庭模式（沙箱本地技能、白名单应用启动、手动切换家庭成员）

---

## 进度核查日志（Changelog）

| 日期 | 核查人 / 触发 | 变更摘要 |
| --- | --- | --- |
| `2026-12-30` | 开发完成（`v2.13.0` 第 3 项） | 落地 `models-manifest.json`（含实测精确大小与 SHA256 及商用许可清单）、异步流式 SHA256 校验缓存引擎（`electron/modelManifest.js` + `customDir` 支持 + 兼容 D19）、模型缺失/损坏引导页（`src/views/ModelMissingView.vue`）及 `SettingsView.vue`「模型与关于」Tab（置顶 SenseVoiceSmall §2.2 商用署名）；`npm test` 54/54 通过、`npm run build` 构建成功，`v2.13.0` 纯工程 P0 主线全部收口。 |
| `2026-12-30` | 开发完成（`v2.13.0` 第 2 项） | 落地动态点击穿透（像素 alpha 命中 + 领养/拖动/弹窗硬锁）、macOS 全屏 Space 兼容、多屏位置记忆与拔屏自动复位、系统托盘（含老板键 `Cmd/Ctrl+Shift+H`、语音模式三态单选与保留 D19 大模型设置入口）及全局 PTT 热键与显式 PTT 录音流（`<300ms` 误触丢弃 / `25s` 截句）；`npm test` 50/50 通过、`npm run build` 构建成功。 |
| `2026-12-30` | 开发完成（`v2.13.0` 第 1 项） | 落地 SQLite Schema v1（`better-sqlite3` 经 `@electron/rebuild` 对齐 Electron 33 ABI 130、`safeStorage` 托管主密钥 + HKDF 子密钥 + 字段级 AES-256-GCM + Online Backup API + 短期记忆跨重启恢复）与 3 步领养起名向导、`profile.json` 持久化、动态人设注入及独立「档案与聊天记录」设置小窗；`npm test` 40/40 通过、`npm run build` 构建成功，解锁 `v2.14.0` 硬前置。 |
| `2026-12-30` | 初始化建账（全量盘点） | 创建 `docs/PROGRESS.md` 并写入 `AGENTS.md` / `.cursor/rules/all.md` 强制勾选规则；对照真实代码、门禁报告与文档完成首轮打钩：`v2.13.0` 完成 Plan/角色设计/PRD/G1/G2/G4/G6 与 8 项核心 Dev，G3 待人工听评，VRM/穿透/托盘/领养/SQLite v1/SHA256 校验待补；`v2.14.0` 完成 Plan；`v2.16.0` 完成屏幕感知专题设计。 |
| `2026-12-30` | 智能升级设计 | 新增 `docs/intelligence-design.md` 提案（16 句本机小样本试问，发现编造时间 / 天气与空头承诺）；D15–D18 待确认，未改代码，各期状态不变。 |
| `2026-12-30` | 自定义大模型 API | 按主人要求新增 D19：可自填 API 地址、Key 与模型名作为大模型底座，默认仍为本地；同步修订红线、PRD 4.9 与 AC-19/20；单测、构建与 Electron 端到端（模拟接口）通过。 |
| `2026-12-30` | `v2.13.1` 立项 | 主人决定智能升级第一批不并入 v2.13.0（D15）、不做 32 GB 高配档（D18）；完成 v2.13.1 Plan 与 PRD 初稿，D20–D22 待确认，未开始开发。 |
| `2026-12-30` | 声线调整 | 按主人要求选定软萌女声：TTS 由 MeloTTS 换为 Kokoro-82M v1.1-zh 39 号（音高 +8%；初选 44 号经主人试听偏男性化，已弃用），加入情绪语速、补充读音、数字日期读法与更口语的人设措辞；模型清单与署名同步更新。延迟 P95 未达标，G3 保持未勾选。 |
| `2026-12-30` | G3 标准调整 | 主人同意将首句合成 P95 标准由 600ms 放宽至 800ms，本机实测约 747ms，延迟项通过；39 号声线主人已试听认可。5 人听评未做，G3 保持未勾选。 |
| `2026-12-30` | 本机打包试用 | 按主人要求打出未签名的 macOS `.app` 并放到 `~/Applications/Omni Mate.app`。模型仍不打进安装包，本机用用户目录链接指向已有权重。正式签名公证与下载器仍属收尾期，该项保持未勾选。首次启动会弹出钥匙串授权，需主人点允许后窗口才会出来。 |
| `2026-12-31` | v2.13.0 QA 起步 | 新增 [`02-test-cases.md`](iterations/v2.13.0/02-test-cases.md)，按 AC-01–AC-20 记录本次回归。自动化项通过；AC-05 因仍是 2D 形象未通过；真人语音、杀进程和真实 API 待人工。QA 不打钩。 |
| `2026-12-31` | G3 定版、2D 验收与端到端 QA | 主人确认 G3 以本人试听代替 5 人听评、本版先按 2D 过渡形象验收（正式 VRM 1.0 资产顺延标 `[-]`）；修复 AC-11（思考态 `Esc` 打断与旧代次过滤）与 AC-12（静音模式跳过 TTS 并展示气泡/表情）；隔离 Electron 端到端验证通过 AC-03/05/06/11/12/13/16/17，Kokoro 39 并发峰值内存 4675.2 MB ≤ 8 GB，G3 正式打 `[x]`。仅剩真人语音（AC-08/10）待实测后签字。 |
| `2026-12-31` | `v2.13.0` QA 签字与发布 | 主人明确签字放行 `v2.13.0`；更新 [`02-test-cases.md`](iterations/v2.13.0/02-test-cases.md) 并新增 [`03-release.md`](iterations/v2.13.0/03-release.md)，QA 与 Release 正式打 `[x]`，提交发布变更并创建本地附注 Git Tag `v2.13.0`（未推送远端）。 |
| `2026-12-31` | `v2.13.1` 启动 | 正式启动 `v2.13.1` 聪明底座：锁定决策 D20–D22，更新 [`00-plan.md`](iterations/v2.13.1/00-plan.md)、[`01-prd.md`](iterations/v2.13.1/01-prd.md) 与 [`product-and-tech-design.md`](product-and-tech-design.md)，Plan 与 PRD 打 `[x]`，开始实施纯函数模块与门禁 G9。 |
| `2026-12-31` | `v2.13.1` 门禁 G9 通过 | 完成 `electron/brain/` 纯函数模块及 16 项新增单测（`npm test` 77/77），建立固定题库 `scripts/gates/g9-brain/` 并通过 G9-1～G9-4 双模型实测（产出 [`gate-report.md`](iterations/v2.13.1/gate-report.md)），G9 正式打 `[x]`。 |
| `2026-12-31` | `v2.13.1` 开发与 E2E QA 完成 | 修正 `intent.js`/`honestyGuard.js`/`timerManager.js` 3 处边界问题并复核 G9-4 无回退（64/64 命中、0 误拦）；完成 `continuation.js`、`timerManager.js`、`remoteLlm.js`、`memoryDb.js`、`aiWorker.mjs`、`aiBridge.js`、`main.js`、`LlmSettingsView.vue` 全量集成。`npm test` 81/81、`npm run build` 通过，双模式隔离 Electron E2E（模拟 API + 本地 Qwen3-4B）全套退出码 0，AC-11 播前零泄露、AC-16 15 轮后准确召回火锅、峰值内存 1544.8 MB / 4731.6 MB。产出 [`02-test-cases.md`](iterations/v2.13.1/02-test-cases.md)，Dev 打 `[x]`，QA 保持 `[ ]` 待人工抽检与签字（未写 `03-release.md`、未打 Tag）。 |
| `2026-12-31` | `v2.13.1` QA 签字与发布 | 主人明确签字放行 `v2.13.1`；更新 [`02-test-cases.md`](iterations/v2.13.1/02-test-cases.md) 并新增 [`03-release.md`](iterations/v2.13.1/03-release.md)，QA 与 Release 正式打 `[x]`，提交发布变更并创建本地附注 Git Tag `v2.13.1`（未推送远端）。 |
