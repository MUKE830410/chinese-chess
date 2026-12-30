import { Game, generateLegalMoves, moveToUcci } from '../shared/rules.js';
import { DIFFICULTY_LEVELS, findBestMove } from '../shared/engine.js';

const gamesPerLevel = Number(process.argv[2] ?? 20);
const callsPerLevel = Number(process.argv[3] ?? 20);
const levels = Object.keys(DIFFICULTY_LEVELS);

function mulberry32(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function playGame(difficulty, aiColor, seed) {
  const rng = mulberry32(seed);
  const game = new Game();
  let plies = 0;

  while (game.status().status === 'playing' && plies < 300) {
    const legal = game.legalMoves();
    if (legal.length === 0) break;

    let move;
    if (game.turn === aiColor) {
      move = findBestMove(game.state, {
        difficulty,
        rng,
        historyKeys: game.positionKeys,
      }).move;
    } else {
      move = legal[Math.floor(rng() * legal.length)];
    }

    game.move(move);
    plies += 1;
  }

  const status = game.status();
  return { winner: status.winner, plies, status };
}

let failed = 0;

console.log('引擎接口：每档连续调用');
console.log('='.repeat(60));
const initialGame = new Game();
const initialLegal = initialGame.legalMoves().map(moveToUcci);

for (const difficulty of levels) {
  let allLegal = true;
  let maxMs = 0;
  let maxDepth = 0;

  for (let index = 0; index < callsPerLevel; index += 1) {
    const started = performance.now();
    const result = findBestMove(initialGame.state, {
      difficulty,
      historyKeys: initialGame.positionKeys,
    });
    const elapsed = performance.now() - started;
    maxMs = Math.max(maxMs, elapsed);
    maxDepth = Math.max(maxDepth, result.depth);

    const legal =
      result.move && initialLegal.includes(moveToUcci(result.move));
    if (!legal) allLegal = false;
  }

  const ok = allLegal && maxMs <= 1200;
  if (!ok) failed += 1;
  console.log(
    `${DIFFICULTY_LEVELS[difficulty].label}: ${ok ? '通过' : '失败'}，` +
      `合法=${allLegal}，最大耗时=${maxMs.toFixed(0)}ms，最大深度=${maxDepth}`,
  );
}

console.log('\n对随机对手：');
console.log('='.repeat(60));

for (const difficulty of levels) {
  let wins = 0;
  let losses = 0;
  let draws = 0;

  for (let index = 0; index < gamesPerLevel; index += 1) {
    const aiColor = index % 2 === 0 ? 'w' : 'b';
    const result = playGame(difficulty, aiColor, 1000 + index);
    if (result.winner === aiColor) wins += 1;
    else if (result.winner === null) draws += 1;
    else losses += 1;
  }

  const rate = (wins / gamesPerLevel) * 100;
  const ok = rate >= 90;
  if (!ok) failed += 1;
  console.log(
    `${DIFFICULTY_LEVELS[difficulty].label}: ${ok ? '通过' : '失败'}，` +
      `胜 ${wins}，负 ${losses}，和 ${draws}，胜率 ${rate.toFixed(1)}%`,
  );
}

console.log('\n难度配置：');
console.log('='.repeat(60));
for (const difficulty of levels) {
  const level = DIFFICULTY_LEVELS[difficulty];
  console.log(
    `${level.label}: 深度 ${level.maxDepth}，时间 ${level.timeLimitMs}ms，随机率 ${level.randomness}`,
  );
}

console.log(`\n结果：${failed === 0 ? '全部通过' : `${failed} 项失败`}`);
process.exitCode = failed > 0 ? 1 : 0;
