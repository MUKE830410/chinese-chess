/**
 * 中国象棋人机对战引擎（纯逻辑，浏览器和 Node 共用）。
 *
 * 评估函数包含三类特征：
 * 1. 子力价值；
 * 2. 位置价值（兵过河、马居中、车炮占中）；
 * 3. 将帅安全（被将军惩罚、仕相防守奖励）。
 */

import {
  generateLegalMoves,
  isKingInCheck,
  makeMove,
  pieceColor,
  pieceType,
  positionKey,
} from './rules.js';

export const MATE_SCORE = 100000;
const KING_CHECK_PENALTY = 180;
const DEFENDER_BONUS = 8;
const SEARCH_TIMEOUT = Symbol('search-timeout');

const PIECE_VALUES = {
  K: 10000,
  R: 900,
  N: 400,
  C: 450,
  A: 200,
  B: 200,
  P: 100,
};

export const DIFFICULTY_LEVELS = {
  easy: {
    label: '初级',
    maxDepth: 2,
    timeLimitMs: 300,
    randomness: 0.35,
  },
  medium: {
    label: '中级',
    maxDepth: 3,
    timeLimitMs: 600,
    randomness: 0,
  },
  hard: {
    label: '高级',
    maxDepth: 4,
    timeLimitMs: 800,
    randomness: 0,
  },
};

const DEFAULT_OPTIONS = {
  difficulty: 'medium',
  rng: Math.random,
};

function positionalBonus(type, file, rank, color) {
  const forward = color === 'w' ? rank : 9 - rank;
  const centerDistance = Math.abs(file - 4);

  switch (type) {
    case 'P':
      return (
        forward * 8 +
        (forward >= 5 ? 15 : 0) +
        (centerDistance <= 1 ? 4 : 0)
      );
    case 'N':
      return 14 - (centerDistance + Math.abs(forward - 4.5)) * 2;
    case 'R':
    case 'C':
      return 10 - centerDistance * 2;
    case 'A':
    case 'B':
      return 4;
    default:
      return 0;
  }
}

/**
 * 从当前行棋方视角评估局面。
 */
export function evaluatePosition(state) {
  const { board } = state;
  let redScore = 0;
  let redDefenders = 0;
  let blackDefenders = 0;

  for (let square = 0; square < 90; square += 1) {
    const piece = board[square];
    if (!piece) continue;

    const color = pieceColor(piece);
    const type = pieceType(piece);
    const file = square % 9;
    const rank = Math.floor(square / 9);
    const pieceScore =
      (PIECE_VALUES[type] ?? 0) + positionalBonus(type, file, rank, color);

    if (color === 'w') {
      redScore += pieceScore;
      if (type === 'A' || type === 'B') redDefenders += 1;
    } else {
      redScore -= pieceScore;
      if (type === 'A' || type === 'B') blackDefenders += 1;
    }
  }

  if (isKingInCheck(board, 'w')) redScore -= KING_CHECK_PENALTY;
  if (isKingInCheck(board, 'b')) redScore += KING_CHECK_PENALTY;
  redScore += (redDefenders - blackDefenders) * DEFENDER_BONUS;

  return state.turn === 'w' ? redScore : -redScore;
}

function moveOrderScore(move) {
  if (!move.captured) return 0;
  return (
    (PIECE_VALUES[pieceType(move.captured)] ?? 0) * 10 -
    (PIECE_VALUES[pieceType(move.piece)] ?? 0)
  );
}

function orderMoves(moves) {
  return moves.slice().sort((a, b) => moveOrderScore(b) - moveOrderScore(a));
}

