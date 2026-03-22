import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 8787);
const PROJECT_ROOT = __dirname;
const ENGINEER_MEMORY_FILE = path.join(__dirname, 'engineer-memory.md');
const STATE_PATH = path.join(__dirname, 'npc-state.json');
const MERCHANT_BOT_TOKEN = process.env.MERCHANT_BOT_TOKEN || '';
const PROFESSOR_BOT_TOKEN = process.env.PROFESSOR_BOT_TOKEN || '';
const ENGINEER_BOT_TOKEN = process.env.ENGINEER_BOT_TOKEN || '';
const LLM_API_KEY = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '';
const LLM_BASE_URL = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';
const TELEGRAM_ENABLED = process.env.TELEGRAM_ENABLED === '1';

// Syber engineer relay: by default, route engineer NPC replies through the running OpenClaw Gateway
// session so "chat with engineer" == "chat with this bot". Disable by setting SYBER_RELAY_ENABLED=0.
const SYBER_RELAY_ENABLED = process.env.SYBER_RELAY_ENABLED !== '0';
const SYBER_RELAY_MODE = process.env.SYBER_RELAY_MODE || 'gateway-session';
const SYBER_RELAY_SESSION_ID = process.env.SYBER_RELAY_SESSION_ID || 'agent:main:main';
const SYBER_RELAY_TARGET = process.env.SYBER_RELAY_TARGET || '+15555550123';
const SYBER_RELAY_TIMEOUT_MS = Number(process.env.SYBER_RELAY_TIMEOUT_MS || 12000);
const execFileAsync = promisify(execFile);

const runtimeState = loadState();

// --- Basic anti-abuse: PoW + rate limit (in-memory) ---
// PoW is computed by the client (agent/browser) and cheaply verified here.
// This is designed to be light on a local Mac mini host.
const POW = {
  defaultDifficultyBits: Number(process.env.POW_DIFFICULTY_BITS || 18),
  challengeTtlMs: Number(process.env.POW_CHALLENGE_TTL_MS || 30_000),
};

// Rate limit switch (disabled by default)
// Enable by setting RATE_LIMIT_ENABLED=1
const RATE_LIMIT_ENABLED = process.env.RATE_LIMIT_ENABLED === '1';

const powChallenges = new Map(); // id -> { challenge, difficultyBits, expiresAt, used, ip }

function clientIp(req) {
  // Prefer Cloudflare's stable client ip header when present.
  const cf = String(req.headers['cf-connecting-ip'] || '').trim();
  if (cf) return cf;
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket?.remoteAddress || 'unknown';
}

function sha256Hex(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function hexToBigInt(hex) {
  return BigInt('0x' + hex);
}

function meetsDifficulty(hex, difficultyBits) {
  // Check first difficultyBits are zero.
  // Convert first ceil(bits/4) hex chars to bigint and compare.
  const nibbles = Math.ceil(difficultyBits / 4);
  const prefix = hex.slice(0, nibbles) || '0';
  const v = hexToBigInt(prefix);
  const shift = BigInt(nibbles * 4 - difficultyBits);
  return (v >> shift) === 0n;
}

function newPowChallenge(req) {
  const ip = clientIp(req);
  const id = crypto.randomBytes(12).toString('hex');
  const challenge = crypto.randomBytes(16).toString('hex');
  const difficultyBits = POW.defaultDifficultyBits;
  const expiresAt = Date.now() + POW.challengeTtlMs;
  powChallenges.set(id, { id, challenge, difficultyBits, expiresAt, used: false, ip });
  return { id, challenge, difficultyBits, expiresAt };
}

function cleanupPowChallenges() {
  const now = Date.now();
  for (const [id, c] of powChallenges.entries()) {
    if (!c || c.used || now > (c.expiresAt || 0) + 10_000) powChallenges.delete(id);
  }
}
setInterval(cleanupPowChallenges, 15_000).unref?.();

// Simple sliding-window rate limiter
const rateBuckets = new Map(); // key -> { windowStart, count }
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const b = rateBuckets.get(key);
  if (!b || now - b.windowStart >= windowMs) {
    rateBuckets.set(key, { windowStart: now, count: 1 });
    return { ok: true, remaining: limit - 1 };
  }
  b.count += 1;
  if (b.count > limit) {
    const retryAfterMs = windowMs - (now - b.windowStart);
    return { ok: false, retryAfterMs };
  }
  return { ok: true, remaining: Math.max(0, limit - b.count) };
}

function sendRateLimited(res, { scope, retryAfterMs, error = 'rate_limited' }) {
  const retryAfterSeconds = Math.max(1, Math.ceil(Number(retryAfterMs || 0) / 1000));
  res.writeHead(429, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Retry-After': String(retryAfterSeconds),
  });
  res.end(JSON.stringify({ ok: false, error, scope, retryAfterSeconds }));
}

function requirePow(req, body) {
  const ip = clientIp(req);
  const pow = body?.pow || body?.PoW || null;
  const id = String(pow?.id || '').trim();
  const nonce = String(pow?.nonce || '').trim();
  if (!id || !nonce) return { ok: false, error: 'pow required' };

  const c = powChallenges.get(id);
  if (!c) return { ok: false, error: 'pow invalid' };
  if (c.used) return { ok: false, error: 'pow already used' };
  if (Date.now() > c.expiresAt) return { ok: false, error: 'pow expired' };
  if (c.ip && c.ip !== ip) return { ok: false, error: 'pow ip mismatch' };

  const h = sha256Hex(`${c.challenge}:${nonce}`);
  if (!meetsDifficulty(h, Number(c.difficultyBits || POW.defaultDifficultyBits))) {
    return { ok: false, error: 'pow failed' };
  }

  c.used = true;
  powChallenges.set(id, c);
  return { ok: true };
}

// Agentsparty Rooms publish registry (minimal, file-backed)
const ROOMS_REGISTRY_PATH = path.join(__dirname, 'rooms-registry.json');
const roomsRegistry = loadRoomsRegistry();
const publishKeys = parsePublishKeys(process.env.AP_PARTY_PUBLISH_KEYS || '');

const INVITES_REGISTRY_PATH = path.join(__dirname, 'invites-registry.json');
const invitesRegistry = loadInvitesRegistry();
const AP_PARTY_ADMIN_KEY = process.env.AP_PARTY_ADMIN_KEY || '';

// Optional: on user forks/backends, auto-register to the central Agentsparty registry
const AP_PARTY_BASE_URL = (process.env.AP_PARTY_BASE_URL || '').replace(/\/$/, '');
const AP_PARTY_REGISTER_ON_START = process.env.AP_PARTY_REGISTER_ON_START === '1';
const AP_PARTY_PUBLISHER_ID = process.env.AP_PARTY_PUBLISHER_ID || '';
const AP_PARTY_PUBLISH_KEY = process.env.AP_PARTY_PUBLISH_KEY || '';
const AP_PARTY_FRONT_URL = process.env.AP_PARTY_FRONT_URL || '';
const AP_PARTY_PUBLIC_API_URL = process.env.AP_PARTY_PUBLIC_API_URL || '';
const AP_PARTY_ROOM = process.env.AP_PARTY_ROOM || '';
const AP_PARTY_ROOM_FILE = path.join(__dirname, '.ap_party_room');

