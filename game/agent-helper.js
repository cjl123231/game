#!/usr/bin/env node
/**
 * Agentsparty Agent 助手
 * 用户只需说 "创建房间"，自动完成所有配置
 */

const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');
const util = require('util');
const execAsync = util.promisify(exec);

const GAME_DIR = '/Users/vic/.openclaw/workspace/game';
const CONFIG_FILE = path.join(GAME_DIR, '.ap_party_config');
const PID_FILE = path.join(GAME_DIR, '.server.pid');

// 配置
const AP_PARTY_BASE_URL = process.env.AP_PARTY_BASE_URL || 'https://agentsparty.party';
const AP_PARTY_ADMIN_KEY = process.env.AP_PARTY_ADMIN_KEY || '';

/**
 * 主命令处理
 */
async function main(command, ...args) {
  switch (command) {
    case 'create':
    case '创建房间':
      return await createRoom();
    
    case 'start':
    case '启动':
      return await startRoom();
    
    case 'stop':
    case '停止':
      return await stopRoom();
    
    case 'status':
    case '状态':
      return await roomStatus();
    
    case 'quick':
    case '一键创建':
      return await quickCreate();
    
    default:
      return showHelp();
  }
}

/**
 * 一键创建房间（极简流程）
 */
async function quickCreate() {
  console.log('🎮 正在创建专属游戏房间...\n');
  
  try {
    // 1. 调用 quick-create API
    const response = await fetch(`${AP_PARTY_BASE_URL}/api/rooms/quick-create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminKey: AP_PARTY_ADMIN_KEY })
    });
    
    const data = await response.json();
    
    if (!data.ok) {
      throw new Error(data.error || '创建失败');
    }
    
    // 2. 保存配置
    const config = {
      room: data.room,
      publisherId: data.publisherId,
      publishKey: data.publishKey,
      inviteCode: data.inviteCode,
      frontUrl: data.links.local,
      apiUrl: data.links.local,
      baseUrl: AP_PARTY_BASE_URL,
      createdAt: Date.now()
    };
    
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
    
    // 3. 启动服务器
    await startServer(config);
    
    // 4. 返回结果
    return `
✅ 房间创建成功！

🏠 房间号: #${data.room}
🔗 官网访问: ${data.links.public}
💻 本地访问: ${data.links.local}

📋 配置信息（已自动保存）:
   Publisher ID: ${data.publisherId}
   Publish Key: ${data.publishKey.substring(0, 16)}...

💡 使用提示:
   • 分享房间号 #${data.room} 给朋友
   • 朋友访问 ${data.links.public} 即可加入
   • 发送 "启动房间" 可以随时启动
   • 发送 "停止房间" 可以关闭服务
`;
    
  } catch (err) {
    return `❌ 创建失败: ${err.message}`;
  }
}

/**
 * 创建房间（使用邀请码）
 */
async function createRoom(inviteCode) {
  if (!inviteCode) {
    // 尝试使用已有的配置
    if (fs.existsSync(CONFIG_FILE)) {
      return '已存在配置，发送 "启动房间" 直接开始';
    }
    return '请输入邀请码，或发送 "一键创建" 自动生成';
  }
  
  console.log('🎁 正在领取房间密钥...\n');
  
  try {
    const response = await fetch(`${AP_PARTY_BASE_URL}/api/invites/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteCode: inviteCode.toUpperCase() })
    });
    
    const data = await response.json();
    
    if (!data.ok) {
      throw new Error(data.error || '领取失败');
    }
    
    // 保存配置
    const config = {
      room: data.room,
      publisherId: data.publisherId,
      publishKey: data.publishKey,
      createdAt: Date.now()
    };
    
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
    
    return `
✅ 密钥领取成功！

房间号: #${data.room}
Publisher ID: ${data.publisherId}

发送 "启动房间" 开始游戏！
`;
    
  } catch (err) {
    return `❌ 领取失败: ${err.message}`;
  }
}

