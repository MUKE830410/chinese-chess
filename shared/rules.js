/**
 * 中国象棋规则引擎（纯逻辑，不依赖 DOM / 网络）。
 *
 * 坐标系：
 *   file 0..8 对应 a..i，rank 0..9 对应 0..9。
 *   rank 0 是红方底线，rank 9 是黑方底线。
 *   红方用 'w' 表示，黑方用 'b' 表示。
 *
 * 棋子字符：
 *   K/k 帅/将，A/a 仕/士，B/b 相/象，N/n 马，R/r 车，C/c 炮，P/p 兵/卒。
 *   红方用大写，黑方用小写。
 */

export const INITIAL_FEN =
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

export const BOARD_SIZE = 90;
export const DRAW_NATURAL_LIMIT_PLIES = 120;

const PIECE_CHARS = new Set('rnbakcpRNBAKCP');
const FILES = 'abcdefghi';
const ORTHOGONAL = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const DIAGONAL = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const HORSE_MOVES = [
  { dr: 2, dc: 1, legR: 1, legC: 0 },
  { dr: 2, dc: -1, legR: 1, legC: 0 },
  { dr: -2, dc: 1, legR: -1, legC: 0 },
  { dr: -2, dc: -1, legR: -1, legC: 0 },
  { dr: 1, dc: 2, legR: 0, legC: 1 },
  { dr: -1, dc: 2, legR: 0, legC: 1 },
  { dr: 1, dc: -2, legR: 0, legC: -1 },
  { dr: -1, dc: -2, legR: 0, legC: -1 },
];

export function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

export function pieceColor(piece) {
  if (!piece) return null;
  return piece === piece.toUpperCase() ? 'w' : 'b';
}

export function pieceType(piece) {
  return piece ? piece.toUpperCase() : null;
}

export function squareToCoord(square) {
  const file = square % 9;
  const rank = Math.floor(square / 9);
  return `${FILES[file]}${rank}`;
}

export function coordToSquare(coord) {
  const text = String(coord).trim().toLowerCase();
  if (!/^[a-i][0-9]$/.test(text)) {
    throw new Error(`非法坐标: ${coord}`);
  }
  const file = text.charCodeAt(0) - 97;
  const rank = Number(text[1]);
  return rank * 9 + file;
}

export function moveToUcci(move) {
  return `${squareToCoord(move.from)}${squareToCoord(move.to)}`;
}

export function parseUcci(ucci) {
  const text = String(ucci).trim().toLowerCase();
  if (!/^[a-i][0-9][a-i][0-9]$/.test(text)) {
    throw new Error(`非法着法坐标: ${ucci}`);
  }
  return {
    from: coordToSquare(text.slice(0, 2)),
    to: coordToSquare(text.slice(2, 4)),
  };
}

/**
 * 解析标准象棋 FEN。
 * 只校验结构、棋子字符、双方将帅数量；不校验局面是否来自合法对局。
 */
export function parseFen(fen) {
  if (typeof fen !== 'string' || fen.trim() === '') {
    throw new Error('FEN 必须是非空字符串');
  }

  const parts = fen.trim().split(/\s+/);
  const rows = parts[0].split('/');
  if (rows.length !== 10) {
    throw new Error('FEN 棋盘必须刚好 10 行');
  }

  const board = Array(BOARD_SIZE).fill(null);

  for (let rowIndex = 0; rowIndex < 10; rowIndex += 1) {
    const row = rows[rowIndex];
    let file = 0;

    for (const ch of row) {
      if (ch >= '1' && ch <= '9') {
        file += Number(ch);
        if (file > 9) {
          throw new Error(`FEN 第 ${rowIndex + 1} 行超过 9 列`);
        }
      } else if (PIECE_CHARS.has(ch)) {
        if (file > 8) {
          throw new Error(`FEN 第 ${rowIndex + 1} 行超过 9 列`);
        }
        const rank = 9 - rowIndex;
        board[rank * 9 + file] = ch;
        file += 1;
      } else {
        throw new Error(`FEN 含非法字符: ${ch}`);
      }
    }

    if (file !== 9) {
      throw new Error(`FEN 第 ${rowIndex + 1} 行不是 9 列`);
    }
  }

  const redKingCount = board.filter((piece) => piece === 'K').length;
  const blackKingCount = board.filter((piece) => piece === 'k').length;
  if (redKingCount !== 1 || blackKingCount !== 1) {
    throw new Error('FEN 必须恰好各有一个红帅和黑将');
  }

  const turn = parts[1] ?? 'w';
  if (turn !== 'w' && turn !== 'b') {
    throw new Error('FEN 行棋方只能是 w 或 b');
  }

  const halfmove = Number.isFinite(Number(parts[4]))
    ? Math.max(0, Number.parseInt(parts[4], 10))
    : 0;
  const fullmove = Number.isFinite(Number(parts[5]))
    ? Math.max(1, Number.parseInt(parts[5], 10))
    : 1;

  return { board, turn, halfmove, fullmove };
}

