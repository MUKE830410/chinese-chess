import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Game,
  INITIAL_FEN,
  formatFen,
  generateLegalMoves,
  isInsufficientMaterial,
  isKingInCheck,
  moveToUcci,
  parseFen,
  parseUcci,
} from '../shared/rules.js';

function legalUcci(fen) {
  return generateLegalMoves(parseFen(fen))
    .map(moveToUcci)
    .sort();
}

test('FEN 往返：初始局面', () => {
  const state = parseFen(INITIAL_FEN);
  assert.equal(formatFen(state), INITIAL_FEN);
  assert.equal(state.turn, 'w');
  assert.equal(state.board.length, 90);
});

test('FEN 非法输入会报错', () => {
  assert.throws(() => parseFen('9/9/9/9/9/9/9/9/9 w - - 0 1'), /10 行/);
  assert.throws(() => parseFen('4k4/9/9/9/9/9/9/9/9/4K4 x - - 0 1'), /行棋方/);
  assert.throws(() => parseFen('4k4/9/9/9/9/9/9/9/9/9 w - - 0 1'), /红帅/);
});

test('初始局面有 44 种合法着法，包含炮隔山打马', () => {
  const moves = legalUcci(INITIAL_FEN);
  assert.equal(moves.length, 44);
  assert.ok(moves.includes('b2b9'));
  assert.ok(moves.includes('b0c2'));
  assert.ok(moves.includes('a3a4'));
});

test('马腿被绊时不能往被挡方向走', () => {
  const moves = legalUcci('3k5/9/9/9/9/9/9/9/1P7/1N2K4 w - - 0 1');
  assert.equal(moves.length, 4);
  assert.ok(moves.includes('b0d1'));
  assert.ok(!moves.includes('b0a2'));
  assert.ok(!moves.includes('b0c2'));
});

test('将帅照面：帅不能走到与将同线且中间无子的位置', () => {
  const moves = legalUcci('3k5/9/9/9/9/9/9/9/9/1N2K4 w - - 0 1');
  assert.ok(!moves.includes('e0d0'));
  assert.ok(moves.includes('e0f0'));
});

test('象眼被塞时不能跳，且象不能过河', () => {
  const eyeBlocked = legalUcci('3k5/9/9/9/9/9/9/9/1P7/2B1K4 w - - 0 1');
  assert.ok(!eyeBlocked.includes('c0a2'));
  assert.ok(eyeBlocked.includes('c0e2'));

  const riverMoves = legalUcci('3k5/9/9/9/9/2B6/9/9/9/4K4 w - - 0 1');
  assert.ok(riverMoves.includes('c4a2'));
  assert.ok(riverMoves.includes('c4e2'));
  assert.ok(!riverMoves.includes('c4a6'));
  assert.ok(!riverMoves.includes('c4e6'));
});

test('炮：隔一个子才能吃，隔子后不能落到空位', () => {
  const moves = legalUcci('3k5/9/9/1p7/9/1P7/9/1C7/9/4K4 w - - 0 1');
  assert.ok(moves.includes('b2b3'));
  assert.ok(moves.includes('b2b6'));
  assert.ok(!moves.includes('b2b5'));
});

test('兵过河前只能前进，过河后可以横走', () => {
  const moves = legalUcci('3k5/9/9/4P4/9/9/P8/9/9/4K4 w - - 0 1');
  assert.ok(moves.includes('a3a4'));
  assert.ok(!moves.includes('a3b3'));
  assert.ok(moves.includes('e6e7'));
  assert.ok(moves.includes('e6d6'));
  assert.ok(moves.includes('e6f6'));
  assert.ok(!moves.includes('e6e5'));
});

test('被牵制的马不能动', () => {
  const moves = legalUcci('3k5/9/9/9/4r4/9/9/4N4/9/4K4 w - - 0 1');
  assert.equal(moves.length, 2);
  assert.ok(!moves.some((move) => move.startsWith('e2')));
});

test('将帅照面会牵制中间的车', () => {
  const moves = legalUcci('4k4/9/9/9/4R4/9/9/9/9/4K4 w - - 0 1');
  assert.ok(moves.includes('e5e4'));
  assert.ok(!moves.includes('e5d5'));
  assert.ok(!moves.includes('e5f5'));
});

test('绝杀、困毙、被将军状态判断正确', () => {
  const checkmate = new Game('4k4/3PRP3/9/9/9/9/9/9/9/4K4 b - - 0 1').status();
  assert.equal(checkmate.status, 'checkmate');
  assert.equal(checkmate.winner, 'w');
  assert.equal(checkmate.inCheck, true);

  const stalemate = new Game('4k4/3P1P3/9/9/9/4P4/9/9/9/4K4 b - - 0 1').status();
  assert.equal(stalemate.status, 'stalemate');
  assert.equal(stalemate.winner, 'w');
  assert.equal(stalemate.inCheck, false);

  assert.equal(
    isKingInCheck(parseFen('3k5/9/4c4/9/9/9/4P4/9/9/4K4 w - - 0 1').board, 'w'),
    true,
  );
});

