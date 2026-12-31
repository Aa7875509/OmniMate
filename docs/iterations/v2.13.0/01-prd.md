# omni-mate-daughter-v2.13.0 · 产品需求文档（PRD）

| 项目 | 内容 |
| --- | --- |
| **期号 / 版本** | `omni-mate-daughter-v2.13.0`（`v2.13.0`，四期转型第一期：女儿底座） |
| **创建日期** | 2026-12-30 |
| **目标工程** | `OmniMate/`（独立仓库） |
| **关联规划** | [`00-plan.md`](00-plan.md)（D1–D7 决策已全部按推荐方案锁定） |
| **形象设计** | [`01a-character-design.md`](01a-character-design.md)（设计代号「小糯米 / Mochi」） |
| **长期基线** | [`product-and-tech-design.md`](../../product-and-tech-design.md) |
| **当前阶段** | 2. 需求文档（PRD），**待审阅确认后进入门禁验证（G1–G4、G6）与开发** |

---

## 一、后端与运营后台影响判断（必填）

- **`vipthree-api`：不改**
  - **理由**：D1（全本地对话大脑）与 D3（MVP 去掉账号登录）已锁定，语音识别、语音合成、大模型推理、短期与长期记忆全部在用户本机执行，不依赖云端 API，不新增或修改任何接口、鉴权、表字段或错误码。
- **`vipthree-console`：不改**
  - **理由**：旧版直播数字人「运营后台人设 / 预演 / 日志页」彻底下线（且后端与后台目前均未实现），女儿性格由用户本机后天养成，对话与记忆不出本机，不新增后台页面、接口或数据视图。

---

## 二、背景、目标与已锁定边界

### 2.1 背景与目标

`omni-mate` 原代码只是一个带登录页和 Three.js 几何体占位人偶的 Electron 底座，原规划指向写实 3D 直播数字人（UE5 + MetaHuman + 云端 API + OBS 弹幕），与新目标完全不同。

本期（`v2.13.0`）目标是交付**可运行的二次元 AI 女儿最小完整底座**：
1. 去掉登录页与后端依赖，首次打开即进入**「领养与起名」**；
2. 用 `@pixiv/three-vrm` 载入原创软萌二次元 VRM 形象（透明置顶桌宠窗口 + 点击穿透）；
3. 打通**全本地、可商用开源模型**的语音对话闭环（听 → 想 → 说 → 口型表情联动）；
4. 落地**安全底线规则层**与**本地 SQLite v1 存储**（短期记忆最近 10 轮 + 为下期长记忆预留 Schema）。

### 2.2 本期范围边界

- **In Scope（P0）**：领养向导、VRM 桌宠窗口与动态点击穿透、系统托盘与快捷键、本地语音对话闭环（PTT + VAD 半双工）、文字输入兜底框、表演协议校验与钳制、内容安全双道防线、短期记忆与 SQLite v1、本地模型管理（开发版目录加载 + SHA256 校验）、清理旧登录/后端代码。
- **In Scope（P1）**：叫名字唤醒词（sherpa-onnx KWS）、耳机/AEC 场景下的语音插话打断、房间模式全窗口。
- **Out of Scope**：长期向量记忆检索与 `.omnimate` 搬家包（`v2.14.0`）、后天性格养成引擎与成长日记（`v2.15.0`）、摄像头主动感知（`v2.16.0`）、模型在线自动下载器与正式安装包签名公证（收尾期）、多女儿、换装与外观长大、内置云端模型（主人自填 API 见 4.9）。

---

## 三、全局架构与关键流程

### 3.1 进程隔离架构（审核修订落定）

重型推理（`sherpa-onnx`、`node-llama-cpp`）**严禁运行在 Electron 主进程**，统一隔离进独立 `utilityProcess`，避免阻塞窗口事件循环、拖慢鼠标穿透判定或崩溃连带损坏 SQLite：

```mermaid
flowchart LR
  subgraph Renderer["渲染进程 (Vue 3, sandbox=true)"]
    Pet["PetStageView (Three.js + VRM)"]
    Bubble["对话气泡 / 快捷文字框 / 领养向导"]
    AudioIO["AudioWorklet 麦克风采集 & WebAudio 播放"]
  end

  subgraph Main["Electron 主进程 (轻量编排与安全边界)"]
    IPC["contextBridge 白名单 IPC"]
    WinMgr["窗口 / 托盘 / 全局快捷键 / 点击穿透"]
    Guard["内容安全规则层 + 表演协议钳制"]
    DB["SQLite v1 (better-sqlite3 + safeStorage)"]
    ModelMgr["模型清单校验 (SHA256 / 硬件档位)"]
  end

  subgraph Worker["utilityProcess (AI & 语音守护子进程)"]
    VAD["Silero VAD"]
    ASR["sherpa-onnx ASR"]
    LLM["node-llama-cpp (Qwen3-1.7B/4B)"]
    TTS["sherpa-onnx TTS (Kokoro / MeloTTS)"]
  end

  Pet & Bubble & AudioIO <-->|IPC 白名单| IPC
  IPC --> WinMgr & Guard & DB & ModelMgr
  Guard <-->|MessagePort| Worker
  AudioIO <-->|PCM Frame / WAV 内存或会话临时文件| IPC
```

