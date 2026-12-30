import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  createOpenPlatform,
  OpenPlatformError,
} from './open-platform.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(currentDir, '..', 'public');
const sharedDir = path.resolve(currentDir, '..', 'shared');

/**
 * 创建 Express 应用。
 *
 * 不传 dbPath 时使用内存数据库，便于测试；
 * 正式启动时由 server/index.js 传入持久化文件路径。
 */
export function createApp({
  dbPath = process.env.XIANGQI_DB_PATH || ':memory:',
} = {}) {
  const app = express();
  const openPlatform = createOpenPlatform({ dbPath });
  app.locals.openPlatform = openPlatform;

  app.use(express.json({ limit: '1mb' }));

  app.get('/healthz', (req, res) => {
    res.json({
      status: 'ok',
      service: 'xiangqi-big-assignment',
      version: '0.1.0',
    });
  });

  // ── 本地开放平台（Mock）：登录、上报、对局查询、排行榜 ──

  app.post('/api/register', (req, res, next) => {
    try {
      res.status(201).json(openPlatform.register(req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/login', (req, res, next) => {
    try {
      res.json(openPlatform.login(req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/reports', (req, res, next) => {
    try {
      const result = openPlatform.submitReport(req.body);
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/games/:gameId', (req, res, next) => {
    try {
      res.json(openPlatform.getGame(req.params.gameId));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/leaderboard', (req, res, next) => {
    try {
      res.json(
        openPlatform.leaderboard({
          limit: req.query.limit,
          userId: req.query.userId,
        }),
      );
    } catch (error) {
      next(error);
    }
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

  // 统一错误格式：{ error: 错误码, message: 说明 }
  app.use((error, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof OpenPlatformError) {
      res.status(error.status).json({
        error: error.code,
        message: error.message,
      });
      return;
    }
    if (error instanceof SyntaxError && error.status === 400) {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: '请求体不是合法的 JSON',
      });
      return;
    }
    console.error(error);
    res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: '服务器内部错误',
    });
  });

  return app;
}
