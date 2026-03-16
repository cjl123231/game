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

const npcs = [
  {
    id: 'merchant',
    name: '商人',
    handle: '@busman_game_bot',
    x: 10 * tileSize + 6,
    y: 7 * tileSize + 6,
    color: '#f59e0b',
    intro: '商人：欢迎来到小镇。想买地图、补给，还是消息？',
    reply(input) {
      if (/买|金币|卖|货|地图/.test(input)) return '商人：货没问题，前提是你得先攒够金币。探索、任务、交易，三条路都行。';
      if (/你好|hello|hi/.test(input)) return '商人：你好。动作快一点，镇上的好货不等人。';
      return `商人：你说“${input}”。这话我记下了。等以后真接上 ${this.handle}，它就能远程回你。`;
    }
  },
  {
    id: 'engineer',
    name: '工程师',
    handle: 'local_engineer',
    x: 4 * tileSize + 6,
    y: 6 * tileSize + 6,
    color: '#10b981',
    intro: '工程师：系统先搭稳，再加功能。别把代码写成废墟。',
    reply(input) {
      if (/桥|机器|修|建|engine/.test(input)) return '工程师：能做。但先定义输入、状态和失败条件。工程不是许愿。';
      if (/bug|报错|错误/.test(input)) return '工程师：先复现，再定位，再修。别靠祈祷调试。';
      return `工程师：关于“${input}”，我的建议是：拆模块，定接口，逐步验证。`;
    }
  },
  {
    id: 'professor',
    name: '教授',
    handle: '@profeser_game_bot',
    x: 9 * tileSize + 6,
    y: 3 * tileSize + 6,
    color: '#8b5cf6',
    intro: '教授：设计不是堆内容，是建立规则。你想讨论哪一类规则？',
    reply(input) {
      if (/规则|设计|系统|玩法/.test(input)) return '教授：好的玩法=少量规则 × 可预期反馈 × 可组合后果。复杂不是重点，清晰才是。';
      if (/剧情|世界观|故事/.test(input)) return '教授：先定义冲突，再安排角色立场。没有冲突，故事只是设定说明书。';
      return `教授：你提到“${input}”。等接上 ${this.handle} 后，可以把它做成更完整的知识型角色对话。`;
    }
  }
];

function appendChat(type, text) {
  const div = document.createElement('div');
  div.className = `chat-entry ${type}`;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function setNpcStatus(npc) {
  if (!npc) {
    activeNpcLabel.textContent = '当前未锁定角色';
    dialogue.textContent = '靠近角色开始对话。';
    chatInput.placeholder = '先靠近一个角色，再输入对话内容...';
    return;
  }

  activeNpcLabel.textContent = `当前角色：${npc.name} (${npc.handle})`;
  dialogue.textContent = npc.intro;
  chatInput.placeholder = `对 ${npc.name} 说点什么...`;
}

function isBlocked(px, py) {
  const left = Math.floor(px / tileSize);
  const right = Math.floor((px + player.size - 1) / tileSize);
  const top = Math.floor(py / tileSize);
  const bottom = Math.floor((py + player.size - 1) / tileSize);

  const points = [[left, top], [right, top], [left, bottom], [right, bottom]];

  return points.some(([cx, cy]) => {
    const tile = map[cy]?.[cx];
    return tile === 'W' || tile === 'T' || tile === 'H' || tile === 'P' || tile === 'F';
  });
}

function update() {
  let dx = 0, dy = 0;
  if (keys['ArrowUp'] || keys['w']) dy -= player.speed;
  if (keys['ArrowDown'] || keys['s']) dy += player.speed;
  if (keys['ArrowLeft'] || keys['a']) dx -= player.speed;
  if (keys['ArrowRight'] || keys['d']) dx += player.speed;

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
    ctx.fillStyle = '#3f9b4f';
    ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#4fbf61';
    ctx.fillRect(px + 4, py + 6, 4, 4);
    ctx.fillRect(px + 18, py + 18, 4, 4);
  }
  if (tile === 'W') {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#374151';
    ctx.fillRect(px + 4, py + 4, 10, 10);
    ctx.fillRect(px + 18, py + 16, 8, 8);
  }
  if (tile === 'T') {
    ctx.fillStyle = '#2f6f35';
    ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#14532d';
    ctx.fillRect(px + 6, py + 4, 20, 18);
    ctx.fillStyle = '#6b4f2a';
    ctx.fillRect(px + 13, py + 20, 6, 10);
  }
  if (tile === 'H') {
    ctx.fillStyle = '#3f9b4f';
    ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#d97706';
    ctx.fillRect(px + 4, py + 10, 24, 18);
    ctx.fillStyle = '#92400e';
    ctx.fillRect(px + 10, py + 18, 8, 10);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(px + 8, py + 14, 6, 6);
  }
  if (tile === 'P') {
    ctx.fillStyle = '#d1b48c';
    ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#b08968';
    ctx.fillRect(px + 10, py, 12, tileSize);
  }
  if (tile === 'F') {
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(px + 8, py + 8, 16, 16);
    ctx.fillStyle = '#93c5fd';
    ctx.fillRect(px + 12, py + 12, 8, 8);
  }
}

function drawCharacter(x, y, color, headColor = '#fde68a') {
  ctx.fillStyle = headColor;
  ctx.fillRect(x + 6, y, 10, 8);
  ctx.fillStyle = color;
  ctx.fillRect(x + 4, y + 8, 14, 12);
  ctx.fillStyle = '#111827';
  ctx.fillRect(x + 5, y + 20, 4, 6);
  ctx.fillRect(x + 13, y + 20, 4, 6);
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < mapRows; y++) {
    for (let x = 0; x < mapCols; x++) {
      drawTile(x, y, map[y][x]);
    }
  }

  for (const npc of npcs) {
    drawCharacter(npc.x, npc.y, npc.color);
    ctx.fillStyle = '#000';
    ctx.font = '12px monospace';
    ctx.fillText(npc.name, npc.x - 8, npc.y - 6);
  }

  drawCharacter(player.x, player.y, player.color, '#fecaca');
  ctx.fillStyle = '#000';
  ctx.font = '12px monospace';
  ctx.fillText('你', player.x + 4, player.y - 6);
}

function loop() {
  update();
  render();
  requestAnimationFrame(loop);
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;

  if (!activeNpc) {
    appendChat('player', `你：${text}`);
    appendChat('npc', '系统：你附近没有角色。先走近他们。');
    chatInput.value = '';
    return;
  }

  appendChat('player', `你 → ${activeNpc.name}：${text}`);
  appendChat('npc', `${activeNpc.name}：${activeNpc.reply(text)}`);
  dialogue.textContent = `${activeNpc.name} 对你的回应已记录在下方。`;
  chatInput.value = '';
});

window.addEventListener('keydown', (e) => {
  keys[e.key] = true;
  keys[e.key.toLowerCase?.() || e.key] = true;
});
window.addEventListener('keyup', (e) => {
  keys[e.key] = false;
  keys[e.key.toLowerCase?.() || e.key] = false;
});

setNpcStatus(null);
appendChat('npc', '系统：商人和教授已经标记了对应的 bot 标识；当前仍是本地游戏内对话逻辑。');
loop();
