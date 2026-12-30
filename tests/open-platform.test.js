import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.js';
import { createOpenPlatform } from '../server/open-platform.js';
import { Game, formatFen, oppositeColor } from '../shared/rules.js';

let server;
let baseUrl;

before(async () => {
  server = createApp({ dbPath: ':memory:' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function postJson(path, body) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function createFinishedGame(movesCount = 1) {
  const game = new Game();
  const moves = [];
  for (let index = 0; index < movesCount; index += 1) {
    const legal = game.legalMoves();
    const move = legal[0];
    game.move(move);
    moves.push({ from: move.from, to: move.to, fenAfter: game.fen() });
  }
  return {
    game,
    moves,
    initialFen: formatFen(game.stateHistory[0]),
    finalFen: game.fen(),
  };
}

function makeResignedReport(gameId, {
  red = { nickname: '红方棋手' },
  black = { nickname: '黑方棋手' },
  movesCount = 1,
  mode = 'ai',
} = {}) {
  const finished = createFinishedGame(movesCount);
  const loser = finished.game.turn;
  return {
    gameId,
    mode,
    difficulty: mode === 'ai' ? 'medium' : null,
    red,
    black,
    result: {
      status: 'resigned',
      winner: oppositeColor(loser),
      reason: 'resignation',
    },
    initialFen: finished.initialFen,
    moves: finished.moves,
    finalFen: finished.finalFen,
    endedAt: new Date().toISOString(),
    review: null,
  };
}

test('注册/登录：使用昵称和密码，昵称不能重复', async () => {
  const register = await postJson('/api/register', {
    nickname: '登录测试',
    password: 'secret123',
  });
  assert.equal(register.status, 201);
  const registerBody = await register.json();
  assert.ok(Number.isInteger(registerBody.userId));
  assert.equal(registerBody.nickname, '登录测试');

  const duplicate = await postJson('/api/register', {
    nickname: '登录测试',
    password: 'another123',
  });
  assert.equal(duplicate.status, 409);
  const duplicateBody = await duplicate.json();
  assert.equal(duplicateBody.error, 'NICKNAME_TAKEN');

  const wrongPassword = await postJson('/api/login', {
    nickname: '登录测试',
    password: 'wrong123',
  });
  assert.equal(wrongPassword.status, 401);

  const login = await postJson('/api/login', {
    nickname: '登录测试',
    password: 'secret123',
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  assert.equal(loginBody.userId, registerBody.userId);
});

test('上报：合法对局入库，10 秒内可查询', async () => {
  const report = makeResignedReport('game-valid-0001');
  const response = await postJson('/api/reports', report);
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.duplicate, false);

  const storedResponse = await fetch(`${baseUrl}/api/games/${report.gameId}`);
  assert.equal(storedResponse.status, 200);
  const stored = await storedResponse.json();
  assert.equal(stored.gameId, report.gameId);
  assert.equal(stored.moves.length, report.moves.length);
  assert.equal(stored.finalFen, report.finalFen);
  assert.equal(stored.result.status, 'resigned');
});

test('幂等：同一对局标识重复提交不产生第二条记录', async () => {
  const account = await postJson('/api/register', {
    nickname: '幂等红方',
    password: 'secret123',
  });
  const { userId } = await account.json();
  const report = makeResignedReport('game-idempotent-0001', {
    red: { userId, nickname: '幂等红方' },
  });
  const first = await postJson('/api/reports', report);
  assert.equal(first.status, 201);

  const second = await postJson('/api/reports', report);
  assert.equal(second.status, 200);
  const body = await second.json();
  assert.equal(body.duplicate, true);

  const leaderboard = await (
    await fetch(`${baseUrl}/api/leaderboard?userId=${userId}`)
  ).json();
  // 这个用例中红方只赢一局；重复提交不应变成两局。
  const red = leaderboard.me;
  assert.equal(red?.games, 1);
});

test('重放校验：改动着法返回 422，且不产生对局记录', async () => {
  const report = makeResignedReport('game-tampered-0001');
  report.moves[0] = { from: 0, to: 89 };
  const response = await postJson('/api/reports', report);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.error, 'INVALID_MOVE_SEQUENCE');

  const stored = await fetch(`${baseUrl}/api/games/${report.gameId}`);
  assert.equal(stored.status, 404);
});

test('重放校验：终局局面不一致返回 422', async () => {
  const report = makeResignedReport('game-bad-fen-0001');
  report.finalFen = report.finalFen.replace(' b ', ' w ');
  const response = await postJson('/api/reports', report);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.error, 'FINAL_FEN_MISMATCH');
});

test('重放校验：结果与着法不一致返回 422', async () => {
  const report = makeResignedReport('game-bad-result-0001');
  report.result = {
    status: 'checkmate',
    winner: 'w',
    reason: 'checkmate',
  };
  const response = await postJson('/api/reports', report);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.error, 'RESULT_MISMATCH');
});

test('幂等：同一对局标识但内容不同返回 422', async () => {
  const report = makeResignedReport('game-conflict-0001');
  assert.equal((await postJson('/api/reports', report)).status, 201);

  const changed = makeResignedReport('game-conflict-0001', {
    movesCount: 2,
  });
  const response = await postJson('/api/reports', changed);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.error, 'GAME_ID_CONFLICT');
});

test('超时对局也可以上报', async () => {
  const finished = createFinishedGame(1);
  const loser = finished.game.turn;
  const report = {
    ...makeResignedReport('game-timeout-0001'),
    result: {
      status: 'timeout',
      winner: oppositeColor(loser),
      reason: 'timeout',
    },
    moves: finished.moves,
    initialFen: finished.initialFen,
    finalFen: finished.finalFen,
  };
  const response = await postJson('/api/reports', report);
  assert.equal(response.status, 201);
});

test('排行榜：按胜场排序，并返回我的排名与胜负场数', async () => {
  const register = async (nickname) => {
    const response = await postJson('/api/register', {
      nickname,
      password: 'secret123',
    });
    return (await response.json()).userId;
  };
  const userA = await register('排名甲');
  const userB = await register('排名乙');
  const userC = await register('排名丙');

  // 甲 2 胜，乙 1 胜 1 负，丙 0 局。
  const reports = [
    makeResignedReport('game-rank-0001', {
      red: { userId: userA, nickname: '排名甲' },
      black: { userId: userB, nickname: '排名乙' },
      movesCount: 1,
    }),
    makeResignedReport('game-rank-0002', {
      red: { userId: userA, nickname: '排名甲' },
      black: { nickname: '电脑（中级）' },
      movesCount: 1,
    }),
    makeResignedReport('game-rank-0003', {
      red: { userId: userB, nickname: '排名乙' },
      black: { nickname: '电脑（中级）' },
      movesCount: 1,
    }),
  ];
  for (const report of reports) {
    const response = await postJson('/api/reports', report);
    assert.equal(response.status, 201);
  }

  const response = await fetch(
    `${baseUrl}/api/leaderboard?userId=${userA}&limit=50`,
  );
  assert.equal(response.status, 200);
  const board = await response.json();

  const rowA = board.top.find((row) => row.userId === userA);
  const rowB = board.top.find((row) => row.userId === userB);
  assert.equal(rowA.wins, 2);
  assert.equal(rowA.losses, 0);
  assert.equal(rowB.wins, 1);
  assert.equal(rowB.losses, 1);
  assert.ok(rowA.rank < rowB.rank);

  assert.equal(board.me.userId, userA);
  assert.equal(board.me.wins, 2);
  assert.equal(board.me.losses, 0);
  assert.equal(board.me.rank, rowA.rank);

  const responseC = await fetch(`${baseUrl}/api/leaderboard?userId=${userC}`);
  const boardC = await responseC.json();
  assert.equal(boardC.me.games, 0);
  assert.equal(boardC.me.rank, null);
});

test('数据库迁移：旧设备账号可保留昵称，并通过注册设置密码', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiangqi-db-'));
  const dbPath = path.join(dir, 'legacy.db');
  const oldDb = new DatabaseSync(dbPath);
  oldDb.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE games (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      difficulty TEXT,
      red_user_id INTEGER,
      red_name TEXT NOT NULL,
      black_user_id INTEGER,
      black_name TEXT NOT NULL,
      status TEXT NOT NULL,
      winner TEXT,
      reason TEXT,
      initial_fen TEXT NOT NULL,
      final_fen TEXT NOT NULL,
      moves_json TEXT NOT NULL,
      review_json TEXT,
      ended_at TEXT,
      received_at TEXT NOT NULL
    );
    INSERT INTO users (device_id, nickname, created_at)
      VALUES ('legacy-device-0001', '旧账号', '2026-01-01T00:00:00.000Z');
    INSERT INTO games (
      id, mode, red_user_id, red_name, black_name,
      status, winner, reason, initial_fen, final_fen,
      moves_json, received_at
    ) VALUES (
      'legacy-game-0001', 'ai', 1, '旧账号', '电脑（中级）',
      'resigned', 'w', 'resignation', 'fen', 'fen',
      '[]', '2026-01-01T00:00:00.000Z'
    );
  `);
  oldDb.close();

  const platform = createOpenPlatform({ dbPath });
  const claimed = platform.register({ nickname: '旧账号', password: 'newpass123' });
  assert.equal(claimed.userId, 1);
  assert.equal(claimed.claimed, true);

  const loggedIn = platform.login({ nickname: '旧账号', password: 'newpass123' });
  assert.equal(loggedIn.userId, 1);
  const board = platform.leaderboard({ userId: 1 });
  assert.equal(board.me.games, 1);
  platform.close();

  fs.rmSync(dir, { recursive: true, force: true });
});
