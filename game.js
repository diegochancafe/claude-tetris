'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#64b5f6', // J - azul pálido
  '#ffb74d', // L - orange
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');

let combo = 0, maxCombo = 0; // racha de bloqueos consecutivos que limpian líneas
let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 7) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    combo++;
    maxCombo = Math.max(maxCombo, combo);
    updateHUD();
  } else {
    combo = 0;
  }
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

// ---- Tema claro/oscuro ----
const themeToggle = document.getElementById('theme-toggle');
let gridColor = '#22222e';

function applyTheme(theme) {
  if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');
  const isLight = theme === 'light';
  themeToggle.textContent = isLight ? 'Tema oscuro' : 'Tema claro';
  themeToggle.setAttribute('aria-pressed', String(isLight));
  // cachear el color de la cuadrícula (no leer estilos en cada frame)
  gridColor = getComputedStyle(document.documentElement).getPropertyValue('--grid').trim() || gridColor;
  // con pausa o game over el bucle está detenido: repintar manualmente
  if (typeof current !== 'undefined' && current && board) draw();
}

function getSavedTheme() {
  try { return localStorage.getItem('tetris-theme') === 'light' ? 'light' : 'dark'; }
  catch (e) { return 'dark'; }
}

themeToggle.addEventListener('click', () => {
  const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('tetris-theme', theme); } catch (e) { /* ignorar */ }
  applyTheme(theme);
  themeToggle.blur(); // evita que Space accione el botón en vez del hard drop
});

