import {
  Game,
  oppositeColor,
  pieceColor,
  pieceType,
  squareToCoord,
} from '/shared/rules.js';
import { DIFFICULTY_LEVELS, findBestMove } from '/shared/engine.js';
import { buildGameReport } from '/shared/game-report.js';
import { createReportQueue } from '/shared/report-queue.js';
import {
  createIndexedDbReportStore,
  createMemoryReportStore,
} from '/report-store.js';

const TIME_CONTROL_SECONDS = 10 * 60;
const LOW_TIME_SECONDS = 30;

const COLOR_NAMES = { w: '红方', b: '黑方' };
const PIECE_LABELS = {
  w: { K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵' },
  b: { K: '将', A: '士', B: '象', N: '馬', R: '車', C: '砲', P: '卒' },
};

const boardEl = document.querySelector('#board');
const toastEl = document.querySelector('#toast');
const reviewBarEl = document.querySelector('#review-bar');
const backToLiveButton = document.querySelector('#back-to-live');
const startGameButton = document.querySelector('#start-game');
const newGameButton = document.querySelector('#new-game');
const restartGameButton = document.querySelector('#restart-game');
const undoMoveButton = document.querySelector('#undo-move');
const resignGameButton = document.querySelector('#resign-game');
const modePillEl = document.querySelector('#mode-pill');
const modeLocalButton = document.querySelector('#mode-local');
const modeAiButton = document.querySelector('#mode-ai');
const aiOptionsEl = document.querySelector('#ai-options');
const difficultySelect = document.querySelector('#difficulty-select');
const humanSideSelect = document.querySelector('#human-side-select');
const statusChipEl = document.querySelector('#status-chip');
const statusDetailEl = document.querySelector('#status-detail');
const clockWEl = document.querySelector('#clock-w');
const clockBEl = document.querySelector('#clock-b');
const timeWEl = document.querySelector('#time-w');
const timeBEl = document.querySelector('#time-b');
const aiInfoEl = document.querySelector('#ai-info');
const moveListEl = document.querySelector('#move-list');
const resultModalEl = document.querySelector('#result-modal');
const resultTextEl = document.querySelector('#result-text');
const resultReasonEl = document.querySelector('#result-reason');
const resultCloseButton = document.querySelector('#result-close');
const resultNewButton = document.querySelector('#result-new');
const confirmModalEl = document.querySelector('#confirm-modal');
const confirmTitleEl = document.querySelector('#confirm-title');
const confirmTextEl = document.querySelector('#confirm-text');
const confirmOkButton = document.querySelector('#confirm-ok');
const confirmCancelButton = document.querySelector('#confirm-cancel');
const leaderboardListEl = document.querySelector('#leaderboard-list');
const myRankEl = document.querySelector('#my-rank');
const leaderboardStatusEl = document.querySelector('#leaderboard-status');
const identityStatusEl = document.querySelector('#identity-status');
const refreshLeaderboardButton = document.querySelector('#refresh-leaderboard');
const leaderboardTopTab = document.querySelector('#leaderboard-tab-top');
const leaderboardMeTab = document.querySelector('#leaderboard-tab-me');
const authOpenButton = document.querySelector('#auth-open');
const logoutButton = document.querySelector('#logout-button');
const authModalEl = document.querySelector('#auth-modal');
const authTitleEl = document.querySelector('#auth-title');
const authTabLogin = document.querySelector('#auth-tab-login');
const authTabRegister = document.querySelector('#auth-tab-register');
const authFormEl = document.querySelector('#auth-form');
const authNicknameInput = document.querySelector('#auth-nickname');
const authPasswordInput = document.querySelector('#auth-password');
const authHintEl = document.querySelector('#auth-hint');
const authErrorEl = document.querySelector('#auth-error');
const authCancelButton = document.querySelector('#auth-cancel');
const authSubmitButton = document.querySelector('#auth-submit');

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
let gameStarted = false;
let mode = 'local';
let difficulty = 'medium';
let humanSide = 'w';
let aiSide = 'b';
let aiThinking = false;
let aiTimeoutId = null;
let aiToken = 0;
let aiInfo = '';
let toastTimer = null;
let confirmResolver = null;
let identity = null;
let reportQueue = null;
let currentGameId = null;
let gameStartedAt = null;
let pendingReports = 0;
let leaderboardRequestId = 0;
let leaderboardData = null;
let leaderboardView = 'top';
let authMode = 'login';

function isReviewing() {
  return reviewIndex !== null;
}

function displayedState() {
  return isReviewing() ? game.stateHistory[reviewIndex] : game.state;
}

function displayedStatus() {
  return isReviewing() ? game.statusHistory[reviewIndex] : lastStatus;
}

function isAiMode() {
  return mode === 'ai';
}

function humanMoveCount() {
  return game.moveHistory.filter((move) => move.color === humanSide).length;
}

function readAiSettings() {
  difficulty = difficultySelect.value;
  humanSide = humanSideSelect.value;
  aiSide = humanSide === 'w' ? 'b' : 'w';
}

function cancelAiThinking() {
  aiToken += 1;
  if (aiTimeoutId !== null) {
    window.clearTimeout(aiTimeoutId);
    aiTimeoutId = null;
  }
  aiThinking = false;
}

// ── 身份、上报队列与排行榜 ─────────────────────────

const ACCOUNT_STORAGE_KEY = 'xiangqi.account';

function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function persistAccount() {
  try {
    if (identity) {
      localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(identity));
    } else {
      localStorage.removeItem(ACCOUNT_STORAGE_KEY);
    }
  } catch {
    // 隐私模式或存储被禁用时，登录状态只在当前页面生命周期内有效。
  }
}

