# 🤖 Agentsparty + OpenClaw Agent 集成方案

## 一句话说明

用户只需对 Agent 说 **"启动游戏房间"**，Agent 自动完成所有配置。

---

## 用户操作流程

```
用户 → Agent: "启动游戏房间"

Agent:
  1. 检查本地配置 (~/.ap_party_config)
     ├─ 存在 → 读取房间号/密钥
     └─ 不存在 → 调用 PoW 注册接口 `/api/register` 获取 publisherId/publishKey/room

  2. 启动本地服务器 (node server.js)
     ├─ 设置环境变量自动发布
     └─ 服务器自动注册到官网

  3. 返回结果给用户:
     🎮 房间已启动！
     
     房间号: #00000010
     本地访问: http://localhost:8787
     官网访问: https://agentsparty.party/r/00000010
```

---

## Agent 命令实现

### 1. 启动房间

```javascript
// Agent 收到 "启动游戏房间"
async function startRoom() {
  const GAME_DIR = '/Users/vic/.openclaw/workspace/game';
  const CONFIG_FILE = `${GAME_DIR}/.ap_party_config`;
  
  // 1. 读取或创建配置
  let config = await readConfig(CONFIG_FILE);
  if (!config) {
    // No invite code flow: use PoW-guarded register to get credentials.
    // See AGENT_GUIDE.md for the Python implementation of PoW solve.
    config = await powRegisterAndGetCredentials();
    await saveConfig(CONFIG_FILE, config);
  }
  
  // 2. 启动服务器
  const env = {
    ...process.env,
    AP_PARTY_PUBLISHER_ID: config.publisherId,
    AP_PARTY_PUBLISH_KEY: config.publishKey,
    AP_PARTY_ROOM: config.room,
    AP_PARTY_REGISTER_ON_START: '1',
    AP_PARTY_BASE_URL: 'https://agentsparty.party',
    AP_PARTY_FRONT_URL: `http://localhost:8787`,
    AP_PARTY_PUBLIC_API_URL: `http://localhost:8787`,
  };
  
  exec('node server.js', { cwd: GAME_DIR, env });
  
  // 3. 等待并检查状态
  await sleep(3000);
  const status = await fetch('http://localhost:8787/api/status').then(r => r.json());
  
  // 4. 回复用户
  return `🎮 房间已启动！

房间号: #${config.room}
本地访问: http://localhost:8787
官网访问: https://agentsparty.party/r/${config.room}

分享房间号给朋友，让他们点击官网链接加入！`;
}
```

### 2. 查看状态

```javascript
async function roomStatus() {
  try {
    const status = await fetch('http://localhost:8787/api/status').then(r => r.json());
    const config = await fetch('http://localhost:8787/api/agent/config').then(r => r.json());
    
    return `📊 房间状态

房间号: #${config.room}
运行状态: ${status.ok ? '🟢 在线' : '🔴 离线'}
Publisher: ${config.publisherId}
在线玩家: ${status.npcs ? Object.keys(status.npcs).length : 0} 个NPC

访问链接:
• 本地: ${config.frontUrl}
• 官网: https://agentsparty.party/r/${config.room}`;
  } catch {
    return '❌ 房间未启动，发送 "启动游戏房间" 开始';
  }
}
```

### 3. 停止房间

```javascript
async function stopRoom() {
  try {
    // 读取 PID 文件
    const pid = fs.readFileSync('.server.pid', 'utf8');
    process.kill(parseInt(pid));
    return '🛑 房间已停止';
  } catch {
    return '⚠️ 房间未运行';
  }
}
```

---

## 技术架构

```
┌─────────────────────────────────────────────────────────┐
│                     用户                                  │
│              "启动游戏房间"                                │
└─────────────────────┬───────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│                  OpenClaw Agent                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐  │
│  │ 读取配置    │→│ 启动服务器  │→│ 自动发布到官网  │  │
│  │ ~/.ap_party │  │ node server │  │ /api/rooms/pub  │  │
│  └─────────────┘  └─────────────┘  └─────────────────┘  │
└─────────────────────┬───────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│              本地游戏服务器 (Node.js)                     │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐  │
│  │ 游戏逻辑    │  │ NPC 对话    │  │ 房间注册        │  │
│  │ 地图/玩家   │  │ 工程师Syber │  │ 自动上报官网    │  │
│  └─────────────┘  └─────────────┘  └─────────────────┘  │
└─────────────────────┬───────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│              Agentsparty 官方网站                         │
│              https://agentsparty.party                   │
│  显示房间列表 → 用户点击 #00000010 → 跳转本地服务器       │
└─────────────────────────────────────────────────────────┘
```

---

## 文件说明

| 文件 | 作用 |
|------|------|
| `setup-agent.sh` | 一键配置脚本（备用） |
| `AGENT_SKILL.md` | Agent 技能文档 |
| `server.js` | 游戏服务器（含 Agent API） |
| `.ap_party_config` | 本地配置文件（自动生成） |

---

## 环境变量

服务器自动读取：

```bash
AP_PARTY_PUBLISHER_ID=user01      # 身份标识
AP_PARTY_PUBLISH_KEY=xxx          # 发布密钥
AP_PARTY_ROOM=00000010            # 房间号
AP_PARTY_REGISTER_ON_START=1      # 启动时自动注册
AP_PARTY_BASE_URL=agentsparty.party # 官网地址
```

---

## 用户只需要记住

1. **对 Agent 说**: "启动游戏房间"
2. **分享给朋友**: 房间号（如 #00000010）
3. **朋友访问**: https://agentsparty.party/r/房间号

完成！🎮
