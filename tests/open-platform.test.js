import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server/app.js';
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
  red = { deviceId: 'device-red-0001', nickname: '红方棋手' },
  black = { deviceId: 'device-black-0001', nickname: '黑方棋手' },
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

test('登录：同一设备标识返回同一用户，昵称可修改', async () => {
  const first = await postJson('/api/login', {
    deviceId: 'device-login-0001',
    nickname: '登录测试',
  });
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.ok(Number.isInteger(firstBody.userId));
  assert.equal(firstBody.nickname, '登录测试');

  const second = await postJson('/api/login', {
    deviceId: 'device-login-0001',
    nickname: '新昵称',
  });
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.userId, firstBody.userId);
  assert.equal(secondBody.nickname, '新昵称');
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
  const report = makeResignedReport('game-idempotent-0001', {
    red: { deviceId: 'device-red-idem-0001', nickname: '幂等红方' },
  });
  const first = await postJson('/api/reports', report);
  assert.equal(first.status, 201);

  const second = await postJson('/api/reports', report);
  assert.equal(second.status, 200);
  const body = await second.json();
  assert.equal(body.duplicate, true);

  const login = await postJson('/api/login', {
    deviceId: 'device-red-idem-0001',
    nickname: '幂等红方',
  });
  const { userId } = await login.json();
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
  const login = async (deviceId, nickname) => {
    const response = await postJson('/api/login', { deviceId, nickname });
    return (await response.json()).userId;
  };
  const userA = await login('device-rank-a-0001', '排名甲');
  const userB = await login('device-rank-b-0001', '排名乙');
  const userC = await login('device-rank-c-0001', '排名丙');

  // 甲 2 胜，乙 1 胜 1 负，丙 0 局。
  const reports = [
    makeResignedReport('game-rank-0001', {
      red: { deviceId: 'device-rank-a-0001', nickname: '排名甲' },
      black: { deviceId: 'device-rank-b-0001', nickname: '排名乙' },
      movesCount: 1,
    }),
    makeResignedReport('game-rank-0002', {
      red: { deviceId: 'device-rank-a-0001', nickname: '排名甲' },
      black: { nickname: '电脑（中级）' },
      movesCount: 1,
    }),
    makeResignedReport('game-rank-0003', {
      red: { deviceId: 'device-rank-b-0001', nickname: '排名乙' },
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
