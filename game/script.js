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
let statusState = { llm: { enabled: false, model: null }, telegram: { enabled: false }, syberRelay: { enabled: false, mode: 'local-agent' }, npcs: {} };

const npcs = [
  { id: 'merchant', name: '商人', handle: '@busman_game_bot', x: 10 * tileSize + 6, y: 7 * tileSize + 6, color: '#f59e0b', intro: '商人：负责交易、物资、消息。', size: 20 },
  // Spawn engineer on a guaranteed walkable grass tile (avoid spawning inside blocked tiles like houses/trees)
  { id: 'engineer', name: '工程师', handle: 'Syber', x: 6 * tileSize + 6, y: 11 * tileSize + 6, color: '#10b981', intro: '工程师：我是 Syber。代码、调试、架构问题直接问。', size: 20 },
  { id: 'professor', name: '教授', handle: '@profeser_game_bot', x: 9 * tileSize + 6, y: 3 * tileSize + 6, color: '#8b5cf6', intro: '教授：负责规则、设计、叙事分析。', size: 20 }
];

// NPC AI: wander + stop to chat when meeting other characters
function makeNpcAI(speed) {
  return {
    speed,
    dirX: 0,
    dirY: 0,
    nextTurnAt: 0,
    chatUntil: 0,
    lastPartnerId: null,
    cooldownUntil: 0,
    // after a chat, force separation for a short time
    avoidUntil: 0,
    avoidX: 0,
    avoidY: 0,
  };
}

const npcAI = {
  merchant: makeNpcAI(1.05),
  engineer: { ...makeNpcAI(1.25), pending: false },
  professor: makeNpcAI(0.95),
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
    const source = item.source === 'telegram' ? 'TG' : item.source === 'game' ? 'GAME' : item.source;
    const text = item.role === 'player' ? `${item.who}：${item.text}` : item.text;
    appendChat(item.role === 'player' ? 'player' : 'npc', text, source);
  }
}

function statusText(npc) {
  if (!npc) return '当前未锁定角色';
  const info = statusState.npcs?.[npc.id] || {};
  const primary = npc.id === 'engineer'
    ? (statusState.syberRelay?.enabled ? `Syber 实时代理(${statusState.syberRelay.mode})` : (statusState.llm?.enabled ? `模型 ${statusState.llm.model}` : 'Syber 风格规则回退'))
    : (statusState.llm?.enabled ? `模型 ${statusState.llm.model}` : '规则回退');
  const tg = info.telegramConnected ? ` / Telegram @${info.telegramName || npc.handle.replace('@', '')}` : '';
  return `当前角色：${npc.name} · ${primary}${tg}`;
}