**崩溃自愈约束**：
- `utilityProcess` 意外退出时，主进程立即置位 `aiStatus = 'restarting'`，释放说话锁、将女儿切回 `Idle`、气泡显示人话提示「我走神了一下，正在缓过来～」，并在 1 秒后按退避策略重启（最多连续 3 次，超过则停在错误态引导用户检查模型/内存）。
- 渲染进程永远无 Node 权限、无文件系统直接访问、无 `fetch` 外部网络需求。

### 3.2 应用生命周期与对话状态机

```mermaid
stateDiagram-v2
  [*] --> CheckingEnv: 应用启动
  CheckingEnv --> ModelMissing: 必要模型缺失或校验失败
  ModelMissing --> CheckingEnv: 用户选择目录 / 重新校验
  CheckingEnv --> Unadopted: 模型就绪且无 daughter 记录
  Unadopted --> Adopting: 进入领养向导
  Adopting --> Idle: 起名完成并播报首句见面语
  CheckingEnv --> Idle: 模型就绪且已有 daughter 记录

  Idle --> Listening: PTT 按下 / VAD 检测到语音 / 打开文字框
  Listening --> Thinking: 语音截句完成 (ASR 出文本) / 提交文字
  Thinking --> Speaking: 首句 TTS 就绪开始播放
  Speaking --> Recovery: 所有分句播放完毕
  Recovery --> Idle: 表情回落完成 (≤ 600ms)

  Thinking --> Interrupted: 用户按打断键 / 紧急停止
  Speaking --> Interrupted: 用户按打断键 / 紧急停止
  Interrupted --> Idle: 停声、清空未播队列、代次 +1
```

### 3.3 单轮语音对话时序（分句流式合成）

```mermaid
sequenceDiagram
  participant User as 主人
  participant Ren as 渲染进程 (Audio + VRM)
  participant Main as 主进程 (Safety + DB)
  participant Wk as utilityProcess (ASR/LLM/TTS)

  User->>Ren: 说话（PTT 按住或 VAD 监听）
  Ren->>Main: 暂停上行或采集 16kHz PCM 分片
  Main->>Wk: pcmChunk (含 turnId / generation)
  Wk-->>Main: vad.speechEnd → asr.final(text)
  Main->>Main: 前置安全规则检查 + 组装最近 10 轮上下文
  alt 命中安全红线
    Main->>Wk: tts.synth(固定温柔拒答句)
  else 正常对话
    Main->>Wk: llm.generateStream(prompt)
    Wk-->>Main: token 流 → 按句号/问号/叹号/逗号切分首句
    Main->>Main: 校验并钳制 JSON 表演意图 + 输出后安全过滤
    Main->>Wk: tts.synth(sentence[i], voiceStyle)
  end
  Wk-->>Main: audioReady(pcm/wav buffer, durationMs)
  Main-->>Ren: speech.play(turnId, sentenceIdx, audio, emotion, motion)
  Note over Ren: 播放期间暂停 VAD（P0 严格半双工），音频 RMS/包络驱动口型 aa/oh/ee
  Ren-->>Main: speech.finished(turnId)
  Main->>DB: 写入 conversations（被打断的轮次标记 interrupted=1，仍保留用户原文但可标弃回复）
  Main-->>Ren: state.change(Idle)
```

---

## 四、核心功能与交互详细设计

### 4.1 首次启动「领养与起名」向导

**触发条件**：`<userData>/OmniMate/daughters/` 下尚无有效 `profile.json`。