function loadStoredAccount() {
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(ACCOUNT_STORAGE_KEY) ?? 'null');
  } catch {
    stored = null;
  }
  if (
    stored &&
    Number.isInteger(stored.userId) &&
    typeof stored.nickname === 'string' &&
    stored.nickname.trim() !== ''
  ) {
    identity = {
      userId: stored.userId,
      nickname: stored.nickname.trim().slice(0, 20),
    };
  } else {
    identity = null;
  }
}

function updateIdentityStatus(message = '') {
  if (!identityStatusEl) return;
  const text =
    message ||
    (identity ? `当前身份：${identity.nickname}` : '未登录');
  const pending = pendingReports > 0 ? ` · 待补传 ${pendingReports} 局` : '';
  identityStatusEl.textContent = `${text}${pending}`;
  if (authOpenButton) authOpenButton.hidden = Boolean(identity);
  if (logoutButton) logoutButton.hidden = !identity;
}

async function sendReport(report) {
  let response;
  try {
    response = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
    });
  } catch (error) {
    return { ok: false, retryable: true, error: error.message };
  }

  if (response.ok) return { ok: true };

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return {
    ok: false,
    retryable:
      response.status === 408 || response.status === 429 || response.status >= 500,
    status: response.status,
    error: payload?.error ?? `HTTP_${response.status}`,
  };
}

function createReportForCurrentGame() {
  const human = identity
    ? { userId: identity.userId, nickname: identity.nickname }
    : { nickname: '棋手' };
  let red;
  let black;

  if (isAiMode()) {
    const ai = { nickname: `电脑（${DIFFICULTY_LEVELS[difficulty].label}）` };
    if (humanSide === 'w') {
      red = human;
      black = ai;
    } else {
      red = ai;
      black = human;
    }
  } else {
    red = human;
    black = { nickname: '本地对手' };
  }

  return buildGameReport({
    gameId: currentGameId,
    mode: isAiMode() ? 'ai' : 'local',
    difficulty: isAiMode() ? difficulty : null,
    red,
    black,
    game,
    result: lastStatus,
    startedAt: gameStartedAt,
    review: null,
  });
}

