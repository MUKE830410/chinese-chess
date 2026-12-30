import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const dbPath =
  process.env.XIANGQI_DB_PATH ||
  path.resolve(currentDir, '..', 'data', 'xiangqi.db');
const app = createApp({ dbPath });
const server = app.listen(port, () => {
  console.log(`中国象棋大作业已启动: http://localhost:${port}`);
  console.log(`数据库文件: ${dbPath}`);
});

function shutdown(signal) {
  console.log(`\n收到 ${signal}，正在关闭服务...`);
  server.close(() => {
    app.locals.openPlatform?.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