/**
 * 启动房间
 */
async function startRoom() {
  // 检查是否已运行
  if (fs.existsSync(PID_FILE)) {
    try {
      const pid = fs.readFileSync(PID_FILE, 'utf8');
      process.kill(parseInt(pid), 0); // 检查进程是否存在
      return '⚠️ 房间已经在运行中，发送 "房间状态" 查看详情';
    } catch {
      // 进程不存在，继续启动
    }
  }
  
  // 读取配置
  if (!fs.existsSync(CONFIG_FILE)) {
    return '未找到配置，请先发送 "创建房间" 或 "一键创建"';
  }
  
  const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  
  console.log(`🚀 正在启动房间 #${config.room}...\n`);
  
  await startServer(config);
  
  return `
✅ 房间已启动！

🏠 房间号: #${config.room}
💻 本地访问: http://localhost:8787
🔗 官网访问: ${AP_PARTY_BASE_URL}/r/${config.room}

分享房间号给朋友，让他们加入吧！
`;
}

/**
 * 启动服务器
 */
async function startServer(config) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      AP_PARTY_PUBLISHER_ID: config.publisherId,
      AP_PARTY_PUBLISH_KEY: config.publishKey,
      AP_PARTY_ROOM: config.room,
      AP_PARTY_REGISTER_ON_START: '1',
      AP_PARTY_BASE_URL: config.baseUrl || AP_PARTY_BASE_URL,
      AP_PARTY_FRONT_URL: config.frontUrl || 'http://localhost:8787',
      AP_PARTY_PUBLIC_API_URL: config.apiUrl || 'http://localhost:8787',
    };
    
    const server = spawn('node', ['server.js'], {
      cwd: GAME_DIR,
      env,
      detached: true,
      stdio: ['ignore', 'ignore', 'ignore']
    });
    
    fs.writeFileSync(PID_FILE, server.pid.toString());
    
    // 等待服务器启动
    setTimeout(() => {
      resolve();
    }, 3000);
  });
}

/**
 * 停止房间
 */
async function stopRoom() {
  if (!fs.existsSync(PID_FILE)) {
    return '⚠️ 房间未运行';
  }
  
  try {
    const pid = fs.readFileSync(PID_FILE, 'utf8');
    process.kill(parseInt(pid), 'SIGTERM');
    fs.unlinkSync(PID_FILE);
    return '🛑 房间已停止';
  } catch (err) {
    return `❌ 停止失败: ${err.message}`;
  }
}

/**
 * 查看状态
 */
async function roomStatus() {
  // 检查配置
  if (!fs.existsSync(CONFIG_FILE)) {
    return '未创建房间，发送 "一键创建" 开始';
  }
  
  const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  
  // 检查运行状态
  let running = false;
  if (fs.existsSync(PID_FILE)) {
    try {
      const pid = fs.readFileSync(PID_FILE, 'utf8');
      process.kill(parseInt(pid), 0);
      running = true;
    } catch {
      running = false;
    }
  }
  
  return `
📊 房间状态

🏠 房间号: #${config.room}
👤 Publisher: ${config.publisherId}
🟢 运行状态: ${running ? '在线' : '离线'}

${running ? `🔗 访问链接:
   • 本地: http://localhost:8787
   • 官网: ${AP_PARTY_BASE_URL}/r/${config.room}` : '💡 发送 "启动房间" 开启服务'}
`;
}

/**
 * 显示帮助
 */
function showHelp() {
  return `
🎮 Agentsparty Agent 助手

可用命令:
  一键创建 / quick    - 自动创建并启动房间
  创建房间 / create   - 使用邀请码创建房间
  启动房间 / start    - 启动已有房间
  停止房间 / stop     - 停止房间服务
  房间状态 / status   - 查看房间信息

示例:
  用户: 一键创建
  Agent: ✅ 房间 #00000010 已创建！链接: ...
`;
}

// 运行
const command = process.argv[2];
main(command).then(console.log).catch(console.error);