function reportFinishedGame() {
  if (!currentGameId || !reportQueue) return;
  const report = createReportForCurrentGame();
  reportQueue.enqueue(report).catch((error) => {
    console.error('对局上报入队失败', error);
  });
}

function setupReportQueue() {
  const store =
    typeof indexedDB === 'undefined'
      ? createMemoryReportStore()
      : createIndexedDbReportStore();
  reportQueue = createReportQueue({
    store,
    send: sendReport,
    retryDelayMs: 5000,
    onChange: ({ pending, sent }) => {
      pendingReports = pending;
      updateIdentityStatus();
      if (sent > 0) refreshLeaderboard();
    },
  });
  reportQueue.start().catch((error) => {
    console.error('本地补传队列启动失败', error);
  });
}

function createLeaderboardRow(row) {
  const item = document.createElement('li');
  const isMe =
    identity?.userId !== null &&
    identity?.userId !== undefined &&
    row.userId === identity.userId;
  item.className = `leaderboard-row${isMe ? ' me' : ''}`;

  const rank = document.createElement('span');
  rank.className = 'leaderboard-rank';
  rank.textContent =
    row.rank === null || row.rank === undefined ? '—' : String(row.rank);

  const name = document.createElement('span');
  name.className = 'leaderboard-name';
  name.textContent = row.nickname;

  const record = document.createElement('span');
  record.className = 'leaderboard-record';
  record.textContent = `胜 ${row.wins} · 负 ${row.losses} · 和 ${row.draws}`;

  item.append(rank, name, record);
  return item;
}

function showLeaderboardEmpty(text) {
  const empty = document.createElement('li');
  empty.className = 'leaderboard-empty';
  empty.textContent = text;
  leaderboardListEl.append(empty);
}

function renderLeaderboardView() {
  if (!leaderboardData) return;
  const data = leaderboardData;
  const top = Array.isArray(data.top) ? data.top : [];
  const isTopView = leaderboardView === 'top';

  leaderboardTopTab.classList.toggle('active', isTopView);
  leaderboardMeTab.classList.toggle('active', !isTopView);
  leaderboardTopTab.setAttribute('aria-selected', String(isTopView));
  leaderboardMeTab.setAttribute('aria-selected', String(!isTopView));

  leaderboardListEl.replaceChildren();
  myRankEl.hidden = isTopView;

  if (isTopView) {
    if (top.length === 0) {
      showLeaderboardEmpty('还没有上报记录，下完一局再来看看。');
      return;
    }
    for (const row of top) {
      leaderboardListEl.append(createLeaderboardRow(row));
    }
    return;
  }

  const me = data.me;
  if (me) {
    const { rank, wins, losses, draws } = me;
    myRankEl.textContent =
      rank === null
        ? `我的排名：暂未上榜 · 胜 ${wins} 负 ${losses} 和 ${draws}`
        : `我的排名：第 ${rank} 名 · 胜 ${wins} 负 ${losses} 和 ${draws}`;
  } else {
    myRankEl.textContent = identity
      ? '我的排名：完成一局后显示'
      : '我的排名：登录后显示';
  }

  if (!me) {
    showLeaderboardEmpty('完成一局并成功上报后，这里会显示你的排名。');
    return;
  }

  if (me.rank === null || me.rank === undefined) {
    leaderboardListEl.append(createLeaderboardRow(me));
    return;
  }

  const myIndex = top.findIndex((row) => row.rank === me.rank);
  if (myIndex === -1) {
    // 排名在 50 名之外时，接口只返回 me，单独显示自己。
    leaderboardListEl.append(createLeaderboardRow(me));
    return;
  }

  const start = Math.max(0, myIndex - 2);
  const end = Math.min(top.length, myIndex + 3);
  for (const row of top.slice(start, end)) {
    leaderboardListEl.append(createLeaderboardRow(row));
  }
}

