import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Game, INITIAL_FEN, oppositeColor } from '../shared/rules.js';

const RESULT_STATUSES = new Set([
  'checkmate',
  'stalemate',
  'resigned',
  'timeout',
  'draw',
  'perpetual-check',
  'perpetual-chase',
]);
const MODES = new Set(['local', 'ai', 'online']);

export class OpenPlatformError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'OpenPlatformError';
    this.status = status;
    this.code = code;
  }
}

function fail(status, code, message) {
  throw new OpenPlatformError(status, code, message);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeNickname(value, fallback = null) {
  if (value === undefined || value === null) {
    if (fallback !== null) return fallback;
    fail(400, 'INVALID_NICKNAME', '昵称不能为空');
  }
  if (typeof value !== 'string') {
    fail(400, 'INVALID_NICKNAME', '昵称必须是字符串');
  }
  const nickname = value.trim();
  if (nickname.length < 1 || nickname.length > 30) {
    fail(400, 'INVALID_NICKNAME', '昵称长度必须在 1 到 30 个字符之间');
  }
  return nickname;
}

function normalizeAccountNickname(value) {
  if (typeof value !== 'string') {
    fail(400, 'INVALID_NICKNAME', '昵称必须是字符串');
  }
  const nickname = value.trim();
  if (nickname.length < 2 || nickname.length > 20) {
    fail(400, 'INVALID_NICKNAME', '昵称长度必须在 2 到 20 个字符之间');
  }
  return nickname;
}

function normalizePassword(value, { forLogin = false } = {}) {
  if (typeof value !== 'string') {
    fail(400, 'INVALID_PASSWORD', '密码必须是字符串');
  }
  if (value.length < (forLogin ? 1 : 4) || value.length > 64) {
    fail(
      400,
      'INVALID_PASSWORD',
      forLogin ? '请输入密码' : '密码长度必须在 4 到 64 个字符之间',
    );
  }
  return value;
}

const SCRYPT_KEY_LENGTH = 64;

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto
    .scryptSync(password, salt, SCRYPT_KEY_LENGTH)
    .toString('hex');
  return { salt, hash };
}

function passwordMatches(password, salt, hash) {
  if (typeof salt !== 'string' || salt === '' || typeof hash !== 'string' || hash === '') {
    return false;
  }
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return (
    expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  );
}

function normalizePlayer(value, field) {
  if (!isPlainObject(value)) {
    fail(400, 'INVALID_PLAYER', `${field} 玩家信息格式不正确`);
  }
  let userId = null;
  if (value.userId !== undefined && value.userId !== null) {
    if (!Number.isInteger(value.userId) || value.userId < 1) {
      fail(400, 'INVALID_PLAYER', `${field} 的 userId 不正确`);
    }
    userId = value.userId;
  }
  return {
    nickname: normalizeNickname(value.nickname),
    userId,
  };
}

function normalizeMoves(value) {
  if (!Array.isArray(value)) {
    fail(400, 'INVALID_MOVES', 'moves 必须是数组');
  }
  if (value.length > 2000) {
    fail(400, 'INVALID_MOVES', '着法数量超过上限');
  }
  return value.map((move, index) => {
    if (!isPlainObject(move)) {
      fail(400, 'INVALID_MOVES', `第 ${index + 1} 步的着法格式不正确`);
    }
    for (const key of ['from', 'to']) {
      const square = move[key];
      if (!Number.isInteger(square) || square < 0 || square > 89) {
        fail(400, 'INVALID_MOVES', `第 ${index + 1} 步的 ${key} 不是合法格位`);
      }
    }
    if (move.fenAfter !== undefined && typeof move.fenAfter !== 'string') {
      fail(400, 'INVALID_MOVES', `第 ${index + 1} 步的 fenAfter 必须是字符串`);
    }
    return {
      from: move.from,
      to: move.to,
      ...(move.fenAfter !== undefined ? { fenAfter: move.fenAfter } : {}),
    };
  });
}

