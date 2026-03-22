const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const chatForm = document.getElementById('chatForm');
const emojiInput = document.getElementById('emojiInput');
const chatLog = document.getElementById('chatLog');
const mineLink = document.getElementById('mineLink');
const bgm = document.getElementById('bgm');
const bgmToggle = document.getElementById('bgmToggle');
const roomSearchForm = document.getElementById('roomSearchForm');
const roomSearchInput = document.getElementById('roomSearch');
const engineerStatusSwitchWrap = document.getElementById('engineerStatusSwitchWrap');
const engineerStatusIndicator = document.getElementById('engineerStatusIndicator');
const statusOnlineBtn = document.getElementById('statusOnlineBtn');
const statusOfflineBtn = document.getElementById('statusOfflineBtn');

const tileSize = 32;
const mapCols = 20;
const mapRows = 15;

// Forest-town map (Kenney Tiny Town-inspired vibe, but still drawn procedurally)
// Legend: W=rock border, G=grass, T=tree, P=path, H=house, F=water/fountain, R=road
const map = [
  'WWWWWWWWWWWWWWWWWWWW',
  'WGGGGGTTTGGGGGGTTTGW',
  'WGGGGTTTTGGGGGTTTTGW',
  'WGGTTPPPPPPPPPPTTGGW',
  'WGGTTPHHPPPPHHPTTGGW',
  'WGGGPPPPPRRRPPPPGGGW',
  'WGGGPPPPPRFRPPPPGGGW',
  'WGGGPPPPPRRRPPPPGGGW',
  'WGGGTTPHHPPPPHHPTTGGW',
  'WGGGTTPPPPPPPPPPTTGGW',
  'WGGGGTTTTGGGGGTTTTGW',
  'WGGGGGTTTGGGGGGTTTGW',
  'WGGGGGGGGGGGGGGGGGGW',
  'WGGGTTTGGGTTTGGGTTGW',
  'WWWWWWWWWWWWWWWWWWWW'
];

const roomFromQuery = (() => {
  try {
    const u = new URL(window.location.href);
    return u.searchParams.get('room') || '';
  } catch {
    return '';
  }
})();
const mineRoomStored = (localStorage.getItem('mineRoom') || '').trim();

function normalizeRoomId(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
  if (/^\d{1,8}$/.test(digits) && digits.length > 0) return digits.padStart(8, '0');
  return null;
}

function computeActiveRoom() {
  // Explicit URL room takes priority: /r/<id> or ?room=<id>
  const pathMatch = window.location.pathname.match(/\/r\/(\d+)/);
  const urlRoom = pathMatch ? pathMatch[1] : null;
  const params = new URLSearchParams(window.location.search);
  const paramRoom = params.get('room');

  const explicit = normalizeRoomId(urlRoom || paramRoom || roomFromQuery);
  if (explicit) return explicit;

  // Requirement: on homepage, always show/join the default room.
  const p = (window.location.pathname || '/').toLowerCase();
  if (p === '/' || p === '/index.html') return '00000001';

  // Elsewhere, fall back to user's stored room.
  const stored = normalizeRoomId(mineRoomStored);
  if (stored) return stored;

  return '00000001';
}

const room = computeActiveRoom();

function computeRoomDisplay() {
  return room;
}

function showRoom() {
  const roomDisplayEl = document.getElementById('roomDisplay');
  if (!roomDisplayEl) return;
  const displayRoom = computeRoomDisplay();
  roomDisplayEl.textContent = `Room: ${displayRoom}`;
}

// Ensure room shows on homepage even if this script is loaded in <head> or executed early.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', showRoom, { once: true });
} else {
  showRoom();
}

// Allow front-end to talk to a separately hosted back-end (e.g. GitHub Pages → Render/VPS)
// Priority: ?api=<url> → localStorage.apiBaseUrl → same-origin
const apiFromQuery = (() => {
  try {
    const u = new URL(window.location.href);
    return u.searchParams.get('api') || '';
  } catch {
    return '';
  }
})();
const apiBaseUrlRaw = (apiFromQuery || localStorage.getItem('apiBaseUrl') || '').trim();
const API_BASE_URL = apiBaseUrlRaw ? apiBaseUrlRaw.replace(/\/$/, '') : '';
if (apiFromQuery) localStorage.setItem('apiBaseUrl', API_BASE_URL);

