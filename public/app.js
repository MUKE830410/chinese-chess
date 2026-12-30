import {
  Game,
  oppositeColor,
  pieceColor,
  pieceType,
  squareToCoord,
} from '/shared/rules.js';

const TIME_CONTROL_SECONDS = 10 * 60;
const LOW_TIME_SECONDS = 30;

const COLOR_NAMES = { w: '红方', b: '黑方' };
const PIECE_LABELS = {
  w: { K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵' },
  b: { K: '将', A: '士', B: '象', N: '馬', R: '車', C: '砲', P: '卒' },
};

const boardEl = document.querySelector('#board');
const messageEl = document.querySelector('#message');
const reviewBarEl = document.querySelector('#review-bar');
const backToLiveButton = document.querySelector('#back-to-live');
const newGameButton = document.querySelector('#new-game');
const restartGameButton = document.querySelector('#restart-game');
const resignGameButton = document.querySelector('#resign-game');
const statusChipEl = document.querySelector('#status-chip');
const statusDetailEl = document.querySelector('#status-detail');
const clockWEl = document.querySelector('#clock-w');
const clockBEl = document.querySelector('#clock-b');
const timeWEl = document.querySelector('#time-w');
const timeBEl = document.querySelector('#time-b');
const moveListEl = document.querySelector('#move-list');
const resultModalEl = document.querySelector('#result-modal');
const resultTextEl = document.querySelector('#result-text');
const resultReasonEl = document.querySelector('#result-reason');
const resultCloseButton = document.querySelector('#result-close');
const resultNewButton = document.querySelector('#result-new');

const squareButtons = Array(90).fill(null);

let game = new Game();
let lastStatus = game.status();
let selectedSquare = null;
let legalMovesByTarget = new Map();
let reviewIndex = null;
let clocks = { w: TIME_CONTROL_SECONDS, b: TIME_CONTROL_SECONDS };
let clockStarted = false;
let lastTick = 0;
let resultShown = false;

function isReviewing() {
  return reviewIndex !== null;
}

function displayedState() {
  return isReviewing() ? game.stateHistory[reviewIndex] : game.state;
}

function displayedStatus() {
  return isReviewing() ? game.statusHistory[reviewIndex] : lastStatus;
}

function squarePosition(square) {
  const file = square % 9;
  const rank = Math.floor(square / 9);
  const x = 50 + file * 100;
  const y = 50 + (9 - rank) * 100;
  return {
    left: `${(x / 900) * 100}%`,
    top: `${(y / 1000) * 100}%`,
  };
}

function createSvgElement(name) {
  return document.createElementNS('http://www.w3.org/2000/svg', name);
}

function addLine(svg, x1, y1, x2, y2, className = '') {
  const line = createSvgElement('line');
  line.setAttribute('x1', String(x1));
  line.setAttribute('y1', String(y1));
  line.setAttribute('x2', String(x2));
  line.setAttribute('y2', String(y2));
  if (className) line.setAttribute('class', className);
  svg.append(line);
}

function addPawnMark(svg, x, y) {
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const px = x + sx * 18;
    const py = y + sy * 18;
    const path = createSvgElement('path');
    path.setAttribute('class', 'pawn-mark');
    path.setAttribute('d', `M ${px} ${py} h ${-sx * 10} M ${px} ${py} v ${-sy * 10}`);
    svg.append(path);
  }
}

function buildBoardSvg() {
  const svg = createSvgElement('svg');
  svg.setAttribute('class', 'board-lines');
  svg.setAttribute('viewBox', '0 0 900 1000');
  svg.setAttribute('aria-hidden', 'true');

  for (let rank = 0; rank < 10; rank += 1) {
    const y = 50 + (9 - rank) * 100;
    addLine(svg, 50, y, 850, y);
  }

  for (let file = 0; file < 9; file += 1) {
    const x = 50 + file * 100;
    if (file === 0 || file === 8) {
      addLine(svg, x, 50, x, 950);
    } else {
      addLine(svg, x, 50, x, 450);
      addLine(svg, x, 550, x, 950);
    }
  }

  addLine(svg, 350, 950, 550, 750, 'diagonal');
  addLine(svg, 550, 950, 350, 750, 'diagonal');
  addLine(svg, 350, 50, 550, 250, 'diagonal');
  addLine(svg, 550, 50, 350, 250, 'diagonal');

  for (const [text, x] of [
    ['楚 河', 230],
    ['汉 界', 670],
  ]) {
    const label = createSvgElement('text');
    label.setAttribute('class', 'river-text');
    label.setAttribute('x', String(x));
    label.setAttribute('y', '520');
    label.setAttribute('text-anchor', 'middle');
    label.textContent = text;
    svg.append(label);
  }

  for (const rank of [3, 6]) {
    for (const file of [0, 2, 4, 6, 8]) {
      addPawnMark(svg, 50 + file * 100, 50 + (9 - rank) * 100);
    }
  }

  return svg;
}