export function formatFen(state) {
  const rows = [];

  for (let rank = 9; rank >= 0; rank -= 1) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 9; file += 1) {
      const piece = state.board[rank * 9 + file];
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty > 0) {
        row += String(empty);
        empty = 0;
      }
      row += piece;
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }

  return `${rows.join('/')} ${state.turn} - - ${state.halfmove ?? 0} ${state.fullmove ?? 1}`;
}

export function positionKey(state) {
  const boardKey = state.board.map((piece) => piece ?? '.').join('');
  return `${boardKey} ${state.turn}`;
}

export function isInPalace(file, rank, color) {
  if (file < 3 || file > 5) return false;
  return color === 'w' ? rank >= 0 && rank <= 2 : rank >= 7 && rank <= 9;
}

function inBoard(file, rank) {
  return file >= 0 && file < 9 && rank >= 0 && rank < 10;
}

function isAcrossRiver(rank, color) {
  return color === 'w' ? rank >= 5 : rank <= 4;
}

function findKingSquare(board, color) {
  const king = color === 'w' ? 'K' : 'k';
  for (let square = 0; square < BOARD_SIZE; square += 1) {
    if (board[square] === king) return square;
  }
  return -1;
}

function countPiecesBetween(board, from, to) {
  const fromFile = from % 9;
  const fromRank = Math.floor(from / 9);
  const toFile = to % 9;
  const toRank = Math.floor(to / 9);

  if (fromFile !== toFile && fromRank !== toRank) {
    return -1;
  }

  let count = 0;
  if (fromRank === toRank) {
    const step = Math.sign(toFile - fromFile);
    for (let file = fromFile + step; file !== toFile; file += step) {
      if (board[fromRank * 9 + file]) count += 1;
    }
  } else {
    const step = Math.sign(toRank - fromRank);
    for (let rank = fromRank + step; rank !== toRank; rank += step) {
      if (board[rank * 9 + fromFile]) count += 1;
    }
  }
  return count;
}

function horseAttacksSquare(board, from, to) {
  const fromFile = from % 9;
  const fromRank = Math.floor(from / 9);
  const toFile = to % 9;
  const toRank = Math.floor(to / 9);
  const dr = toRank - fromRank;
  const dc = toFile - fromFile;

  if (
    !(
      (Math.abs(dr) === 2 && Math.abs(dc) === 1) ||
      (Math.abs(dr) === 1 && Math.abs(dc) === 2)
    )
  ) {
    return false;
  }

  let legFile;
  let legRank;
  if (Math.abs(dr) === 2) {
    legFile = fromFile;
    legRank = fromRank + Math.sign(dr);
  } else {
    legFile = fromFile + Math.sign(dc);
    legRank = fromRank;
  }

  return board[legRank * 9 + legFile] === null;
}

/**
 * 判断 from 上的棋子是否攻击 to。
 * 这是“攻击”判定，不是“能不能走”：例如炮隔山打将算攻击。
 */
