import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 8787);
const STATE_PATH = path.join(__dirname, 'npc-state.json');
const MERCHANT_BOT_TOKEN = process.env.MERCHANT_BOT_TOKEN || '';
const PROFESSOR_BOT_TOKEN = process.env.PROFESSOR_BOT_TOKEN || '';
const LLM_API_KEY = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '';
const LLM_BASE_URL = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

const runtimeState = loadState();
const npcConfigs = {
  merchant: {
    id: 'merchant',
    name: '商人',
    handle: '@busman_game_bot',
    token: MERCHANT_BOT_TOKEN,
    connected: false,
    telegramName: null,
    systemPrompt: '你是 Pixel Town 里的商人。说话精明、直接、节奏快，像一个老练的补给商。优先聊交易、金币、物资、消息、委托。保持简洁，最多 3 句。',
  },
  professor: {
    id: 'professor',
    name: '教授',
    handle: '@profeser_game_bot',
    token: PROFESSOR_BOT_TOKEN,
    connected: false,
    telegramName: null,
    systemPrompt: '你是 Pixel Town 里的教授。说话冷静、抽象、善于分析规则、设计、叙事和世界观。保持洞见但别长篇大论，最多 3 句。',
  },
};

const llmConfig = {
  enabled: Boolean(LLM_API_KEY),
  baseUrl: LLM_BASE_URL,
  model: LLM_MODEL,
};

