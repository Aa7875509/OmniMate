# 11 · Omni Mate 二次元 AI 女儿产品与技术设计（v2 基线）

> 本文档为 `omni-mate/` 的长期权威产品与架构设计基线，覆盖完整四期演进路线。每期细化需求与验收标准见 `docs/v2/iterations/omni-mate-daughter-v2.x.y/`。
> 原先关于「UE5 + MetaHuman 写实直播数字人」「小暖」「OBS 弹幕」「`/v1/omni` 云端接口」的方案已彻底作废下线。

---

## 一、产品定位与核心原则

**Omni Mate** 是一款运行在用户本地电脑（Windows 10/11 + macOS Apple Silicon）的 **3D 二次元 AI 养成女儿桌面陪伴软件**。

1. **全本地优先**：语音识别（ASR）、语音合成（TTS）、对话大模型（LLM）、视觉理解（VLM）、长记忆检索全部在本机运行，可断网使用。对话记录与摄像头画面**不出本机**。
2. **仅限可商用开源组件**：所有引入的运行时、模型权重与代码库必须逐一复核许可证并记录在清单中，严禁任何 NC（非商用）/ Research 限制权重进入分发版本。
3. **无后端账号依赖**：MVP 与基线版本不调用 `vipthree-api` 或 `vipthree-console`；首次打开通过「领养起名」建立本地女儿档案。
4. **未成年陪伴形象安全底线**：角色定位为软萌阳光的小女孩（外观代号「小糯米」，详见 [01a-character-design.md](iterations/v2.13.0/01a-character-design.md)）。**禁止任何恋爱、暧昧、性暗示、暴力或自伤引导内容**；该底线写死在规则层，不可被后天养成值覆盖。
5. **养成可解释、记忆可搬走**：性格变更均保留触发事件与日记解释；记忆完全归用户所有，可查看、删除单条，并通过密码加密的 `.omnimate` 包跨设备迁移。

---

## 二、分层架构与进程隔离

| 进程层 | 职责 | 约束 |
| --- | --- | --- |
| **渲染进程（Vue 3）** | Three.js + `@pixiv/three-vrm` 渲染、点击穿透 Raycaster 检测、AudioWorklet 采集与 WebAudio 播放、悬浮气泡/领养向导/设置/日记界面 | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，只经 `window.omni` 白名单 IPC 通信 |
| **Electron 主进程** | 窗口/托盘/快捷键管理、动态点击穿透、内容安全双道防线、表演协议钳制、养成引擎计算、主动互动调度、SQLite 读写与备份、模型 SHA256 校验 | **严禁**直接执行重型推理，保持 UI 与托盘响应瞬时流畅 |
| **`utilityProcess`（AI 与语音守护子进程）** | `sherpa-onnx`（Silero VAD / ASR / TTS / KWS）、`node-llama-cpp`（LLM / VLM / Embedding）、流式分句管线 | 通过 `MessagePort` 与主进程通信；崩溃可自动退避重启，不损坏 SQLite |

---

## 三、技术选型与可商用模型矩阵

| 能力 | 选型 / 候选 | 许可证 | 阶段 | 备注 |
| --- | --- | --- | --- | --- |
| 桌面框架 | Electron 33 + Vue 3 + Vite 6 | MIT | v2.13.0 | 延续现有工程 |
| 3D / 二次元形象 | Three.js + `@pixiv/three-vrm`（VRM 1.0） | MIT | v2.13.0 | MToon 卡通渲染，SpringBone 物理 |
| 语音运行时 | `sherpa-onnx` | Apache-2.0 | v2.13.0 | VAD / ASR / TTS / KWS |
| VAD | Silero VAD | MIT | v2.13.0 | P0 严格半双工 |
| ASR | SenseVoice-Small / Paraformer / Whisper-small | FunASR 商用许可待复核 / MIT | v2.13.0 | 门禁 G2 选一 |
| TTS | **Kokoro-82M v1.1-zh** / **MeloTTS 中文**（高配档备选 `CosyVoice2-0.5B`） | Apache-2.0 / MIT | v2.13.0 | 门禁 G3 选一 |
| 对话 LLM | **Qwen3-1.7B / 4B（Q4 量化）** via `node-llama-cpp` | Apache-2.0 | v2.13.0 | 门禁 G4 验收 |
| 本地 Embedding | `bge-small-zh-v1.5` / `Qwen3-Embedding-0.6B` | MIT / Apache-2.0 | v2.14.0 | 门禁 G7 验收 |
| 轻量感知 | MediaPipe 人脸/姿态（1–2 FPS） | Apache-2.0 | v2.16.0 | 仅内存处理，不落盘 |
| 视觉 VLM | 优先验证 Qwen3-VL-4B 单模型；解耦备选 `Qwen2.5-VL-7B-Instruct` / `SmolVLM2` | Apache-2.0 | v2.16.0 | 门禁 G5 验收 |
| 本地数据库 | `better-sqlite3-multiple-ciphers` + `sqlite-vec` + FTS5 | MIT / Apache-2.0 | v2.13.0+ | ABI 冲突则兜底标准 `better-sqlite3` + 字段 AES-256-GCM |

**明确禁止清单（非商用 / 限制商用）**：ChatTTS、F5-TTS 官方权重、Fish-Speech / OpenAudio、XTTS-v2、Qwen2.5-3B、Qwen2.5-VL-3B、MiniCPM-V（未登记商用前）。

---

## 四、数据模型蓝图（面向四期演进）

存储路径：`<userData>/OmniMate/daughters/<daughterId>/`

