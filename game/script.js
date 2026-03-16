const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const dialogue = document.getElementById('dialogue');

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

const npcs = [
  {
    name: '商人', x: 10 * tileSize + 6, y: 7 * tileSize + 6, color: '#f59e0b',
    lines: '商人：欢迎来到小镇。\n我卖地图、药水，还有一点消息。\n想做游戏？先把循环跑稳。'
  },
  {
    name: '工程师', x: 4 * tileSize + 6, y: 6 * tileSize + 6, color: '#10b981',
    lines: '工程师：结构先搭好，再谈功能堆叠。\n把系统拆小，你会轻松很多。'
  },
  {
    name: '教授', x: 9 * tileSize + 6, y: 3 * tileSize + 6, color: '#8b5cf6',
    lines: '教授：设计不是堆内容，是建立规则。\n有规则，世界才有趣。'
  }
];

function isBlocked(px, py) {
  const left = Math.floor(px / tileSize);
  const right = Math.floor((px + player.size - 1) / tileSize);
  const top = Math.floor(py / tileSize);
  const bottom = Math.floor((py + player.size - 1) / tileSize);

  const points = [
    [left, top], [right, top], [left, bottom], [right, bottom]
  ];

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

  let activeNpc = null;
  let nearest = Infinity;
  for (const npc of npcs) {
    const dist = Math.hypot((player.x - npc.x), (player.y - npc.y));
    if (dist < 42 && dist < nearest) {
      nearest = dist;
      activeNpc = npc;
    }
  }
  dialogue.textContent = activeNpc ? activeNpc.lines : '靠近角色开始对话。';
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

window.addEventListener('keydown', (e) => {
  keys[e.key] = true;
  keys[e.key.toLowerCase?.() || e.key] = true;
});
window.addEventListener('keyup', (e) => {
  keys[e.key] = false;
  keys[e.key.toLowerCase?.() || e.key] = false;
});

loop();