function setNpcStatus(npc) {
  if (!npc) {
    activeNpcLabel.textContent = '当前未锁定角色';
    dialogue.textContent = '靠近角色开始对话。';
    chatInput.placeholder = '先靠近一个角色，再输入对话内容...';
    renderHistory([]);
    return;
  }
  activeNpcLabel.textContent = statusText(npc);
  dialogue.textContent = npc.intro;
  chatInput.placeholder = `对 ${npc.name} 说点什么...`;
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

function encounterDialogue(speakerId, partnerId) {
  if (speakerId === 'engineer') {
    if (partnerId === 'merchant') return '工程师：你这摊位库存要做成结构化，不然迟早炸。\n商人：少废话，能卖就行。';
    if (partnerId === 'professor') return '工程师：规则要能跑通，不然全是空谈。\n教授：规则也需要解释性，否则玩家无法学习。';
    if (partnerId === 'player') return '工程师：需要我改代码，还是先定位报错？';
  }
  if (speakerId === 'merchant') {
    if (partnerId === 'engineer') return '商人：工程师，别光说，给我搞个自动补货系统。\n工程师：先定义数据结构。';
    if (partnerId === 'professor') return '商人：教授，少讲大道理，能不能多来点客流？\n教授：规则会塑造行为。';
    if (partnerId === 'player') return '商人：路过就别空手，买点补给。';
  }
  if (speakerId === 'professor') {
    if (partnerId === 'engineer') return '教授：工程师，你的系统缺少解释层。\n工程师：先跑起来再说。';
    if (partnerId === 'merchant') return '教授：商人，你卖的是物资，玩家买的是确定性。\n商人：听不懂，但挺贵的感觉。';
    if (partnerId === 'player') return '教授：你想讨论规则、设计，还是叙事？';
  }
  return '……';
}

function updateNpcAI(npcId, dt) {
  const ai = npcAI[npcId];
  const npc = npcs.find((n) => n.id === npcId);
  if (!ai || !npc) return;

  const t = nowMs();
  // If chatting, stay still
  if (t < ai.chatUntil) return;

  // After-chat separation: move away from last partner for a moment
  if (t < ai.avoidUntil) {
    moveEntity(npc, ai.avoidX * ai.speed * dt, ai.avoidY * ai.speed * dt);
    return;
  }

  const partners = [
    { id: 'merchant', ref: npcs.find((n) => n.id === 'merchant') },
    { id: 'engineer', ref: npcs.find((n) => n.id === 'engineer') },
    { id: 'professor', ref: npcs.find((n) => n.id === 'professor') },
    { id: 'player', ref: player },
  ].filter((p) => p.ref && p.id !== npcId);

  for (const p of partners) {
    const dist = Math.hypot(npc.x - p.ref.x, npc.y - p.ref.y);
    if (dist < 34) {
      if (t >= ai.cooldownUntil || ai.lastPartnerId !== p.id) {
        ai.lastPartnerId = p.id;
        ai.chatUntil = t + 2200;
        ai.cooldownUntil = t + 5200;

        // After one dialogue round, force them to separate
        const vx = npc.x - p.ref.x;
        const vy = npc.y - p.ref.y;
        const len = Math.hypot(vx, vy) || 1;
        ai.avoidX = vx / len;
        ai.avoidY = vy / len;
        ai.avoidUntil = ai.chatUntil + 1800;

        if (npcId === 'engineer') {
          const partnerLine = partnerLineForEngineer(p.id);
          if (partnerLine) appendChat('npc', partnerLine, 'AMBIENT');
          engineerAmbientSpeak(p.id);
          return;
        }

        const lines = encounterDialogue(npcId, p.id);
        if (!lines) return;
        if (!activeNpc || activeNpc.id === npcId) {
          dialogue.textContent = lines;
        }
        appendChat('npc', lines, 'AMBIENT');
      }
      return;
    }
  }

  if (t >= ai.nextTurnAt) {
    chooseRandomDir(ai);
    ai.nextTurnAt = t + 1000 + Math.random() * 1400;
  }

  moveEntity(npc, ai.dirX * ai.speed * dt, ai.dirY * ai.speed * dt);
}

function update(dt) {
  // Player movement
  let dx = 0, dy = 0;
  if (keys.ArrowUp) dy -= player.speed;
  if (keys.ArrowDown) dy += player.speed;
  if (keys.ArrowLeft) dx -= player.speed;
  if (keys.ArrowRight) dx += player.speed;
  moveEntity(player, dx, dy);

  // NPC movement + encounters
  updateNpcAI('merchant', dt);
  updateNpcAI('engineer', dt);
  updateNpcAI('professor', dt);

  // Active NPC selection: closest to player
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
    const response = await fetch('/api/status', { cache: 'no-store' });
    if (!response.ok) return;
    statusState = await response.json();
    if (activeNpc) activeNpcLabel.textContent = statusText(activeNpc);
  } catch {
    dialogue.textContent = '后端未连接。请先启动 Node 服务。';
  }
}

async function loadHistory() {
  if (!activeNpc) return;
  try {
    const response = await fetch(`/api/history?npc=${encodeURIComponent(activeNpc.id)}&playerId=${encodeURIComponent(playerId)}&limit=20`, { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    renderHistory(data.items || []);
  } catch {
    // 静默重试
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
  const dt = Math.min(32, Math.max(0, t - lastFrameAt)) / 16.6667; // ~60fps normalized
  lastFrameAt = t;

  update(dt);
  render();
  requestAnimationFrame(loop);
}

setNpcStatus(null);
loadStatus();
loop();
setInterval(() => {
  loadStatus();
  loadHistory();
}, 3000);
    method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ npc: activeNpc.id, text, source: 'game', playerId })
    });
    const data = await response.json();
    if (!data.ok) throw new Error(data.error || 'chat failed');
    dialogue.textContent = `${activeNpc.name} 已通过 ${data.via} 回复。`;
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
  const dt = Math.min(32, Math.max(0, t - lastFrameAt)) / 16.6667; // ~60fps normalized
  lastFrameAt = t;

  update(dt);
  render();
  requestAnimationFrame(loop);
}

setNpcStatus(null);
loadStatus();
loop();
setInterval(() => {
  loadStatus();
  loadHistory();
}, 3000);