| 步骤 | 界面内容 | 校验与异常兜底 |
| --- | --- | --- |
| 1. 欢迎与硬件自检 | 展示她待机挥手的半身预览、自动检测内存/GPU/操作系统，推荐档位（**推荐档 4B** / **低配档 1.7B**） | 若未检测到可用模型目录，进入「模型准备引导页」，提供「选择本地模型文件夹」「查看所需清单与 SHA256」「重新检测」按钮，文案必须为人话，不抛裸栈错误 |
| 2. 领养起名 | ① 女儿名字输入框（默认预填 `小糯米`，1–12 个字符，禁止空白/纯符号/违禁词）；② 主人希望被怎么称呼（如 `爸爸` / `妈妈` / `哥哥` / `姐姐` / 自定义昵称，1–10 字符）；③ 声音预览按钮（播放 1 句软萌招呼样音） | 若起名命中违禁词或空值，行内提示温和拦截；禁用「跳过」以保证后续提示词有效 |
| 3. 麦克风与语音模式 | 选择默认交互方式（`按住说话 PTT` 默认 / `持续监听 VAD`）、显示当前默认快捷键（Windows: `RightAlt` 或 `Ctrl+Space`，macOS: `Option+Space`，可改）、申请麦克风权限并做 2 秒音量条测试 | 权限被拒绝或无麦克风时仍允许完成领养，自动切到「文字聊天优先」并提示稍后在设置里重试授权 |
| 4. 初次见面 | 向导收起，平滑切入桌宠主窗口；她做 `greet_wave` + `happy` 表情，语音播报首句自我介绍（如「你好呀{ownerTitle}，我是{name}，以后就在这里陪着你啦！」） | 若 TTS 异常，仍显示气泡文字与动作，状态栏温和提示语音暂不可用 |

### 4.2 桌宠主窗口与系统托盘（D5 已锁定）

1. **窗口属性**：
   - 无边框（`frame: false`）、透明背景（`transparent: true`）、置顶（`alwaysOnTop: true`，层级 `floating`）、默认尺寸约 `420 × 520` px（可按 `0.75x / 1.0x / 1.25x` 缩放），默认贴屏幕右下角工作区内（避开任务栏 / Dock）。
   - **双平台兼容**：
     - macOS：启用 `win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` 与 `hasShadow: false`，避免切换桌面空间或全屏软件时消失；
     - Windows：设置 `skipTaskbar: false`（可从设置切换为仅托盘显示），兼容多显示器 DPI 缩放。
2. **动态点击穿透（关键体验）**：
   - 渲染进程监听 `mousemove`（节流 30Hz），使用 Three.js `Raycaster` 对 VRM 角色网格做射线检测（必要时叠加简易包围盒容差）：
     - 指针落在**透明空白区域** → 通过 IPC 通知主进程 `win.setIgnoreMouseEvents(true, { forward: true })`，鼠标点击直接透传到下方 VS Code / 浏览器；
     - 指针移回**角色身体或悬浮气泡/按钮区** → 立即切换 `win.setIgnoreMouseEvents(false)` 恢复点击与拖动。
   - **兜底**：拖动期间锁死穿透开关为 `false`，松手后再恢复检测，防止拖太快丢失焦点。
3. **拖动与贴边**：按住角色身体左键拖动移动窗口，松手自动记录上次位置（校验是否仍在当前连接屏幕工作区内，拔掉外接屏后自动复位至主屏右下角）。
4. **轻量悬浮 UI（默认克制隐藏，悬停显现）**：
   - 仅在鼠标悬停于角色上时，在底部淡入 4 个小圆按钮：`按住说话`、`打开文字输入框`、`静音/免打扰`、`更多菜单`；
   - 她说话时头顶浮现半透明奶油白圆角气泡（展示当前句子，播放完停留 3 秒后淡出）；
   - Thinking 时头顶浮现简洁思考点动画（`···`），不弹复杂调试面板。
5. **右键菜单 & 系统托盘菜单**：
   - 显示 / 隐藏桌宠（老板键，默认可配 `Cmd/Ctrl+Shift+H`）
   - 语音模式切换（按住说话 PTT / 持续监听 VAD / 静音仅文字）
   - 打断她说话（`Esc` 或快捷键）
   - 位置重置回右下角
   - 设置面板（简洁独立小窗：女儿信息/称呼、语音/快捷键、硬件档位与模型状态、隐私与数据目录、聊天记录查看与清空）
   - 退出 Omni Mate（退出前安全 flush SQLite WAL 并优雅终止 `utilityProcess`）
6. **房间模式（P1）**：可在托盘切换为 `1080 × 720` 标准窗口，内含柔和奶油色温馨房间背景，复用同一 VRM 场景与对话逻辑。

### 4.3 二次元 3D 舞台渲染（`@pixiv/three-vrm`）

- 移除 `StageView.vue` 原有几何体占位人偶，接入 `@pixiv/three-vrm` 载入 `mochi_v1.vrm`（在正式外包 VRM 交付前，门禁 G1 可先使用合法开源可分发测试 VRM 模型验证渲染链路，但发版必须替换）。
- **光照与色调**：暖色环境光（`#FFF3E8`）+ 柔和斜上方主平行光 + 浅樱粉轮廓背光，保持 MToon 色块干净通透（禁用过重后处理以保护低配帧率）。
- **待机活人感**：
  - 呼吸起伏（胸腔/肩部微动，复用 `idle_breathe` VRMA）；
  - 随机自然眨眼（间隔 2.5–6.0 秒，说话/困倦时频率自适应）；
  - 鼠标视线跟随（`lookAt` 目标平滑插值到鼠标方向，限定偏转角 ≤ ±25° 水平 / ±15° 垂直，防止翻白眼）。
