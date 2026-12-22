"use strict";

const COLUMNS = 10;
const ROWS = 20;
const LOCK_DELAY = 500;
const LINE_SCORES = [0, 100, 300, 500, 800];
const COLORS = {
  I: "#5ce1df",
  O: "#ffd166",
  T: "#b69cff",
  S: "#76e0a1",
  Z: "#ff718b",
  J: "#75a7ff",
  L: "#ffad66",
};
const SHAPES = {
  I: [[1, 1, 1, 1]],
  O: [[1, 1], [1, 1]],
  T: [[0, 1, 0], [1, 1, 1]],
  S: [[0, 1, 1], [1, 1, 0]],
  Z: [[1, 1, 0], [0, 1, 1]],
  J: [[1, 0, 0], [1, 1, 1]],
  L: [[0, 0, 1], [1, 1, 1]],
};

const boardCanvas = document.querySelector("#game-board");
const boardContext = boardCanvas.getContext("2d");
const previewCanvas = document.querySelector("#next-piece");
const previewContext = previewCanvas.getContext("2d");
const overlay = document.querySelector("#game-overlay");
const overlayKicker = document.querySelector("#overlay-kicker");
const overlayTitle = document.querySelector("#overlay-title");
const overlayMessage = document.querySelector("#overlay-message");
const startButton = document.querySelector("#start-button");
const startLabel = document.querySelector("#start-label");
const pauseButton = document.querySelector("#pause-button");
const scoreValue = document.querySelector("#score-value");
const bestValue = document.querySelector("#best-value");
const levelValue = document.querySelector("#level-value");
const linesValue = document.querySelector("#lines-value");

let board = createBoard();
let bag = [];
let currentPiece = null;
let nextType = null;
let score = 0;
let lines = 0;
let level = 1;
let bestScore = readBestScore();
let gameStatus = "ready";
let dropAccumulator = 0;
let previousFrameTime = 0;
let lockAccumulator = 0;

function createBoard() {
  return Array.from({ length: ROWS }, () => Array(COLUMNS).fill(null));
}