function apiUrl(p) {
  if (!API_BASE_URL) return p;
  if (p.startsWith('http://') || p.startsWith('https://')) return p;
  return API_BASE_URL + p;
}

function buildRoomLink(roomId) {
  const u = new URL(window.location.href);
  u.searchParams.set('room', roomId);
  // keep api param if present (for GitHub Pages)
  if (API_BASE_URL) u.searchParams.set('api', API_BASE_URL);
  return u.toString();
}

async function renderRoomGrid() {
  // roomGridEl removed - function kept for compatibility
  return;
}

async function apiFetch(p, options) {
  return fetch(apiUrl(p), { cache: 'no-store', ...options });
}

let playerId = null;
let isOwner = false;
let engineerMode = 'online';

const player = { x: 2 * tileSize, y: 11 * tileSize, size: 20, speed: 2.4, color: '#ef4444' };
const engineer = {
  name: '工程师',
  x: 6 * tileSize + 6,
  y: 11 * tileSize + 6,
  size: 20,
  color: '#10b981',
};

function pickRandomEngineerSpawn() {
  // Randomize initial engineer spawn so it appears around the map.
  // Only spawn on non-blocked tiles, with small padding from edges.
  const candidates = [];
  for (let y = 1; y < mapRows - 1; y++) {
    for (let x = 1; x < mapCols - 1; x++) {
      const tile = map[y]?.[x];
      // Prefer grass tiles, but allow any tile that isn't blocked by collision.
      if (tile !== 'G') continue;
      const px = x * tileSize + 6;
      const py = y * tileSize + 6;
      if (!isBlockedRect(px, py, engineer.size)) candidates.push([px, py]);
    }
  }
  if (!candidates.length) return;
  const [px, py] = candidates[Math.floor(Math.random() * candidates.length)];
  engineer.x = px;
  engineer.y = py;
}

pickRandomEngineerSpawn();

const keys = {};
let nearEngineer = false;
let remotePlayers = [];
let lastStatePostAt = 0;

function appendChat(type, who, content) {
  const div = document.createElement('div');
  div.className = `chat-entry ${type}`;
  div.textContent = `${who}: ${content}`;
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

// Extract emojis (approx): keep extended pictographic code points
function extractEmojis(text) {
  // Uses Unicode property escapes (supported in modern browsers)
  const matches = text.match(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu);
  return matches || [];
}

function engineerReply(emojis) {
  // Emoji-only response: infer intent from the whole message, then reply with 1-3 emojis.
  const has = (set) => emojis.some((e) => set.includes(e));

  const greet = ['👋'];
  const approve = ['👍', '✅'];
  const disapprove = ['👎', '❌'];
  const think = ['🤔', '🧠'];
  const bug = ['🐛'];
  const fix = ['🛠️'];
  const wait = ['⏳'];
  const idea = ['💡'];

  // Priority intents
  if (has(greet)) return '👋✅';

  if (has(bug) && (has(fix) || has(wait))) return '🛠️⏳';
  if (has(bug)) return '🛠️🤔';

  if (has(disapprove) && has(think)) return '🤔🧠';
  if (has(disapprove)) return '🤔';

  if (has(approve) && has(idea)) return '💡✅';
  if (has(approve)) return '✅';

  if (has(fix)) return '🛠️✅';
  if (has(wait)) return '⏳';
  if (has(idea)) return '💡';
  if (has(think)) return '🤔';

  // Default: acknowledge + think
  return '🤔';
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
    emojiInput.focus();
  }
}

// Kenney Tiny Town (CC0) tiles — used when available
const KENNEY = {
  tileSize: 16,
  // minimal set we need for this prototype
  tiles: {
    grass: 'assets/kenney-tiny-town/Tiles/tile_0001.png',
    sand: 'assets/kenney-tiny-town/Tiles/tile_0012.png',
    stone: 'assets/kenney-tiny-town/Tiles/tile_0048.png',
    tree: 'assets/kenney-tiny-town/Tiles/tile_0030.png',
  },
  images: {},
  ready: false,
};

function loadKenneyTiles() {
  const entries = Object.entries(KENNEY.tiles);
  let loaded = 0;
  if (!entries.length) return;

  for (const [key, src] of entries) {
    const img = new Image();
    img.onload = () => {
      loaded += 1;
      if (loaded >= entries.length) KENNEY.ready = true;
    };
    img.onerror = () => { loaded += 1; };
    img.src = src;
    KENNEY.images[key] = img;
  }
}

