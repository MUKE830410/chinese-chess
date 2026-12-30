import { formatFen } from './rules.js';

/**
 * 把一局结束后的棋局组装成上报记录。
 *
 * 上报字段对应当前需求：
 * - 对局标识、模式、双方身份；
 * - 结果与原因；
 * - 逐步着法与每步之后的局面；
 * - 初始局面与终局局面。
 */
export function buildGameReport({
  gameId,
  mode,
  difficulty = null,
  red,
  black,
  game,
  result,
  startedAt = null,
  endedAt = new Date().toISOString(),
  review = null,
}) {
  return {
    gameId,
    mode,
    difficulty,
    red,
    black,
    result: {
      status: result.status,
      winner: result.winner ?? null,
      reason: result.reason ?? null,
    },
    initialFen: formatFen(game.stateHistory[0]),
    moves: game.moveHistory.map((move, index) => ({
      from: move.from,
      to: move.to,
      fenAfter: formatFen(game.stateHistory[index + 1]),
    })),
    finalFen: game.fen(),
    startedAt,
    endedAt,
    review,
  };
}