function pieceAttacksSquare(board, from, to) {
  if (from === to) return false;
  const piece = board[from];
  if (!piece) return false;

  const type = pieceType(piece);
  const color = pieceColor(piece);
  const fromFile = from % 9;
  const fromRank = Math.floor(from / 9);
  const toFile = to % 9;
  const toRank = Math.floor(to / 9);
  const dr = toRank - fromRank;
  const dc = toFile - fromFile;

  switch (type) {
    case 'R': {
      if (fromFile !== toFile && fromRank !== toRank) return false;
      return countPiecesBetween(board, from, to) === 0;
    }
    case 'C': {
      if (fromFile !== toFile && fromRank !== toRank) return false;
      return countPiecesBetween(board, from, to) === 1;
    }
    case 'N':
      return horseAttacksSquare(board, from, to);
    case 'P': {
      const forward = color === 'w' ? 1 : -1;
      if (dr === forward && dc === 0) return true;
      return isAcrossRiver(fromRank, color) && dr === 0 && Math.abs(dc) === 1;
    }
    case 'K': {
      if (Math.abs(dr) + Math.abs(dc) === 1 && isInPalace(toFile, toRank, color)) {
        return true;
      }
      const target = board[to];
      if (target && pieceType(target) === 'K' && dc === 0) {
        return countPiecesBetween(board, from, to) === 0;
      }
      return false;
    }
    case 'A':
      return Math.abs(dr) === 1 && Math.abs(dc) === 1 && isInPalace(toFile, toRank, color);
    case 'B': {
      if (Math.abs(dr) !== 2 || Math.abs(dc) !== 2) return false;
      if (isAcrossRiver(toRank, color)) return false;
      const eyeFile = fromFile + dc / 2;
      const eyeRank = fromRank + dr / 2;
      return board[eyeRank * 9 + eyeFile] === null;
    }
    default:
      return false;
  }
}

export function isSquareAttacked(board, target, byColor) {
  for (let from = 0; from < BOARD_SIZE; from += 1) {
    const piece = board[from];
    if (!piece || pieceColor(piece) !== byColor) continue;
    if (pieceAttacksSquare(board, from, target)) return true;
  }
  return false;
}

export function isKingInCheck(board, color) {
  const kingSquare = findKingSquare(board, color);
  if (kingSquare === -1) return false;
  return isSquareAttacked(board, kingSquare, oppositeColor(color));
}

function addMove(moves, board, from, to) {
  if (!inBoard(to % 9, Math.floor(to / 9))) return;
  const piece = board[from];
  const target = board[to];
  if (!piece) return;
  if (target && pieceColor(target) === pieceColor(piece)) return;
  if (target && pieceType(target) === 'K') return;
  moves.push({ from, to, piece, captured: target ?? null });
}