function buildBoard() {
  boardEl.replaceChildren(buildBoardSvg());

  const squaresLayer = document.createElement('div');
  squaresLayer.className = 'squares';

  for (let square = 0; square < 90; square += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'square';
    button.dataset.square = String(square);

    const position = squarePosition(square);
    button.style.left = position.left;
    button.style.top = position.top;
    button.addEventListener('click', () => handleSquareClick(square));

    squareButtons[square] = button;
    squaresLayer.append(button);
  }

  boardEl.append(squaresLayer);
}

function formatClock(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function describeStatus(status, turn, reviewing) {
  const prefix = reviewing ? '回看 · ' : '';
  const turnName = COLOR_NAMES[turn];
  const winnerName = status.winner ? COLOR_NAMES[status.winner] : null;
  const loserName = status.winner ? COLOR_NAMES[oppositeColor(status.winner)] : null;

  switch (status.status) {
    case 'playing':
      return {
        chip: `${prefix}${status.inCheck ? `${turnName}被将军` : `${turnName}走棋`}`,
        detail: status.inCheck
          ? `${turnName}被将军，必须应将。`
          : `轮到${turnName}走棋。`,
        tone: status.inCheck ? 'check' : 'turn',
        resultText: '',
        resultReason: '',
      };
    case 'checkmate':
      return {
        chip: `${prefix}${winnerName}胜 · 绝杀`,
        detail: `${loserName}被将死，${winnerName}获胜。`,
        tone: 'over',
        resultText: `${winnerName}胜`,
        resultReason: `绝杀：${loserName}被将死`,
      };
    case 'stalemate':
      return {
        chip: `${prefix}${winnerName}胜 · 困毙`,
        detail: `${loserName}无子可走（困毙），${winnerName}获胜。`,
        tone: 'over',
        resultText: `${winnerName}胜`,
        resultReason: `困毙：${loserName}无子可走`,
      };
    case 'perpetual-check':
      return {
        chip: `${prefix}${winnerName}胜 · 长将`,
        detail: `${loserName}长将判负，${winnerName}获胜。`,
        tone: 'over',
        resultText: `${winnerName}胜`,
        resultReason: `长将：${loserName}长将判负`,
      };
    case 'resigned':
      return {
        chip: `${prefix}${winnerName}胜 · 认输`,
        detail: `${loserName}认输，${winnerName}获胜。`,
        tone: 'over',
        resultText: `${winnerName}胜`,
        resultReason: `认输：${loserName}认输`,
      };
    case 'timeout':
      return {
        chip: `${prefix}${winnerName}胜 · 超时`,
        detail: `${loserName}超时判负，${winnerName}获胜。`,
        tone: 'over',
        resultText: `${winnerName}胜`,
        resultReason: `超时：${loserName}超时判负`,
      };
    case 'draw': {
      const reasonText =
        {
          'insufficient-material': '子力不足',
          'natural-limit': '自然限着',
          repetition: '三次重复局面',
        }[status.reason] ?? status.reason;
      return {
        chip: `${prefix}和棋`,
        detail: `和棋：${reasonText}。`,
        tone: 'draw',
        resultText: '和棋',
        resultReason: reasonText,
      };
    }
    default:
      return {
        chip: `${prefix}对局进行中`,
        detail: '',
        tone: 'turn',
        resultText: '',
        resultReason: '',
      };
  }
}

function renderBoard() {
  const state = displayedState();
  const reviewing = isReviewing();
  const lastMove = reviewing
    ? reviewIndex > 0
      ? game.moveHistory[reviewIndex - 1]
      : null
    : game.moveHistory.length > 0
      ? game.moveHistory[game.moveHistory.length - 1]
      : null;

  boardEl.classList.toggle('read-only', reviewing);

  for (let square = 0; square < 90; square += 1) {
    const button = squareButtons[square];
    if (!button) continue;

    const piece = state.board[square];
    const coord = squareToCoord(square);

    button.replaceChildren();
    button.classList.toggle('has-piece', Boolean(piece));
    button.classList.toggle('selected', !reviewing && selectedSquare === square);

    const legal = !reviewing && legalMovesByTarget.has(square);
    button.classList.toggle('legal', legal);
    button.classList.toggle(
      'capture',
      legal && Boolean(legalMovesByTarget.get(square)?.captured),
    );
    button.classList.toggle(
      'last-move',
      Boolean(lastMove && (lastMove.from === square || lastMove.to === square)),
    );

    if (piece) {
      const color = pieceColor(piece);
      const label = PIECE_LABELS[color][pieceType(piece)] ?? piece;
      const span = document.createElement('span');
      span.className = `piece ${color}`;
      const mainLabel = document.createElement('span');
      mainLabel.className = 'piece-main';
      mainLabel.textContent = label;
      const sideLabel = document.createElement('span');
      sideLabel.className = 'piece-side';
      sideLabel.textContent = color === 'w' ? '红' : '黑';
      span.append(mainLabel, sideLabel);
      button.append(span);
      button.setAttribute(
        'aria-label',
        `${COLOR_NAMES[color]}${label} ${coord}${reviewing ? '（回看）' : ''}`,
      );
    } else {
      button.setAttribute('aria-label', `空位 ${coord}${reviewing ? '（回看）' : ''}`);
    }

    button.setAttribute('aria-pressed', selectedSquare === square && !reviewing ? 'true' : 'false');
    button.setAttribute('aria-disabled', reviewing ? 'true' : 'false');
  }
}

function renderStatus() {
  const status = displayedStatus();
  const { turn } = displayedState();
  const info = describeStatus(status, turn, isReviewing());

  statusChipEl.textContent = info.chip;
  statusChipEl.className = `status-chip ${info.tone}`;
  statusDetailEl.textContent = info.detail;
}

function renderClocks() {
  const live = !isReviewing();
  const playing = lastStatus.status === 'playing';
  const running = live && playing && clockStarted;

  timeWEl.textContent = formatClock(clocks.w);
  timeBEl.textContent = formatClock(clocks.b);

  clockWEl.classList.toggle('active', running && game.turn === 'w');
  clockBEl.classList.toggle('active', running && game.turn === 'b');
  clockWEl.classList.toggle('low', clocks.w < LOW_TIME_SECONDS);
  clockBEl.classList.toggle('low', clocks.b < LOW_TIME_SECONDS);
}

function renderMoves() {
  moveListEl.replaceChildren();

  const initialItem = document.createElement('li');
  const initialButton = document.createElement('button');
  initialButton.type = 'button';
  initialButton.className = `move-item${reviewIndex === 0 ? ' active' : ''}`;
  initialButton.dataset.review = '0';
  initialButton.textContent = '初始局面';
  initialItem.append(initialButton);
  moveListEl.append(initialItem);

  game.moveHistory.forEach((move, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `move-item${reviewIndex === index + 1 ? ' active' : ''}`;
    button.dataset.review = String(index + 1);

    const number = document.createElement('span');
    number.className = 'move-num';
    number.textContent = `${index + 1}.`;

    const label = PIECE_LABELS[move.color][pieceType(move.piece)] ?? move.piece;
    const captured = move.captured
      ? ` × ${PIECE_LABELS[pieceColor(move.captured)][pieceType(move.captured)]}`
      : '';
    button.append(
      number,
      `${COLOR_NAMES[move.color]} ${label} ${squareToCoord(move.from)}→${squareToCoord(move.to)}${captured}`,
    );

    item.append(button);
    moveListEl.append(item);
  });

  const active = moveListEl.querySelector('.move-item.active');
  if (active) {
    active.scrollIntoView({ block: 'nearest' });
  } else {
    moveListEl.scrollTop = moveListEl.scrollHeight;
  }
}

function renderAll() {
  renderBoard();
  renderStatus();
  renderClocks();
  renderMoves();
  reviewBarEl.hidden = !isReviewing();
}

function setMessage(text) {
  messageEl.textContent = text;
}

function showResultIfNeeded() {
  if (resultShown || !lastStatus || lastStatus.status === 'playing') return;
  resultShown = true;

  const info = describeStatus(lastStatus, game.turn, false);
  resultTextEl.textContent = info.resultText;
  resultReasonEl.textContent = info.resultReason;
  resultModalEl.hidden = false;
  resultCloseButton.focus();
}

function hideResult() {
  resultModalEl.hidden = true;
}

function settleClock() {
  if (!clockStarted || isReviewing()) return;
  if (lastStatus.status !== 'playing') return;

  const now = Date.now();
  if (!lastTick) {
    lastTick = now;
    return;
  }

  const elapsed = (now - lastTick) / 1000;
  lastTick = now;
  if (elapsed <= 0) return;

  const side = game.turn;
  clocks[side] = Math.max(0, clocks[side] - elapsed);

  if (clocks[side] <= 0) {
    clocks[side] = 0;
    game.timeout(side);
    lastStatus = game.status();
    clockStarted = false;
    selectedSquare = null;
    legalMovesByTarget.clear();
    setMessage(`${COLOR_NAMES[side]}超时，${COLOR_NAMES[oppositeColor(side)]}获胜。`);
    renderAll();
    showResultIfNeeded();
    return;
  }

  renderClocks();
}

function startNewGame() {
  game = new Game();
  lastStatus = game.status();
  selectedSquare = null;
  legalMovesByTarget.clear();
  reviewIndex = null;
  clocks = { w: TIME_CONTROL_SECONDS, b: TIME_CONTROL_SECONDS };
  clockStarted = false;
  lastTick = 0;
  resultShown = false;

  hideResult();
  setMessage('请选择红方棋子开始；第一步走后开始计时。');
  renderAll();
}

function selectSquare(square) {
  selectedSquare = square;
  legalMovesByTarget.clear();

  for (const move of game.legalMoves()) {
    if (move.from === square) {
      legalMovesByTarget.set(move.to, move);
    }
  }

  const piece = game.board[square];
  const label = PIECE_LABELS[pieceColor(piece)][pieceType(piece)] ?? piece;

  if (legalMovesByTarget.size === 0) {
    setMessage(`${COLOR_NAMES[pieceColor(piece)]}${label} 当前没有合法着法。`);
  } else {
    setMessage('选择绿色高亮的落点走子；再点一次己方棋子可切换。');
  }

  renderBoard();
}

function performMove(move) {
  settleClock();
  if (lastStatus.status !== 'playing') return;

  try {
    const result = game.move(move);
    if (!clockStarted) {
      clockStarted = true;
    }
    lastTick = Date.now();
    lastStatus = result.status;
    selectedSquare = null;
    legalMovesByTarget.clear();
    setMessage('');
    renderAll();
    showResultIfNeeded();
  } catch (error) {
    setMessage(error.message);
  }
}

function handleSquareClick(square) {
  if (isReviewing()) {
    setMessage('正在回看历史局面，点击“返回当前局面”后才能继续走子。');
    return;
  }

  settleClock();
  if (lastStatus.status !== 'playing') return;

  const piece = game.board[square];
  const turn = game.turn;

  if (selectedSquare !== null) {
    const move = legalMovesByTarget.get(square);
    if (move) {
      performMove(move);
      return;
    }

    if (piece && pieceColor(piece) === turn) {
      selectSquare(square);
      return;
    }

    if (!piece) {
      setMessage('这个位置没有棋子，也不是合法落点。');
    } else {
      setMessage('这里不能吃，请选择绿色高亮的合法落点。');
    }
    return;
  }

  if (!piece) {
    setMessage('请先选择己方棋子。');
    return;
  }

  if (pieceColor(piece) !== turn) {
    setMessage(`现在轮到${COLOR_NAMES[turn]}走棋，请选择${COLOR_NAMES[turn]}的棋子。`);
    return;
  }

  selectSquare(square);
}

function enterReview(index) {
  if (!Number.isInteger(index) || index < 0 || index >= game.stateHistory.length) return;

  if (!isReviewing()) {
    settleClock();
  }

  reviewIndex = index;
  selectedSquare = null;
  legalMovesByTarget.clear();
  setMessage(
    index === 0
      ? '正在回看初始局面（只读），计时暂停。'
      : `正在回看第 ${index} 步后的局面（只读），计时暂停。`,
  );
  renderAll();
}

function leaveReview() {
  if (!isReviewing()) return;

  reviewIndex = null;
  selectedSquare = null;
  legalMovesByTarget.clear();

  if (clockStarted && lastStatus.status === 'playing') {
    lastTick = Date.now();
  }

  setMessage('');
  renderAll();
}

function handleResign() {
  if (isReviewing()) {
    setMessage('请先返回当前局面再认输。');
    return;
  }

  if (lastStatus.status !== 'playing') {
    setMessage('对局已经结束。');
    return;
  }

  settleClock();
  if (lastStatus.status !== 'playing') return;

  const side = game.turn;
  if (!window.confirm(`确定${COLOR_NAMES[side]}认输吗？`)) return;

  game.resign(side);
  lastStatus = game.status();
  clockStarted = false;
  selectedSquare = null;
  legalMovesByTarget.clear();
  setMessage(`${COLOR_NAMES[side]}认输，${COLOR_NAMES[oppositeColor(side)]}获胜。`);
  renderAll();
  showResultIfNeeded();
}

function handleRestart() {
  if (lastStatus.status === 'playing' && game.moveHistory.length > 0) {
    if (!window.confirm('确定重开？当前对局会丢失。')) return;
  }
  startNewGame();
}

function tick() {
  if (!clockStarted || isReviewing() || lastStatus.status !== 'playing') return;
  settleClock();
}

moveListEl.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('.move-item');
  if (!button) return;
  enterReview(Number(button.dataset.review));
});

newGameButton.addEventListener('click', startNewGame);
restartGameButton.addEventListener('click', handleRestart);
resignGameButton.addEventListener('click', handleResign);
backToLiveButton.addEventListener('click', leaveReview);
resultCloseButton.addEventListener('click', hideResult);
resultNewButton.addEventListener('click', () => {
  hideResult();
  startNewGame();
});

buildBoard();
startNewGame();
window.setInterval(tick, 200);