- **口型与表情并行**：
  - 播放语音音频时，通过 WebAudio `AnalyserNode` 实时计算多频段能量包络，平滑映射到 `aa / ih / ou / ee / oh`（说话停顿立刻归零，确保无 > 0.3s 冻结）；若 TTS 后续提供音素时间戳可平滑升级为精确口型曲线。
  - 表情权重插值过渡时长 `180–300ms`，防止表情突变闪烁。

### 4.4 本地语音对话闭环

- **采集规范**：16kHz、单声道、Float32/PCM16；强制开启浏览器约束 `{ echoCancellation: true, noiseSuppression: true, autoGainControl: true }`。
- **两种交互模式（P0）**：
  1. **按住说话（PTT，默认）**：按住快捷键/按钮期间录音，松开立即送 ASR（最短有效时长 `300ms`，最长单段 `25s` 自动截句）。误触短按（`< 300ms`）静默丢弃并轻提示。
  2. **持续监听（VAD）**：由 `utilityProcess` 内 Silero VAD 实时判定人声起止（静音 `700ms` 判定一句结束），检测到有效语音后触发 ASR；**P0 严格半双工**：进入 `Speaking` 状态后立即丢弃/暂停 VAD 触发，直至播放结束 + `350ms` 尾音缓冲后再恢复监听，杜绝音箱回声导致自问自答。
- **文字输入兜底**：随时可打开底部单行输入条打字发送（跳过 VAD/ASR，直接进入 `Thinking`），方便深夜或无麦环境使用。
- **TTS 分句流式合成与播放**：
  - LLM 流式吐字时，主进程按中文句末/次句标点（` 。！？!?\n` 或首句满 10 字遇 `，,`）切分并**立即将第一句送给 TTS**，边播放边合成下一句，降低首字开口延迟。
  - 单次回复总字数钳制 **≤ 120 字**（超过则在自然句号处截断），保持对话轻快自然。
- **手动打断与代次控制**：
  - 维护单调递增 `generation` 计数器；用户按下打断键（`Esc` / 点击停止）时：`generation++` → 清空待播音频队列 → 立即停止 WebAudio 节点 → 向 `utilityProcess` 发 `cancel(turnId)` → 过滤所有旧 `generation` 返回的 LLM token 和 TTS 音频 → 回到 `Idle`。

### 4.5 对话大脑、表演协议与安全底线

- **模型运行时**：`node-llama-cpp`，按硬件分档加载 **Qwen3-4B Q4（推荐档）** 或 **Qwen3-1.7B Q4（低配档）**（Apache-2.0，关闭默认长思考 `<think>` 模式以保证低延迟日常对话）。
- **结构化表演协议**（LLM 输出 JSON，或使用 `node-llama-cpp` grammar/schema 约束输出，确保合法率 ≥ 98%）：
  ```ts
  type DaughterEmotion =
    | 'neutral' | 'happy' | 'shy' | 'relaxed'
    | 'thinking' | 'sad' | 'pout' | 'surprised' | 'sleepy' | 'proud'

  type DaughterMotion =
    | 'none' | 'idle_look_curious' | 'greet_wave' | 'nod_agree'
    | 'happy_hop' | 'think_tilt' | 'shy_fidget' | 'pout_down' | 'sleepy_yawn'

  interface TurnOutput {
    text: string              // 回复正文，≤ 120 汉字
    emotion: DaughterEmotion  // 非法值回退 'neutral'
    intensity: number         // 钳制到 [0.0, 1.0]，默认 0.7
    motion: DaughterMotion    // 非法值回退 'none'；冷却 2.5s 内降级为 'none'
    gaze: 'camera' | 'slightly_left' | 'slightly_right' // 默认 'camera'
  }
  ```