function readBestScore() {
  try {
    const stored = Number(window.localStorage.getItem("block-stack-best"));
    return Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore() {
  try {
    window.localStorage.setItem("block-stack-best", String(bestScore));
  } catch {
    // The current game remains playable when browser storage is unavailable.
  }
}

function shuffledBag() {
  const types = Object.keys(SHAPES);
  for (let index = types.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [types[index], types[swapIndex]] = [types[swapIndex], types[index]];
  }
  return types;
}

function takeNextType() {
  if (bag.length === 0) bag = shuffledBag();
  return bag.pop();
}

function makePiece(type) {
  const shape = SHAPES[type].map((row) => row.slice());
  return {
    type,
    shape,
    x: Math.floor((COLUMNS - shape[0].length) / 2),
    y: 0,
  };
}

function spawnPiece() {
  currentPiece = makePiece(nextType || takeNextType());
  nextType = takeNextType();
  lockAccumulator = 0;
  if (collides(currentPiece.shape, currentPiece.x, currentPiece.y)) {
    gameStatus = "over";
    showOverlay("게임 종료", "게임 오버", "쌓인 블록을 정리하고 다시 도전해보세요.", "다시 시작");
    pauseButton.disabled = true;
  }
  drawPreview();
}

function collides(shape, offsetX, offsetY) {
  for (let row = 0; row < shape.length; row += 1) {
    for (let column = 0; column < shape[row].length; column += 1) {
      if (!shape[row][column]) continue;
      const x = offsetX + column;
      const y = offsetY + row;
      if (x < 0 || x >= COLUMNS || y >= ROWS) return true;
      if (y >= 0 && board[y][x] !== null) return true;
    }
  }
  return false;
}

function movePiece(dx, dy) {
  if (!currentPiece || gameStatus !== "playing") return false;
  if (collides(currentPiece.shape, currentPiece.x + dx, currentPiece.y + dy)) return false;
  currentPiece.x += dx;
  currentPiece.y += dy;
  if (dy !== 0) lockAccumulator = 0;
  drawBoard();
  return true;
}

function rotateClockwise(shape) {
  const rotated = Array.from({ length: shape[0].length }, () => Array(shape.length).fill(0));
  for (let row = 0; row < shape.length; row += 1) {
    for (let column = 0; column < shape[row].length; column += 1) {
      rotated[column][shape.length - 1 - row] = shape[row][column];
    }
  }
  return rotated;
}

function rotatePiece() {
  if (!currentPiece || gameStatus !== "playing") return;
  const rotated = rotateClockwise(currentPiece.shape);
  for (const kick of [0, -1, 1, -2, 2]) {
    if (!collides(rotated, currentPiece.x + kick, currentPiece.y)) {
      currentPiece.shape = rotated;
      currentPiece.x += kick;
      drawBoard();
      return;
    }
  }
}

function softDrop() {
  if (!currentPiece || gameStatus !== "playing") return;
  if (movePiece(0, 1)) {
    addScore(1);
    dropAccumulator = 0;
  } else {
    lockPiece();
  }
}

function hardDrop() {
  if (!currentPiece || gameStatus !== "playing") return;
  let distance = 0;
  while (!collides(currentPiece.shape, currentPiece.x, currentPiece.y + 1)) {
    currentPiece.y += 1;
    distance += 1;
  }
  addScore(distance * 2);
  lockPiece();
}

function lockPiece() {
  if (!currentPiece || gameStatus !== "playing") return;
  for (let row = 0; row < currentPiece.shape.length; row += 1) {
    for (let column = 0; column < currentPiece.shape[row].length; column += 1) {
      if (!currentPiece.shape[row][column]) continue;
      const x = currentPiece.x + column;
      const y = currentPiece.y + row;
      if (y >= 0) board[y][x] = currentPiece.type;
    }
  }

  clearLines();
  spawnPiece();
  drawBoard();
  updateHud();
}

function clearLines() {
  let cleared = 0;
  for (let row = ROWS - 1; row >= 0; row -= 1) {
    if (board[row].every((cell) => cell !== null)) {
      board.splice(row, 1);
      board.unshift(Array(COLUMNS).fill(null));
      cleared += 1;
      row += 1;
    }
  }
  if (cleared === 0) return;
  score += LINE_SCORES[cleared] * level;
  lines += cleared;
  level = Math.floor(lines / 10) + 1;
  updateBestScore();
}

function addScore(points) {
  if (points <= 0) return;
  score += points;
  updateBestScore();
}

function updateBestScore() {
  if (score > bestScore) {
    bestScore = score;
    saveBestScore();
  }
  updateHud();
}

function updateHud() {
  scoreValue.textContent = score.toLocaleString("ko-KR");
  bestValue.textContent = bestScore.toLocaleString("ko-KR");
  levelValue.textContent = String(level).padStart(2, "0");
  linesValue.textContent = String(lines);
}

function gravityInterval() {
  return Math.max(90, 850 * Math.pow(0.82, level - 1));
}

function startGame() {
  board = createBoard();
  bag = [];
  score = 0;
  lines = 0;
  level = 1;
  dropAccumulator = 0;
  lockAccumulator = 0;
  nextType = takeNextType();
  gameStatus = "playing";
  spawnPiece();
  pauseButton.disabled = false;
  pauseButton.setAttribute("aria-label", "게임 일시 정지");
  overlay.classList.add("is-hidden");
  updateHud();
  drawBoard();
  boardCanvas.focus({ preventScroll: true });
}

function togglePause() {
  if (gameStatus === "playing") {
    gameStatus = "paused";
    showOverlay("잠시 쉬어가기", "일시 정지", "준비되면 이어서 플레이하세요.", "계속하기");
    pauseButton.setAttribute("aria-label", "게임 재개");
  } else if (gameStatus === "paused") {
    gameStatus = "playing";
    overlay.classList.add("is-hidden");
    pauseButton.setAttribute("aria-label", "게임 일시 정지");
    previousFrameTime = 0;
    boardCanvas.focus({ preventScroll: true });
  }
}

function showOverlay(kicker, title, message, buttonLabel) {
  overlayKicker.textContent = kicker;
  overlayTitle.textContent = title;
  overlayMessage.textContent = message;
  startLabel.textContent = buttonLabel;
  overlay.classList.remove("is-hidden");
}

function drawCell(context, x, y, size, type, alpha) {
  const inset = Math.max(1, size * 0.075);
  context.globalAlpha = alpha;
  context.fillStyle = COLORS[type];
  context.beginPath();
  context.roundRect(x * size + inset, y * size + inset, size - inset * 2, size - inset * 2, Math.max(2, size * 0.13));
  context.fill();
  context.fillStyle = "rgba(255,255,255,.22)";
  context.fillRect(x * size + inset * 1.8, y * size + inset * 1.7, size - inset * 3.6, Math.max(1, size * 0.055));
  context.globalAlpha = 1;
}

function drawBoard() {
  const bounds = boardCanvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const pixelRatio = window.devicePixelRatio || 1;
  const targetWidth = Math.round(bounds.width * pixelRatio);
  const targetHeight = Math.round(bounds.height * pixelRatio);
  if (boardCanvas.width !== targetWidth || boardCanvas.height !== targetHeight) {
    boardCanvas.width = targetWidth;
    boardCanvas.height = targetHeight;
  }
  boardContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  const cellSize = bounds.width / COLUMNS;
  boardContext.clearRect(0, 0, bounds.width, bounds.height);
  boardContext.fillStyle = "#0c1220";
  boardContext.fillRect(0, 0, bounds.width, bounds.height);

  boardContext.strokeStyle = "rgba(153, 173, 218, .075)";
  boardContext.lineWidth = 1;
  for (let column = 0; column <= COLUMNS; column += 1) {
    const x = Math.round(column * cellSize) + 0.5;
    boardContext.beginPath();
    boardContext.moveTo(x, 0);
    boardContext.lineTo(x, bounds.height);
    boardContext.stroke();
  }
  for (let row = 0; row <= ROWS; row += 1) {
    const y = Math.round(row * cellSize) + 0.5;
    boardContext.beginPath();
    boardContext.moveTo(0, y);
    boardContext.lineTo(bounds.width, y);
    boardContext.stroke();
  }

  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      if (board[row][column]) drawCell(boardContext, column, row, cellSize, board[row][column], 1);
    }
  }

  if (!currentPiece) return;
  let ghostY = currentPiece.y;
  while (!collides(currentPiece.shape, currentPiece.x, ghostY + 1)) ghostY += 1;
  for (let row = 0; row < currentPiece.shape.length; row += 1) {
    for (let column = 0; column < currentPiece.shape[row].length; column += 1) {
      if (!currentPiece.shape[row][column]) continue;
      if (ghostY + row >= 0) drawCell(boardContext, currentPiece.x + column, ghostY + row, cellSize, currentPiece.type, 0.2);
      if (currentPiece.y + row >= 0) drawCell(boardContext, currentPiece.x + column, currentPiece.y + row, cellSize, currentPiece.type, 1);
    }
  }
}