- **`profile.json`**：档案元数据（`daughterId`、`name`、`ownerTitle`、`adoptedAt`、`appearanceId`、`stage`、`schemaVersion`）。
- **`memory.db`（SQLite WAL）**：
  - `v2.13.0（Schema v1）`：`schema_version`、`conversations`（对话流水）、`app_settings`（设置与校验缓存）。
  - `v2.14.0（Schema v2）`：新增 `episodes`（情景记忆摘要 + 重要度 + 衰减权重）、`facts`（关于主人与她自己的结构化事实 + 置信度 + 来源）、`vec_memories`（`sqlite-vec` 向量表）、`memories_fts`（FTS5 全文检索虚表）。
  - `v2.15.0（Schema v3）`：新增 `traits`（8 维度当前值 0–100）、`trait_events`（养成事件与证据日志）、`relationship`（亲密度 / 信任度）、`diaries`（成长日记）。
  - `v2.16.0（Schema v4）`：新增 `observations`（仅存文字观察，如「主人在喝咖啡」，受保留期与一键清空控制，**严禁存图像二进制**）。

**混合召回公式（v2.14.0）**：
`score = w_vec * cosine_sim + w_fts * bm25_norm + w_recency * exp(-λ * days) + w_imp * importance`
单次召回受固定 token 预算（默认 ≤ 600 tokens）限制，防止挤占微型 LLM 上下文。

---

## 五、`.omnimate` 记忆搬家包规范（v2.14.0）

**关键安全约束**：本机 `memory.db` 使用 `Electron safeStorage` 密钥加密（绑定操作系统钥匙串，跨机无法解密），因此导出流程**严禁**直接拷贝加密后的库文件：

1. **导出流程**：
   - 通过 SQLite Backup API 导出一致性脱密临时快照（自动运行 `PRAGMA integrity_check`）。
   - 收集 `profile.json`、`manifest.json`（含 `formatVersion`、`schemaVersion`、`daughterName`、`createdAt`、`totalDays`、`factCount`、各文件 SHA256）。
   - 打包为 zip（**不含**模型文件、本机密钥、日志与任何摄像头数据）。
   - 使用主人设置的搬家口令，经 **Argon2id（或 scrypt）派生密钥 + AES-256-GCM** 整包加密，输出 `<名字>-<日期>.omnimate`。
2. **导入流程**：
   - 验证魔数与格式 → 提示输入口令解密 → 逐文件校验 SHA256 → 校验/自动升级 `schemaVersion` → 展示预览卡片（名字、相处天数、记忆条数）→ 主人确认「替换当前女儿」（强制先将当前数据备份至 `backups/`）→ 原子切换并重新用新机 `safeStorage` 加密落盘。
3. MVP 不支持两份记忆合并。

---

## 六、后天养成性格引擎（v2.15.0）

- **8 项性格维度**（区间 `0–100`，初始值 `50 ± 5` 随机小偏移）：
  `活泼↔文静`、`勇敢↔胆小`、`好奇心`、`自信`、`独立↔黏人`、`温柔共情`、`礼貌`、`幽默`。
- **防突变钳制**：每轮/每会话结束 LLM 提出 `{ type, traitDeltas, evidence }`，主进程规则层强制钳制：
  - 单次事件单维度变动 `[-2, +2]`；
  - 同一维度单自然日累计变动 `[-5, +5]`；
  - 写入 `trait_events`，用于生成成长日记的因果解释。
- **心智与羁绊三阶段**（第一天就聪明懂事可流畅交流，避免初期发傻）：
  - `初遇期（Lv.1 萌芽，0–3 天）`
  - `熟络期（Lv.2 童趣成长，4–20 天）`
  - `默契期（Lv.3 贴心小棉袄，21 天+）`
- **生效渠道**：动态性格描述块注入系统提示词 + 轻微调整 TTS 语速/音高偏好 + 待机动作概率权重 + 主动搭话频率。
- **不可覆盖底线**：善良、礼貌尊重、不自伤、禁止恋爱/性暗示规则独立于养成数值之外，永远优先。

---

## 七、摄像头主动陪伴与隐私红线（v2.16.0）

- **默认关闭**，首次开启需弹窗明示并获系统相机权限。
- **常显状态与一键蒙眼**：开启摄像头时桌宠角标常显温柔小眼睛图标，提供一键「蒙眼」立即释放媒体流（`track.stop()`）。
- **两级感知**：常驻仅跑轻量 MediaPipe（1–2 FPS，检测是否在座/久坐/刚回来）→ 满足触发条件且通过冷却检查后，才截取**单帧**送 VLM 识别行为。
- **隐私铁律**：图像帧仅存在于内存，推理结束立即释放，**严禁落盘、严禁入库、严禁上传**；屏幕内容读取与人脸身份库明确不做。
- **主动开口节制**：默认冷却 ≥ 15 分钟、每小时最多 3 次、支持免打扰时段；检测到全屏会议/其他程序占用麦克风时自动保持安静。

---

## 八、四期迭代路线图

| 期号 | 主题 | 核心目标 |
| --- | --- | --- |
| `v2.13.0` | 女儿底座 | 门禁 G1–G4/G6、VRM 新形象、透明桌宠与穿透、本地语音闭环、领养起名、短期记忆与 SQLite v1 |
| `v2.14.0` | 长记忆与记忆搬家 | 门禁 G7、分层记忆 + 混合检索 + 夜间整理、记忆管理页、`.omnimate` 导出/导入、每日备份 |
| `v2.15.0` | 后天养成性格 | 8 维养成引擎、心智三阶段、成长日记与雷达图、性格联动语气与动作 |
| `v2.16.0` | 摄像头主动陪伴 | 门禁 G5、MediaPipe + VLM 两级感知、主动互动冷却与免打扰、隐私控制面板 |
| 收尾期 | 分发与稳定 | 模型自动下载器、Windows/macOS 签名安装包、4 小时压测验收 |