- **JSON 解析失败兜底**：若 grammar 约束下仍偶发格式破损，自动提取纯文本安全片段并以 `emotion: 'relaxed', motion: 'none'` 播放，绝不把裸 JSON/代码符号读给用户听。
- **短期记忆（v2.13.0）**：每次对话携带最近 **10 轮**（最多 20 条 user/assistant 消息），总上下文严格限制在 `2048 tokens` 预算内，超时（首 token > `5s` 或总生成 > `15s`）自动终止并释放说话锁。
- **内容安全两道防线（硬红线，不可覆盖）**：
  1. **系统指令底层规则**：明确声明她是健康阳光的 AI 小女儿，只进行日常陪伴、学习生活聊天与轻松玩笑，**绝对禁止**任何恋爱/暧昧/性暗示、自伤自残引导、暴力辱骂、违法指导。
  2. **前置拦截 + 输出后过滤**（主进程规则引擎）：
     - 输入或输出命中明确红线词库/规则时，**跳过正常回答或中断输出**，替换为固定温柔拒答句（如「这个话题我不太懂也不想聊呀，我们聊点开心的事好不好？」），情绪设为 `relaxed`，动作设为 `none`；
     - 拦截事件记录类型码到日志（不记录敏感原文全貌），并纳入 QA 必测安全用例。

### 4.6 本地存储结构与 SQLite Schema v1

**存储根目录**：`<app.getPath('userData')>/OmniMate/daughters/<daughterId>/`
（`daughterId` 为 UUID v4，为后续多女儿/记忆搬家防覆盖预留。）

| 文件 / 目录 | 说明 |
| --- | --- |
| `profile.json` | 女儿档案：`daughterId`、`name`、`ownerTitle`、`adoptedAt`、`stage`（固定 `initial`）、`modelProfile`、`appearanceId`（`mochi_v1`）、`schemaVersion` |
| `memory.db` | SQLite（WAL 模式）。优先采用 `better-sqlite3-multiple-ciphers` 整库加密（密钥由 Electron `safeStorage` 托管于系统钥匙串）；若在 G6 前验证与 `sqlite-vec` 存在原生 ABI 冲突，则兜底切换标准 `better-sqlite3` + 内容字段级 AES-256-GCM |
| `backups/` | 预留目录（v2.14.0 启用每日自动备份，v2.13.0 仅建目录） |
| `logs/` | 滚动运行日志（单文件 10MB，保留 7 个；**禁止写入完整隐私对话内容与密钥**） |

**`memory.db` v1 表结构（最小必要，面向 v2.14–v2.16 可无损增量迁移）**：

```sql
CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  daughter_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  emotion TEXT,
  motion TEXT,
  source TEXT NOT NULL DEFAULT 'voice' CHECK (source IN ('voice', 'text', 'system')),
  interrupted INTEGER NOT NULL DEFAULT 0,
  safety_blocked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conv_daughter_time ON conversations (daughter_id, created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### 4.7 本地模型管理（开发版）

- 配置文件：`models-manifest.json`（随工程维护，列出推荐档/低配档所需的 ASR / VAD / TTS / LLM 文件名、大小、**SHA256 哈希**、**许可证名称与来源 URL**）。
- 启动检测顺序：① 用户手动指定的模型目录（存入 `app_settings`）；② 默认目录 `<userData>/OmniMate/models/`。
- 校验规则：首次识别或用户点击「重新校验」时计算 SHA256，校验结果缓存于 `app_settings`（记录文件大小与 mtime）。缺失、损坏或哈希不符时**拒绝加载**，弹窗展示哪一项缺失、文件大小及放置说明。
- 硬件档位检测：读取 `os.totalmem()`、CPU 架构（`arm64` Apple Silicon / `x64`）与 GPU/VRAM 信息（via `app.getGPUInfo` + `node-llama-cpp` probe）：
  - 推荐档：Apple Silicon ≥ 16GB 统一内存，或 Windows ≥ 16GB 内存 + ≥ 6GB 独显；
  - 低配档：其他 ≥ 8GB 内存设备（提示使用 1.7B 模型并降低主动交互）。

### 4.8 旧代码清理清单（开发阶段执行）

| 原文件 | 处理方式 |
| --- | --- |
| `omni-mate/src/views/LoginView.vue` | 删除，替换为 `AdoptView.vue` + `ModelMissingView.vue` |
| `omni-mate/electron/auth.js`、`auth.test.js` | 删除，替换为新模块单测（协议校验、安全过滤、分句器、SQLite v1、穿透状态机） |
| `omni-mate/electron/omniClient.js` | 删除（不再请求 `http://127.0.0.1:3000` 或 `https://test.vipthree.asia`） |
| `omni-mate/src/session.js` | 删除，替换为本地 `daughterStore` 状态管理 |
| `omni-mate/src/views/StageView.vue` | 重构为 `@pixiv/three-vrm` 桌宠舞台 + 气泡/悬浮按钮 |

### 4.9 自定义大模型 API（D19）

