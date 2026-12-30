# 中国象棋大作业

当前阶段：**阶段 1：规则引擎**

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
- 自动化测试：`npm test`（21 条）
- 规则独立自测：`npm run test:rules`（20 个固定局面 + 终局/和棋检查，共 52 项）
- 独立规则库交叉校验：`npm run crosscheck`（20 个局面，使用开发依赖 `@weshell/xiangqi.js` 比对合法着法）
- 重新生成固定局面期望着法：`npm run build:positions`

## 当前已实现

### 阶段 0

- 首页占位页面
- `/healthz` 健康检查接口
- `npm test` 自动化测试（3 条）
- 项目目录结构：`server/`、`public/`、`shared/`、`tests/`、`docs/`、`tools/`

### 阶段 1

- `shared/rules.js`：规则引擎
  - 七种棋子的走法、吃子、边界和阻挡
  - 将军、应将、绝杀、困毙
  - 重复局面、长将、自然限着、子力不足
  - FEN 解析与生成
  - 合法着法生成、走子、行棋方切换
  - 认输、超时结果
  - 一局棋的 `Game` 类（历史记录、重复局面计数）
- `shared/positions.json`：20 个固定局面及期望合法着法集合
- `tools/rule-self-test.js`：可独立运行的规则自测命令
- `tests/rules.test.js`：规则单元测试
- `tools/crosscheck.mjs`：使用独立规则库交叉校验 20 个局面（仅开发期使用）

## 规则口径

- 红方用 `w`，黑方用 `b`；红方在上半区/底线侧，黑方在另一侧。
- 坐标系：`a0` 到 `i9`，`a0` 是红方左下角，`e0` 是红帅初始位置。
- 自然限着按“连续 120 个半回合（60 回合）没有吃子”判和；兵/卒移动不重置该计数。
- 子力不足按“双方都没有车、马、炮、兵/卒”判和。
- 三次重复局面判和；若重复循环中一方每步都在将军、另一方没有将军，则按长将判将军方负。
- 困毙（无合法着法但未被将军）在中国象棋中判负，不是和棋。

更详细的解释见 [docs/阶段1-学习笔记.md](docs/阶段1-学习笔记.md)。

## 后续阶段

1. 棋盘 UI、本地对弈、计时、着法回看
2. 人机 AI（三档难度、断网可用）
3. 上报与排行榜
4. AI 评审员
5. 联机对战
6. 测试文档、设计文档、过程文档与演示
