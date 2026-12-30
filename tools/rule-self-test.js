import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  Game,
  formatFen,
  generateLegalMoves,
  makeMove,
  moveToUcci,
  parseFen,
} from '../shared/rules.js';
import { repetitionCases } from '../shared/repetition-cases.js';

const positionsPath = fileURLToPath(new URL('../shared/positions.json', import.meta.url));
const positions = JSON.parse(await readFile(positionsPath, 'utf8'));

let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`✔ ${name}`);
  } else {
    failed += 1;
    console.log(`✘ ${name}${detail ? `\n  ${detail}` : ''}`);
  }
}

function moveSet(fen) {
  return generateLegalMoves(parseFen(fen))
    .map(moveToUcci)
    .sort();
}

function sameArray(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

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

console.log('20 个固定局面校验');
console.log('='.repeat(60));

for (const position of positions) {
  const state = parseFen(position.fen);
  const roundTrip = formatFen(state) === position.fen;
  check(
    `${position.id} ${position.name}：FEN 往返`,
    roundTrip,
    `输入: ${position.fen}\n输出: ${formatFen(state)}`,
  );

  const actual = moveSet(position.fen);
  const expected = [...position.expectedMoves].sort();
  check(
    `${position.id} ${position.name}：合法着法集合（${expected.length} 个）`,
    sameArray(actual, expected),
    `期望: ${expected.join(' ')}\n实际: ${actual.join(' ')}`,
  );
}

console.log('\n特殊局面状态');
console.log('='.repeat(60));

const statusCases = [
  ['P10', 'playing', true],
  ['P11', 'checkmate', true],
  ['P12', 'stalemate', false],
  ['P14', 'playing', true],
  ['P15', 'playing', true],
  ['P16', 'playing', true],
];

for (const [id, expectedStatus, expectedCheck] of statusCases) {
  const position = positions.find((item) => item.id === id);
  const status = new Game(position.fen).status();
  check(
    `${id} ${position.name}：状态 ${expectedStatus}，将军=${expectedCheck}`,
    status.status === expectedStatus && status.inCheck === expectedCheck,
    `实际: ${JSON.stringify(status)}`,
  );
}

console.log('\n和棋与结束方式');
console.log('='.repeat(60));

{
  const game = new Game('3k5/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
  const status = game.status();
  check(
    '子力不足判和',
    status.status === 'draw' && status.reason === 'insufficient-material',
    JSON.stringify(status),
  );
}

{
  const game = new Game('3k5/9/9/9/9/9/9/9/9/1N2K4 w - - 119 1');
  game.move('b0a2');
  const status = game.status();
  check(
    '自然限着判和（120 个半回合）',
    status.status === 'draw' && status.reason === 'natural-limit',
    JSON.stringify(status),
  );
}

{
  const game = new Game('3k5/9/9/9/9/9/9/9/9/1N2K4 w - - 0 1');
  const cycle = [
    'b0a2',
    'd9d8',
    'a2b0',
    'd8d9',
    'b0a2',
    'd9d8',
    'a2b0',
    'd8d9',
  ];
  for (const move of cycle) game.move(move);
  const status = game.status();
  check(
    '三次重复局面判和',
    status.status === 'draw' && status.reason === 'repetition',
    JSON.stringify(status),
  );
}

{
  const game = new Game('4k4/9/4R4/9/4P4/9/9/9/9/4K4 b - - 0 1');
  const cycle = [
    'e9d9',
    'e7d7',
    'd9e9',
    'd7e7',
    'e9d9',
    'e7d7',
    'd9e9',
    'd7e7',
  ];
  for (const move of cycle) game.move(move);
  const status = game.status();
  check(
    '长将判负（循环中红方每步都将军）',
    status.status === 'perpetual-check' &&
      status.reason === 'perpetual-check' &&
      status.winner === 'b',
    JSON.stringify(status),
  );
}

{
  const resignGame = new Game();
  const resignStatus = resignGame.resign('w');
  check(
    '认输结束',
    resignStatus.status === 'resigned' && resignStatus.winner === 'b',
    JSON.stringify(resignStatus),
  );
}

{
  const timeoutGame = new Game();
  const timeoutStatus = timeoutGame.timeout('b');
  check(
    '超时结束',
    timeoutStatus.status === 'timeout' && timeoutStatus.winner === 'w',
    JSON.stringify(timeoutStatus),
  );
}

console.log('\n走棋规则 perft');
console.log('='.repeat(60));
{
  const start = new Game().state;
  check('perft(1) = 44', perft(start, 1) === 44);
  check('perft(2) = 1920', perft(start, 2) === 1920);
  check('perft(3) = 79666', perft(start, 3) === 79666);
}

console.log('\n局面循环棋例（Pikafish 程序规则）');
console.log('='.repeat(60));
for (const item of repetitionCases) {
  const game = new Game(item.fen);
  let played = 0;
  const list = item.moves.split(' ');
  for (const move of list) {
    if (game.status().status !== 'playing') break;
    game.move(move);
    played += 1;
  }
  const status = game.status();
  check(
    `${item.name}：${item.status}，胜者 ${item.winner ?? '无'}`,
    played === list.length &&
      status.status === item.status &&
      status.winner === item.winner,
    `实际: ${JSON.stringify(status)}，已走 ${played}/${list.length}`,
  );
}

console.log('\n' + '='.repeat(60));
console.log(`通过 ${passed} 项，失败 ${failed} 项`);

if (failed > 0) {
  process.exitCode = 1;
}