function drawPreview() {
  const bounds = previewCanvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height || !nextType) return;
  const pixelRatio = window.devicePixelRatio || 1;
  const targetWidth = Math.round(bounds.width * pixelRatio);
  const targetHeight = Math.round(bounds.height * pixelRatio);
  if (previewCanvas.width !== targetWidth || previewCanvas.height !== targetHeight) {
    previewCanvas.width = targetWidth;
    previewCanvas.height = targetHeight;
  }
  previewContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  previewContext.clearRect(0, 0, bounds.width, bounds.height);
  const shape = SHAPES[nextType];
  const cellSize = Math.min(20, bounds.width / (shape[0].length + 1), bounds.height / (shape.length + 1));
  const offsetX = (bounds.width - shape[0].length * cellSize) / 2;
  const offsetY = (bounds.height - shape.length * cellSize) / 2;
  for (let row = 0; row < shape.length; row += 1) {
    for (let column = 0; column < shape[row].length; column += 1) {
      if (!shape[row][column]) continue;
      previewContext.save();
      previewContext.translate(offsetX, offsetY);
      drawCell(previewContext, column, row, cellSize, nextType, 1);
      previewContext.restore();
    }
  }
}

function frame(timestamp) {
  if (gameStatus === "playing") {
    if (previousFrameTime !== 0) {
      const elapsed = Math.min(timestamp - previousFrameTime, 100);
      dropAccumulator += elapsed;
      if (dropAccumulator >= gravityInterval()) {
        dropAccumulator = 0;
        if (!movePiece(0, 1)) lockPiece();
      }
      if (currentPiece && collides(currentPiece.shape, currentPiece.x, currentPiece.y + 1)) {
        lockAccumulator += elapsed;
        if (lockAccumulator >= LOCK_DELAY) lockPiece();
      }
    }
  }
  previousFrameTime = timestamp;
  window.requestAnimationFrame(frame);
}

