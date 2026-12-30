import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../shared/rules.js';
import { repetitionCases } from '../shared/repetition-cases.js';

function playLine(fen, moves) {
  const game = new Game(fen);
  let played = 0;
  const list = moves.split(' ');
  for (const move of list) {
    if (game.status().status !== 'playing') break;
    game.move(move);
    played += 1;
  }
  return { game, played, total: list.length };
}

for (const item of repetitionCases) {
  test(`重复局面棋例：${item.name}`, () => {
    const { game, played, total } = playLine(item.fen, item.moves);
    const status = game.status();

    assert.equal(played, total, '棋例中的着法应全部走完');
    assert.equal(status.status, item.status);
    assert.equal(status.winner, item.winner);
  });
}