loadKenneyTiles();

function drawKenneyTile(img, px, py) {
  if (!img || !img.complete || img.naturalWidth === 0) return false;
  // render crisp pixel art
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, px, py, tileSize, tileSize);
  return true;
}

function hash2(x, y) {
  const n = (x * 374761393 + y * 668265263) ^ (x * 1274126177);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967295;
}

function drawTile(x, y, tile) {
  const px = x * tileSize;
  const py = y * tileSize;
  const n = hash2(x, y);

  // Base layers
  if (tile === 'G') {
    if (drawKenneyTile(KENNEY.images.grass, px, py)) return;
    ctx.fillStyle = '#449a54'; ctx.fillRect(px, py, tileSize, tileSize);
    return;
  }

  if (tile === 'P') {
    if (drawKenneyTile(KENNEY.images.sand, px, py)) return;
    ctx.fillStyle = '#d9c29a'; ctx.fillRect(px, py, tileSize, tileSize);
    return;
  }

  if (tile === 'R') {
    if (drawKenneyTile(KENNEY.images.stone, px, py)) return;
    ctx.fillStyle = '#9aa3b2'; ctx.fillRect(px, py, tileSize, tileSize);
    return;
  }

  if (tile === 'W') {
    // Border: use stone if available
    if (drawKenneyTile(KENNEY.images.stone, px, py)) return;
    ctx.fillStyle = '#2a2f3b'; ctx.fillRect(px, py, tileSize, tileSize);
    return;
  }

  // Composite tiles (grass base + overlay)
  if (tile === 'T') {
    // grass base
    if (!drawKenneyTile(KENNEY.images.grass, px, py)) {
      ctx.fillStyle = '#449a54'; ctx.fillRect(px, py, tileSize, tileSize);
    }
    // overlay tree
    if (!drawKenneyTile(KENNEY.images.tree, px, py)) {
      // fallback mini tree
      ctx.fillStyle = '#1f6a35'; ctx.fillRect(px + 6, py + 6, 20, 16);
      ctx.fillStyle = '#7a5a3a'; ctx.fillRect(px + 14, py + 20, 4, 10);
    }
    return;
  }

  if (tile === 'H') {
    // Keep a simple procedural house (we didn't wire multi-tile Kenney houses yet)
    if (!drawKenneyTile(KENNEY.images.grass, px, py)) ctx.fillStyle = '#449a54', ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#b45309'; ctx.fillRect(px + 4, py + 8, 24, 10);
    ctx.fillStyle = '#f1f5f9'; ctx.fillRect(px + 6, py + 18, 20, 12);
    ctx.fillStyle = '#7c3f15'; ctx.fillRect(px + 14, py + 22, 4, 8);
    return;
  }

  if (tile === 'F') {
    // Fountain/water fallback
    if (!drawKenneyTile(KENNEY.images.grass, px, py)) ctx.fillStyle = '#449a54', ctx.fillRect(px, py, tileSize, tileSize);
    ctx.fillStyle = '#2b6cb0'; ctx.fillRect(px + 7, py + 7, 18, 18);
    ctx.fillStyle = '#63b3ed'; ctx.fillRect(px + 10, py + 10, 6, 6);
    if (n > 0.5) ctx.fillStyle = 'rgba(255,255,255,0.30)', ctx.fillRect(px + 12, py + 12, 3, 3);
    return;
  }
}

function drawCharacter(x, y, color, headColor = '#fde68a') {
  ctx.fillStyle = headColor; ctx.fillRect(x + 6, y, 10, 8);
  ctx.fillStyle = color; ctx.fillRect(x + 4, y + 8, 14, 12);
  ctx.fillStyle = '#111827'; ctx.fillRect(x + 5, y + 20, 4, 6); ctx.fillRect(x + 13, y + 20, 4, 6);
}