function performAction(action) {
  if (gameStatus !== "playing") return;
  if (action === "left") movePiece(-1, 0);
  if (action === "right") movePiece(1, 0);
  if (action === "down") softDrop();
  if (action === "rotate") rotatePiece();
  if (action === "drop") hardDrop();
}

function handleKeydown(event) {
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
  const key = event.key.toLowerCase();
  const isInteractiveTarget = target instanceof HTMLElement && target.closest("button, a");

  if (key === "p") {
    event.preventDefault();
    togglePause();
    return;
  }
  if (isInteractiveTarget) return;
  if (key === "enter") {
    event.preventDefault();
    startGame();
    return;
  }
  if (gameStatus !== "playing" || document.activeElement !== boardCanvas) return;

  const actions = {
    arrowleft: "left",
    a: "left",
    arrowright: "right",
    d: "right",
    arrowdown: "down",
    s: "down",
    arrowup: "rotate",
    w: "rotate",
    " ": "drop",
  };
  const action = actions[key];
  if (!action) return;
  event.preventDefault();
  if (action === "left" || action === "right" || action === "down") {
    performAction(action);
  } else if (!event.repeat) {
    performAction(action);
  }
}

function bindTouchControls() {
  const repeatable = new Set(["left", "right", "down"]);
  document.querySelectorAll(".touch-button").forEach((button) => {
    let repeatTimer = 0;
    let repeatDelay = 0;
    const action = button.dataset.action;
    const stopRepeating = () => {
      window.clearTimeout(repeatDelay);
      window.clearInterval(repeatTimer);
      repeatDelay = 0;
      repeatTimer = 0;
    };

    button.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      performAction(action);
      if (repeatable.has(action)) {
        repeatDelay = window.setTimeout(() => {
          repeatTimer = window.setInterval(() => performAction(action), 90);
        }, 230);
      }
    });
    button.addEventListener("pointerup", stopRepeating);
    button.addEventListener("pointercancel", stopRepeating);
    button.addEventListener("lostpointercapture", stopRepeating);
    button.addEventListener("click", (event) => {
      if (event.detail === 0) performAction(action);
    });
  });
}

startButton.addEventListener("click", () => {
  if (gameStatus === "paused") {
    togglePause();
  } else {
    startGame();
  }
});
document.querySelector("#restart-button").addEventListener("click", startGame);
pauseButton.addEventListener("click", togglePause);
boardCanvas.addEventListener("pointerdown", () => boardCanvas.focus({ preventScroll: true }));
document.addEventListener("keydown", handleKeydown);
window.addEventListener("resize", () => {
  drawBoard();
  drawPreview();
});
bindTouchControls();

updateHud();
drawBoard();
drawPreview();
window.requestAnimationFrame(frame);