await Promise.all(Object.values(npcConfigs).map(validateBot));
for (const npc of Object.values(npcConfigs)) {
  if (npc.connected) startTelegramPolling(npc);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'GET' && url.pathname === '/api/status') {
      return json(res, 200, {
        ok: true,
        llm: {
          enabled: llmConfig.enabled,
          model: llmConfig.model,
        },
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

    if (req.method === 'GET' && url.pathname === '/api/history') {
      const npcId = url.searchParams.get('npc');
      const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 20)));
      if (npcId) {
        return json(res, 200, { ok: true, items: (runtimeState.histories[npcId] || []).slice(-limit) });
      }
      return json(res, 200, { ok: true, histories: runtimeState.histories });
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const body = await readJson(req);
      const npcId = body?.npc;
      const text = String(body?.text || '').trim();
      const source = String(body?.source || 'game');
      const playerId = String(body?.playerId || 'local-player');
      if (!npcId || !text) return json(res, 400, { ok: false, error: 'npc and text are required' });
      if (!npcConfigs[npcId] && npcId !== 'engineer') return json(res, 404, { ok: false, error: 'npc not found' });

      appendHistory(npcId, { role: 'player', source, who: playerId, text, at: Date.now() });
      const reply = await buildNpcReply(npcId, text, source, playerId);
      appendHistory(npcId, { role: 'npc', source: npcId === 'engineer' ? 'local-engine' : 'game-server', who: npcId, text: reply.text, at: Date.now() });
      saveState();

      return json(res, 200, {
        ok: true,
        reply: reply.text,
        npc: npcId,
        connected: npcId === 'engineer' ? true : Boolean(npcConfigs[npcId]?.connected),
        via: reply.via,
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
});

async function buildNpcReply(npcId, input, source = 'game', playerId = 'local-player') {
  if (npcId === 'engineer') {
    return { text: buildRuleReply(npcId, input, source), via: 'local-rule-engine' };
  }

  if (llmConfig.enabled && npcConfigs[npcId]) {
    try {
      const text = await buildLlmReply(npcId, input, source, playerId);
      if (text) return { text, via: `llm:${llmConfig.model}` };
    } catch (error) {
      console.error(`LLM reply failed for ${npcId}:`, error.message);
    }
  }

  return {
    text: buildRuleReply(npcId, input, source),
    via: llmConfig.enabled ? 'fallback-rule-engine' : 'rule-engine',
  };
}

function buildRuleReply(npcId, input, source = 'game') {
  if (npcId === 'merchant') {
    if (/买|金币|卖|货|地图/.test(input)) return '商人：生意可以谈。先拿出筹码，再谈货。地图、补给、消息，我都有。';
    if (/你好|hello|hi/.test(input)) return '商人：你好。别浪费时间，镇上的机会都按分钟贬值。';
    if (/任务|委托/.test(input)) return '商人：去镇口看看，最近缺人跑货。做完回来，我给你折扣。';
    return source === 'telegram'
      ? `商人：我听到了“${input}”。你现在是在 Telegram 里和我说话，但这段记录也会同步到游戏世界。`
      : `商人：我听到了“${input}”。现在这句话已经记进商人的共享会话里了。`;
  }

  if (npcId === 'engineer') {
    if (/桥|机器|修|建|engine/.test(input)) return '工程师：先定义状态机，再谈施工。没有约束的系统，最后都会塌。';
    if (/bug|报错|错误/.test(input)) return '工程师：先复现，再定位，再修。别靠玄学。';
    return `工程师：关于“${input}”，建议你拆模块、定接口、写验证。`;
  }

  if (npcId === 'professor') {
    if (/规则|设计|系统|玩法/.test(input)) return '教授：规则是游戏的语法。玩家不是在看世界，而是在学习世界如何回应自己。';
    if (/剧情|世界观|故事/.test(input)) return '教授：先定义冲突，再定义代价。没有代价，故事不会成立。';
    if (/任务|研究/.test(input)) return '教授：如果你要研究这个小镇，先观察资源如何流动，再看角色如何被规则限制。';
    return source === 'telegram'
      ? `教授：你提到“${input}”。你现在是在 Telegram 里发问，但这次讨论同样进入了教授的游戏记忆。`
      : `教授：你提到“${input}”。这条输入现在已经进入教授的共享会话记录。`;
  }

  return '角色没有回应。';
}

async function buildLlmReply(npcId, input, source, playerId) {
  const npc = npcConfigs[npcId];
  const history = (runtimeState.histories[npcId] || []).slice(-8);
  const messages = [
    {
      role: 'system',
      content: `${npc.systemPrompt}\n场景：像素风小镇游戏。\n渠道：${source}。\n当前玩家：${playerId}。\n要求：保持角色感，引用最近上下文但不要编造不存在的设定。`
    },
    ...history.map((item) => ({
      role: item.role === 'npc' ? 'assistant' : 'user',
      content: `${item.who || item.role}(${item.source || 'unknown'}): ${item.text}`
    })),
    {
      role: 'user',
      content: `${playerId}(${source}): ${input}`
    }
  ];

  const response = await fetch(`${llmConfig.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: llmConfig.model,
      temperature: 0.8,
      max_tokens: 120,
      messages,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`LLM HTTP ${response.status}: ${text.slice(0, 200)}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  return text || '';
}

async function validateBot(npc) {
  if (!npc?.token) return;
  try {
    const data = await telegramApi(npc.token, 'getMe');
    if (data?.ok) {
      npc.connected = true;
      npc.telegramName = data.result?.username || data.result?.first_name || null;
    }
  } catch (error) {
    console.error(`Failed to validate ${npc.name}:`, error.message);
  }
}

async function startTelegramPolling(npc) {
  const state = ensureNpcState(npc.id);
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
            const welcome = `${npc.name}：我已经连进 Pixel Town 了。你现在在 Telegram 里跟我说话，游戏里的记录也会同步。`;
            await telegramApi(npc.token, 'sendMessage', { chat_id: chatId, text: welcome });
            appendHistory(npc.id, { role: 'npc', source: 'telegram', who: npc.id, text: welcome, at: Date.now(), chatId });
            saveState();
            continue;
          }

          appendHistory(npc.id, {
            role: 'player',
            source: 'telegram',
            who,
            text,
            at: Date.now(),
            chatId,
          });

          const reply = await buildNpcReply(npc.id, text, 'telegram', who);
          appendHistory(npc.id, { role: 'npc', source: 'telegram', who: npc.id, text: reply.text, at: Date.now(), chatId });
          await telegramApi(npc.token, 'sendMessage', { chat_id: chatId, text: reply.text });
          saveState();
        }
      }
    } catch (error) {
      console.error(`Polling ${npc.name} failed:`, error.message);
      await sleep(3000);
    }
  }
}

function ensureNpcState(npcId) {
  if (!runtimeState.polling[npcId]) runtimeState.polling[npcId] = { updateOffset: 0 };
  if (!runtimeState.histories[npcId]) runtimeState.histories[npcId] = [];
  return runtimeState.polling[npcId];
}

function appendHistory(npcId, entry) {
  if (!runtimeState.histories[npcId]) runtimeState.histories[npcId] = [];
  runtimeState.histories[npcId].push(entry);
  runtimeState.histories[npcId] = runtimeState.histories[npcId].slice(-100);
}

function loadState() {
  if (!fs.existsSync(STATE_PATH)) return { polling: {}, histories: {} };
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch {
    return { polling: {}, histories: {} };
  }
}

function saveState() {
  fs.writeFileSync(STATE_PATH, JSON.stringify(runtimeState, null, 2));
}

async function telegramApi(token, method, payload) {
  const init = payload
    ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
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

function serveStatic(res, pathname) {
  const target = pathname === '/' ? '/index.html' : pathname;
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