function drawSleepingCharacter(x, y, color) {
  // Draw a simple "lying down" sprite
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(x, y + 10, 18, 8); // head
  ctx.fillStyle = color;
  ctx.fillRect(x + 18, y + 8, 18, 12); // body
  ctx.fillStyle = '#111827';
  ctx.fillRect(x + 26, y + 18, 4, 4);
  ctx.fillRect(x + 34, y + 18, 4, 4);
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < mapRows; y++) for (let x = 0; x < mapCols; x++) drawTile(x, y, map[y][x]);

  // engineer
  if (engineerMode === 'offline') {
    drawSleepingCharacter(engineer.x, engineer.y, engineer.color);
    ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('工程师😴', engineer.x - 8, engineer.y - 6);
  } else {
    drawCharacter(engineer.x, engineer.y, engineer.color);
    ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('工程师', engineer.x - 8, engineer.y - 6);
  }

  // other players (hidden by design)
  // Intentionally do not render remote players; only show local player + engineer.

  // local player
  drawCharacter(player.x, player.y, player.color, '#fecaca');
  ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText('你', player.x + 4, player.y - 6);
}

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!nearEngineer) {
    appendChat('system', '系统', '先靠近工程师');
    return;
  }

  const raw = emojiInput.value;
  const emojis = extractEmojis(raw);
  if (emojis.length === 0) {
    appendChat('system', '系统', '只能发送表情包');
    return;
  }

  const outgoing = emojis.join('');
  emojiInput.value = '';
  appendChat('player', '你', outgoing);

  // Offline: never call bot/back-end thinking, reply locally.
  if (engineerMode === 'offline') {
    appendChat('npc', '工程师', '😴');
    return;
  }

  // Online: ask engineer (Syber relay) to infer meaning and reply with emoji-only.
  try {
    const prompt = `玩家发送的表情序列是：${outgoing}\n请你理解其含义，并只用 1-3 个表情包进行回应。要求：只输出表情，不要输出任何文字、标点或空格。`;
    const response = await apiFetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ npc: 'engineer', text: prompt, source: 'emoji-only', playerId: 'Vincent' })
    });
    const data = await response.json();
    if (!data?.ok) throw new Error(data?.error || 'chat failed');

    const replyEmojis = extractEmojis(String(data.reply || ''));
    const reply = replyEmojis.length ? replyEmojis.join('') : engineerReply(emojis); // last-resort fallback
    appendChat('npc', '工程师', reply);
  } catch {
    // Fallback: local heuristic
    const reply = engineerReply(emojis);
    appendChat('npc', '工程师', reply);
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

// Layout mode toggle: AUTO → MOBILE → DESKTOP
// Mobile D-pad (touch)
const dpad = document.getElementById('dpad');
if (dpad) {
  const press = (key, down) => {
    keys[key] = down;
    keys[key.toLowerCase?.() || key] = down;
  };

  dpad.querySelectorAll('[data-key]').forEach((btn) => {
    const key = btn.getAttribute('data-key');
    const onDown = (e) => { e.preventDefault(); press(key, true); };
    const onUp = (e) => { e.preventDefault(); press(key, false); };

    btn.addEventListener('pointerdown', onDown);
    btn.addEventListener('pointerup', onUp);
    btn.addEventListener('pointercancel', onUp);
    btn.addEventListener('pointerleave', onUp);
  });
}

function getDeviceSuffix() {
  // Stable per device/browser to avoid duplicate "Vincent" names across tabs/devices.
  try {
    const key = 'deviceSuffix';
    let v = (localStorage.getItem(key) || '').trim();
    if (!/^[a-f0-9]{4}$/i.test(v)) {
      v = Math.random().toString(16).slice(2, 6).padEnd(4, '0');
      localStorage.setItem(key, v);
    }
    return v.toUpperCase();
  } catch {
    return Math.random().toString(16).slice(2, 6).padEnd(4, '0').toUpperCase();
  }
}

function getPlayerName() {
  return 'Me';
}

async function joinRoom() {
  try {
    const res = await apiFetch('/api/room/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, name: getPlayerName() })
    });
    const data = await res.json();
    if (data?.ok) {
      playerId = data.playerId;
      isOwner = Boolean(data.isOwner);
      // spawn player near server-provided position
      if (typeof data.x === 'number') player.x = data.x;
      if (typeof data.y === 'number') player.y = data.y;
      if (typeof data.color === 'string') player.color = data.color;

      // Only owner can control engineer online/offline
      if (!isOwner) {
        if (engineerStatusSwitchWrap) engineerStatusSwitchWrap.style.display = 'none';
      }
    }
  } catch {
    // ignore
  }
}

async function pollPlayers() {
  if (!playerId) return;
  try {
    const res = await apiFetch(`/api/room/players?room=${encodeURIComponent(room)}`);
    const data = await res.json();
    if (data?.ok && Array.isArray(data.players)) {
      remotePlayers = data.players;
    }
  } catch {
    // ignore
  }
}

