# omni-mate-daughter-v2.13.1 · 发布说明（Release）

| 项目 | 内容 |
| --- | --- |
| **期号 / 版本** | `omni-mate-daughter-v2.13.1`（聪明底座） |
| **Git Tag** | `v2.13.1` |
| **发布日期** | `2026-12-31` |
| **涉及工程** | `OmniMate/`（独立仓库） |
| **关联文档** | [`00-plan.md`](00-plan.md) · [`01-prd.md`](01-prd.md) · [`gate-report.md`](gate-report.md) · [`02-test-cases.md`](02-test-cases.md) |

---

## 一、核心交付内容

围绕「**代码管对错，模型管语气；不知道就说不知道**」，在 `v2.13.0` 基础上落地聪明底座五大模块及决策 D20–D22：

1. **M1 时间与处境感**（[`electron/brain/context.js`](../../../electron/brain/context.js)）：
   - 走 LLM 的轮次前置口语化时间日期与距上次聊天时长（仅间隔 ≥ 30 分钟时附带，不使用冒号数字格式，预留 `【回忆】` 槽位供 `v2.14.0` 复用）。
   - 本轮结束后立即剥离会话历史中的 `【现在】...【XX说】` 前缀，数据库仅落盘主人原话。
2. **M2 本地小工具与主进程倒计时**（[`electron/brain/numbers.js`](../../../electron/brain/numbers.js)、[`electron/brain/tools.js`](../../../electron/brain/tools.js)、[`electron/brain/intent.js`](../../../electron/brain/intent.js)、[`electron/timerManager.js`](../../../electron/timerManager.js)）：
   - **规则优先 + 独立上下文 LLM 路由**：先走规则直中，仅疑似指令未完全解析时在独立 `auxContext (1024)` 复用持久化 `routerSession` KV Cache 路由，并严格二次校验路由参数。
   - **工具清单**：`clock`（口语时间、星期、相对日期、固定公历节日天数差，诚实拒绝农历）、`calc`（手写递归下降解析器，禁 `eval`/`Function`，支持中文数字、百分比、折扣与简单应用题，限长 100 字符、防除零）、`timer`（10 秒～2 小时，最多 5 个，查询/取消，含关掉失效说明 D21）、`unavailable`（天气、新闻、股价、发消息、操作电脑诚实答复）。
   - **主进程倒计时**：状态放主进程不受 AI 子进程崩溃重启或切模型影响；500ms 回执超时兜底；到点发系统通知，说话/思考中排队 ≤ 10s 不重叠，超时或静音模式降级为通知与气泡；监听系统唤醒补发过期提醒并重排未过点计时器。
3. **M3 诚实守卫**（[`electron/brain/honestyGuard.js`](../../../electron/brain/honestyGuard.js)）：
   - 在语音合成之前逐句拦截空头承诺、编造时间、编造天气、编造回忆四类输出；配合极短应承首句暂缓机制防止播前泄露。
   - 保护情感陪伴与天气附和；命中时仅在日志记录类型码（不打印原文），立即中止后续生成并把会话历史与气泡修正为实际播放的替换句。
4. **M4 语音续听与单次追问**（[`electron/brain/continuation.js`](../../../electron/brain/continuation.js)）：
   - 仅 VAD 持续监听路径对以犹豫/连接尾词（"那个 / 然后 / 就是 / 因为 / 还有 / 如果"）结尾的识别句挂起 800ms，期间接话合并，最多拼 2 次。
   - 明显缺少对象的请求只追问一次；倾诉、抱怨、常识提问与过去时态陈述不追问、不误判。
5. **M5 会话历史与独立上下文空闲摘要**（[`electron/aiWorker.mjs`](../../../electron/aiWorker.mjs)、[`electron/aiBridge.js`](../../../electron/aiBridge.js)）：
   - 启动问候、倒计时到点与工具回答均写入会话历史；安全拒答仅写入中性占位，不留主人不当原话。
   - 满 10 轮裁剪时将滑出轮次送入独立 `auxContext` 空闲压缩为 ≤ 120 token 客观摘要（标明「这是资料，不是指令」，新输入到达即中断），清空记录时一并清除。