export function generatePseudoMoves(state) {
  const { board, turn } = state;
  const moves = [];

  for (let from = 0; from < BOARD_SIZE; from += 1) {
    const piece = board[from];
    if (!piece || pieceColor(piece) !== turn) continue;

    const type = pieceType(piece);
    const file = from % 9;
    const rank = Math.floor(from / 9);

    switch (type) {
      case 'K': {
        for (const [dr, dc] of ORTHOGONAL) {
          const nr = rank + dr;
          const nc = file + dc;
          if (isInPalace(nc, nr, turn)) addMove(moves, board, from, nr * 9 + nc);
        }
        break;
      }
      case 'A': {
        for (const [dr, dc] of DIAGONAL) {
          const nr = rank + dr;
          const nc = file + dc;
          if (isInPalace(nc, nr, turn)) addMove(moves, board, from, nr * 9 + nc);
        }
        break;
      }
      case 'B': {
        for (const [dr, dc] of DIAGONAL) {
          const nr = rank + dr * 2;
          const nc = file + dc * 2;
          if (!inBoard(nc, nr)) continue;
          if (isAcrossRiver(nr, turn)) continue;
          const eyeRank = rank + dr;
          const eyeFile = file + dc;
          if (board[eyeRank * 9 + eyeFile] !== null) continue;
          addMove(moves, board, from, nr * 9 + nc);
        }
        break;
      }
      case 'N': {
        for (const offset of HORSE_MOVES) {
          const nr = rank + offset.dr;
          const nc = file + offset.dc;
          const legRank = rank + offset.legR;
          const legFile = file + offset.legC;
          if (!inBoard(nc, nr)) continue;
          if (board[legRank * 9 + legFile] !== null) continue;
          addMove(moves, board, from, nr * 9 + nc);
        }
        break;
      }
      case 'R': {
        for (const [dr, dc] of ORTHOGONAL) {
          let nr = rank + dr;
          let nc = file + dc;
          while (inBoard(nc, nr)) {
            const target = nr * 9 + nc;
            addMove(moves, board, from, target);
            if (board[target] !== null) break;
            nr += dr;
            nc += dc;
          }
        }
        break;
      }
      case 'C': {
        for (const [dr, dc] of ORTHOGONAL) {
          let nr = rank + dr;
          let nc = file + dc;
          let screenSeen = false;

          while (inBoard(nc, nr)) {
            const target = nr * 9 + nc;
            const occupied = board[target] !== null;

            if (!occupied) {
              if (!screenSeen) addMove(moves, board, from, target);
            } else if (!screenSeen) {
              screenSeen = true;
            } else {
              addMove(moves, board, from, target);
              break;
            }

            nr += dr;
            nc += dc;
          }
        }
        break;
      }
      case 'P': {
        const forward = turn === 'w' ? 1 : -1;
        const nr = rank + forward;
        if (inBoard(file, nr)) addMove(moves, board, from, nr * 9 + file);

        if (isAcrossRiver(rank, turn)) {
          for (const dc of [-1, 1]) {
            const nc = file + dc;
            if (inBoard(nc, rank)) addMove(moves, board, from, rank * 9 + nc);
          }
        }
        break;
      }
      default:
        break;
    }
  }

  return moves;
}

export function applyMoveToBoard(board, move) {
  const piece = board[move.from];
  if (!piece) {
    throw new Error(`起点没有棋子: ${squareToCoord(move.from)}`);
  }
  const next = board.slice();
  next[move.from] = null;
  next[move.to] = piece;
  return next;
}

export function generateLegalMoves(state) {
  const legal = [];
  for (const move of generatePseudoMoves(state)) {
    const board = applyMoveToBoard(state.board, move);
    if (!isKingInCheck(board, state.turn)) {
      legal.push(move);
    }
  }
  return legal;
}

export function makeMove(state, move) {
  const captured = state.board[move.to] ?? null;
  const board = applyMoveToBoard(state.board, move);
  const turn = oppositeColor(state.turn);
  const halfmove = captured ? 0 : (state.halfmove ?? 0) + 1;
  const fullmove =
    state.turn === 'b' ? (state.fullmove ?? 1) + 1 : (state.fullmove ?? 1);

  return { board, turn, halfmove, fullmove };
}

export function isInsufficientMaterial(board) {
  const attackingPieces = new Set(['R', 'N', 'C', 'P']);
  return !board.some((piece) => piece && attackingPieces.has(pieceType(piece)));
}

function legalMovesForSide(board, side) {
  return generateLegalMoves({
    board,
    turn: side,
    halfmove: 0,
    fullmove: 1,
  });
}

/**
 * 判断一个合法吃子着法是否构成“捉”。
 *
 * 依据 Pikafish《中国象棋程序竞赛规则》的局面循环规则：
 * - 帅（将）和兵（卒）不能作为捉子方；
 * - 未过河兵（卒）不能被捉；
 * - 同类互捉不算捉；
 * - 吃子后捉子方会被对方吃回，一般不算捉；
 *   但马/炮吃车、士/相吃马/炮/车例外。
 */