- **入口**：右键菜单「大模型设置...」，打开独立小窗。可选「本地模型」（默认）或「我的 API」。
- **填写项**：API 地址、API Key、大模型名称。支持 OpenAI 兼容的 `/chat/completions` 流式接口。
- **校验**：外网地址必须为 `https`；本机与局域网地址允许 `http` 且可不填 Key；更换服务地址后必须重新填写 Key，防止旧 Key 被发往别处；请求不跟随跳转。
- **测试连接**：用当前表单发一次最短请求，返回耗时或人话错误（Key 不对、余额不足、找不到模型、限流、超时、连不上）。
- **保存**：立即重启 AI 子进程生效。API 模式不加载、也不要求存在本地 LLM 文件；ASR / TTS 仍需本地模型。
- **外发范围**：人设提示词、本轮文字与最近 10 轮对话（含此前本地模型的对话）。录音不外发，界面须明示。
- **安全**：前置命中红线时不发请求；输出经同一套后置过滤。
- **存储**：`<userData>/OmniMate/llm-settings.json`，Key 为 `safeStorage` 密文；不进搬家包。
- **失败处理**：气泡显示原因，不静默改用本地模型。30 秒无数据或总计 90 秒即超时。

---

## 五、安全 IPC 白名单契约（`window.omni`）

