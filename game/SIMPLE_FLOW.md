# 🎯 极简房间创建流程

## 核心设计理念

**用户说一句话，Agent 完成所有事**

```
用户: "我想创建一个游戏房间"

Agent: "✅ 房间已创建！房间号 #00000010，
        官网链接: https://agentsparty.party/r/00000010
        分享给朋友即可加入！"
```

---

## 一键流程设计

### 方案 A: Agent 全自动（推荐）

```javascript
// 用户指令触发
async function createRoom() {
  // 1. Agent 自己就是管理员，直接调用 API 创建邀请码
  const adminKey = process.env.AP_PARTY_ADMIN_KEY; // Agent 内置
  
  // 2. 创建邀请码
  const invite = await fetch('/api/invites/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminKey })
  });
  
  // 3. 立即领取
  const claim = await fetch('/api/invites/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inviteCode: invite.inviteCode })
  });
  
  // 4. 自动配置并启动服务器
  await startServerWithConfig(claim);
  
  // 5. 返回结果
  return {
    room: claim.room,
    link: `https://agentsparty.party/r/${claim.room}`
  };
}
```

### 方案 B: 用户已有邀请码

```javascript
async function createRoomWithInvite(inviteCode) {
  // 1. 领取密钥
  const claim = await claimInvite(inviteCode);
  
  // 2. 保存到用户目录
  await saveToUserConfig(claim);
  
  // 3. 启动服务器（自动发布）
  await startServer();
  
  // 4. 完成
  return { room: claim.room, status: 'running' };
}
```

---

## 极简交互设计

### 对话示例

**场景 1: 完全自动**
```
用户: 创建房间

Agent: 🎮 正在创建专属房间...
      
      ✅ 房间已就绪！
      
      房间号: #00000010
      访问链接: https://agentsparty.party/r/00000010
      
      💡 提示: 分享房间号给朋友，他们点击链接就能加入！
```

**场景 2: 需要邀请码**
```
用户: 创建房间

Agent: 请输入邀请码 (格式: AP-XXXX-XXXX)
      没有邀请码？告诉我，我可以帮你获取

用户: AP-1234-5678

Agent: ✅ 房间 #00000010 已创建！
      链接: https://agentsparty.party/r/00000010
```

**场景 3: 已有配置，快速启动**
```
用户: 启动房间

Agent: 🎮 房间 #00000010 正在启动...
      
      ✅ 已上线！
      本地: http://localhost:8787
      官网: https://agentsparty.party/r/00000010
```

---

## 技术实现

### 新增 API: 快速创建

```javascript
// POST /api/rooms/quick-create
// 需要 admin key，返回完整配置

{
  "ok": true,
  "room": "00000010",
  "publisherId": "user01",
  "publishKey": "xxx",
  "inviteCode": "AP-XXXX-XXXX",
  "links": {
    "local": "http://localhost:8787",
    "public": "https://agentsparty.party/r/00000010"
  }
}
```

### Agent 自动配置

```javascript
// Agent 内置配置模板
const ROOM_TEMPLATE = {
  // 从环境或用户目录读取
  adminKey: process.env.AP_PARTY_ADMIN_KEY,
  baseUrl: 'https://agentsparty.party',
  
  // 自动生成的默认配置
  defaults: {
    port: 8787,
    autoRegister: true,
    syberRelay: true
  }
};

// 一键创建
async function quickCreateRoom() {
  // 1. API 创建
  const room = await apiCreateRoom();
  
  // 2. 写入配置
  await writeConfig({
    room: room.room,
    publisherId: room.publisherId,
    publishKey: room.publishKey,
    createdAt: Date.now()
  });
  
  // 3. 启动服务
  const server = await startServer(room);
  
  // 4. 等待就绪
  await waitForReady(server.port);
  
  // 5. 返回
  return {
    success: true,
    room: room.room,
    links: room.links
  };
}
```

---

## 用户视角

### 第一次使用

```
用户 → Agent: "创建房间"
Agent → 用户: "✅ 房间 #00000010 已创建！链接: ..."
用户 → 朋友: "来我房间 #00000010"
朋友 → 浏览器: 打开 https://agentsparty.party/r/00000010
朋友 → 游戏: 自动跳转到用户本地服务器，开始游戏
```

### 日常使用

```
用户 → Agent: "启动房间" 或 "关闭房间" 或 "房间状态"
Agent → 执行对应操作 → 返回结果
```

---

## 关键简化

| 传统流程 | 极简流程 |
|---------|---------|
| 用户去 claim.html 输入邀请码 | Agent 自动完成 |
| 用户手动配置 .env | Agent 自动写入 |
| 用户手动运行 node server.js | Agent 自动启动 |
| 用户手动调用 publish API | 服务器启动自动注册 |
| 多步骤操作 | **一句话完成** |

---

## 实现步骤

1. **添加 quick-create API** - 管理员直接创建房间
2. **Agent 内置管理员密钥** - 自动创建邀请码
3. **自动启动服务器** - Agent 执行 node server.js
4. **自动注册** - 服务器启动时自动 publish
5. **状态持久化** - 配置保存到用户目录

用户只需要说：**"创建房间"** 🎮
