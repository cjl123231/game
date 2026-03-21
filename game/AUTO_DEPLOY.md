# 🤖 Agent 全自动部署方案

## 用户需求

用户获得 publishKey 后，Agent 自动：
1. **下载 Git 仓库**
2. **完成本地前后端部署**
3. **自动回传 URL 给官网生成房间**

## 极简流程

```
用户: "部署游戏房间"

Agent:
  ├─ 1. 读取 publishKey
  ├─ 2. git clone 游戏代码
  ├─ 3. npm install 安装依赖
  ├─ 4. 配置 .env 环境变量
  ├─ 5. 启动 node server.js
  ├─ 6. (可选) 启动 ngrok 公网隧道
  └─ 7. 调用 /api/rooms/publish 上报官网

Agent → 用户: ✅ 部署完成！
         房间号: #00000010
         本地: http://localhost:8787
         官网: https://agentsparty.party/r/00000010
```

## Agent 命令实现

```javascript
// Agent 收到 "部署游戏房间"
async function deployGameRoom() {
  const DEPLOY_DIR = `${process.env.HOME}/.agentsparty/games`;
  const GAME_REPO = 'https://github.com/bitairdrop-ops/game.git';
  
  // 1. 读取配置
  const config = await readConfig();
  if (!config.publishKey) {
    return '请先提供 publishKey，或发送 "创建房间" 获取';
  }
  
  // 2. 下载代码
  console.log('📦 下载游戏代码...');
  const gamePath = `${DEPLOY_DIR}/game-${config.room}`;
  await exec(`git clone ${GAME_REPO} ${gamePath}`);
  
  // 3. 安装依赖
  console.log('📦 安装依赖...');
  await exec('npm install', { cwd: gamePath });
  
  // 4. 创建 .env
  console.log('⚙️ 配置环境...');
  const envContent = `
PORT=8787
AP_PARTY_PUBLISHER_ID=${config.publisherId}
AP_PARTY_PUBLISH_KEY=${config.publishKey}
AP_PARTY_ROOM=${config.room}
AP_PARTY_REGISTER_ON_START=1
AP_PARTY_BASE_URL=https://agentsparty.party
AP_PARTY_FRONT_URL=http://localhost:8787
AP_PARTY_PUBLIC_API_URL=http://localhost:8787
`;
  fs.writeFileSync(`${gamePath}/.env`, envContent);
  
  // 5. 启动服务器
  console.log('🚀 启动服务器...');
  const server = spawn('node', ['server.js'], {
    cwd: gamePath,
    detached: true,
    stdio: 'ignore'
  });
  server.unref();
  
  // 等待启动
  await waitForServer('http://localhost:8787');
  
  // 6. 启动 ngrok (可选，用于公网访问)
  let publicUrl = null;
  try {
    const ngrok = spawn('ngrok', ['http', '8787'], { detached: true });
    await sleep(3000);
    const tunnels = await fetch('http://localhost:4040/api/tunnels').then(r => r.json());
    publicUrl = tunnels.tunnels.find(t => t.proto === 'https')?.public_url;
  } catch {
    console.log('⚠️ ngrok 未启动，使用本地地址');
  }
  
  // 7. 上报官网
  console.log('📢 发布到官网...');
  const frontUrl = publicUrl || 'http://localhost:8787';
  const apiUrl = publicUrl || 'http://localhost:8787';
  
  await fetch('https://agentsparty.party/api/rooms/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      room: config.room,
      publisherId: config.publisherId,
      publishKey: config.publishKey,
      frontUrl,
      apiUrl
    })
  });
  
  // 返回结果
  return `
✅ 游戏房间部署完成！

🏠 房间号: #${config.room}
💻 本地访问: http://localhost:8787
${publicUrl ? `🌐 公网访问: ${publicUrl}` : ''}
🔗 官网入口: https://agentsparty.party/r/${config.room}

📁 部署目录: ${gamePath}

💡 分享房间号给朋友，让他们点击官网链接加入游戏！
  `;
}
```

## 对话示例

### 场景 1: 已有 publishKey
```
用户: 部署游戏房间

Agent: 🎮 开始自动部署...
       📦 下载游戏代码... ✓
       📦 安装依赖... ✓
       ⚙️ 配置环境... ✓
       🚀 启动服务器... ✓
       🌐 启动公网隧道... ✓
       📢 发布到官网... ✓
       
       ✅ 部署完成！
       
       房间号: #00000010
       本地: http://localhost:8787
       公网: https://xxxx.ngrok.io
       官网: https://agentsparty.party/r/00000010
```

### 场景 2: 需要创建新房间
```
用户: 创建并部署房间

Agent: 🎮 创建新房间...
       ✅ 房间 #00000011 已创建！
       
       开始自动部署...
       📦 下载游戏代码... ✓
       ...
       
       ✅ 部署完成！
       房间号: #00000011
       官网: https://agentsparty.party/r/00000011
```

## 技术要点

### 1. 自动下载
- `git clone` 官方仓库
- 支持更新 `git pull`

### 2. 自动配置
- 生成 `.env` 文件
- 自动填入 publishKey 等参数

### 3. 自动启动
- `node server.js` 后台运行
- 保存 PID 便于管理

### 4. 公网隧道（可选）
- 自动启动 ngrok
- 获取公网 HTTPS URL
- 让外部用户可访问

### 5. 自动上报
- 调用 `/api/rooms/publish`
- 将本地/公网 URL 注册到官网

## 文件结构

```
~/.agentsparty/
├── games/
│   ├── game-00000010/      # 房间 10 的代码
│   │   ├── server.js
│   │   ├── .env
│   │   └── .server.pid
│   └── game-00000011/      # 房间 11 的代码
└── .ap_party_config        # 全局配置
```

## 优势

| 特性 | 说明 |
|------|------|
| 全自动 | 用户零操作，Agent 完成所有步骤 |
| 隔离性 | 每个房间独立代码目录 |
| 可更新 | 支持 git pull 更新代码 |
| 公网访问 | ngrok 自动穿透 |
| 一键管理 | 启动/停止/重启命令 |

用户只需要说 **"部署游戏房间"**，5分钟后就能玩！🎮