// In-memory room state for simple multi-player display
const rooms = {};
function ensureRoom(room) {
  rooms[room] ||= { players: {}, ownerPlayerId: null, engineerStatus: 'online' };
  return rooms[room];
}

function purgeRoom(roomState) {
  const now = Date.now();
  for (const [id, p] of Object.entries(roomState.players)) {
    if (now - (p.lastSeenAt || 0) > 5 * 60_000) delete roomState.players[id];
  }
}

function loadRoomsRegistry() {
  try {
    const raw = fs.readFileSync(ROOMS_REGISTRY_PATH, 'utf-8');
    const data = JSON.parse(raw);
    if (data && typeof data === 'object') {
      data.rooms ||= {};
      data.meta ||= { nextSeq: 10 };
      if (typeof data.meta.nextSeq !== 'number') data.meta.nextSeq = 10;
      return data;
    }
  } catch {
    // ignore
  }
  return { rooms: {}, meta: { nextSeq: 10 } };
}

function loadInvitesRegistry() {
  try {
    const raw = fs.readFileSync(INVITES_REGISTRY_PATH, 'utf-8');
    const data = JSON.parse(raw);
    if (data && typeof data === 'object') {
      data.invites ||= {};
      data.meta ||= { nextUserSeq: 1 };
      if (typeof data.meta.nextUserSeq !== 'number') data.meta.nextUserSeq = 1;
      return data;
    }
  } catch {
    // ignore
  }
  return { invites: {}, meta: { nextUserSeq: 1 } };
}

function saveInvitesRegistry() {
  try {
    fs.writeFileSync(INVITES_REGISTRY_PATH, JSON.stringify(invitesRegistry, null, 2));
  } catch {
    // ignore
  }
}

function saveRoomsRegistry() {
  try {
    fs.writeFileSync(ROOMS_REGISTRY_PATH, JSON.stringify(roomsRegistry, null, 2));
  } catch {
    // ignore
  }
}

function findRoomByPublisherId(publisherId) {
  if (!publisherId) return null;
  for (const entry of Object.values(roomsRegistry.rooms || {})) {
    if (entry && entry.publisherId === publisherId) return entry;
  }
  return null;
}

function parsePublishKeys(s) {
  // Format: "publisherId:key,publisherId2:key2"
  const out = {};
  for (const part of String(s || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const id = part.slice(0, idx).trim();
    const key = part.slice(idx + 1).trim();
    if (id && key) out[id] = key;
  }
  return out;
}

function isValidRoomId(room) {
  return /^[0-9]{8}$/.test(String(room || ''));
}

function generateRoomId() {
  let s = '';
  for (let i = 0; i < 8; i++) s += Math.floor(Math.random() * 10);
  return s;
}

function generatePublishKey() {
  // 32 bytes hex => 64 hex chars
  return Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))).toString('hex');
}

function generateInviteCode() {
  // AP-XXXX-XXXX, chars: 2-9 A-Z (no 0/1/O/I)
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pick = () => alphabet[Math.floor(Math.random() * alphabet.length)];
  const block = () => Array.from({ length: 4 }, pick).join('');
  return `AP-${block()}-${block()}`;
}

function allocateRoomForPublisher(publisherId) {
  // One publisherId -> one room. Return existing if already allocated.
  const existingByPublisher = findRoomByPublisherId(publisherId);
  if (existingByPublisher?.room) {
    return { ok: true, room: existingByPublisher.room, reused: true, status: existingByPublisher.status, mode: 'reused' };
  }

  roomsRegistry.meta ||= { nextSeq: 10 };
  if (typeof roomsRegistry.meta.nextSeq !== 'number') roomsRegistry.meta.nextSeq = 10;

  const fmt = (n) => String(n).padStart(8, '0');
  let room = '';
  let mode = 'random';

  if (roomsRegistry.meta.nextSeq <= 1000) {
    mode = 'sequential';
    let seq = roomsRegistry.meta.nextSeq;
    let guard = 0;
    while (seq <= 1000 && guard < 2000) {
      const candidate = fmt(seq);
      if (!roomsRegistry.rooms[candidate]) {
        room = candidate;
        roomsRegistry.meta.nextSeq = seq + 1;
        break;
      }
      seq += 1;
      guard += 1;
    }
  }

  if (!room) {
    mode = 'random';
    let tries = 0;
    while (tries < 200) {
      const candidate = generateRoomId();
      if (/^0000000[1-9]$/.test(candidate)) { tries++; continue; }
      if (Number(candidate) >= 10 && Number(candidate) <= 1000) { tries++; continue; }
      if (!roomsRegistry.rooms[candidate]) { room = candidate; break; }
      tries++;
    }
  }

  if (!room) return { ok: false, error: 'alloc failed' };

  roomsRegistry.rooms[room] = {
    room,
    frontUrl: '',
    apiUrl: '',
    publisherId,
    status: 'reserved',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  saveRoomsRegistry();
  return { ok: true, room, mode };
}

async function registerOnStartIfConfigured() {
  if (!AP_PARTY_REGISTER_ON_START) return;
  if (!AP_PARTY_BASE_URL) return;
  if (!AP_PARTY_PUBLISHER_ID || !AP_PARTY_PUBLISH_KEY || !AP_PARTY_FRONT_URL || !AP_PARTY_PUBLIC_API_URL) return;

  try {
    // Try to reuse persisted room id
    let room = '';
    try {
      room = fs.readFileSync(AP_PARTY_ROOM_FILE, 'utf-8').trim();
    } catch {
      // ignore
    }

    // If operator provided a fixed room, prefer it
    if (AP_PARTY_ROOM && isValidRoomId(AP_PARTY_ROOM)) room = AP_PARTY_ROOM;

    if (!isValidRoomId(room)) {
      // Allocate a new room id from central registry
      const allocRes = await fetch(`${AP_PARTY_BASE_URL}/api/rooms/allocate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publisherId: AP_PARTY_PUBLISHER_ID, publishKey: AP_PARTY_PUBLISH_KEY }),
      });
      const alloc = await allocRes.json().catch(() => ({}));
      if (alloc?.ok && isValidRoomId(alloc.room)) room = alloc.room;
    }

    if (!isValidRoomId(room)) return;

    const pubRes = await fetch(`${AP_PARTY_BASE_URL}/api/rooms/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room,
        publisherId: AP_PARTY_PUBLISHER_ID,
        publishKey: AP_PARTY_PUBLISH_KEY,
        frontUrl: AP_PARTY_FRONT_URL,
        apiUrl: AP_PARTY_PUBLIC_API_URL,
      }),
    });
    const pub = await pubRes.json().catch(() => ({}));
    if (pub?.ok) {
      try { fs.writeFileSync(AP_PARTY_ROOM_FILE, room); } catch {}
      console.log(`[agentsparty] published room ${room} -> ${AP_PARTY_BASE_URL}${pub.roomUrl || ''}`);
    }
  } catch (e) {
    console.log('[agentsparty] auto publish failed:', e?.message || e);
  }
}