function normalizeReport(body) {
  if (!isPlainObject(body)) {
    fail(400, 'INVALID_BODY', '请求体必须是 JSON 对象');
  }

  if (typeof body.gameId !== 'string') {
    fail(400, 'INVALID_GAME_ID', '对局标识不能为空');
  }
  const gameId = body.gameId.trim();
  if (!/^[A-Za-z0-9._:-]{1,100}$/.test(gameId)) {
    fail(400, 'INVALID_GAME_ID', '对局标识格式不正确');
  }

  const mode = body.mode;
  if (typeof mode !== 'string' || !MODES.has(mode)) {
    fail(400, 'INVALID_MODE', '对局模式不正确');
  }

  const result = body.result;
  if (!isPlainObject(result)) {
    fail(400, 'INVALID_RESULT', 'result 必须是对象');
  }
  if (typeof result.status !== 'string' || !RESULT_STATUSES.has(result.status)) {
    fail(400, 'INVALID_RESULT', '对局结果状态不正确');
  }
  const winner = result.winner ?? null;
  if (winner !== null && winner !== 'w' && winner !== 'b') {
    fail(400, 'INVALID_RESULT', '获胜方只能是 w、b 或 null');
  }
  const reason = result.reason ?? null;
  if (reason !== null && typeof reason !== 'string') {
    fail(400, 'INVALID_RESULT', '结果原因必须是字符串或 null');
  }

  const initialFen =
    body.initialFen === undefined || body.initialFen === null
      ? INITIAL_FEN
      : body.initialFen;
  if (typeof initialFen !== 'string' || initialFen.trim() === '') {
    fail(400, 'INVALID_INITIAL_FEN', '初始局面 FEN 不能为空');
  }

  if (typeof body.finalFen !== 'string' || body.finalFen.trim() === '') {
    fail(400, 'INVALID_FINAL_FEN', '终局局面 FEN 不能为空');
  }

  const moves = normalizeMoves(body.moves);
  const difficulty =
    body.difficulty === undefined || body.difficulty === null
      ? null
      : String(body.difficulty).slice(0, 20);
  const endedAt =
    body.endedAt === undefined || body.endedAt === null
      ? new Date().toISOString()
      : String(body.endedAt).slice(0, 40);

  let review = null;
  if (body.review !== undefined && body.review !== null) {
    if (!isPlainObject(body.review)) {
      fail(400, 'INVALID_REVIEW', 'review 必须是对象或 null');
    }
    review = body.review;
  }

  return {
    gameId,
    mode,
    difficulty,
    red: normalizePlayer(body.red, 'red'),
    black: normalizePlayer(body.black, 'black'),
    result: { status: result.status, winner, reason },
    initialFen,
    moves,
    finalFen: body.finalFen,
    endedAt,
    review,
  };
}

/**
 * 按着法序列重放，验证每一步合法、每步局面、终局局面和结果都一致。
 */
function replayAndValidate(report) {
  let game;
  try {
    game = new Game(report.initialFen);
  } catch (error) {
    fail(422, 'INVALID_INITIAL_FEN', '初始局面 FEN 无法解析');
  }

  const normalizedMoves = [];
  for (let index = 0; index < report.moves.length; index += 1) {
    const move = report.moves[index];
    try {
      game.move({ from: move.from, to: move.to });
    } catch (error) {
      fail(
        422,
        'INVALID_MOVE_SEQUENCE',
        `第 ${index + 1} 步非法：${error.message}`,
      );
    }

    const fenAfter = game.fen();
    if (move.fenAfter !== undefined && move.fenAfter !== fenAfter) {
      fail(422, 'FEN_MISMATCH', `第 ${index + 1} 步后的局面与报告不一致`);
    }
    normalizedMoves.push({ from: move.from, to: move.to, fenAfter });
  }

  const terminal = game.status();
  const declared = report.result;
  if (declared.status === 'resigned' || declared.status === 'timeout') {
    if (terminal.status !== 'playing') {
      fail(422, 'RESULT_MISMATCH', '着法序列已经结束对局，不能再判认输或超时');
    }
    if (declared.winner !== 'w' && declared.winner !== 'b') {
      fail(422, 'RESULT_MISMATCH', '认输或超时必须有获胜方');
    }
    const loser = oppositeColor(declared.winner);
    if (declared.status === 'resigned') {
      game.resign(loser);
    } else {
      game.timeout(loser);
    }
  }

  const actual = game.status();
  if (
    actual.status !== declared.status ||
    actual.winner !== declared.winner ||
    actual.reason !== declared.reason
  ) {
    fail(422, 'RESULT_MISMATCH', '上报的结果或原因与着法序列不一致');
  }

  if (game.fen() !== report.finalFen) {
    fail(422, 'FINAL_FEN_MISMATCH', '终局局面与着法序列不一致');
  }

  return {
    moves: normalizedMoves,
    finalFen: game.fen(),
    result: {
      status: actual.status,
      winner: actual.winner ?? null,
      reason: actual.reason ?? null,
    },
  };
}