async function pollEngineerStatus() {
  try {
    const res = await apiFetch(`/api/engineer/status?room=${encodeURIComponent(room)}`);
    const data = await res.json();
    if (data?.ok && (data.status === 'online' || data.status === 'offline')) {
      engineerMode = data.status;
      if (engineerStatusIndicator) engineerStatusIndicator.textContent = engineerMode;
      if (statusOnlineBtn && statusOfflineBtn) {
        statusOnlineBtn.classList.toggle('active', engineerMode === 'online');
        statusOfflineBtn.classList.toggle('active', engineerMode === 'offline');
      }
    }
  } catch {
    // ignore
  }
}

async function setEngineerStatus(status) {
  if (!isOwner) return;
  try {
    const res = await apiFetch('/api/engineer/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, playerId, status })
    });
    const data = await res.json();
    if (data?.ok) {
      engineerMode = data.status;
      if (engineerStatusIndicator) engineerStatusIndicator.textContent = engineerMode;
      await pollEngineerStatus();
    }
  } catch {
    // ignore
  }
}

async function postState() {
  if (!playerId) return;
  try {
    await apiFetch('/api/room/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, playerId, x: player.x, y: player.y })
    });
  } catch {
    // ignore
  }
}

function loop() {
  update();

  // send state at ~2Hz
  const t = performance.now();
  if (t - lastStatePostAt > 500) {
    lastStatePostAt = t;
    postState();
  }

  render();
  requestAnimationFrame(loop);
}

function updateMineLink() {
  if (!mineLink) return;
  const mineRoom = (localStorage.getItem('mineRoom') || '').trim();
  if (/^\d{8}$/.test(mineRoom)) mineLink.href = `/?room=${mineRoom}`;
  else mineLink.href = '/';
}

function sanitizeRoomDigits(s) {
  return String(s || '').replace(/\D+/g, '').slice(0, 8);
}

function normalizeRoomId8(raw) {
  const digits = sanitizeRoomDigits(raw);
  if (!digits) return '';
  return digits.padStart(8, '0');
}

if (roomSearchInput) {
  roomSearchInput.addEventListener('input', () => {
    // While typing, keep only digits (max 8).
    const v = sanitizeRoomDigits(roomSearchInput.value);
    if (roomSearchInput.value !== v) roomSearchInput.value = v;
  });

  roomSearchInput.addEventListener('blur', () => {
    // Requirement: show 8 digits in the search box.
    const v = normalizeRoomId8(roomSearchInput.value);
    if (v) roomSearchInput.value = v;
  });
}

if (roomSearchForm) {
  roomSearchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const roomId = normalizeRoomId8(roomSearchInput?.value);
    if (!roomId) return;
    if (roomSearchInput) roomSearchInput.value = roomId;
    // Save as mine + jump through redirect
    try { localStorage.setItem('mineRoom', roomId); } catch {}
    updateMineLink();
    window.location.href = `/r/${roomId}`;
  });
}

function setupBgm() {
  if (!bgm || !bgmToggle) return;
  bgm.volume = 0.6;

  const setUi = (playing) => {
    bgmToggle.classList.toggle('playing', playing);
    bgmToggle.textContent = playing ? '❚❚' : '♪';
  };

  const wasPlaying = localStorage.getItem('bgmPlaying') === '1';
  setUi(false);

  const tryPlay = async () => {
    try {
      await bgm.play();
      localStorage.setItem('bgmPlaying', '1');
      setUi(true);
    } catch {
      // Autoplay may be blocked; keep UI paused until user taps.
      localStorage.setItem('bgmPlaying', '0');
      setUi(false);
    }
  };

  const pause = () => {
    try { bgm.pause(); } catch {}
    localStorage.setItem('bgmPlaying', '0');
    setUi(false);
  };

  bgmToggle.addEventListener('click', () => {
    if (bgm.paused) tryPlay();
    else pause();
  });

  // If user previously enabled music, try to resume (may still require gesture)
  if (wasPlaying) tryPlay();
}

setupBgm();
updateMineLink();

joinRoom().then(() => {
  pollPlayers();
  pollEngineerStatus();
  postState();

  setInterval(pollPlayers, 1000);
  setInterval(pollEngineerStatus, 1000);

  // Heartbeat: keep presence even if rAF is throttled (mobile background)
  setInterval(postState, 2000);
});

loop();