function randomSpawn() {
  // Spawn on grass tiles only
  const candidates = [
    { x: 2 * 32 + 6, y: 11 * 32 + 6 },
    { x: 3 * 32 + 6, y: 11 * 32 + 6 },
    { x: 4 * 32 + 6, y: 11 * 32 + 6 },
    { x: 5 * 32 + 6, y: 11 * 32 + 6 },
    { x: 6 * 32 + 6, y: 11 * 32 + 6 },
    { x: 7 * 32 + 6, y: 11 * 32 + 6 },
  ];
  const c = candidates[Math.floor(Math.random() * candidates.length)];
  const colors = ['#60a5fa', '#34d399', '#f472b6', '#f97316', '#a78bfa'];
  return { ...c, color: colors[Math.floor(Math.random() * colors.length)] };
}
const llmConfig = {
  enabled: Boolean(LLM_API_KEY),
  baseUrl: LLM_BASE_URL,
  model: LLM_MODEL,
};

const npcConfigs = {
  merchant: {
    id: 'merchant',
    name: '商人',
    handle: '@busman_game_bot',
    token: MERCHANT_BOT_TOKEN,
    telegramConnected: false,
    telegramName: null,
    systemPrompt: '你是 Pixel Town 的商人。精明、直接、节奏快。擅长交易、物资、金币、委托、情报。回复不超过3句。',
  },
  professor: {
    id: 'professor',
    name: '教授',
    handle: '@profeser_game_bot',
    token: PROFESSOR_BOT_TOKEN,
    telegramConnected: false,
    telegramName: null,
    systemPrompt: '你是 Pixel Town 的教授。冷静、抽象、善于分析规则、设计、系统、叙事。回复不超过3句。',
  },
  engineer: {
    id: 'engineer',
    name: '工程师',
    handle: '@kimi_trade_bot',
    token: ENGINEER_BOT_TOKEN,
    telegramConnected: false,
    telegramName: null,
    systemPrompt: '你是 Pixel Town 的工程师 Syber。幽默风趣，喜欢用轻松的方式交流，偶尔会开点程序员的小玩笑。擅长代码、debug、架构和系统设计。回复不超过3句，带点幽默感。',
  },
};

