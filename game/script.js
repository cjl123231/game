const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const dialogue = document.getElementById('dialogue');
const activeNpcLabel = document.getElementById('activeNpc');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const chatLog = document.getElementById('chatLog');

const tileSize = 32;
const mapCols = 20;
const mapRows = 15;
const playerId = 'Vincent';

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

const player = { x: 2 * tileSize, y: 11 * tileSize, size: 20, speed: 2.4, color: '#ef4444' };
const keys = {};
let activeNpc = null;
let statusState = { syberRelay: { enabled: false, mode: 'local-agent' }, npcs: {} };

// Only one NPC in game: engineer (Syber)
const engineer = {
  id: 'engineer',
  name: '工程师',
  handle: 'Syber',
  x: 6 * tileSize + 6,
  y: 11 * tileSize + 6,
  size: 20,
  color: '#10b981',
  intro: '工程师：我是 Syber。代码、调试、架构问题直接问。'
};

const engineerAI = {
  speed: 1.25,
  dirX: 0,
  dirY: 0,
  nextTurnAt: 0,
  chatUntil: 0,
  cooldownUntil: 0,
  avoidUntil: 0,
  avoidX: 0,
  avoidY: 0,
  pending: false,
};

function nowMs() {
  return performance.now();
}

function appendChat(type, text, source = '') {
  const div = document.createElement('div');
  div.className = `chat-entry ${type}`;
  div.textContent = source ? `[${source}] ${text}` : text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function renderHistory(items) {
  chatLog.innerHTML = '';
  for (const item of items) {
    const source = item.source === 'game' ? 'GAME' : item.source;
    const text = item.role === 'player' ? `${item.who}：${item.text}` : item.text;
    appendChat(item.role === 'player' ? 'player' : 'npc', text, source);
  }
}

function statusText() {
  const primary = statusState.syberRelay?.enabled ? `Syber 实时代理(${statusState.syberRelay.mode})` : 'Syber 未连接';
  return `当前角色：工程师 · ${primary}`;
}

function setNpcStatus() {
  activeNpcLabel.textContent = statusText();
  dialogue.textContent = engineer.intro;
  chatInput.placeholder = '输入你想对工程师说的话...';
  loadHistory();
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

function chooseRandomDir(ai) {
  const dirs = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [-1, 1], [1, -1], [-1, -1],
    [0, 0]
  ];
  const [dx, dy] = dirs[Math.floor(Math.random() * dirs.length)];
  const len = Math.hypot(dx, dy) || 1;
  ai.dirX = dx / len;
  ai.dirY = dy / len;
}

async function engineerAmbientHello() {
  const t = nowMs();
  if (engineerAI.pending || t < engineerAI.cooldownUntil) return;
  engineerAI.pending = true;
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ npc: 'engineer', text: '玩家靠近了你，请主动简短打招呼并问要解决什么技术问题。最多2句。', source: 'ambient', playerId })
    });
    const data = await response.json();
    if (data?.ok) {
      const line = `工程师：${data.reply}`;
      dialogue.textContent = line;
      appendChat('npc', line, 'AMBIENT');
    }
  } catch {
    // ignore
  } finally {
    engineerAI.pending = false;
  }
}

function updateEngineerAI(dt) {
  const t = nowMs();

  if (t < engineerAI.chatUntil) return;

  if (t < engineerAI.avoidUntil) {
    moveEntity(engineer, engineerAI.avoidX * engineerAI.speed * dt, engineerAI.avoidY * engineerAI.speed * dt);
    return;
  }

  // Encounter player
  const dist = Math.hypot(engineer.x - player.x, engineer.y - player.y);
  if (dist < 34) {
    if (t >= engineerAI.cooldownUntil) {
      engineerAI.chatUntil = t + 1800;
      engineerAI.cooldownUntil = t + 5000;
      // move away after greeting
      const vx = engineer.x - player.x;
      const vy = engineer.y - player.y;
      const len = Math.hypot(vx, vy) || 1;
      engineerAI.avoidX = vx / len;
      engineerAI.avoidY = vy / len;
      engineerAI.avoidUntil = engineerAI.chatUntil + 1600;
      engineerAmbientHello();
    }
    return;
  }

  // Wander
  if (t >= engineerAI.nextTurnAt) {
    chooseRandomDir(engineerAI);
    engineerAI.nextTurnAt = t + 1000 + Math.random() * 1400;
  }

  moveEntity(engineer, engineerAI.dirX * engineerAI.speed * dt, engineerAI.dirY * engineerAI.speed * dt);
}

function update(dt) {
  let dx = 0, dy = 0;
  if (keys.ArrowUp) dy -= player.speed;
  if (keys.ArrowDown) dy += player.speed;
  if (keys.ArrowLeft) dx -= player.speed;
  if (keys.ArrowRight) dx += player.speed;
  moveEntity(player, dx, dy);

  // Engineer no longer wanders; keep only proximity-based ambient hello.
  const distToEngineer = Math.hypot(engineer.x - player.x, engineer.y - player.y);
  if (distToEngineer < 34) {
    const t = nowMs();
    if (t >= engineerAI.cooldownUntil) {
      engineerAI.chatUntil = t + 1800;
      engineerAI.cooldownUntil = t + 5000;
      engineerAmbientHello();
    }
  }

  // Active NPC selection: only engineer
  const dist = Math.hypot(player.x - engineer.x, player.y - engineer.y);
  activeNpc = dist < 42 ? engineer : null;
  if (activeNpc) {
    activeNpcLabel.textContent = statusText();
  } else {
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

  // engineer
  drawCharacter(engineer.x, engineer.y, engineer.color);
  ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('工程师', engineer.x - 8, engineer.y - 6);

  // player
  drawCharacter(player.x, player.y, player.color, '#fecaca');
  ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('你', player.x + 4, player.y - 6);
}

async function loadStatus() {
  try {
    const response = await fetch('/api/status', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    statusState = data;
    if (activeNpc) activeNpcLabel.textContent = statusText();
  } catch {
    // ignore
  }
}

async function loadHistory() {
  if (!activeNpc) return;
  try {
    const response = await fetch(`/api/history?npc=engineer&playerId=${encodeURIComponent(playerId)}&limit=20`, { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    renderHistory(data.items || []);
  } catch {
    // ignore
  }
}

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  if (!activeNpc) {
    appendChat('system', '系统：先靠近工程师。', 'GAME');
    chatInput.value = '';
    return;
  }

  chatInput.value = '';

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ npc: 'engineer', text, source: 'game', playerId })
    });
    const data = await response.json();
    if (!data.ok) throw new Error(data.error || 'chat failed');
    dialogue.textContent = `工程师 已通过 ${data.via} 回复。`;
    await loadHistory();
    await loadStatus();
  } catch (error) {
    appendChat('system', `系统：对话失败：${error.message}`, 'GAME');
  }
});

window.addEventListener('keydown', (e) => {
  keys[e.key] = true;
  keys[e.key.toLowerCase?.() || e.key] = true;
});
window.addEventListener('keyup', (e) => {
  keys[e.key] = false;
  keys[e.key.toLowerCase?.() || e.key] = false;
});

let lastFrameAt = nowMs();
function loop() {
  const t = nowMs();
  const dt = Math.min(32, Math.max(0, t - lastFrameAt)) / 16.6667;
  lastFrameAt = t;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

setNpcStatus();
loadStatus();
loop();
setInterval(() => {
  loadStatus();
  loadHistory();
}, 1500);