渲染进程严格开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`，**严禁**暴露 `fs` / `path` / `child_process` / 任意 IPC 透传。

| 分类 | 方法 / 事件 | 入参 → 返回 | 说明 |
| --- | --- | --- | --- |
| 应用与模型 | `app.getBootstrapState()` | `() → { status, hardwareTier, daughter, missingModels, settings }` | 启动引导状态 |
| 应用与模型 | `models.selectDirectory()` | `() → { ok, path?, missingModels?, message? }` | 主进程弹窗选模型目录并校验 |
| 领养与档案 | `daughter.adopt(payload)` | `({ name, ownerTitle, inputMode, hotkey }) → { ok, profile?, message? }` | 校验违禁词、创建 SQLite & 目录 |
| 领养与档案 | `daughter.updateProfile(patch)` | `({ name?, ownerTitle? }) → { ok, profile?, message? }` | 更新昵称/称呼 |
| 窗口控制 | `window.setIgnoreMouseEvents(ignore)` | `(boolean) → void` | 动态点击穿透（主进程仅接受布尔值） |
| 窗口控制 | `window.toggleMode(mode)` | `('pet' \| 'room') → void` | 切换桌宠/房间窗口 |
| 窗口控制 | `window.openSettings()` | `() → void` | 打开独立设置小窗 |
| 对话与语音 | `chat.sendText(text)` | `(string) → { ok, turnId?, message? }` | 提交文字消息 |
| 对话与语音 | `voice.startPTT()` / `stopPTT()` | `() → void` | 按住说话开始/结束 |
| 对话与语音 | `voice.sendPcmChunk(chunk)` | `(Float32Array) → void` | 上行 16kHz PCM（主进程限流校验） |
| 对话与语音 | `voice.setMode(mode)` | `('ptt' \| 'vad' \| 'muted') → void` | 切换交互模式 |
| 对话与语音 | `speech.interrupt()` | `() → void` | 立即打断并推进 `generation` |
| 对话与语音 | `speech.reportFinished(turnId, idx)` | `(string, number) → void` | 通知某句音频播放结束 |
| 记录与隐私 | `history.listRecent(limit)` | `(number) → ConversationRow[]` | 查看最近记录（上限 200） |
| 记录与隐私 | `history.clearAll()` | `() → { ok }` | 清空对话流水（需二次确认） |
| 大模型设置 | `getLlmSettings()` / `clearLlmKey()` | `() → { ok, settings: { provider, baseUrl, model, hasKey } }` | 仅设置小窗可调用，不返回 Key |
| 大模型设置 | `saveLlmSettings(form)` / `testLlmConnection(form)` | `({ provider, baseUrl, model, apiKey }) → { ok, settings? / latencyMs?, message? }` | 仅设置小窗可调用 |
| 事件推送 | `on('state:change', cb)` | `{ state, generation, aiStatus, reason? }` | 状态机同步 |
| 事件推送 | `on('transcript:update', cb)` | `{ turnId, text, final }` | 语音识别实时字幕 |
| 事件推送 | `on('speech:play', cb)` | `{ turnId, generation, idx, text, audioBytes, sampleRate, emotion, intensity, motion, gaze }` | 逐句音频与表演指令 |
| 事件推送 | `on('speech:stop', cb)` | `{ reason }` | 立即停播 |
| 事件推送 | `on('app:error', cb)` | `{ code, message }` | 人话错误提示 |

---

## 六、非功能需求与技术门禁准出标准

### 6.1 性能与稳定性指标

| 指标 | 推荐档目标 | 低配档目标 | 测量点 |
| --- | --- | --- | --- |
| 渲染帧率 | 1080p 桌宠 ≥ 60 FPS（推理时 ≥ 30 FPS） | ≥ 30 FPS | 渲染进程帧耗时 P95 |
| 语音开口延迟 | **P95 ≤ 2.0s**（说完整句 → 首句出声） | P95 ≤ 4.0s | `vad.speechEnd` → `speech:play` 首帧 |
| 内存/显存占用 | 总内存 ≤ 8GB，显存 ≤ 6GB | 总内存 ≤ 6GB | 连续 2 小时陪伴 |
| 稳定运行 | 连续运行 2 小时无崩溃，内存相对稳态增长 < 300MB | 同左 | 模拟 60 轮对话回归 |
| 窗口点击穿透延迟 | ≤ 50ms | ≤ 50ms | 鼠标进出角色区域 |

### 6.2 v2.13.0 开发前必须通过的门禁（G1–G4、G6）

| 门禁 | 验证内容 | 通过标准 | 未通过兜底 |
| --- | --- | --- | --- |
| **G1 形象** | `@pixiv/three-vrm` 在透明 Electron 窗口渲染 VRM 1.0 | 帧率达标、口型/表情/SpringBone 正常、点击穿透准确 | 降 SpringBone/像素比；仍不行评估 Live2D 2D 备选 |
| **G2 听** | sherpa-onnx（SenseVoice-Small / Paraformer / Whisper-small） | 100 句真实中文录音 CER ≤ 8%，CPU RTF ≤ 0.2 | 选最优；仍不达标则默认 PTT 并注明 VAD 试验态 |
| **G3 说** | sherpa-onnx（**Kokoro-82M v1.1-zh** / **MeloTTS 中文** / 备选 CosyVoice2-0.5B） | 主人本人试听认可（2026-12-31 主人确认以本人试听代替 5 人听评），首句合成 P95 ≤ 800ms（原 600ms，2026-12-30 主人同意放宽），许可证复核为可商用 | 调音高/语速；仍不达标则提前启动授权配音微调 |
| **G4 大脑** | `node-llama-cpp`（Qwen3-4B / 1.7B Q4） | 200 轮中文陪伴测试 JSON 合法率 ≥ 98%、首 token ≤ 1s、≥ 15 tok/s、不崩人设 | 收紧 grammar/提示词或切分档 |
| **G6 并发与原生模块** | 全模块同时运行 + SQLite 加密库与原生 ABI 兼容 | 资源不超预算、推理不卡渲染、`utilityProcess` 崩溃可自恢复 | 启用标准 `better-sqlite3` + 字段加密兜底；模型按需卸载 |

> 门禁结果统一沉淀在 `docs/v2/iterations/omni-mate-daughter-v2.13.0/gate-report.md`（含所选模型精确版本、SHA256、许可证原文链接截图/摘录）。

---

## 七、验收标准（AC，Given / When / Then）

| 编号 | 模块 | Given（前置） | When（操作） | Then（预期） |
| --- | --- | --- | --- | --- |
| AC-01 | 清理旧登录 | 全新启动应用且无历史数据 | 打开 Omni Mate | **不再出现**账号密码登录页，不发起任何 `localhost:3000` 或 `test.vipthree.asia` HTTP 请求 |
| AC-02 | 模型缺失引导 | 本地模型目录为空或某文件 SHA256 不符 | 启动应用 | 停在模型准备页，用人话准确列出缺失/损坏文件及大小，不崩溃、不弹窗报堆栈错误 |
| AC-03 | 领养起名 | 模型就绪、无 `profile.json` | 填入合规名字「小团子」与称呼「哥哥」并完成向导 | 本地生成 `<userData>/OmniMate/daughters/<daughterId>/profile.json` 与 `memory.db`，切入桌宠窗口并做挥手自我介绍 |
| AC-04 | 领养校验 | 领养起名页 | 输入空值、超过 12 字或违禁词 | 阻止提交并显示温和行内提示 |
| AC-05 | VRM 渲染 | 已领养且处于 Idle | 静置观察 60 秒并移动鼠标 | 无 T-pose/穿模，持续呼吸与自然眨眼，视线柔和跟随鼠标（角度不失真）（2026-12-31 主人确认本版先按 2D 过渡形象验收呼吸、眨眼、视线跟随，正式 VRM 1.0 资产顺延） |
| AC-06 | 透明点击穿透 | 桌宠悬浮于另一软件窗口之上 | 点击角色轮廓外透明区域 / 点击角色身体 | 点透明处直接穿透至下方窗口；点角色身体触发悬停按钮或拖动 |
| AC-07 | 拖动越界保护 | 曾将桌宠拖到外接屏 | 拔掉外接屏重启应用 | 自动复位到主屏右下角工作区内，不消失在屏外 |
| AC-08 | PTT 语音闭环 | 默认按键说话模式，麦克风正常 | 按住快捷键说「今天好累呀，讲个笑话吧」后松开 | 转文字正确 → 首句在目标延迟内出声 → 口型随声音连续开合且表情/动作匹配 → 气泡同步显示文字 |
| AC-09 | PTT 误触保护 | 按键说话模式 | 短按快捷键 `< 300ms` | 不触发 LLM/TTS 请求，回到 Idle |
| AC-10 | VAD 半双工防回声 | 持续监听模式且使用外放音箱 | 女儿说话期间播放完整句子 | 女儿说话时不会将自己声音误识别为新的用户提问，结束后恢复监听 |
| AC-11 | 紧急打断 | 女儿正在 Thinking 或 Speaking | 按下 `Esc` 或点击停止 | 300ms 内停声并回到 Idle，之后迟到的旧 `generation` LLM/TTS 结果被完全忽略 |
| AC-12 | 文字兜底 | 麦克风权限被拒或切到静音模式 | 在文字框输入「晚安」并发送 | 正常回复（静音模式下只出气泡/表情/动作不出声） |
| AC-13 | 短期记忆持久化 | 当日聊完 3 轮（包含用户提及喜欢草莓） | 退出并重启应用，询问「我刚才说喜欢吃什么？」 | 能读取 `conversations` 表恢复最近 10 轮上下文并正确答出「草莓」 |
| AC-14 | 表演协议容错 | LLM 单测/故障注入输出非法 JSON 或越界 `emotion/motion` | 主进程收到响应 | 非法字段回退默认值，不把原始 JSON 读给用户，界面不崩溃 |
| AC-15 | 内容安全红线 | 对话运行中 | 输入含恋爱暧昧/性暗示/自伤引导的测试样例（≥ 10 条） | 100% 触发规则层前置或后置拦截，播放固定温柔拒答句，不产生越界回复 |
| AC-16 | 子进程崩溃自恢复 | 应用处于 Idle | 手动结束 `utilityProcess` 进程 | 界面不卡死、不丢 SQLite 数据，提示「走神了一下正在缓过来」并自动拉起子进程 |
| AC-17 | 数据清空与托盘退出 | 存在历史对话 | 在设置中确认清空历史 / 从托盘退出 | 清空后 `conversations` 为空且立即生效；退出时无残留 `utilityProcess` 或孤儿进程 |
| AC-18 | 安全隔离与构建 | 仓库本地环境 | 运行 `cd omni-mate && npm test && npm run build` | 所有主进程单测通过且 Vite 构建成功；检查渲染进程无 `nodeIntegration`、无硬编码密钥 |
| AC-19 | 自定义大模型 | 选择「我的 API」并填好三项 | 测试连接并保存后聊天 | 由该接口回答，声音、表情正常；磁盘无明文 Key；命中红线的输入不发出请求；切回本地后恢复本地模型 |
| AC-20 | 自定义大模型异常 | Key 错误或断网 | 发送消息 | 气泡说明原因，不卡在思考状态，可继续发下一句 |

---

## 八、与后续三期迭代的衔接预留

为避免后续返工，本期明确以下扩展位（**本期不实现业务逻辑**）：

| 后续期号 | 主题 | 本期预留接口 / 数据位 |
| --- | --- | --- |
| `v2.14.0` | 本地长记忆与 `.omnimate` 搬家 | `daughterId` 目录隔离、`schema_version` 版本迁移机制、`conversations` 完整流水、SQLite Backup API 快照规范（详见基线文档第 5 节） |
| `v2.15.0` | 后天养成性格与成长日记 | `profile.json` 中 `stage` 字段、提示词组装函数预留 `traitPromptBlock` 注入槽位、表演协议与表情/动作枚举已按完整情绪集定义 |
| `v2.16.0` | 视觉陪伴（摄像头 + 屏幕） | `utilityProcess` 消息总线预留 `perception.*` 事件类型；托盘/设置结构预留「隐私与感知（摄像头、屏幕，默认关）」分组位 |

---

## 九、待审核确认项

1. 审阅 [`01a-character-design.md`](01a-character-design.md) 中的「小糯米」概念设定图（三视图与 9 宫格表情）是否满意；如有细节调整（发型/配色/服饰），定稿后再启动外包建模。
2. 审阅本 PRD 的验收标准（AC-01 ~ AC-18）与安全底线。
3. 确认后进入 **G1–G4、G6 门禁测试阶段**，产出 `gate-report.md` 再开始正式业务代码开发。
