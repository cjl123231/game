const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const dialogue = document.getElementById('dialogue');
const activeNpcLabel = document.getElementById('activeNpc');
const chatForm = document.getElementById('chatForm');
const emojiSelect = document.getElementById('emojiSelect');
const chatLog = document.getElementById('chatLog');

const tileSize = 32;
const mapCols = 20;
const mapRows = 15;

const map = [
  'WWWWWWWWWWWWWWWWWWWW',
  'WGGGGGGGGGGGGGGGGGGW',
  'WGGTTTGGGGGGGTTTGGGW',
  'WGGTTTGGPHGGGTTTGGGW',
  'WGGGGGGGPPGGGGGGGGGW',
  'WGGGGGGGPPGGGGGGGGGW',
  'WGGGHGGGGGGGGGGHGGGW',
  'WGGGHGGGGFGGGGGHGGGW',
  'WGGGGGGGGFGGGGGGGGGW',
  'WGGGGTTTGGGGTTTGGGGW',
  'WGGGGTTTGGGGTTTGGGGW',
  'WGGGGGGGGGGGGGGGGGGW',
  'WGGGGGGGGGGGGGGGGGGW',
  'WGGGGGGGGGGGGGGGGGGW',
  'WWWWWWWWWWWWWWWWWWWW'
];

const emojiSet = [
  { e: '👋', label: '打招呼' },
  { e: '👍', label: '同意' },
  { e: '👎', label: '不同意' },
  { e: '🤔', label: '思考' },
  { e: '✅', label: '完成' },
  { e: '❌', label: '失败' },
  { e: '🛠️', label: '修复/改代码' },
  { e: '🐛', label: '有 bug' },
  { e: '🧠', label: '架构/思路' },
  { e: '💡', label: '点子' },
  { e: '⏳', label: '稍等' },
];

for (const item of emojiSet) {
  const opt = document.createElement('option');
  opt.value = item.e;
  opt.textContent = `${item.e}  ${item.label}`;
  emojiSelect.appendChild(opt);
}

const player = { x: 2 * tileSize, y: 11 * tileSize, size: 20, speed: 2.4, color: '#ef4444' };
const engineer = {
  id: 'engineer',
  name: '工程师',
  x: 6 * tileSize + 6,
  y: 11 * tileSize + 6,
  size: 20,
  color: '#10b981',
};

const keys = {};
let nearEngineer = false;