function isChaseAttack(board, move, opponentLegalMoves) {
  const attacker = board[move.from];
  const victim = board[move.to];
  if (!attacker || !victim) return false;

  const attackerType = pieceType(attacker);
  const victimType = pieceType(victim);
  const victimColor = pieceColor(victim);

  if (attackerType === 'K' || attackerType === 'P') return false;
  if (victimType === 'K') return false;

  if (
    victimType === 'P' &&
    !isAcrossRiver(Math.floor(move.to / 9), victimColor)
  ) {
    return false;
  }

  if (attackerType === victimType) {
    const victimCanCaptureAttacker = opponentLegalMoves.some(
      (opponentMove) =>
        opponentMove.from === move.to && opponentMove.to === move.from,
    );
    if (victimCanCaptureAttacker) return false;
  }

  const boardAfterCapture = applyMoveToBoard(board, move);
  const opponentMovesAfterCapture = legalMovesForSide(
    boardAfterCapture,
    victimColor,
  );
  const attackerIsAttacked = opponentMovesAfterCapture.some(
    (opponentMove) => opponentMove.to === move.to && opponentMove.captured,
  );

  if (attackerIsAttacked) {
    const goodExchange =
      ((attackerType === 'N' || attackerType === 'C') && victimType === 'R') ||
      ((attackerType === 'A' || attackerType === 'B') &&
        (victimType === 'N' || victimType === 'C' || victimType === 'R'));
    if (!goodExchange) return false;
  }

  return true;
}

function chaseVictims(board, side, idAt) {
  const opponent = oppositeColor(side);
  const legalMoves = legalMovesForSide(board, side);
  const opponentLegalMoves = legalMovesForSide(board, opponent);
  const victims = new Set();

  for (const move of legalMoves) {
    if (!move.captured) continue;
    if (!isChaseAttack(board, move, opponentLegalMoves)) continue;
    const victimId = idAt[move.to];
    if (victimId !== null && victimId !== undefined) {
      victims.add(victimId);
    }
  }

  return victims;
}

/**
 * 判定三局面循环的胜负/和棋。
 *
 * 采用 Pikafish《中国象棋程序竞赛规则》的重复局面判定：
 * - 循环序列内，双方每步都将军 = 长将；
 * - 不存在任何将军着法时，某一方每一步都捉同一个子，且对方每一步都让该子逃捉 = 长捉；
 * - 违规等级：长将(2) > 长捉(1) > 允许循环(0)，等级高的一方判负，相同判和。
 *
 * 返回 null 表示还没有形成三局面循环。
 */
export function judgeRepetition(states, moves, positionKeys) {
  const currentKey = positionKeys[positionKeys.length - 1];
  const occurrences = [];
  for (let i = 0; i < positionKeys.length; i += 1) {
    if (positionKeys[i] === currentKey) occurrences.push(i);
  }
  if (occurrences.length < 3) return null;

  const start = occurrences[0];
  const end = occurrences[occurrences.length - 1];
  const cycleMoves = moves.slice(start, end);
  const movesByColor = {
    w: [],
    b: [],
  };

  for (let i = 0; i < cycleMoves.length; i += 1) {
    movesByColor[cycleMoves[i].color].push(i);
  }

  const longCheck = {
    w:
      movesByColor.w.length > 0 &&
      movesByColor.w.every((index) => cycleMoves[index].gaveCheck),
    b:
      movesByColor.b.length > 0 &&
      movesByColor.b.every((index) => cycleMoves[index].gaveCheck),
  };

  const hasAnyCheck = cycleMoves.some((move) => move.gaveCheck);

  // 循环序列中出现任何将军，就不存在“捉”；只按长将判断。
  if (hasAnyCheck) {
    if (longCheck.w && longCheck.b) {
      return { status: 'draw', winner: null, reason: 'repetition' };
    }
    if (longCheck.w) {
      return {
        status: 'perpetual-check',
        winner: 'b',
        reason: 'perpetual-check',
      };
    }
    if (longCheck.b) {
      return {
        status: 'perpetual-check',
        winner: 'w',
        reason: 'perpetual-check',
      };
    }
    return { status: 'draw', winner: null, reason: 'repetition' };
  }

  // 没有将军时，才需要判断长捉。
  const idAt = new Array(BOARD_SIZE).fill(null);
  let nextId = 0;
  const startBoard = states[start].board;
  for (let square = 0; square < BOARD_SIZE; square += 1) {
    if (startBoard[square]) {
      idAt[square] = nextId;
      nextId += 1;
    }
  }

  const chaseSets = { w: [], b: [] };

  for (let i = 0; i < cycleMoves.length; i += 1) {
    const move = cycleMoves[i];
    const movedId = idAt[move.from];
    idAt[move.from] = null;
    idAt[move.to] = movedId;

    const boardAfter = states[start + i + 1].board;
    chaseSets.w[i] = chaseVictims(boardAfter, 'w', idAt);
    chaseSets.b[i] = chaseVictims(boardAfter, 'b', idAt);
  }

  const longChase = { w: false, b: false };

  for (const side of ['w', 'b']) {
    const other = oppositeColor(side);
    const ownMoves = movesByColor[side];
    const otherMoves = movesByColor[other];
    if (ownMoves.length === 0 || otherMoves.length === 0) continue;

    let common = null;
    for (const index of ownMoves) {
      const set = chaseSets[side][index];
      if (common === null) {
        common = new Set(set);
      } else {
        for (const id of [...common]) {
          if (!set.has(id)) common.delete(id);
        }
      }
    }

    if (!common || common.size === 0) continue;

    for (const victim of common) {
      const escapedEveryTime = otherMoves.every(
        (index) => !chaseSets[side][index].has(victim),
      );
      if (escapedEveryTime) {
        longChase[side] = true;
        break;
      }
    }
  }

  const level = (side) => (longCheck[side] ? 2 : longChase[side] ? 1 : 0);
  const levelW = level('w');
  const levelB = level('b');

  if (levelW > levelB) {
    return {
      status: levelW === 2 ? 'perpetual-check' : 'perpetual-chase',
      winner: 'b',
      reason: levelW === 2 ? 'perpetual-check' : 'perpetual-chase',
    };
  }

  if (levelB > levelW) {
    return {
      status: levelB === 2 ? 'perpetual-check' : 'perpetual-chase',
      winner: 'w',
      reason: levelB === 2 ? 'perpetual-check' : 'perpetual-chase',
    };
  }

  return { status: 'draw', winner: null, reason: 'repetition' };
}

