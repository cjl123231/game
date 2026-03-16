import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 8787);
const MERCHANT_BOT_TOKEN = process.env.MERCHANT_BOT_TOKEN || '';
const PROFESSOR_BOT_TOKEN = process.env.PROFESSOR_BOT_TOKEN || '';

const npcConfigs = {
  merchant: {
    id: 'merchant',
    name: '商人',
    handle: '@busman_game_bot',
    token: MERCHANT_BOT_TOKEN,
    connected: false,
    telegramName: null,
  },
  professor: {
    id: 'professor',
    name: '教授',
    handle: '@profeser_game_bot',
    token: PROFESSOR_BOT_TOKEN,
    connected: false,
    telegramName: null,
  },
};

await Promise.all(Object.values(npcConfigs).map(validateBot));

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'GET' && url.pathname === '/api/status') {
      return json(res, 200, {
        ok: true,
        npcs: Object.fromEntries(
          Object.entries(npcConfigs).map(([key, npc]) => [key, {
            id: npc.id,
            name: npc.name,
            handle: npc.handle,
            connected: npc.connected,
            telegramName: npc.telegramName,
          }])
        ),
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const body = await readJson(req);
      const npcId = body?.npc;
      const text = String(body?.text || '').trim();
      if (!npcId || !text) return json(res, 400, { ok: false, error: 'npc and text are required' });

      const npc = npcConfigs[npcId];
      if (!npc && npcId !== 'engineer') return json(res, 404, { ok: false, error: 'npc not found' });

      const reply = buildNpcReply(npcId, text);
      return json(res, 200, {
        ok: true,
        reply,
        npc: npcId,
        connected: npcId === 'engineer' ? true : Boolean(npc?.connected),
        via: npcId === 'engineer' ? 'local-engine' : 'telegram-bot-identity',
      });
    }

    return serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    return json(res, 500, { ok: false, error: 'internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`Pixel Town server running at http://localhost:${PORT}`);
});

function buildNpcReply(npcId, input) {
  if (npcId === 'merchant') {
    if (/买|金币|卖|货|地图/.test(input)) return '商人：生意可以谈。先拿出筹码，再谈货。地图、补给、消息，我都有。';
    if (/你好|hello|hi/.test(input)) return '商人：你好。别浪费时间，镇上的机会都按分钟贬值。';
    return `商人：我听到了“${input}”。现在这句话已经通过商人 bot 身份接入到游戏后端了。`;
  }

  if (npcId === 'engineer') {
    if (/桥|机器|修|建|engine/.test(input)) return '工程师：先定义状态机，再谈施工。没有约束的系统，最后都会塌。';
    if (/bug|报错|错误/.test(input)) return '工程师：先复现，再定位，再修。别靠玄学。';
    return `工程师：关于“${input}”，建议你拆模块、定接口、写验证。`;
  }

  if (npcId === 'professor') {
    if (/规则|设计|系统|玩法/.test(input)) return '教授：规则是游戏的语法。玩家不是在看世界，而是在学习世界如何回应自己。';
    if (/剧情|世界观|故事/.test(input)) return '教授：先定义冲突，再定义代价。没有代价，故事不会成立。';
    return `教授：你提到“${input}”。这条输入现在已经通过教授 bot 身份接入到游戏后端了。`;
  }

  return '角色没有回应。';
}

async function validateBot(npc) {
  if (!npc?.token) return;
  try {
    const response = await fetch(`https://api.telegram.org/bot${npc.token}/getMe`);
    const data = await response.json();
    if (data?.ok) {
      npc.connected = true;
      npc.telegramName = data.result?.username || data.result?.first_name || null;
    }
  } catch (error) {
    console.error(`Failed to validate ${npc.name}:`, error.message);
  }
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
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function serveStatic(req, res, pathname) {
  let target = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(__dirname, target);
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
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
