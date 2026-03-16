const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const dialogue = document.getElementById('dialogue');
const activeNpcLabel = document.getElementById('activeNpc');
const memorySummary = document.getElementById('memorySummary');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const chatLog = document.getElementById('chatLog');
const backendBanner = document.getElementById('backendBanner');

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
let statusState = { llm: { enabled: false, model: null }, telegram: { enabled: false }, syberRelay: { enabled: false, mode: 'local-agent' }, npcs: {} };

const npcs = [
  { id: 'merchant', name: '商人', handle: '@busman_game_bot', x: 10 * tileSize + 6, y: 7 * tileSize + 6, color: '#f59e0b', intro: '商人：游戏主流程现在优先走本地 NPC 后端。' },
  { id: 'engineer', name: '工程师', handle: 'Syber', x: 4 * tileSize + 6, y: 6 * tileSize + 6, color: '#10b981', intro: '工程师：我是 Syber。理想情况会走实时代理，没接通时就由本地后端按我的风格回退。' },
  { id: 'professor', name: '教授', handle: '@profeser_game_bot', x: 9 * tileSize + 6, y: 3 * tileSize + 6, color: '#8b5cf6', intro: '教授：模型是主智能来源，Telegram 只是附加入口。' }
];

function renderBanner() {
  const llm = statusState.llm?.enabled ? `模型已连接：${statusState.llm.model}` : '模型未连接：当前使用规则回退';
  const tg = statusState.telegram?.enabled ? 'Telegram 附加入口：已启用' : 'Telegram 附加入口：未启用';
  const relay = statusState.syberRelay?.enabled ? `Syber Relay：已启用 (${statusState.syberRelay.mode})` : 'Syber Relay：未接通';
  backendBanner.className = `banner ${(statusState.llm?.enabled || statusState.syberRelay?.enabled) ? 'ok' : 'warn'}`;
  backendBanner.textContent = `NPC 后端优先 · ${llm} · ${tg} · ${relay}`;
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
    const source = item.source === 'telegram' ? 'TG' : item.source === 'game' ? 'GAME' : item.source;
    const text = item.role === 'player' ? `${item.who}：${item.text}` : item.text;
    appendChat(item.role === 'player' ? 'player' : 'npc', text, source);
  }
}

function renderMemory(memory) {
  if (!memory) {
    memorySummary.textContent = '靠近角色后显示你和该角色的关系摘要。';
    return;
  }
  memorySummary.textContent = [
    `关系：${memory.relation || '暂无'}`,
    `摘要：${memory.summary || '暂无摘要'}`,
    `标签：${(memory.tags || []).join('、') || '暂无'}`,
    `最近主题：${memory.lastTopic || '暂无'}`,
  ].join('\n');
}

function statusText(npc) {
  if (!npc) return '当前未锁定角色';
  const info = statusState.npcs?.[npc.id] || {};
  const primary = npc.id === 'engineer'
    ? (statusState.syberRelay?.enabled ? `Syber 实时代理(${statusState.syberRelay.mode})` : (statusState.llm?.enabled ? `模型 ${statusState.llm.model}` : 'Syber 风格规则回退'))
    : (statusState.llm?.enabled ? `模型 ${statusState.llm.model}` : '规则回退');
  const tg = info.telegramConnected ? ` / Telegram @${info.telegramName || npc.handle.replace('@', '')}` : ' / Telegram 未接通';
  return `当前角色：${npc.name} · 主流程:${primary}${tg}`;
}

function setNpcStatus(npc) {
  if (!npc) {
    activeNpcLabel.textContent = '当前未锁定角色';
    dialogue.textContent = '靠近角色开始对话。';
    chatInput.placeholder = '先靠近一个角色，再输入对话内容...';
    renderHistory([]);
    renderMemory(null);
    return;
  }
  activeNpcLabel.textContent = statusText(npc);
  dialogue.textContent = npc.intro;
  chatInput.placeholder = `对 ${npc.name} 说点什么...`;
  loadHistory();
}

function isBlocked(px, py) {
  const left = Math.floor(px / tileSize);
  const right = Math.floor((px + player.size - 1) / tileSize);
  const top = Math.floor(py / tileSize);
  const bottom = Math.floor((py + player.size - 1) / tileSize);
  return [[left, top], [right, top], [left, bottom], [right, bottom]].some(([cx, cy]) => {
    const tile = map[cy]?.[cx];
    return tile === 'W' || tile === 'T' || tile === 'H' || tile === 'P' || tile === 'F';
  });
}

function update() {
  let dx = 0, dy = 0;
  if (keys.ArrowUp) dy -= player.speed;
  if (keys.ArrowDown) dy += player.speed;
  if (keys.ArrowLeft) dx -= player.speed;
  if (keys.ArrowRight) dx += player.speed;
  const nextX = player.x + dx;
  const nextY = player.y + dy;
  if (!isBlocked(nextX, player.y)) player.x = nextX;
  if (!isBlocked(player.x, nextY)) player.y = nextY;

  let nearestNpc = null;
  let nearest = Infinity;
  for (const npc of npcs) {
    const dist = Math.hypot(player.x - npc.x, player.y - npc.y);
    if (dist < 42 && dist < nearest) {
      nearest = dist;
      nearestNpc = npc;
    }
  }
  if (nearestNpc?.id !== activeNpc?.id) {
    activeNpc = nearestNpc;
    setNpcStatus(activeNpc);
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
  for (const npc of npcs) {
    drawCharacter(npc.x, npc.y, npc.color);
    ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText(npc.name, npc.x - 8, npc.y - 6);
  }
  drawCharacter(player.x, player.y, player.color, '#fecaca');
  ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('你', player.x + 4, player.y - 6);
}

async function loadStatus() {
  try {
    const response = await fetch('/api/status');
    statusState = await response.json();
    renderBanner();
    if (activeNpc) activeNpcLabel.textContent = statusText(activeNpc);
  } catch {
    backendBanner.className = 'banner bad';
    backendBanner.textContent = '后端未连接。请先启动 Node 服务。';
  }
}

async function loadHistory() {
  if (!activeNpc) return;
  try {
    const response = await fetch(`/api/history?npc=${encodeURIComponent(activeNpc.id)}&playerId=${encodeURIComponent(playerId)}&limit=20`);
    const data = await response.json();
    renderHistory(data.items || []);
    renderMemory(data.memory);
  } catch {
    appendChat('system', '系统：读取聊天记录失败。', 'GAME');
  }
}

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  if (!activeNpc) {
    appendChat('system', '系统：你附近没有角色。先走近他们。', 'GAME');
    chatInput.value = '';
    return;
  }
  chatInput.value = '';
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ npc: activeNpc.id, text, source: 'game', playerId })
    });
    const data = await response.json();
    if (!data.ok) throw new Error(data.error || 'chat failed');
    dialogue.textContent = `${activeNpc.name} 已通过 ${data.via} 回复。`;
    renderMemory(data.memory);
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

function loop() {
  update();
  render();
  requestAnimationFrame(loop);
}

setNpcStatus(null);
loadStatus();
loop();
setInterval(() => { loadStatus(); loadHistory(); }, 3000);
