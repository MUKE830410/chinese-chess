import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, generateLegalMoves, moveToUcci } from '../shared/rules.js';
import {
  DIFFICULTY_LEVELS,
  evaluatePosition,
  findBestMove,
} from '../shared/engine.js';

test('三档难度配置的搜索深度递增', () => {
  assert.equal(DIFFICULTY_LEVELS.easy.maxDepth, 2);
  assert.equal(DIFFICULTY_LEVELS.medium.maxDepth, 3);
  assert.equal(DIFFICULTY_LEVELS.hard.maxDepth, 4);
});

test('初始局面评估为 0', () => {
  assert.equal(evaluatePosition(new Game().state), 0);
});

test('三档难度都返回合法着法', () => {
  const game = new Game();
  const legal = game.legalMoves().map(moveToUcci);

  for (const difficulty of ['easy', 'medium', 'hard']) {
    const result = findBestMove(game.state, { difficulty });
    assert.ok(result.move);
    assert.ok(legal.includes(moveToUcci(result.move)));
  }
});

test('时间预算为 0 时立即返回合法着法', () => {
  const game = new Game();
  const legal = game.legalMoves().map(moveToUcci);
  const result = findBestMove(game.state, {
    difficulty: 'hard',
    timeLimitMs: 0,
  });

  assert.ok(result.move);
  assert.equal(result.depth, 0);
  assert.ok(legal.includes(moveToUcci(result.move)));
});

test('被将军时返回合法的应将着法', () => {
  const game = new Game('3k5/9/4r4/9/9/9/9/9/9/4K4 w - - 0 1');
  const legal = generateLegalMoves(game.state).map(moveToUcci);
  const result = findBestMove(game.state, { difficulty: 'medium' });

  assert.ok(result.move);
  assert.ok(legal.includes(moveToUcci(result.move)));
});
