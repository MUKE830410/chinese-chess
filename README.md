# 中国象棋大作业

当前阶段：**阶段 0：最小可运行骨架**

## 技术栈

- Node.js 26 LTS
- Express
- WebSocket（`ws`，后续阶段使用）
- SQLite（后续阶段使用 Node.js 内置的 `node:sqlite`）
- 前端：原生 HTML / CSS / JavaScript（ES Modules）

## 三步启动

1. 安装依赖：`npm install`
2. 启动服务：`npm start`
3. 打开浏览器：<http://localhost:3000>

## 验证

- 首页：<http://localhost:3000>
- 健康检查：<http://localhost:3000/healthz>
- 自动化测试：`npm test`

## 当前已实现

- 首页占位页面
- `/healthz` 健康检查接口
- `npm test` 自动化测试（3 条）
- 项目目录结构：`server/`、`public/`、`shared/`、`tests/`、`docs/`

## 后续阶段

1. 规则引擎、FEN、自测命令与 20 个固定局面
2. 棋盘 UI、本地对弈、计时、着法回看
3. 人机 AI（三档难度、断网可用）
4. 上报与排行榜
5. AI 评审员
6. 联机对战
7. 测试文档、设计文档、过程文档与演示