function appendChat(type, who, emoji) {
  const div = document.createElement('div');
  div.className = `chat-entry ${type}`;
  div.textContent = `${who}: ${emoji}`;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function isBlockedRect(px, py, size) {
  const left = Math.floor(px / tileSize);
  const right = Math.floor((px + size - 1) / tileSize);
  const top = Math.floor(py / tileSize);
  const bottom = Math.floor((py + size - 1) / tileSize);
  return [[left, top], [right, top], [left, bottom], [right, bottom]].some(([cx, cy]) => {
    const tile = map[cy]?.[cx];
    return tile === 'W' || tile === 'T' || tile === 'H' || tile === 'P' || tile === 'F';
  });
}

function moveEntity(entity, dx, dy) {
  const nextX = entity.x + dx;
  const nextY = entity.y + dy;
  if (!isBlockedRect(nextX, entity.y, entity.size)) entity.x = nextX;
  if (!isBlockedRect(entity.x, nextY, entity.size)) entity.y = nextY;
}

function engineerReplyToEmoji(emoji) {
  // Simple deterministic mapping (no text, emoji-only)
  const map = {
    '👋': '👋',
    '👍': '✅',
    '👎': '🤔',
    '🤔': '🧠',
    '✅': '👍',
    '❌': '🛠️',
    '🛠️': '⏳',
    '🐛': '🛠️',
    '🧠': '💡',
    '💡': '✅',
    '⏳': '⏳',
  };
  return map[emoji] || '🤔';
}

function update() {
  let dx = 0, dy = 0;
  if (keys.ArrowUp) dy -= player.speed;
  if (keys.ArrowDown) dy += player.speed;
  if (keys.ArrowLeft) dx -= player.speed;
  if (keys.ArrowRight) dx += player.speed;
  moveEntity(player, dx, dy);

  const dist = Math.hypot(player.x - engineer.x, player.y - engineer.y);
  const wasNear = nearEngineer;
  nearEngineer = dist < 42;

  if (nearEngineer && !wasNear) {
    activeNpcLabel.textContent = '当前角色：工程师';
    dialogue.textContent = '靠近了工程师。请选择一个表情包发送。';
  }
  if (!nearEngineer && wasNear) {
    activeNpcLabel.textContent = '当前未锁定角色';
    dialogue.textContent = '靠近工程师开始对话。';
  }
}

function drawTile(x, y, tile) {
  const px = x * tileSize;
  const py = y * tileSize;
  if (tile === 'G') {
    ctx.fillStyle = '#3f9b4f'; ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#4fbf61'; ctx.fillRect(px + 4, py + 6, 4, 4); ctx.fillRect(px + 18, py + 18, 4, 4);
  }
  if (tile === 'W') {
    ctx.fillStyle = '#1f2937'; ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#374151'; ctx.fillRect(px + 4, py + 4, 10, 10); ctx.fillRect(px + 18, py + 16, 8, 8);
  }
  if (tile === 'T') {
    ctx.fillStyle = '#2f6f35'; ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#14532d'; ctx.fillRect(px + 6, py + 4, 20, 18);
    ctx.fillStyle = '#6b4f2a'; ctx.fillRect(px + 13, py + 20, 6, 10);
  }
  if (tile === 'H') {
    ctx.fillStyle = '#3f9b4f'; ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#d97706'; ctx.fillRect(px + 4, py + 10, 24, 18);
    ctx.fillStyle = '#92400e'; ctx.fillRect(px + 10, py + 18, 8, 10);
    ctx.fillStyle = '#fef3c7'; ctx.fillRect(px + 8, py + 14, 6, 6);
  }
  if (tile === 'P') {
    ctx.fillStyle = '#d1b48c'; ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#b08968'; ctx.fillRect(px + 10, py, 12, tileSize);
  }
  if (tile === 'F') {
    ctx.fillStyle = '#4ade80'; ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#2563eb'; ctx.fillRect(px + 8, py + 8, 16, 16);
    ctx.fillStyle = '#93c5fd'; ctx.fillRect(px + 12, py + 12, 8, 8);
  }
}

function drawCharacter(x, y, color, headColor = '#fde68a') {
  ctx.fillStyle = headColor; ctx.fillRect(x + 6, y, 10, 8);
  ctx.fillStyle = color; ctx.fillRect(x + 4, y + 8, 14, 12);
  ctx.fillStyle = '#111827'; ctx.fillRect(x + 5, y + 20, 4, 6); ctx.fillRect(x + 13, y + 20, 4, 6);
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < mapRows; y++) for (let x = 0; x < mapCols; x++) drawTile(x, y, map[y][x]);

  drawCharacter(engineer.x, engineer.y, engineer.color);
  ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('工程师', engineer.x - 8, engineer.y - 6);

  drawCharacter(player.x, player.y, player.color, '#fecaca');
  ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('你', player.x + 4, player.y - 6);
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!nearEngineer) {
    appendChat('system', '系统', '先靠近工程师');
    return;
  }
  const emoji = emojiSelect.value;
  appendChat('player', '你', emoji);

  // Engineer replies with emoji only
  const reply = engineerReplyToEmoji(emoji);
  appendChat('npc', '工程师', reply);
  dialogue.textContent = '表情包已发送。';
});

window.addEventListener('keydown', (e) => {
  keys[e.key] = true;
  keys[e.key.toLowerCase?.() || e.key] = true;
});
window.addEventListener('keyup', (e) => {
  keys[e.key] = false;
  keys[e.key.toLowerCase?.() || e.key] = false;
});

function loop() {
  update();
  render();
  requestAnimationFrame(loop);
}

activeNpcLabel.textContent = '当前未锁定角色';
dialogue.textContent = '靠近工程师开始对话。';
loop();
