import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(currentDir, '..', 'public');
const sharedDir = path.resolve(currentDir, '..', 'shared');

/**
 * 创建 Express 应用。
 * 阶段 0 只负责：健康检查 + 首页静态文件 + 404。
 */
export function createApp() {
  const app = express();

  app.use(express.json());

  app.get('/healthz', (req, res) => {
    res.json({
      status: 'ok',
      service: 'xiangqi-big-assignment',
      version: '0.1.0',
    });
  });

  // 浏览器和 Node 共用 shared/rules.js。
  app.use('/shared', express.static(sharedDir));
  app.use(express.static(publicDir));

  app.use((req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      path: req.path,
    });
  });

  return app;
}