test('走子会切换行棋方并记录历史', () => {
  const game = new Game();
  assert.equal(game.turn, 'w');
  game.move('b2e2');
  assert.equal(game.turn, 'b');
  assert.equal(game.moveHistory.length, 1);
  assert.equal(game.stateHistory.length, 2);
  assert.equal(game.statusHistory.length, 2);
  assert.throws(() => game.move('a0a9'), /非法着法/);
  assert.equal(game.moveHistory.length, 1);
});

test('悔棋会恢复局面、行棋方和历史', () => {
  const game = new Game();
  game.move('b2e2');
  assert.equal(game.turn, 'b');
  assert.equal(game.moveHistory.length, 1);

  const undone = game.undo();
  assert.equal(undone.color, 'w');
  assert.equal(game.turn, 'w');
  assert.equal(game.fen(), INITIAL_FEN);
  assert.equal(game.moveHistory.length, 0);
  assert.equal(game.stateHistory.length, 1);
  assert.equal(game.statusHistory.length, 1);
  assert.equal(game.status().status, 'playing');
});

test('对局结束后不能悔棋', () => {
  const game = new Game();
  game.move('b2e2');
  game.resign('w');
  assert.throws(() => game.undo(), /对局已经结束/);
});

test('重复局面三次判和', () => {
  const game = new Game('3k5/9/9/9/9/9/9/9/9/1N2K4 w - - 0 1');
  for (const move of [
    'b0a2',
    'd9d8',
    'a2b0',
    'd8d9',
    'b0a2',
    'd9d8',
    'a2b0',
    'd8d9',
  ]) {
    game.move(move);
  }
  const status = game.status();
  assert.equal(status.status, 'draw');
  assert.equal(status.reason, 'repetition');
});

test('长将判负', () => {
  const game = new Game('4k4/9/4R4/9/4P4/9/9/9/9/4K4 b - - 0 1');
  for (const move of [
    'e9d9',
    'e7d7',
    'd9e9',
    'd7e7',
    'e9d9',
    'e7d7',
    'd9e9',
    'd7e7',
  ]) {
    game.move(move);
  }
  const status = game.status();
  assert.equal(status.status, 'perpetual-check');
  assert.equal(status.winner, 'b');
  assert.equal(status.reason, 'perpetual-check');
});

test('自然限着与子力不足判和', () => {
  const game = new Game('3k5/9/9/9/9/9/9/9/9/1N2K4 w - - 119 1');
  game.move('b0a2');
  assert.equal(game.status().reason, 'natural-limit');

  assert.equal(
    isInsufficientMaterial(parseFen('3k5/9/9/9/9/9/9/9/9/4K4 w - - 0 1').board),
    true,
  );
  assert.equal(isInsufficientMaterial(parseFen(INITIAL_FEN).board), false);
});

test('自然限着：超过 10 次的将军及其应将不计入未吃子步', () => {
  const game = new Game('3k5/2R6/9/9/9/9/9/9/6r2/4K1N2 w - - 0 1');
  game.checkCounts.w = 10;
  game.noCapturePlies = 0;

  game.move('c8c9');
  assert.equal(game.checkCounts.w, 11);
  assert.equal(game.noCapturePlies, 0);
  assert.equal(game.skipNextPly, true);

  game.move('d9d8');
  assert.equal(game.noCapturePlies, 0);
  assert.equal(game.skipNextPly, false);
});

test('认输与超时产生明确结果', () => {
  const resignGame = new Game();
  assert.deepEqual(resignGame.resign('w'), {
    status: 'resigned',
    winner: 'b',
    reason: 'resignation',
  });

  const timeoutGame = new Game();
  assert.deepEqual(timeoutGame.timeout('b'), {
    status: 'timeout',
    winner: 'w',
    reason: 'timeout',
  });
});

test('终局后不能再走子', () => {
  const checkmateGame = new Game('4k4/3PRP3/9/9/9/9/9/9/9/4K4 b - - 0 1');
  assert.throws(() => checkmateGame.move('e9e8'), /对局已经结束/);

  const drawGame = new Game('3k5/9/9/9/9/9/9/9/9/1N2K4 w - - 0 1');
  for (const move of [
    'b0a2',
    'd9d8',
    'a2b0',
    'd8d9',
    'b0a2',
    'd9d8',
    'a2b0',
    'd8d9',
  ]) {
    drawGame.move(move);
  }
  assert.throws(() => drawGame.move('b0a2'), /对局已经结束/);
});

test('UCCI 坐标解析与生成', () => {
  const move = parseUcci('b2e2');
  assert.equal(moveToUcci(move), 'b2e2');
  assert.throws(() => parseUcci('z9z9'), /非法着法坐标/);
});