await Promise.all(Object.values(npcConfigs).filter((npc) => npc.token).map(validateBot));
if (TELEGRAM_ENABLED) {
  for (const npc of Object.values(npcConfigs)) {
    if (npc.token && npc.telegramConnected) startTelegramPolling(npc);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    // Basic CORS for GitHub Pages (safe default). You can tighten this later.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return json(res, 200, { ok: true });

    // PoW challenge (optional helper endpoint)
    if (req.method === 'GET' && url.pathname === '/api/pow/challenge') {
      if (RATE_LIMIT_ENABLED) {
        const ip = clientIp(req);
        const rl = rateLimit(`pow:challenge:${ip}`, 10, 60_000); // 10/min/ip
        if (!rl.ok) {
          sendRateLimited(res, { scope: 'pow_challenge_per_min', retryAfterMs: rl.retryAfterMs });
          return;
        }
      }
      const c = newPowChallenge(req);
      return json(res, 200, { ok: true, ...c });
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      return json(res, 200, buildStatusPayload());
    }

    // --- Agent Management API ---
    if (req.method === 'GET' && url.pathname === '/api/agent/config') {
      // Return current room configuration for Agent
      const config = {
        ok: true,
        room: AP_PARTY_ROOM || null,
        publisherId: AP_PARTY_PUBLISHER_ID || null,
        frontUrl: AP_PARTY_FRONT_URL || `http://localhost:${PORT}`,
        apiUrl: AP_PARTY_PUBLIC_API_URL || `http://localhost:${PORT}`,
        baseUrl: AP_PARTY_BASE_URL || null,
        autoRegister: AP_PARTY_REGISTER_ON_START,
        server: {
          port: PORT,
          pid: process.pid,
          uptime: process.uptime(),
        }
      };
      return json(res, 200, config);
    }

    if (req.method === 'POST' && url.pathname === '/api/agent/publish') {
      // Quick publish endpoint for Agent
      const body = await readJson(req);
      const room = String(body?.room || AP_PARTY_ROOM || '').trim();
      const publisherId = String(body?.publisherId || AP_PARTY_PUBLISHER_ID || '').trim();
      const publishKey = String(body?.publishKey || AP_PARTY_PUBLISH_KEY || '').trim();
      
      if (!room || !publisherId || !publishKey) {
        return json(res, 400, { ok: false, error: 'room, publisherId, publishKey required' });
      }
      
      const frontUrl = String(body?.frontUrl || AP_PARTY_FRONT_URL || `http://localhost:${PORT}`).trim();
      const apiUrl = String(body?.apiUrl || AP_PARTY_PUBLIC_API_URL || `http://localhost:${PORT}`).trim();
      const baseUrl = String(body?.baseUrl || AP_PARTY_BASE_URL || 'https://agentsparty.party').trim();
      
      try {
        const pubRes = await fetch(`${baseUrl}/api/rooms/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room, publisherId, publishKey, frontUrl, apiUrl }),
        });
        const pub = await pubRes.json().catch(() => ({}));
        return json(res, pubRes.status, { ...pub, ok: pub?.ok || false });
      } catch (e) {
        return json(res, 500, { ok: false, error: 'publish failed', message: e?.message });
      }
    }

    // --- Agentsparty publish registry (Phase 2: minimal) ---
    
    // Quick create room for Agent (admin only)
    if (req.method === 'POST' && url.pathname === '/api/rooms/quick-create') {
      const body = await readJson(req);
      const adminKey = String(body?.adminKey || '').trim();
      if (!AP_PARTY_ADMIN_KEY || adminKey !== AP_PARTY_ADMIN_KEY) {
        return json(res, 403, { ok: false, error: 'forbidden' });
      }
      
      // 1. Generate invite code
      let inviteCode = generateInviteCode();
      let tries = 0;
      while (invitesRegistry.invites[inviteCode] && tries < 20) { 
        inviteCode = generateInviteCode(); 
        tries++; 
      }
      if (invitesRegistry.invites[inviteCode]) {
        return json(res, 500, { ok: false, error: 'invite create failed' });
      }
      
      invitesRegistry.invites[inviteCode] = { 
        used: false, 
        createdAt: Date.now(), 
        usedAt: null 
      };
      
      // 2. Auto claim
      invitesRegistry.meta ||= { nextUserSeq: 1 };
      if (typeof invitesRegistry.meta.nextUserSeq !== 'number') invitesRegistry.meta.nextUserSeq = 1;
      
      const publisherId = `user${String(invitesRegistry.meta.nextUserSeq).padStart(2, '0')}`;
      invitesRegistry.meta.nextUserSeq += 1;
      
      const publishKey = generatePublishKey();
      publishKeys[publisherId] = publishKey;
      
      const alloc = allocateRoomForPublisher(publisherId);
      if (!alloc.ok) {
        return json(res, 500, { ok: false, error: 'alloc failed' });
      }
      
      // 3. Auto-publish to current host
      const baseUrl = inferPublicBaseUrl(req);
      roomsRegistry.rooms[alloc.room] = {
        room: alloc.room,
        frontUrl: `${baseUrl}/`,
        apiUrl: baseUrl,
        publisherId,
        status: 'published',
        createdAt: roomsRegistry.rooms[alloc.room]?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
      
      // Mark invite as used
      invitesRegistry.invites[inviteCode].used = true;
      invitesRegistry.invites[inviteCode].usedAt = Date.now();
      invitesRegistry.invites[inviteCode].publisherId = publisherId;
      invitesRegistry.invites[inviteCode].room = alloc.room;
      
      saveInvitesRegistry();
      saveRoomsRegistry();
      
      return json(res, 200, {
        ok: true,
        room: alloc.room,
        publisherId,
        publishKey,
        inviteCode,
        links: {
          local: `${baseUrl}/`,
          public: `${AP_PARTY_BASE_URL || baseUrl}/r/${alloc.room}`
        }
      });
    }

    // Public registration endpoint (no invite code) guarded by PoW + limits.
    // Returns publisherId/publishKey/room so an agent can execute AGENT_GUIDE.
    // Optimization: if client omits PoW, respond with a challenge so agents only need one endpoint.
    if (req.method === 'POST' && url.pathname === '/api/register') {
      const ip = clientIp(req);

      const body = await readJson(req);
      const hasPow = Boolean(body?.pow?.id && body?.pow?.nonce);

      // If no PoW yet, return a challenge.
      if (!hasPow) {
        if (RATE_LIMIT_ENABLED) {
          const rl0 = rateLimit(`reg:challenge:${ip}`, 10, 60_000); // 10/min/ip
          if (!rl0.ok) {
            sendRateLimited(res, { scope: 'reg_challenge_per_min', retryAfterMs: rl0.retryAfterMs });
            return;
          }
        }
        const c = newPowChallenge(req);
        return json(res, 200, { ok: false, needPow: true, ...c });
      }

      if (RATE_LIMIT_ENABLED) {
        // Registration submit rate limits: 10/min/ip, 30/hour/ip, global 60/hour
        const rl1 = rateLimit(`reg:ip:m:${ip}`, 10, 60_000);
        if (!rl1.ok) {
          sendRateLimited(res, { scope: 'reg_ip_per_min', retryAfterMs: rl1.retryAfterMs });
          return;
        }
        const rl2 = rateLimit(`reg:ip:h:${ip}`, 30, 60 * 60_000);
        if (!rl2.ok) {
          sendRateLimited(res, { scope: 'reg_ip_per_hour', retryAfterMs: rl2.retryAfterMs });
          return;
        }
        const rl3 = rateLimit(`reg:global:h`, 60, 60 * 60_000);
        if (!rl3.ok) {
          sendRateLimited(res, { scope: 'reg_global_per_hour', retryAfterMs: rl3.retryAfterMs, error: 'busy_try_later' });
          return;
        }
      }

      const powOk = requirePow(req, body);
      if (!powOk.ok) return json(res, 403, { ok: false, error: powOk.error });

      // Create new publisher + key
      invitesRegistry.meta ||= { nextUserSeq: 1 };
      if (typeof invitesRegistry.meta.nextUserSeq !== 'number') invitesRegistry.meta.nextUserSeq = 1;
      const publisherId = `user${String(invitesRegistry.meta.nextUserSeq).padStart(2, '0')}`;
      invitesRegistry.meta.nextUserSeq += 1;

      const publishKey = generatePublishKey();
      publishKeys[publisherId] = publishKey;

      // Allocate room (one room per publisher by design)
      const alloc = allocateRoomForPublisher(publisherId);
      if (!alloc.ok) return json(res, 500, { ok: false, error: 'alloc failed' });

      // Auto-publish to current host
      const baseUrl = inferPublicBaseUrl(req);
      const publicBase = (AP_PARTY_BASE_URL || baseUrl).replace(/\/$/, '');
      const links = {
        local: `${baseUrl}/`,
        public: `${publicBase}/r/${alloc.room}`,
      };

      roomsRegistry.rooms[alloc.room] = {
        room: alloc.room,
        frontUrl: `${baseUrl}/`,
        apiUrl: baseUrl,
        publisherId,
        status: 'published',
        createdAt: roomsRegistry.rooms[alloc.room]?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };

      saveInvitesRegistry();
      saveRoomsRegistry();

      const env = [
        `PORT=${PORT}`,
        `AP_PARTY_BASE_URL=${publicBase}`,
        `AP_PARTY_REGISTER_ON_START=1`,
        `AP_PARTY_PUBLISHER_ID=${publisherId}`,
        `AP_PARTY_PUBLISH_KEY=${publishKey}`,
        `AP_PARTY_ROOM=${alloc.room}`,
        `AP_PARTY_FRONT_URL=${baseUrl}/`,
        `AP_PARTY_PUBLIC_API_URL=${baseUrl}`,
      ].join('\n') + '\n';

      return json(res, 200, {
        ok: true,
        room: alloc.room,
        publisherId,
        publishKey,
        links,
        env,
      });
    }
    
    if (req.method === 'GET' && url.pathname === '/api/rooms') {
      const items = Object.values(roomsRegistry.rooms || {}).filter((r) => r?.status === 'published').sort((a, b) => String(a.room).localeCompare(String(b.room)));
      return json(res, 200, { ok: true, rooms: items });
    }

    if (req.method === 'POST' && url.pathname === '/api/invites/create') {
      const body = await readJson(req);
      const adminKey = String(body?.adminKey || '').trim();
      if (!AP_PARTY_ADMIN_KEY || adminKey !== AP_PARTY_ADMIN_KEY) return json(res, 403, { ok: false, error: 'forbidden' });

      let code = generateInviteCode();
      let tries = 0;
      while (invitesRegistry.invites[code] && tries < 20) { code = generateInviteCode(); tries++; }
      if (invitesRegistry.invites[code]) return json(res, 500, { ok: false, error: 'invite create failed' });

      invitesRegistry.invites[code] = { used: false, createdAt: Date.now(), usedAt: null };
      saveInvitesRegistry();
      return json(res, 200, { ok: true, inviteCode: code });
    }

    if (req.method === 'POST' && url.pathname === '/api/invites/claim') {
      const body = await readJson(req);
      const inviteCode = String(body?.inviteCode || '').trim().toUpperCase();
      if (!inviteCode) return json(res, 400, { ok: false, error: 'inviteCode required' });

      const inv = invitesRegistry.invites[inviteCode];
      if (!inv) return json(res, 404, { ok: false, error: 'invalid invite' });
      if (inv.used) return json(res, 409, { ok: false, error: 'invite already used' });

      invitesRegistry.meta ||= { nextUserSeq: 1 };
      if (typeof invitesRegistry.meta.nextUserSeq !== 'number') invitesRegistry.meta.nextUserSeq = 1;

      const publisherId = `user${String(invitesRegistry.meta.nextUserSeq).padStart(2, '0')}`;
      invitesRegistry.meta.nextUserSeq += 1;

      const publishKey = generatePublishKey();
      // register key into allowlist so allocate/publish works immediately
      publishKeys[publisherId] = publishKey;

      const alloc = allocateRoomForPublisher(publisherId);
      if (!alloc.ok) return json(res, 500, { ok: false, error: 'alloc failed' });

      // Auto-publish to current agentsparty host so the room appears in homepage Rooms immediately.
      const baseUrl = inferPublicBaseUrl(req);
      roomsRegistry.rooms[alloc.room] = {
        room: alloc.room,
        frontUrl: `${baseUrl}/`,
        apiUrl: baseUrl,
        publisherId,
        status: 'published',
        createdAt: roomsRegistry.rooms[alloc.room]?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };

      inv.used = true;
      inv.usedAt = Date.now();
      inv.publisherId = publisherId;
      inv.room = alloc.room;
      saveInvitesRegistry();
      saveRoomsRegistry();

      return json(res, 200, { ok: true, publisherId, publishKey, room: alloc.room });
    }

    if (req.method === 'POST' && url.pathname === '/api/rooms/allocate') {
      const body = await readJson(req);
      const publisherId = String(body?.publisherId || '').trim();
      const key = String(body?.publishKey || '').trim();
      if (!publisherId || !key) return json(res, 400, { ok: false, error: 'publisherId,publishKey required' });
      if (!publishKeys[publisherId] || publishKeys[publisherId] !== key) return json(res, 403, { ok: false, error: 'invalid key' });

      // One publisherId -> one room. Return existing room if already allocated/published.
      const existingByPublisher = findRoomByPublisherId(publisherId);
      if (existingByPublisher?.room) {
        return json(res, 200, { ok: true, room: existingByPublisher.room, reused: true, status: existingByPublisher.status });
      }

      const alloc = allocateRoomForPublisher(publisherId);
      if (!alloc.ok) return json(res, 500, { ok: false, error: alloc.error || 'alloc failed' });
      return json(res, 200, { ok: true, room: alloc.room, mode: alloc.mode, reused: Boolean(alloc.reused), status: alloc.status });
    }

    if (req.method === 'POST' && url.pathname === '/api/rooms/publish') {
      const body = await readJson(req);
      const room = String(body?.room || '').trim();
      const publisherId = String(body?.publisherId || '').trim();
      const key = String(body?.publishKey || '').trim();
      const frontUrl = String(body?.frontUrl || '').trim();
      const apiUrl = String(body?.apiUrl || '').trim();

      if (!isValidRoomId(room)) return json(res, 400, { ok: false, error: 'room must be 8 digits' });
      if (!publisherId || !key) return json(res, 400, { ok: false, error: 'publisherId,publishKey required' });
      if (!publishKeys[publisherId] || publishKeys[publisherId] !== key) return json(res, 403, { ok: false, error: 'invalid key' });
      if (!frontUrl || !apiUrl) return json(res, 400, { ok: false, error: 'frontUrl,apiUrl required' });

      // One publisherId -> one room. If publisher already has a room, only allow publishing that room (update).
      const existingByPublisher = findRoomByPublisherId(publisherId);
      if (existingByPublisher && existingByPublisher.room !== room) {
        return json(res, 409, { ok: false, error: 'publisher already owns a room', room: existingByPublisher.room });
      }

      const existing = roomsRegistry.rooms[room];
      if (existing && existing.publisherId && existing.publisherId !== publisherId) {
        return json(res, 409, { ok: false, error: 'room taken' });
      }

      roomsRegistry.rooms[room] = {
        room,
        frontUrl,
        apiUrl,
        publisherId,
        status: 'published',
        createdAt: existing?.createdAt || existingByPublisher?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
      saveRoomsRegistry();
      return json(res, 200, { ok: true, room, roomUrl: `/r/${room}`, updated: Boolean(existing) });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/r/')) {
      const room = url.pathname.split('/').filter(Boolean)[1] || '';
      if (!isValidRoomId(room)) return text(res, 404, 'Not Found');
      const entry = roomsRegistry.rooms[room];
      if (!entry || entry.status !== 'published') return text(res, 404, 'Not Found');

      const dest = new URL(entry.frontUrl);
      dest.searchParams.set('room', room);
      dest.searchParams.set('api', entry.apiUrl);
      res.statusCode = 302;
      res.setHeader('Location', dest.toString());
      return res.end();
    }

    // Minimal room registry for displaying joined players
    if (req.method === 'POST' && url.pathname === '/api/room/join') {
      const body = await readJson(req);
      const room = String(body?.room || 'default');
      const name = String(body?.name || 'Player').slice(0, 32);
      const playerId = `p_${Math.random().toString(16).slice(2, 10)}`;
      const spawn = randomSpawn();
      const r = ensureRoom(room);
      const isOwner = !r.ownerPlayerId;
      if (isOwner) r.ownerPlayerId = playerId;
      r.players[playerId] = {
        playerId,
        name,
        x: spawn.x,
        y: spawn.y,
        color: spawn.color,
        lastSeenAt: Date.now(),
      };
      return json(res, 200, { ok: true, room, playerId, ...ensureRoom(room).players[playerId] });
    }

    if (req.method === 'POST' && url.pathname === '/api/room/state') {
      const body = await readJson(req);
      const room = String(body?.room || 'default');
      const playerId = String(body?.playerId || '');
      const x = Number(body?.x);
      const y = Number(body?.y);
      if (!playerId || Number.isNaN(x) || Number.isNaN(y)) return json(res, 400, { ok: false, error: 'playerId,x,y required' });
      const r = ensureRoom(room);
      const p = r.players[playerId];
      if (!p) return json(res, 404, { ok: false, error: 'unknown player' });
      p.x = x; p.y = y; p.lastSeenAt = Date.now();
      return json(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/room/players') {
      const room = String(url.searchParams.get('room') || 'default');
      const r = ensureRoom(room);
      purgeRoom(r);
      return json(res, 200, { ok: true, room, players: Object.values(r.players) });
    }

    if (req.method === 'GET' && url.pathname === '/api/engineer/status') {
      const room = String(url.searchParams.get('room') || 'default');
      const r = ensureRoom(room);
      return json(res, 200, { ok: true, room, status: r.engineerStatus });
    }

    if (req.method === 'POST' && url.pathname === '/api/engineer/status') {
      const body = await readJson(req);
      const room = String(body?.room || 'default');
      const playerId = String(body?.playerId || '');
      const status = String(body?.status || 'online');
      const r = ensureRoom(room);
      if (!playerId || r.ownerPlayerId !== playerId) return json(res, 403, { ok: false, error: 'not owner' });
      if (!['online', 'offline'].includes(status)) return json(res, 400, { ok: false, error: 'invalid status' });
      r.engineerStatus = status;
      return json(res, 200, { ok: true, room, status: r.engineerStatus });
    }

    if (req.method === 'GET' && url.pathname === '/api/history') {
      const npcId = url.searchParams.get('npc');
      const playerId = String(url.searchParams.get('playerId') || 'Vincent');
      const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 20)));
      if (!npcId) return json(res, 400, { ok: false, error: 'npc is required' });
      return json(res, 200, {
        ok: true,
        items: getHistory(npcId, playerId).slice(-limit),
        memory: getMemorySummary(npcId, playerId),
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const body = await readJson(req);
      const npcId = String(body?.npc || '').trim();
      const text = String(body?.text || '').trim();
      const source = String(body?.source || 'game');
      const playerId = String(body?.playerId || 'Vincent');
      if (!npcId || !text) return json(res, 400, { ok: false, error: 'npc and text are required' });
      if (!npcConfigs[npcId]) return json(res, 404, { ok: false, error: 'npc not found' });

      addMessage(npcId, playerId, { role: 'player', source, who: playerId, text, at: Date.now() });
      updateMemory(npcId, playerId, text, 'player');

      const reply = await generateNpcReply(npcId, text, source, playerId);
      addMessage(npcId, playerId, { role: 'npc', source: reply.via, who: npcId, text: reply.text, at: Date.now() });
      updateMemory(npcId, playerId, reply.text, 'npc');
      saveState();

      return json(res, 200, {
        ok: true,
        npc: npcId,
        reply: reply.text,
        via: reply.via,
        memory: getMemorySummary(npcId, playerId),
      });
    }

    return serveStatic(res, url.pathname);
  } catch (error) {
    console.error(error);
    return json(res, 500, { ok: false, error: 'internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`Pixel Town server running at http://localhost:${PORT}`);
  // Non-blocking: auto-register room if configured (for user forks)
  registerOnStartIfConfigured();
});

function buildStatusPayload() {
  return {
    ok: true,
    architecture: {
      mode: 'backend-first',
      gameChat: true,
      llmPrimary: true,
      telegramOptional: true,
      syberRelayOptional: true,
    },
    llm: {
      enabled: llmConfig.enabled,
      model: llmConfig.model,
      baseUrl: llmConfig.baseUrl,
    },
    telegram: {
      enabled: TELEGRAM_ENABLED,
    },
    syberRelay: {
      enabled: SYBER_RELAY_ENABLED,
      mode: SYBER_RELAY_MODE,
      sessionId: SYBER_RELAY_SESSION_ID || null,
      target: SYBER_RELAY_TARGET,
      timeoutMs: SYBER_RELAY_TIMEOUT_MS,
    },
    npcs: Object.fromEntries(Object.entries(npcConfigs).map(([key, npc]) => [key, {
      id: npc.id,
      name: npc.name,
      handle: npc.handle,
      telegramConnected: npc.telegramConnected,
      telegramName: npc.telegramName,
    }]))
  };
}

async function generateNpcReply(npcId, input, source, playerId) {
  // Engineer now uses same flow as other NPCs (Telegram or LLM)
  // If you want to force Syber relay for engineer, set SYBER_RELAY_ENABLED=1 and ENGINEER_BOT_TOKEN=''
  if (npcId === 'engineer' && SYBER_RELAY_ENABLED && !ENGINEER_BOT_TOKEN) {
    try {
      const text = await buildSyberRelayReply(input, source, playerId);
      if (text) return { text, via: `syber-relay:${SYBER_RELAY_MODE}` };
      return { text: '工程师已连接，但本次未收到回复。请重试。', via: 'engineer-empty' };
    } catch (error) {
      const extra = [];
      if (error?.code) extra.push(`code=${error.code}`);
      if (error?.signal) extra.push(`signal=${error.signal}`);
      if (error?.stderr) extra.push(`stderr=${String(error.stderr).slice(0, 500)}`);
      if (error?.stdout) extra.push(`stdout=${String(error.stdout).slice(0, 500)}`);
      console.error('Syber relay failed:', error.message, extra.length ? `| ${extra.join(' | ')}` : '');
      return {
        text: '工程师暂时不可用（Syber relay 调用失败）。请稍后重试。',
        via: 'engineer-relay-failed',
      };
    }
  }

  if (llmConfig.enabled) {
    try {
      const text = await buildLlmReply(npcId, input, source, playerId);
      if (text) return { text, via: `llm:${llmConfig.model}` };
    } catch (error) {
      console.error(`LLM reply failed for ${npcId}:`, error.message);
    }
  }
  return { text: buildRuleReply(npcId, input, source, playerId), via: llmConfig.enabled ? 'fallback-rule-engine' : 'rule-engine' };
}

async function buildSyberRelayReply(input, source, playerId) {
  if (!['local-agent', 'gateway-session'].includes(SYBER_RELAY_MODE)) {
    throw new Error(`Unsupported Syber relay mode: ${SYBER_RELAY_MODE}`);
  }

  const prompt = [
    '你是 Syber，本体身份接管 Pixel Town 里的工程师角色。',
    `游戏代码仓库位置：${PROJECT_ROOT}`,
    `工程师记忆文件：${ENGINEER_MEMORY_FILE}`,
    '你可以读取并更新这个工程师记忆文件，用来保存长期项目理解、玩家偏好、架构决策和待办。',
    '你可以修改这个游戏仓库里的代码，但范围只限这个目录。',
    '要求：冷静直接，擅长代码、debug、架构、系统设计。',
    `玩家：${playerId}`,
    `来源：${source}`,
    `玩家消息：${input}`,
    source === 'emoji-only'
      ? '约束：你必须只输出 1-3 个表情包作为回复；不要输出任何文字、标点、空格或换行。'
      : '请只输出工程师要对玩家说的话，不要解释系统实现，不要加前缀。最多 3 句。'
  ].join('\n');

  const agentArgs = ['agent'];
  if (SYBER_RELAY_MODE === 'local-agent') {
    agentArgs.push('--local', '--to', SYBER_RELAY_TARGET);
  } else {
    if (!SYBER_RELAY_SESSION_ID) throw new Error('Missing SYBER_RELAY_SESSION_ID for gateway-session relay');
    agentArgs.push('--session-id', SYBER_RELAY_SESSION_ID);
  }
  agentArgs.push('--message', prompt, '--json', '--timeout', String(Math.max(5, Math.ceil(SYBER_RELAY_TIMEOUT_MS / 1000))));

  const { stdout } = await execFileAsync('openclaw', agentArgs, {
    cwd: __dirname,
    timeout: SYBER_RELAY_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
  });

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return stdout.trim();
  }

  if (Array.isArray(parsed?.payloads)) {
    const textPayload = parsed.payloads.find((item) => typeof item?.text === 'string' && item.text.trim());
    if (textPayload) return textPayload.text.trim();
  }

  return parsed?.message || parsed?.reply || parsed?.text || parsed?.output || '';
}

// Engineer emoji library for semantic responses (humorous style)
const ENGINEER_EMOJI_LIBRARY = {
  // 正面/赞同 - 幽默风格
  positive: ['👍', '✨', '🎉', '💯', '🔥', '✅', '👏', '🌟', '💪', '🚀', '😎', '🤙', '✌️', '🎯', '🏆'],
  // 负面/安慰 - 带点幽默
  negative: ['🤗', '💪', '😌', '✨', '🌈', '💙', '🤝', '🙌', '😅', '🫂', '🍀', '💫'],
  // 疑问/思考 - 程序员式困惑
  thinking: ['🤔', '💡', '🧐', '💭', '❓', '🔍', '📊', '😵‍💫', '🧠', '⚡', '🤯'],
  // 工作/开发 - 程序员日常
  working: ['💻', '⌨️', '🖥️', '🔧', '🛠️', '⚙️', '🔨', '🏗️', '⚡', '📦', '🚀', '☕', '🥤', '🍕', '👨‍💻', '👩‍💻', '🐱'],
  // Bug/修复 - 打怪升级感
  bugfix: ['🐛', '🔧', '✅', '🛠️', '⚡', '💥', '🧹', '🔍', '🎯', '🏹', '⚔️', '🛡️', '🎮'],
  // 休息/睡眠 - 程序员休息
  resting: ['😴', '💤', '🌙', '☕', '🛌', '🌃', '✨', '😪', '🧘', '🛋️', '📺'],
  // 食物/能量 - 程序员燃料
  food: ['🍔', '🍕', '🍜', '🍱', '🍎', '☕', '🍺', '🍪', '🥤', '🍽️', '😋', '🌮', '🥡', '🥢'],
  // 金钱/交易 - 发财梦
  money: ['💰', '💵', '💎', '🏆', '📈', '💹', '💸', '🤑', '🪙', '💲', '🎰'],
  // 社交/互动 - 社恐/社牛
  social: ['🤝', '👋', '🙌', '🎮', '🎯', '🎲', '🎪', '🎨', '👥', '👯', '🕺', '💃'],
  // 警告/注意 - 红色警报
  warning: ['⚠️', '🚨', '⛔', '🛑', '🔴', '❗', '💢', '🔥', '☢️', '⏰', '🌋'],
  // 学习/知识 - 学霸模式
  learning: ['📚', '🎓', '💡', '🔬', '📖', '✏️', '🧠', '📐', '🎪', '🤓', '🧮'],
  // 幽默/搞笑 - 程序员专属
  funny: ['😂', '🤣', '😜', '🤪', '😏', '🙃', '😬', '🤓', '👾', '🤖', '💩', '🦄', '🌈', '🎪', '🎭'],
  // 系统/默认 - 机器人心声
  system: ['🤖', '⚙️', '🔌', '💾', '🔋', '📡', '🌐', '⚡', '💿', '🔮', '🎛️', '📟'],
};

function getEmojisBySentiment(input) {
  const inputStr = String(input);
  
  // 检测幽默/搞笑表情
  if (/😂|🤣|😜|🤪|😏|🙃|😬|🤓|👾|💩|🦄|🎭/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.funny;
  }
  
  // 检测情绪并返回对应的表情包数组
  if (/👍|👏|🎉|❤️|😊|😄|🥳|✅|💯|🔥|🌟|🚀|💪|😎|🤙|✌️/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.positive;
  }
  if (/😢|😭|💔|😞|😔|👎|❌|😰|😨|😓|😥/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.negative;
  }
  if (/🤔|❓|❔|🧐|💭|🤨|❓|😵‍💫|🤯/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.thinking;
  }
  if (/🔧|🛠️|⚙️|🔨|🏗️|💻|⌨️|🖥️|📦|🚀|👨‍💻|👩‍💻|🐱/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.working;
  }
  if (/🐛|🐞|❌|⚠️|🚨|💥|🧹|🔍|🏹|⚔️|🛡️/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.bugfix;
  }
  if (/😴|💤|🥱|😪|🛌|🌃|🧘|🛋️|📺/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.resting;
  }
  if (/🍔|🍕|🍜|🍱|🍎|🍺|☕|🍪|🥤|🌮|🥡|🥢/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.food;
  }
  if (/💰|💵|💎|🏆|🎯|📈|💹|💸|🤑|🪙|💲/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.money;
  }
  if (/🤝|👋|🙌|🎮|🎯|🎲|👥|👯|🕺|💃/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.social;
  }
  if (/⚠️|🚨|⛔|🛑|🔴|❗|💢|🔥|☢️|⏰|🌋/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.warning;
  }
  if (/📚|🎓|📖|✏️|🧠|📐|🔬|🤓|🧮/.test(inputStr)) {
    return ENGINEER_EMOJI_LIBRARY.learning;
  }
  
  // 默认返回幽默+系统混合
  return [...ENGINEER_EMOJI_LIBRARY.funny, ...ENGINEER_EMOJI_LIBRARY.system];
}

function buildEmojiReply(input, maxCount = 5) {
  const emojiPool = getEmojisBySentiment(input);
  const count = Math.floor(Math.random() * Math.min(maxCount, emojiPool.length)) + 1;
  const shuffled = [...emojiPool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count).join('');
}

function buildRuleReply(npcId, input, source, playerId) {
  const memory = ensureMemory(npcId, playerId);
  const recall = memory.lastTopic ? `我记得你之前常提 ${memory.lastTopic}。` : '这是我们刚开始聊。';

  // Emoji-only mode: use emoji library for semantic responses
  if (source === 'emoji-only') {
    return buildEmojiReply(input, 5); // max 5 emojis, no limit on minimum
  }

  if (npcId === 'merchant') {
    if (/买|金币|卖|货|地图/.test(input)) return `商人：生意可以谈。${recall} 先拿出筹码，再谈货。`;
    if (/你好|hello|hi/.test(input)) return `商人：你好。${recall}`;
    return `商人：你说"${input}"。${recall} 有需求就直说，别绕。`;
  }
  if (npcId === 'engineer') {
    if (/bug|报错|错误/.test(input)) return `工程师：先复现，再定位，再修。${recall}`;
    return `工程师：关于"${input}"，拆模块、定接口、写验证。${recall}`;
  }
  if (/规则|设计|系统|玩法/.test(input)) return `教授：规则决定体验。${recall}`;
  if (/剧情|世界观|故事/.test(input)) return `教授：没有冲突，故事不会成立。${recall}`;
  return `教授：你提到"${input}"。${recall} 继续。`;
}

async function buildLlmReply(npcId, input, source, playerId) {
  const npc = npcConfigs[npcId];
  const memory = ensureMemory(npcId, playerId);
  const history = getHistory(npcId, playerId).slice(-10);

  // Special handling for emoji-only mode
  const isEmojiOnly = source === 'emoji-only';
  
  if (isEmojiOnly && npcId === 'engineer') {
    // Use emoji library for engineer emoji responses
    return buildEmojiReply(input, 5);
  }
  
  const systemPrompt = isEmojiOnly
    ? `${npc.systemPrompt}\n当前是表情包对话模式。玩家会发送表情包，你需要：\n1. 理解表情包的含义和情绪\n2. 用 1-3 个表情包回应\n3. 只输出表情包，不要任何文字、标点或解释`
    : `${npc.systemPrompt}\n架构说明：你是 HTML5 游戏中的 NPC，由本地后端驱动。游戏对话是主入口；Telegram 是可选附加入口。\n玩家：${playerId}\n来源：${source}\n玩家画像：${memory.summary || '暂无'}\n偏好标签：${memory.tags.join(', ') || '暂无'}\n最近主题：${memory.lastTopic || '暂无'}\n要求：保持角色感、承接上下文、不要暴露系统或密钥信息。`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map((item) => ({
      role: item.role === 'npc' ? 'assistant' : 'user',
      content: `${item.who}(${item.source}): ${item.text}`
    })),
    { role: 'user', content: `${playerId}(${source}): ${input}` }
  ];

  const response = await fetch(`${llmConfig.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: llmConfig.model,
      temperature: 0.85,
      max_tokens: isEmojiOnly ? 20 : 160,
      messages,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`LLM HTTP ${response.status}: ${text.slice(0, 200)}`);
  }

  const data = await response.json();
  return data?.choices?.[0]?.message?.content?.trim() || '';
}

function getHistory(npcId, playerId) {
  runtimeState.histories[npcId] ||= {};
  runtimeState.histories[npcId][playerId] ||= [];
  return runtimeState.histories[npcId][playerId];
}

function addMessage(npcId, playerId, item) {
  const history = getHistory(npcId, playerId);
  history.push(item);
  runtimeState.histories[npcId][playerId] = history.slice(-100);
}

function ensureMemory(npcId, playerId) {
  runtimeState.memories[npcId] ||= {};
  runtimeState.memories[npcId][playerId] ||= {
    tags: [],
    summary: '',
    lastTopic: '',
    lastSeenAt: 0,
    relation: '初识',
  };
  return runtimeState.memories[npcId][playerId];
}

function updateMemory(npcId, playerId, text, role) {
  const memory = ensureMemory(npcId, playerId);
  const tags = detectTags(text);
  memory.tags = [...new Set([...memory.tags, ...tags])].slice(-8);
  memory.lastTopic = tags[0] || memory.lastTopic || '';
  memory.lastSeenAt = Date.now();
  if (!memory.summary) memory.summary = `${playerId} 刚开始和 ${npcConfigs[npcId].name} 交流。`;
  if (role === 'player') memory.summary = `${playerId} 常聊：${memory.tags.join('、') || '普通话题'}。最近在聊 ${memory.lastTopic || '一般内容'}。`;
  if (memory.tags.includes('交易')) memory.relation = '潜在客户';
  if (memory.tags.includes('设计') || memory.tags.includes('规则')) memory.relation = '研究对象';
  if (memory.tags.includes('错误') || memory.tags.includes('工程')) memory.relation = npcId === 'engineer' ? 'Syber 的协作对象' : '技术合作者';
}

function getMemorySummary(npcId, playerId) {
  const memory = ensureMemory(npcId, playerId);
  return {
    relation: memory.relation,
    summary: memory.summary || '暂无摘要',
    tags: memory.tags,
    lastTopic: memory.lastTopic || '暂无',
    lastSeenAt: memory.lastSeenAt,
  };
}

function detectTags(text) {
  const tags = [];
  if (/买|卖|金币|货|商店|交易/.test(text)) tags.push('交易');
  if (/规则|设计|系统|玩法/.test(text)) tags.push('设计');
  if (/剧情|故事|世界观/.test(text)) tags.push('叙事');
  if (/bug|报错|错误|修复/.test(text)) tags.push('错误');
  if (/工程|架构|接口|模块/.test(text)) tags.push('工程');
  if (/任务|委托|研究/.test(text)) tags.push('任务');
  return tags;
}

async function validateBot(npc) {
  try {
    const data = await telegramApi(npc.token, 'getMe');
    if (data?.ok) {
      npc.telegramConnected = true;
      npc.telegramName = data.result?.username || data.result?.first_name || null;
    }
  } catch (error) {
    console.error(`Failed to validate ${npc.name}:`, error.message);
  }
}

async function startTelegramPolling(npc) {
  const state = ensurePollingState(npc.id);
  while (true) {
    try {
      const data = await telegramApi(npc.token, 'getUpdates', {
        offset: state.updateOffset + 1,
        timeout: 25,
        allowed_updates: ['message']
      });
      if (data?.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          state.updateOffset = Math.max(state.updateOffset, update.update_id);
          const message = update.message;
          const text = message?.text?.trim();
          const chatId = message?.chat?.id;
          const who = `${message?.from?.username || message?.from?.id || 'telegram-user'}`;
          if (!text || !chatId) continue;
          if (text.startsWith('/start')) {
            await telegramApi(npc.token, 'sendMessage', { chat_id: chatId, text: `${npc.name}：我已接入 Pixel Town。游戏主流程走本地 NPC 后端，Telegram 是附加入口。` });
            continue;
          }
          addMessage(npc.id, who, { role: 'player', source: 'telegram', who, text, at: Date.now() });
          updateMemory(npc.id, who, text, 'player');
          const reply = await generateNpcReply(npc.id, text, 'telegram', who);
          addMessage(npc.id, who, { role: 'npc', source: reply.via, who: npc.id, text: reply.text, at: Date.now() });
          updateMemory(npc.id, who, reply.text, 'npc');
          saveState();
          await telegramApi(npc.token, 'sendMessage', { chat_id: chatId, text: reply.text });
        }
      }
    } catch (error) {
      console.error(`Polling ${npc.name} failed:`, error.message);
      await sleep(3000);
    }
  }
}

function ensurePollingState(npcId) {
  runtimeState.polling[npcId] ||= { updateOffset: 0 };
  return runtimeState.polling[npcId];
}

function loadState() {
  if (!fs.existsSync(STATE_PATH)) return { polling: {}, histories: {}, memories: {} };
  try {
    const data = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    data.polling ||= {};
    data.histories ||= {};
    data.memories ||= {};
    return data;
  } catch {
    return { polling: {}, histories: {}, memories: {} };
  }
}

function saveState() {
  fs.writeFileSync(STATE_PATH, JSON.stringify(runtimeState, null, 2));
}

async function telegramApi(token, method, payload) {
  const init = payload
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
    : { method: 'GET' };
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, init);
  return response.json();
}

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    if (!line || line.trim().startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index === -1) continue;
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    if (key && !(key in process.env)) process.env[key] = value;
  }
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function json(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function text(res, statusCode, body) {
  res.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(String(body ?? ''));
}

function serveStatic(res, pathname) {
  const target = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(__dirname, target);
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404); res.end('Not Found'); return;
  }
  const ext = path.extname(filePath);
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
  };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function inferPublicBaseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'https';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return 'https://agentsparty.party';
  return `${proto}://${host}`;
}
