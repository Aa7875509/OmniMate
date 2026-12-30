# Omni Mate

全本地优先的 **3D 二次元 AI 养成女儿** 桌面陪伴软件（Windows 10/11 + macOS Apple Silicon）。

- **设计代号**：小糯米（Mochi），首次启动领养时主人可自由改名。
- **核心能力**：VRM 软萌 3D 桌宠形象、本地语音识别与合成、本地微型大模型对话、后天养成性格、本机加密长记忆与 `.omnimate` 搬家包、可选摄像头主动陪伴（默认关闭，画面不出本机）。
- **无后端依赖**：全部推理与记忆在本机完成，可离线使用。

## 目录结构

| 目录 / 文件 | 说明 |
| --- | --- |
| `electron/` | Electron 主进程与预加载脚本（后续拆出 `utilityProcess` 承载语音与大模型推理） |
| `src/` | Vue 3 + Three.js（后续接入 `@pixiv/three-vrm`）渲染进程界面 |
| `assets/concept/` | 二次元女儿概念设定参考图（三视图与九宫格表情） |
| `docs/` | 长期产品与技术基线、分期迭代规划与 PRD |
| `.cursor/rules/all.md` | AI 编码助手统一产品与工程约束 |
| `AGENTS.md` | 仓库开发流程与安全红线入口 |

## 文档入口

- 长期基线：[docs/product-and-tech-design.md](docs/product-and-tech-design.md)
- 当前迭代规划（v2.13.0）：[docs/iterations/v2.13.0/00-plan.md](docs/iterations/v2.13.0/00-plan.md)
- 当前迭代 PRD（v2.13.0）：[docs/iterations/v2.13.0/01-prd.md](docs/iterations/v2.13.0/01-prd.md)
- 角色形象设计单：[docs/iterations/v2.13.0/01a-character-design.md](docs/iterations/v2.13.0/01a-character-design.md)

## 本地命令

```bash
npm install
npm test
npm run build
npm run dev
```

`npm run build` 只打包渲染进程页面至 `dist/`。`npm start` 使用已打包页面启动窗口，不连接开发服务器。

> 当前代码仍为迁移自旧版的初始 Electron + Vue 3 占位底座，正按 [docs/iterations/v2.13.0/01-prd.md](docs/iterations/v2.13.0/01-prd.md) 推进门禁验证与重构。
