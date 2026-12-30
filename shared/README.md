# shared

这里放规则引擎和 AI 引擎，浏览器和 Node 共用。

- `rules.js`：中国象棋规则、FEN、合法着法、终局/和棋、`Game` 历史与悔棋
- `engine.js`：人机对战引擎，评估函数 + alpha-beta 搜索 + 三档难度
- `positions.json`：20 个固定局面及期望合法着法
- `repetition-cases.js`：Pikafish 公开循环棋例，用于测试长将/长捉

浏览器通过 `/shared/` 静态路径引用，服务端/测试通过相对路径 import。