function renderLeaderboard(data) {
  leaderboardData = data;
  renderLeaderboardView();
}

function setLeaderboardView(view) {
  if (leaderboardView === view) return;
  leaderboardView = view;
  if (leaderboardData) {
    renderLeaderboardView();
  } else {
    refreshLeaderboard();
  }
}

async function refreshLeaderboard() {
  const requestId = ++leaderboardRequestId;
  leaderboardStatusEl.textContent = '正在加载排行榜…';

  const params = new URLSearchParams();
  params.set('limit', '50');
  if (identity?.userId != null) params.set('userId', String(identity.userId));

  try {
    const response = await fetch(`/api/leaderboard?${params.toString()}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (requestId !== leaderboardRequestId) return;
    renderLeaderboard(data);
    leaderboardStatusEl.textContent = `更新于 ${new Date(
      data.generatedAt,
    ).toLocaleTimeString()}`;
  } catch {
    if (requestId !== leaderboardRequestId) return;
    leaderboardStatusEl.textContent = '排行榜加载失败，请检查网络后点「刷新」。';
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === 'register';
  authTabLogin.classList.toggle('active', !isRegister);
  authTabRegister.classList.toggle('active', isRegister);
  authTabLogin.setAttribute('aria-selected', String(!isRegister));
  authTabRegister.setAttribute('aria-selected', String(isRegister));
  authTitleEl.textContent = isRegister ? '注册' : '登录';
  authSubmitButton.textContent = isRegister ? '注册并登录' : '登录';
  authHintEl.textContent = isRegister
    ? '昵称 2～20 个字符，不能与其他玩家重复；密码 4～64 位。'
    : '请输入昵称和密码。';
  authPasswordInput.autocomplete = isRegister
    ? 'new-password'
    : 'current-password';
  authErrorEl.textContent = '';
}

function openAuthModal(mode = authMode) {
  setAuthMode(mode);
  authModalEl.hidden = false;
  authErrorEl.textContent = '';
  authNicknameInput.focus();
}

function closeAuthModal() {
  authModalEl.hidden = true;
  authErrorEl.textContent = '';
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!authNicknameInput || !authPasswordInput) return;

  const nickname = authNicknameInput.value.trim();
  const password = authPasswordInput.value;
  if (nickname.length < 2 || nickname.length > 20) {
    authErrorEl.textContent = '昵称长度必须在 2 到 20 个字符之间。';
    return;
  }
  if (password.length < (authMode === 'register' ? 4 : 1) || password.length > 64) {
    authErrorEl.textContent =
      authMode === 'register'
        ? '密码长度必须在 4 到 64 个字符之间。'
        : '请输入密码。';
    return;
  }

  const isRegister = authMode === 'register';
  authSubmitButton.disabled = true;
  try {
    const response = await fetch(isRegister ? '/api/register' : '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname, password }),
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      authErrorEl.textContent = data?.message ?? '操作失败，请稍后再试。';
      return;
    }

    identity = { userId: data.userId, nickname: data.nickname };
    persistAccount();
    updateIdentityStatus();
    closeAuthModal();
    authPasswordInput.value = '';
    setMessage(isRegister ? '注册成功，已登录。' : '登录成功。');
    await refreshLeaderboard();
  } catch {
    authErrorEl.textContent = '网络不可用，请稍后再试。';
  } finally {
    authSubmitButton.disabled = false;
  }
}

function handleLogout() {
  if (!identity) return;
  identity = null;
  persistAccount();
  updateIdentityStatus();
  startNewGame();
  setMessage('已退出登录。');
  refreshLeaderboard();
}

function handleOnline() {
  updateIdentityStatus('网络已恢复，正在同步…');
  reportQueue?.flush().catch((error) => {
    console.error('网络恢复后补传失败', error);
  });
  refreshLeaderboard();
}

function handleOffline() {
  updateIdentityStatus('当前离线，对局会先保存在本地');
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
    case 'perpetual-chase':
      return {
        chip: `${prefix}${winnerName}胜 · 长捉`,
        detail: `${loserName}长捉判负，${winnerName}获胜。`,
        tone: 'over',
        resultText: `${winnerName}胜`,
        resultReason: `长捉：${loserName}长捉判负`,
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
  const readonly = reviewing || !gameStarted || (isAiMode() && aiThinking);
  const lastMove = reviewing
    ? reviewIndex > 0
      ? game.moveHistory[reviewIndex - 1]
      : null
    : game.moveHistory.length > 0
      ? game.moveHistory[game.moveHistory.length - 1]
      : null;

  boardEl.classList.toggle('read-only', readonly);

  for (let square = 0; square < 90; square += 1) {
    const button = squareButtons[square];
    if (!button) continue;

    const piece = state.board[square];
    const coord = squareToCoord(square);

    button.replaceChildren();
    button.classList.toggle('has-piece', Boolean(piece));
    button.classList.toggle('selected', !readonly && selectedSquare === square);

    const legal = !readonly && legalMovesByTarget.has(square);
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
      span.className = `piece ${color === 'w' ? 'red' : 'black'}`;
      span.textContent = label;
      button.append(span);
      button.setAttribute(
        'aria-label',
        `${COLOR_NAMES[color]}${label} ${coord}${reviewing ? '（回看）' : ''}`,
      );
    } else {
      button.setAttribute('aria-label', `空位 ${coord}${reviewing ? '（回看）' : ''}`);
    }

    button.setAttribute(
      'aria-pressed',
      selectedSquare === square && !readonly ? 'true' : 'false',
    );
    button.setAttribute('aria-disabled', readonly ? 'true' : 'false');
  }
}

function renderStatus() {
  if (!gameStarted && lastStatus.status === 'playing') {
    statusChipEl.textContent = '等待开始';
    statusChipEl.className = 'status-chip turn';
    statusDetailEl.textContent = '点击棋盘上方的「开始」按钮开始对局。';
    return;
  }

  if (isAiMode() && aiThinking && lastStatus.status === 'playing') {
    statusChipEl.textContent = '电脑思考中';
    statusChipEl.className = 'status-chip turn';
    statusDetailEl.textContent = '电脑正在计算着法，请稍候。';
    return;
  }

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

function renderControls() {
  const aiMode = isAiMode();

  modeLocalButton.classList.toggle('active', !aiMode);
  modeAiButton.classList.toggle('active', aiMode);
  aiOptionsEl.hidden = !aiMode;
  startGameButton.hidden = gameStarted;
  undoMoveButton.hidden = !aiMode;

  modePillEl.textContent = aiMode
    ? `人机对战 · ${DIFFICULTY_LEVELS[difficulty].label}`
    : '本地双人';

  difficultySelect.value = difficulty;
  humanSideSelect.value = humanSide;

  undoMoveButton.disabled =
    !aiMode ||
    !gameStarted ||
    lastStatus.status !== 'playing' ||
    humanMoveCount() === 0;

  resignGameButton.disabled = !gameStarted || lastStatus.status !== 'playing';

  aiInfoEl.textContent = aiInfo;
}

function renderAll() {
  renderBoard();
  renderStatus();
  renderClocks();
  renderMoves();
  renderControls();
  reviewBarEl.hidden = !isReviewing();
}

function setMessage(text) {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }

  if (!text) {
    toastEl.classList.remove('show');
    toastEl.hidden = true;
    return;
  }

  // 登录弹窗打开时，提示文案由弹窗内部的错误区显示。
  if (!authModalEl.hidden) {
    toastEl.classList.remove('show');
    toastEl.hidden = true;
    return;
  }

  toastEl.textContent = text;
  toastEl.hidden = false;
  toastEl.classList.remove('show');
  // 重新触发过渡，避免连续提示时动画不更新。
  void toastEl.offsetWidth;
  toastEl.classList.add('show');

  // 停留 1.5 秒后淡出，淡出动画结束后再隐藏。
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('show');
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 400);
  }, 1500);
}

function showResultIfNeeded() {
  if (resultShown || !lastStatus || lastStatus.status === 'playing') return;
  resultShown = true;

  const info = describeStatus(lastStatus, game.turn, false);
  resultTextEl.textContent = info.resultText;
  resultReasonEl.textContent = info.resultReason;
  resultModalEl.hidden = false;
  resultCloseButton.focus();
  reportFinishedGame();
}

function hideResult() {
  resultModalEl.hidden = true;
}

function showConfirm({ title, text, confirmLabel = '确定', cancelLabel = '取消' }) {
  if (confirmResolver) return Promise.resolve(false);

  return new Promise((resolve) => {
    confirmResolver = resolve;
    confirmTitleEl.textContent = title;
    confirmTextEl.textContent = text;
    confirmOkButton.textContent = confirmLabel;
    confirmCancelButton.textContent = cancelLabel;
    confirmModalEl.hidden = false;
    confirmOkButton.focus();
  });
}

function closeConfirm(result) {
  if (!confirmResolver) return;

  const resolve = confirmResolver;
  confirmResolver = null;
  confirmModalEl.hidden = true;
  // 确认框打开期间计时暂停，关闭后从当前时刻继续。
  lastTick = Date.now();
  resolve(result);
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
    cancelAiThinking();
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
  cancelAiThinking();
  game = new Game();
  lastStatus = game.status();
  selectedSquare = null;
  legalMovesByTarget.clear();
  reviewIndex = null;
  clocks = { w: TIME_CONTROL_SECONDS, b: TIME_CONTROL_SECONDS };
  clockStarted = false;
  lastTick = 0;
  resultShown = false;
  gameStarted = false;
  currentGameId = createId();
  gameStartedAt = null;
  aiInfo = '';

  hideResult();
  if (isAiMode()) {
    aiSide = humanSide === 'w' ? 'b' : 'w';
  }
  setMessage('点击「开始」开始对局。');

  renderAll();
}

function startGame() {
  if (gameStarted) return;
  if (lastStatus.status !== 'playing') return;
  if (!identity) {
    openAuthModal('login');
    authErrorEl.textContent = '请先登录或注册后再开始对局。';
    return;
  }

  gameStarted = true;
  gameStartedAt = new Date().toISOString();
  if (isAiMode()) {
    aiSide = humanSide === 'w' ? 'b' : 'w';
    setMessage(
      humanSide === 'w'
        ? '你执红，请先走；第一步走后开始计时。'
        : '你执黑，电脑先走；第一步走后开始计时。',
    );
  } else {
    setMessage('请选择红方棋子开始；第一步走后开始计时。');
  }

  renderAll();
  scheduleAiMove();
}

function scheduleAiMove() {
  if (!gameStarted || !isAiMode() || aiThinking || isReviewing()) return;
  if (lastStatus.status !== 'playing') return;
  if (game.turn !== aiSide) return;

  aiThinking = true;
  selectedSquare = null;
  legalMovesByTarget.clear();
  setMessage('电脑思考中…');
  renderAll();

  const token = ++aiToken;
  aiTimeoutId = window.setTimeout(() => {
    aiTimeoutId = null;

    if (token !== aiToken || !isAiMode() || game.turn !== aiSide) {
      aiThinking = false;
      renderAll();
      return;
    }

    settleClock();
    if (lastStatus.status !== 'playing') {
      aiThinking = false;
      renderAll();
      return;
    }

    const level = DIFFICULTY_LEVELS[difficulty];
    let timeLimitMs = level.timeLimitMs;

    if (clockStarted) {
      const remaining = clocks[aiSide] * 1000 - 200;
      timeLimitMs = remaining < 250 ? 0 : Math.min(timeLimitMs, remaining);
    }

    let result;
    try {
      result = findBestMove(game.state, {
        difficulty,
        timeLimitMs,
        historyKeys: game.positionKeys,
      });
    } catch (error) {
      aiThinking = false;
      setMessage(`电脑计算失败：${error.message}`);
      renderAll();
      return;
    }

    settleClock();
    if (lastStatus.status !== 'playing') {
      aiThinking = false;
      renderAll();
      return;
    }

    aiThinking = false;
    if (!result.move) {
      renderAll();
      return;
    }

    aiInfo = `电脑：${level.label}，深度 ${result.depth}，评估 ${result.score}，用时 ${Math.max(0, Math.round(result.elapsedMs))} ms`;
    performMove(result.move);
  }, 100);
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
    scheduleAiMove();
  } catch (error) {
    setMessage(error.message);
  }
}

function handleSquareClick(square) {
  if (!gameStarted) {
    setMessage('请先点击「开始」开始对局。');
    return;
  }

  if (isReviewing()) {
    setMessage('正在回看历史局面，点击“返回当前局面”后才能继续走子。');
    return;
  }

  if (aiThinking) {
    setMessage('电脑思考中，请稍候。');
    return;
  }

  if (isAiMode() && game.turn !== humanSide) {
    setMessage('现在轮到电脑走棋，请稍候。');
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

  if (aiThinking) {
    setMessage('电脑思考中，暂时不能回看。');
    return;
  }

  if (isAiMode() && lastStatus.status === 'playing' && game.turn === aiSide) {
    setMessage('现在轮到电脑走棋，请稍候。');
    return;
  }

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
  scheduleAiMove();
}

async function handleResign() {
  if (!gameStarted) {
    setMessage('请先点击「开始」开始对局。');
    return;
  }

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

  const side = isAiMode() ? humanSide : game.turn;
  const prompt = isAiMode()
    ? `确定你执${COLOR_NAMES[side]}认输吗？`
    : `确定${COLOR_NAMES[side]}认输吗？`;

  cancelAiThinking();
  renderAll();

  const confirmed = await showConfirm({
    title: '确认认输',
    text: `${prompt}认输后本局立即结束。`,
    confirmLabel: '认输',
    cancelLabel: '继续对局',
  });

  if (!confirmed) {
    renderAll();
    scheduleAiMove();
    return;
  }

  game.resign(side);
  lastStatus = game.status();
  clockStarted = false;
  selectedSquare = null;
  legalMovesByTarget.clear();
  setMessage(`${COLOR_NAMES[side]}认输，${COLOR_NAMES[oppositeColor(side)]}获胜。`);
  renderAll();
  showResultIfNeeded();
}

function handleUndo() {
  if (!isAiMode()) return;
  if (isReviewing()) {
    setMessage('请先返回当前局面再悔棋。');
    return;
  }
  if (lastStatus.status !== 'playing') {
    setMessage('对局已经结束，不能悔棋。');
    return;
  }
  if (humanMoveCount() === 0) {
    setMessage('还没有可以悔棋的走子。');
    return;
  }

  if (aiThinking) {
    settleClock();
    cancelAiThinking();
    if (lastStatus.status !== 'playing') {
      renderAll();
      return;
    }
  } else {
    settleClock();
    if (lastStatus.status !== 'playing') {
      renderAll();
      return;
    }
  }

  try {
    if (game.turn === humanSide) {
      game.undo();
      game.undo();
    } else {
      game.undo();
    }
  } catch (error) {
    setMessage(error.message);
    return;
  }

  lastStatus = game.status();
  selectedSquare = null;
  legalMovesByTarget.clear();
  aiInfo = '';
  if (clockStarted) {
    lastTick = Date.now();
  }
  setMessage('已悔棋。');
  renderAll();
}

function handleModeChange(nextMode) {
  if (nextMode === mode) return;

  if (lastStatus.status === 'playing' && game.moveHistory.length > 0) {
    if (!window.confirm('切换模式会开始新对局，确定继续吗？')) {
      return;
    }
  }

  cancelAiThinking();
  mode = nextMode;
  if (isAiMode()) readAiSettings();
  startNewGame();
}

function handleDifficultyChange() {
  const next = difficultySelect.value;
  if (next === difficulty) return;

  if (
    isAiMode() &&
    lastStatus.status === 'playing' &&
    game.moveHistory.length > 0 &&
    !window.confirm('切换难度会开始新对局，确定继续吗？')
  ) {
    difficultySelect.value = difficulty;
    return;
  }

  difficulty = next;
  if (isAiMode()) {
    startNewGame();
  } else {
    renderControls();
  }
}

function handleHumanSideChange() {
  const next = humanSideSelect.value;
  if (next === humanSide) return;

  if (
    isAiMode() &&
    lastStatus.status === 'playing' &&
    game.moveHistory.length > 0 &&
    !window.confirm('切换先后手会开始新对局，确定继续吗？')
  ) {
    humanSideSelect.value = humanSide;
    return;
  }

  humanSide = next;
  aiSide = humanSide === 'w' ? 'b' : 'w';
  if (isAiMode()) {
    startNewGame();
  } else {
    renderControls();
  }
}

function handleRestart() {
  if (lastStatus.status === 'playing' && game.moveHistory.length > 0) {
    if (!window.confirm('确定重开？当前对局会丢失。')) return;
  }
  startNewGame();
}

function tick() {
  if (confirmResolver || !clockStarted || isReviewing() || lastStatus.status !== 'playing') {
    return;
  }
  settleClock();
}

moveListEl.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('.move-item');
  if (!button) return;
  enterReview(Number(button.dataset.review));
});

startGameButton.addEventListener('click', startGame);
newGameButton.addEventListener('click', startNewGame);
restartGameButton.addEventListener('click', handleRestart);
undoMoveButton.addEventListener('click', handleUndo);
resignGameButton.addEventListener('click', handleResign);
modeLocalButton.addEventListener('click', () => handleModeChange('local'));
modeAiButton.addEventListener('click', () => handleModeChange('ai'));
difficultySelect.addEventListener('change', handleDifficultyChange);
humanSideSelect.addEventListener('change', handleHumanSideChange);
backToLiveButton.addEventListener('click', leaveReview);
resultCloseButton.addEventListener('click', hideResult);
resultNewButton.addEventListener('click', () => {
  hideResult();
  startNewGame();
});
confirmOkButton.addEventListener('click', () => closeConfirm(true));
confirmCancelButton.addEventListener('click', () => closeConfirm(false));
confirmModalEl.addEventListener('click', (event) => {
  if (event.target === confirmModalEl) closeConfirm(false);
});
refreshLeaderboardButton.addEventListener('click', refreshLeaderboard);
leaderboardTopTab.addEventListener('click', () => setLeaderboardView('top'));
leaderboardMeTab.addEventListener('click', () => setLeaderboardView('me'));
authOpenButton.addEventListener('click', () => openAuthModal('login'));
logoutButton.addEventListener('click', handleLogout);
authTabLogin.addEventListener('click', () => setAuthMode('login'));
authTabRegister.addEventListener('click', () => setAuthMode('register'));
authFormEl.addEventListener('submit', handleAuthSubmit);
authCancelButton.addEventListener('click', closeAuthModal);
authModalEl.addEventListener('click', (event) => {
  if (event.target === authModalEl) closeAuthModal();
});
window.addEventListener('online', handleOnline);
window.addEventListener('offline', handleOffline);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (confirmResolver) {
    closeConfirm(false);
  } else if (!authModalEl.hidden) {
    closeAuthModal();
  }
});

buildBoard();
loadStoredAccount();
updateIdentityStatus();
setupReportQueue();
if (!identity) openAuthModal('login');
startNewGame();
refreshLeaderboard();
window.setInterval(tick, 200);