export function createOpenPlatform({ dbPath = ':memory:' } = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nickname TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS games (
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
  `);

  // 兼容阶段 4 早期按设备标识登录的数据库：
  // 旧 users 表没有密码字段，重建后保留原 id 和昵称，游戏记录仍能关联。
  const userColumns = db
    .prepare("PRAGMA table_info('users')")
    .all()
    .map((column) => column.name);
  if (!userColumns.includes('password_hash')) {
    db.exec('BEGIN');
    try {
      db.exec(
        "UPDATE users SET nickname = nickname || '#' || id WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY nickname)",
      );
      db.exec('DROP TABLE IF EXISTS users_new');
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          nickname TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          created_at TEXT NOT NULL
        )
      `);
      db.exec(`
        INSERT INTO users_new (id, nickname, password_hash, password_salt, created_at)
        SELECT id, nickname, '', '', created_at FROM users
      `);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_new RENAME TO users');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const statements = {
    userByNickname: db.prepare(
      'SELECT id, nickname, password_hash, password_salt FROM users WHERE nickname = ?',
    ),
    userById: db.prepare('SELECT id, nickname FROM users WHERE id = ?'),
    insertUser: db.prepare(
      'INSERT INTO users (nickname, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?)',
    ),
    updatePassword: db.prepare(
      'UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?',
    ),
    gameById: db.prepare('SELECT * FROM games WHERE id = ?'),
    insertGame: db.prepare(`
      INSERT INTO games (
        id, mode, difficulty,
        red_user_id, red_name, black_user_id, black_name,
        status, winner, reason,
        initial_fen, final_fen, moves_json, review_json,
        ended_at, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    allUsers: db.prepare('SELECT id, nickname FROM users'),
    allGames: db.prepare(
      'SELECT red_user_id, black_user_id, winner FROM games',
    ),
  };

  function register(body) {
    if (!isPlainObject(body)) {
      fail(400, 'INVALID_BODY', '请求体必须是 JSON 对象');
    }
    const nickname = normalizeAccountNickname(body.nickname);
    const password = normalizePassword(body.password);
    const existing = statements.userByNickname.get(nickname);

    if (existing) {
      // 旧设备身份账号没有密码：允许首次注册时认领该昵称并设置密码。
      if (existing.password_hash === '') {
        const { salt, hash } = hashPassword(password);
        statements.updatePassword.run(hash, salt, existing.id);
        return {
          userId: Number(existing.id),
          nickname: existing.nickname,
          claimed: true,
        };
      }
      fail(409, 'NICKNAME_TAKEN', '这个昵称已经被使用');
    }

    const { salt, hash } = hashPassword(password);
    const info = statements.insertUser.run(
      nickname,
      hash,
      salt,
      new Date().toISOString(),
    );
    return {
      userId: Number(info.lastInsertRowid),
      nickname,
      claimed: false,
    };
  }

  function login(body) {
    if (!isPlainObject(body)) {
      fail(400, 'INVALID_BODY', '请求体必须是 JSON 对象');
    }
    const nickname = normalizeAccountNickname(body.nickname);
    const password = normalizePassword(body.password, { forLogin: true });
    const existing = statements.userByNickname.get(nickname);
    if (
      !existing ||
      !passwordMatches(password, existing.password_salt, existing.password_hash)
    ) {
      fail(401, 'INVALID_CREDENTIALS', '昵称或密码不正确');
    }
    return {
      userId: Number(existing.id),
      nickname: existing.nickname,
    };
  }

  function submitReport(body) {
    const report = normalizeReport(body);
    const replayed = replayAndValidate(report);

    const redUser =
      report.red.userId === null
        ? null
        : statements.userById.get(report.red.userId);
    if (report.red.userId !== null && !redUser) {
      fail(422, 'USER_NOT_FOUND', '红方账号不存在');
    }
    const blackUser =
      report.black.userId === null
        ? null
        : statements.userById.get(report.black.userId);
    if (report.black.userId !== null && !blackUser) {
      fail(422, 'USER_NOT_FOUND', '黑方账号不存在');
    }

    const redUserId = redUser ? Number(redUser.id) : null;
    const blackUserId = blackUser ? Number(blackUser.id) : null;
    const redName = redUser?.nickname ?? report.red.nickname;
    const blackName = blackUser?.nickname ?? report.black.nickname;

    const movesJson = JSON.stringify(replayed.moves);
    const existing = statements.gameById.get(report.gameId);
    if (existing) {
      const same =
        existing.mode === report.mode &&
        (existing.red_user_id ?? null) === redUserId &&
        (existing.black_user_id ?? null) === blackUserId &&
        existing.status === replayed.result.status &&
        (existing.winner ?? null) === replayed.result.winner &&
        (existing.reason ?? null) === replayed.result.reason &&
        existing.initial_fen === report.initialFen &&
        existing.final_fen === replayed.finalFen &&
        existing.moves_json === movesJson;

      if (!same) {
        fail(
          422,
          'GAME_ID_CONFLICT',
          '对局标识已存在，但上报内容与已入库记录不一致',
        );
      }

      return { gameId: report.gameId, duplicate: true, result: replayed.result };
    }

    statements.insertGame.run(
      report.gameId,
      report.mode,
      report.difficulty,
      redUserId,
      redName,
      blackUserId,
      blackName,
      replayed.result.status,
      replayed.result.winner,
      replayed.result.reason,
      report.initialFen,
      replayed.finalFen,
      movesJson,
      report.review === null ? null : JSON.stringify(report.review),
      report.endedAt,
      new Date().toISOString(),
    );

    return { gameId: report.gameId, duplicate: false, result: replayed.result };
  }

  function getGame(gameId) {
    if (typeof gameId !== 'string' || gameId.trim() === '') {
      fail(400, 'INVALID_GAME_ID', '对局标识不能为空');
    }
    const row = statements.gameById.get(gameId.trim());
    if (!row) {
      fail(404, 'GAME_NOT_FOUND', '没有找到这局对局');
    }
    return {
      gameId: row.id,
      mode: row.mode,
      difficulty: row.difficulty,
      red: { userId: row.red_user_id, nickname: row.red_name },
      black: { userId: row.black_user_id, nickname: row.black_name },
      result: {
        status: row.status,
        winner: row.winner,
        reason: row.reason,
      },
      initialFen: row.initial_fen,
      moves: JSON.parse(row.moves_json),
      finalFen: row.final_fen,
      review: row.review_json === null ? null : JSON.parse(row.review_json),
      endedAt: row.ended_at,
      receivedAt: row.received_at,
    };
  }

  function leaderboard({ limit = 50, userId = null } = {}) {
    const parsedLimit = Number(limit);
    const safeLimit = Number.isInteger(parsedLimit)
      ? Math.min(Math.max(parsedLimit, 1), 100)
      : 50;
    const parsedUserId =
      userId === null || userId === undefined || userId === ''
        ? null
        : Number(userId);
    const targetUserId = Number.isInteger(parsedUserId) ? parsedUserId : null;

    const users = statements.allUsers.all();
    const stats = new Map();
    for (const user of users) {
      stats.set(Number(user.id), {
        userId: Number(user.id),
        nickname: user.nickname,
        wins: 0,
        losses: 0,
        draws: 0,
        games: 0,
      });
    }

    const addResult = (userId, winner, isRed) => {
      if (userId === null || userId === undefined) return;
      const entry = stats.get(Number(userId));
      if (!entry) return;
      entry.games += 1;
      if (winner === null) {
        entry.draws += 1;
      } else if ((winner === 'w') === isRed) {
        entry.wins += 1;
      } else {
        entry.losses += 1;
      }
    };

    for (const game of statements.allGames.all()) {
      addResult(game.red_user_id, game.winner, true);
      addResult(game.black_user_id, game.winner, false);
    }

    const ranked = [...stats.values()]
      .filter((entry) => entry.games > 0)
      .sort(
        (a, b) =>
          b.wins - a.wins ||
          a.losses - b.losses ||
          b.draws - a.draws ||
          String(a.nickname).localeCompare(String(b.nickname), 'zh-CN') ||
          a.userId - b.userId,
      )
      .map((entry, index) => ({
        ...entry,
        rank: index + 1,
        winRate: entry.games === 0 ? 0 : Number((entry.wins / entry.games).toFixed(3)),
      }));

    const top = ranked.slice(0, safeLimit);
    let me = null;
    if (targetUserId !== null) {
      me = ranked.find((entry) => entry.userId === targetUserId) ?? null;
      if (!me) {
        const unranked = stats.get(targetUserId);
        if (unranked) {
          me = { ...unranked, rank: null, winRate: 0 };
        }
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      limit: safeLimit,
      totalPlayers: ranked.length,
      top,
      me,
    };
  }

  function close() {
    db.close();
  }

  return { register, login, submitReport, getGame, leaderboard, close };
}