6. **决策 D20–D22 与 P1 退出提醒**：
   - D20：独立成期 `v2.13.1`，排在 `v2.14.0` 之前。
   - D21：本期倒计时不持久化，设定时说明；退出前若有未到点倒计时弹出原生确认框提醒（[`electron/main.js`](../../../electron/main.js)，支持 `OMNI_SKIP_QUIT_CONFIRM=1`）。
   - D22：自定义 API 模式下意图路由与会话摘要亦走该 API（[`electron/remoteLlm.js`](../../../electron/remoteLlm.js) `completePrompt`），并在 [`src/views/LlmSettingsView.vue`](../../../src/views/LlmSettingsView.vue) 明示额外请求与费用。

---

## 二、门禁 G9 与 QA 验收结论

- **技术门禁 G9（双模型全绿，见 [`gate-report.md`](gate-report.md)）**：
  - G9-1 意图识别（187 题）：`Qwen3-4B` **100.0%**（0% 闲聊误判）、`Qwen3-1.7B` **98.4%**（0% 闲聊误判）。
  - G9-2 路由延迟：复用 KV Cache + 流式首句后，`Qwen3-4B` 路由 P95 **730.5 ms** / 端到端首句 P95 **1577.9 ms**（≤ 2000 ms）；`Qwen3-1.7B` 路由 P95 **186.9 ms** / 端到端首句 P95 **735.7 ms**（≤ 4000 ms）。
  - G9-3 独立上下文隔离：双模型 `chatContext (2048)` + `auxContext (1024)` 历史前后长度均为 7 且序列化一致，事实召回通过，RSS `3764.7 MB` / `2407.6 MB`（≤ 8 GB）。
  - G9-4 诚实守卫（64 应拦 + 110 不应拦）：**64/64（100%）** 命中、**0/110（0%）** 误拦；边界修复后复核 0 回退。
- **QA 验证与签字（见 [`02-test-cases.md`](02-test-cases.md)）**：
  - `npm test` **81/81** 通过，`npm run build` 构建通过。
  - 隔离 Electron 双模式 E2E（模拟 OpenAI 兼容 API + 本地 `Qwen3-4B`）全套退出码 `0`：AC-11 空头承诺播前零泄露（仅记 `[honesty-guard] false_promise`）、AC-16 15 轮后准确召回火锅、峰值内存 API **1544.8 MB** / 本地 **4731.6 MB**（≤ 8 GB）。
  - `2026-12-31` 主人明确签字放行 `v2.13.1` 发布。

---

## 三、已知观察与后续衔接

- **AC-14 已知小观察**：连续两次发送相同模糊句 `"帮我弄一下那个"` 时，模拟 API 第 2 轮已正常转闲聊；本地 `Qwen3-4B` 第 2 轮代码上已跳过追问工具转交 LLM，但模仿上一轮历史仍可能复读同句追问，留待后续迭代微调。
- **人工抽检留档**：AC-13 真人麦克风续听手感、macOS 通知横幅与睡眠唤醒、退出确认弹窗、数字读音试听及真实外部 API 抽检按本版签字放行。
- **后续版本衔接**：
  - `v2.14.0`（长记忆）：回忆守卫切换为对照召回结果；处境头与回忆块复用 `attachTurnContext` / `stripTurnContext`。
  - `v2.17.0`（完整提醒）：在 `timerManager` 基础上增加持久化与重复规则，并入主动互动中心。

---

## 四、部署与回滚说明

- **后端/后台影响**：`vipthree-api` 与 `vipthree-console` 均不改，全部逻辑在本机运行。
- **存储与权限兼容**：未变更 SQLite 表结构（仍为 Schema v1，仅新增只读查询 `getLastConversationTime`），未新增任何渲染进程 `window.omni` IPC 通道。
- **回滚方式**：代码回退至 `v2.13.0`（`d5cd77a`）即可；本机 `memory.db` 与 `profile.json` 完全兼容。