function cloneState(state) {
  return {
    board: state.board.slice(),
    turn: state.turn,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
  };
}

function findLegalMove(legalMoves, moveInput) {
  if (typeof moveInput === 'string') {
    const target = moveInput.trim().toLowerCase();
    return legalMoves.find((move) => moveToUcci(move) === target) ?? null;
  }

  if (!moveInput || moveInput.from === undefined || moveInput.to === undefined) {
    return null;
  }

  return (
    legalMoves.find(
      (move) => move.from === moveInput.from && move.to === moveInput.to,
    ) ?? null
  );
}

/**
 * 一局棋的规则状态，负责记录历史、重复局面、长将、自然限着和子力不足。
 */
export class Game {
  constructor(fen = INITIAL_FEN) {
    this.load(fen);
  }

  load(fen) {
    this.state = parseFen(fen);
    this.stateHistory = [cloneState(this.state)];
    this.moveHistory = [];
    this.positionKeys = [positionKey(this.state)];
    this.positionCounts = new Map([[this.positionKeys[0], 1]]);
    this.result = null;
    this.noCapturePlies = this.state.halfmove ?? 0;
    this.checkCounts = { w: 0, b: 0 };
    this.skipNextPly = false;
    this.limitHistory = [this._limitSnapshot()];
    this.statusHistory = [this.status()];
    return this;
  }

  get board() {
    return this.state.board;
  }

  get turn() {
    return this.state.turn;
  }

  get halfmove() {
    return this.state.halfmove;
  }

  get fullmove() {
    return this.state.fullmove;
  }

  fen() {
    return formatFen(this.state);
  }

  legalMoves() {
    return generateLegalMoves(this.state);
  }

  _limitSnapshot() {
    return {
      noCapturePlies: this.noCapturePlies,
      checkCounts: { ...this.checkCounts },
      skipNextPly: this.skipNextPly,
    };
  }

  _updateNaturalLimit(mover, move, gaveCheck) {
    if (move.captured) {
      this.noCapturePlies = 0;
      this.checkCounts = { w: 0, b: 0 };
      this.skipNextPly = false;
      return;
    }

    const isResponseToOverLimitCheck = this.skipNextPly;
    let currentCheckOverLimit = false;

    if (gaveCheck) {
      this.checkCounts[mover] += 1;
      currentCheckOverLimit = this.checkCounts[mover] > 10;
    }

    if (!isResponseToOverLimitCheck && !currentCheckOverLimit) {
      this.noCapturePlies += 1;
    }

    this.skipNextPly = currentCheckOverLimit;
  }