function negamax(state, depth, alpha, beta, ply, context) {
  context.nodes += 1;
  if ((context.nodes & 511) === 0 && performance.now() > context.deadline) {
    throw SEARCH_TIMEOUT;
  }

  if (depth === 0) {
    return evaluatePosition(state);
  }

  const moves = orderMoves(generateLegalMoves(state));
  if (moves.length === 0) {
    // 中国象棋里，绝杀和困毙都是轮到走棋的一方输。
    return -MATE_SCORE + ply;
  }

  let best = -Infinity;
  for (const move of moves) {
    const next = makeMove(state, move);
    const score = -negamax(
      next,
      depth - 1,
      -beta,
      -alpha,
      ply + 1,
      context,
    );
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  return best;
}

function repetitionPenalty(nextState, historyKeys) {
  if (!historyKeys || historyKeys.length === 0) return 0;

  const key = positionKey(nextState);
  let previousCount = 0;
  for (const historyKey of historyKeys) {
    if (historyKey === key) previousCount += 1;
  }

  if (previousCount === 0) return 0;

  const givesCheck = isKingInCheck(nextState.board, nextState.turn);
  if (givesCheck && previousCount >= 2) return 40000;
  if (givesCheck) return 300;
  if (previousCount >= 2) return 200;
  return 0;
}

function searchRoot(state, depth, context, historyKeys) {
  const moves = orderMoves(generateLegalMoves(state));
  if (moves.length === 0) {
    return { move: null, score: -MATE_SCORE, depth, nodes: context.nodes };
  }

  let bestMove = moves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const move of moves) {
    const next = makeMove(state, move);
    const rawScore = -negamax(
      next,
      depth - 1,
      -beta,
      -alpha,
      1,
      context,
    );
    const score = rawScore - repetitionPenalty(next, historyKeys);
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  return { move: bestMove, score: bestScore, depth, nodes: context.nodes };
}

/**
 * 搜索一个着法。
 *
 * options:
 *   difficulty  'easy' | 'medium' | 'hard'
 *   maxDepth    最大深度（覆盖难度配置）
 *   timeLimitMs 时间预算（毫秒）
 *   randomness  随机着法概率（0~1，用于降低初级棋力）
 *   rng         随机数函数，测试时可注入
 */
export function findBestMove(state, options = {}) {
  const level =
    DIFFICULTY_LEVELS[options.difficulty ?? DEFAULT_OPTIONS.difficulty] ??
    DIFFICULTY_LEVELS.medium;

  const maxDepth = options.maxDepth ?? level.maxDepth;
  const timeLimitMs = options.timeLimitMs ?? level.timeLimitMs;
  const randomness = options.randomness ?? level.randomness;
  const rng = options.rng ?? DEFAULT_OPTIONS.rng;

  const startedAt = performance.now();
  const legalMoves = generateLegalMoves(state);

  if (legalMoves.length === 0) {
    return {
      move: null,
      score: -MATE_SCORE,
      depth: 0,
      nodes: 1,
      elapsedMs: 0,
      difficulty: options.difficulty ?? DEFAULT_OPTIONS.difficulty,
    };
  }

  // 时间已经不够时，立刻返回一个合法着法。
  if (timeLimitMs <= 0) {
    return {
      move: legalMoves[0],
      score: evaluatePosition(state),
      depth: 0,
      nodes: 1,
      elapsedMs: performance.now() - startedAt,
      difficulty: options.difficulty ?? DEFAULT_OPTIONS.difficulty,
    };
  }

  if (randomness > 0 && rng() < randomness) {
    const randomMove = legalMoves[Math.floor(rng() * legalMoves.length)];
    const child = makeMove(state, randomMove);
    return {
      move: randomMove,
      score: -evaluatePosition(child),
      depth: 0,
      nodes: 1,
      elapsedMs: performance.now() - startedAt,
      difficulty: options.difficulty ?? DEFAULT_OPTIONS.difficulty,
    };
  }

  const context = {
    deadline: startedAt + timeLimitMs,
    nodes: 0,
  };

  let best = {
    move: legalMoves[0],
    score: evaluatePosition(state),
    depth: 0,
    nodes: context.nodes,
  };

  for (let depth = 1; depth <= maxDepth; depth += 1) {
    try {
      const result = searchRoot(state, depth, context, options.historyKeys);
      if (result.move) best = result;
      if (Math.abs(result.score) >= MATE_SCORE - 1000) break;
    } catch (error) {
      if (error !== SEARCH_TIMEOUT) throw error;
      break;
    }
  }

  return {
    ...best,
    elapsedMs: performance.now() - startedAt,
    difficulty: options.difficulty ?? DEFAULT_OPTIONS.difficulty,
  };
}