function drawGrid() {
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  overlay.classList.remove('hidden');
  onGameOver();
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    overlayTitle.textContent = 'PAUSA';
    overlayScore.textContent = '';
    overlay.classList.remove('hidden');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
      if (gameOver) return; // endGame() no puede cancelar el frame en curso
    }
  }
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  combo = 0;
  maxCombo = 0;
  hideRecordsUI();
  restartBtn.textContent = 'Reiniciar';
  dropInterval = 1000;
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return; // no capturar teclas al escribir el nombre
  if (e.code === 'KeyP') { togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', () => { restartBtn.blur(); init(); });

// ---- Records ----
const MAX_RECORDS = 5;
const NAME_MAX = 12;
const recordsBox = document.getElementById('records');
const recordsBody = document.getElementById('records-body');
const bestsEl = document.getElementById('records-bests');
const recordForm = document.getElementById('record-form');
const nameInput = document.getElementById('name-input');
const saveBtn = document.getElementById('save-record-btn');
const resetBtn = document.getElementById('reset-records-btn');
const recordMsg = document.getElementById('record-msg');
let pendingRecord = null; // partida que entra en el top y aún no se guardó

function loadRecords() {
  try {
    const data = JSON.parse(localStorage.getItem('tetris-records'));
    if (!Array.isArray(data)) return [];
    return data.filter(r => r && typeof r.name === 'string' && Number.isFinite(r.score))
      .map(r => ({
        name: r.name.slice(0, NAME_MAX), score: r.score,
        lines: Number.isFinite(r.lines) ? r.lines : 0,
        combo: Number.isFinite(r.combo) ? r.combo : 0,
        date: typeof r.date === 'string' ? r.date : '',
      }))
      .sort((a, b) => b.score - a.score).slice(0, MAX_RECORDS);
  } catch (e) { return []; }
}

function saveRecords(list) {
  try { localStorage.setItem('tetris-records', JSON.stringify(list)); } catch (e) { /* ignorar */ }
}

function loadBests() {
  try {
    const b = JSON.parse(localStorage.getItem('tetris-bests'));
    return {
      combo: b && Number.isFinite(b.combo) ? b.combo : 0,
      lines: b && Number.isFinite(b.lines) ? b.lines : 0,
    };
  } catch (e) { return { combo: 0, lines: 0 }; }
}

function saveBests(b) {
  try { localStorage.setItem('tetris-bests', JSON.stringify(b)); } catch (e) { /* ignorar */ }
}

function qualifies(sc) {
  if (sc <= 0) return false;
  const list = loadRecords();
  return list.length < MAX_RECORDS || sc > list[list.length - 1].score;
}

function renderRecords(highlight) {
  recordsBody.textContent = '';
  const list = loadRecords();
  if (!list.length) {
    const td = recordsBody.insertRow().insertCell();
    td.colSpan = 5;
    td.className = 'empty';
    td.textContent = 'Sin records todavía';
  }
  list.forEach((r, i) => {
    const tr = recordsBody.insertRow();
    if (i === highlight) tr.className = 'highlight';
    [i + 1, r.name, r.score.toLocaleString(), r.lines, r.combo].forEach(v => {
      tr.insertCell().textContent = v; // textContent: sin inyección de HTML
    });
  });
  const b = loadBests();
  bestsEl.textContent = `Mejor combo: ${b.combo} · Máx. líneas: ${b.lines}`;
  recordsBox.classList.remove('hidden');
}

function hideRecordsUI() {
  pendingRecord = null;
  recordsBox.classList.add('hidden');
  recordForm.classList.add('hidden');
  recordMsg.textContent = '';
}

// Pantalla de inicio: título, records y botón Jugar
function showStart() {
  overlayTitle.textContent = 'TETRIS';
  overlayScore.textContent = '';
  restartBtn.textContent = 'Jugar';
  recordForm.classList.add('hidden');
  recordMsg.textContent = '';
  renderRecords(-1);
  overlay.classList.remove('hidden');
}

function onGameOver() {
  restartBtn.textContent = 'Reiniciar';
  const b = loadBests();
  saveBests({ combo: Math.max(b.combo, maxCombo), lines: Math.max(b.lines, lines) });
  renderRecords(-1);
  if (qualifies(score)) {
    pendingRecord = { score, lines, combo: maxCombo };
    recordMsg.textContent = '¡Entraste al top 5!';
    nameInput.value = 'Jugador';
    recordForm.classList.remove('hidden');
    // pequeño retraso para no capturar teclas que el jugador aún esté pulsando
    setTimeout(() => { if (pendingRecord) { nameInput.focus(); nameInput.select(); } }, 600);
  } else {
    pendingRecord = null;
    recordForm.classList.add('hidden');
    recordMsg.textContent = '';
  }
}

function submitRecord() {
  if (!pendingRecord) return;
  const name = nameInput.value.trim().slice(0, NAME_MAX) || 'Jugador';
  const entry = { name, score: pendingRecord.score, lines: pendingRecord.lines,
                  combo: pendingRecord.combo, date: new Date().toISOString() };
  const list = loadRecords();
  list.push(entry);
  list.sort((a, b) => b.score - a.score); // orden estable: a igual puntuación el nuevo queda debajo
  const top = list.slice(0, MAX_RECORDS);
  saveRecords(top);
  pendingRecord = null;
  recordForm.classList.add('hidden');
  recordMsg.textContent = '¡Record guardado!';
  // loadRecords crea objetos nuevos: localizar la fila por fecha y nombre
  renderRecords(top.findIndex(r => r.date === entry.date && r.name === entry.name));
  nameInput.blur(); // el foco vuelve al documento y el teclado al juego
}

saveBtn.addEventListener('click', () => { saveBtn.blur(); submitRecord(); });
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') submitRecord(); });
resetBtn.addEventListener('click', () => {
  resetBtn.blur();
  if (!confirm('¿Borrar todos los records?')) return;
  try { localStorage.removeItem('tetris-records'); localStorage.removeItem('tetris-bests'); } catch (e) { /* ignorar */ }
  pendingRecord = null;
  recordForm.classList.add('hidden');
  recordMsg.textContent = '';
  renderRecords(-1);
});

applyTheme(getSavedTheme());
gameOver = true; // hasta pulsar Jugar el teclado no actúa sobre la partida
showStart();
