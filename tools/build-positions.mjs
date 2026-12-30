import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { generateLegalMoves, parseFen, moveToUcci } from '../shared/rules.js';
import { positions } from './positions-source.mjs';

const result = positions.map((position) => ({
  ...position,
  expectedMoves: generateLegalMoves(parseFen(position.fen))
    .map(moveToUcci)
    .sort(),
}));

const outputPath = path.resolve('shared/positions.json');
await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
console.log(`已生成 ${result.length} 个固定局面: ${outputPath}`);
