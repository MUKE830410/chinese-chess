import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, generateLegalMoves, makeMove } from '../shared/rules.js';

function perft(state, depth) {
  if (depth === 0) return 1;
  const moves = generateLegalMoves(state);
  if (depth === 1) return moves.length;

  let nodes = 0;
  for (const move of moves) {
    nodes += perft(makeMove(state, move), depth - 1);
  }
  return nodes;
}

test('初始局面 perft 深度 1-3 与公开节点数一致', () => {
  const state = new Game().state;
  assert.equal(perft(state, 1), 44);
  assert.equal(perft(state, 2), 1920);
  assert.equal(perft(state, 3), 79666);
});
