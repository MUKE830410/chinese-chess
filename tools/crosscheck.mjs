import { Chess } from '@weshell/xiangqi.js';
import { generateLegalMoves, parseFen, moveToUcci } from '../shared/rules.js';
import { positions } from './positions-source.mjs';

let mismatches = 0;

for (const position of positions) {
  const ourMoves = generateLegalMoves(parseFen(position.fen))
    .map(moveToUcci)
    .sort();
  let oracleMoves;
  let oracleError = '';

  try {
    oracleMoves = new Chess(position.fen).moves().slice().sort();
  } catch (error) {
    oracleError = error.message;
  }

  const ours = ourMoves.join(' ');
  const theirs = oracleMoves ? oracleMoves.join(' ') : '';
  const match = oracleError === '' && ours === theirs;
  if (!match) mismatches += 1;

  console.log(
    `${position.id} ${match ? 'OK ' : 'BAD'} ${position.name} ` +
      `ours=${ourMoves.length} oracle=${oracleMoves ? oracleMoves.length : 'ERR'}`,
  );
  if (!match) {
    console.log(`  fen: ${position.fen}`);
    if (oracleError) console.log(`  oracle error: ${oracleError}`);
    console.log(`  ours:  ${ours}`);
    console.log(`  oracle:${theirs}`);
  }
}

console.log(`\nmismatches=${mismatches}/${positions.length}`);
process.exitCode = mismatches > 0 ? 1 : 0;