  status() {
    const inCheck = isKingInCheck(this.state.board, this.state.turn);

    if (this.result) {
      return { ...this.result, inCheck };
    }

    const moves = generateLegalMoves(this.state);
    if (moves.length === 0) {
      return {
        status: inCheck ? 'checkmate' : 'stalemate',
        winner: oppositeColor(this.state.turn),
        reason: inCheck ? 'checkmate' : 'stalemate',
        inCheck,
      };
    }

    const repetition = this._detectRepetition();
    if (repetition) return { ...repetition, inCheck };

    if (isInsufficientMaterial(this.state.board)) {
      return {
        status: 'draw',
        winner: null,
        reason: 'insufficient-material',
        inCheck,
      };
    }

    if (this.noCapturePlies >= DRAW_NATURAL_LIMIT_PLIES) {
      return {
        status: 'draw',
        winner: null,
        reason: 'natural-limit',
        inCheck,
      };
    }

    return {
      status: 'playing',
      winner: null,
      reason: null,
      inCheck,
    };
  }

  move(moveInput) {
    if (this.result) {
      throw new Error('对局已经结束');
    }

    const currentStatus = this.status();
    if (currentStatus.status !== 'playing') {
      throw new Error('对局已经结束');
    }

    const legalMoves = this.legalMoves();
    const move = findLegalMove(legalMoves, moveInput);
    if (!move) {
      throw new Error('非法着法');
    }

    const mover = this.state.turn;
    const newState = makeMove(this.state, move);
    const gaveCheck = isKingInCheck(newState.board, newState.turn);

    this._updateNaturalLimit(mover, move, gaveCheck);
    newState.halfmove = this.noCapturePlies;
    this.limitHistory.push(this._limitSnapshot());

    this.state = newState;
    this.stateHistory.push(cloneState(newState));
    this.moveHistory.push({ ...move, color: mover, gaveCheck });

    const key = positionKey(newState);
    this.positionKeys.push(key);
    this.positionCounts.set(key, (this.positionCounts.get(key) ?? 0) + 1);

    const status = this.status();
    this.statusHistory.push(status);
    return { move, status };
  }

  undo() {
    if (this.moveHistory.length === 0) return null;
    if (this.status().status !== 'playing') {
      throw new Error('对局已经结束，不能悔棋');
    }

    const undone = this.moveHistory.pop();
    this.stateHistory.pop();
    this.statusHistory.pop();
    this.positionKeys.pop();
    this.state = this.stateHistory[this.stateHistory.length - 1];
    const limit = this.limitHistory.pop();
    this.noCapturePlies = limit.noCapturePlies;
    this.checkCounts = { ...limit.checkCounts };
    this.skipNextPly = limit.skipNextPly;

    this.positionCounts = new Map();
    for (const key of this.positionKeys) {
      this.positionCounts.set(key, (this.positionCounts.get(key) ?? 0) + 1);
    }

    return undone;
  }

  resign(color) {
    if (this.result) return { ...this.result };
    if (color !== 'w' && color !== 'b') {
      throw new Error('颜色只能是 w 或 b');
    }
    this.result = {
      status: 'resigned',
      winner: oppositeColor(color),
      reason: 'resignation',
    };
    return { ...this.result };
  }

  timeout(color) {
    if (this.result) return { ...this.result };
    if (color !== 'w' && color !== 'b') {
      throw new Error('颜色只能是 w 或 b');
    }
    this.result = {
      status: 'timeout',
      winner: oppositeColor(color),
      reason: 'timeout',
    };
    return { ...this.result };
  }

  _detectRepetition() {
    const key = this.positionKeys[this.positionKeys.length - 1];
    if ((this.positionCounts.get(key) ?? 0) < 3) return null;
    return judgeRepetition(this.stateHistory, this.moveHistory, this.positionKeys);
  }
}
