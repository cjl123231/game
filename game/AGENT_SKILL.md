# Agentsparty Agent 技能

## 快速开始

用户只需在 Agent 中发送命令：

```
启动我的游戏房间
```

Agent 自动完成：
1. 检查/创建配置
2. 启动本地服务器
3. 发布房间到官网
4. 返回访问链接

## 命令列表

### 房间管理
- `启动游戏房间` / `start room` - 一键启动并发布
- `停止游戏房间` / `stop room` - 停止服务器
- `房间状态` / `room status` - 查看运行状态
- `重启房间` / `restart room` - 重启服务

### 配置管理
- `配置房间` / `setup room` - 交互式配置
- `查看配置` / `show config` - 显示当前配置
- `更换邀请码` / `change invite` - 重新领取密钥

### 发布管理
- `发布房间` / `publish room` - 手动发布到官网
- `取消发布` / `unpublish room` - 从官网下架
- `房间链接` / `room link` - 获取访问链接

## 工作流程

```
用户: 启动游戏房间

Agent:
1. 检查 ~/.ap_party_config 是否存在
   - 存在: 读取配置
   - 不存在: 询问邀请码 → 调用 /api/invites/claim

2. 检查服务器是否运行
   - 运行中: 返回现有链接
   - 未运行: 启动 node server.js

3. 自动发布到官网
   - 调用 /api/rooms/publish
   - 返回官网链接

4. 回复用户:
   🎮 房间已启动！
   
   房间号: #00000010
   本地访问: http://localhost:8787
   官网访问: https://agentsparty.party/r/00000010
   
   分享给你的朋友，让他们加入吧！
```

## 技术实现

Agent 需要执行的操作：

```bash
# 1. 读取/创建配置
CONFIG_FILE="$GAME_DIR/.ap_party_config"

# 2. 启动服务器
cd /Users/vic/.openclaw/workspace/game
export AP_PARTY_PUBLISHER_ID=xxx
export AP_PARTY_PUBLISH_KEY=xxx
export AP_PARTY_REGISTER_ON_START=1
node server.js

# 3. 检查状态
curl http://localhost:8787/api/status

# 4. 手动发布（如需要）
curl -X POST https://agentsparty.party/api/rooms/publish \
  -H "Content-Type: application/json" \
  -d '{"room":"xxx","publisherId":"xxx","publishKey":"xxx","frontUrl":"xxx","apiUrl":"xxx"}'
```

## 配置存储

```bash
# 本地配置文件: ~/.ap_party_config
PUBLISHER_ID=user01
PUBLISH_KEY=a1b2c3d4...
ROOM=00000010
FRONT_URL=http://localhost:8787
API_URL=http://localhost:8787
```

## 自动发布机制

服务器启动时自动检测环境变量：
- `AP_PARTY_REGISTER_ON_START=1` → 自动注册
- `AP_PARTY_PUBLISHER_ID` → 身份标识
- `AP_PARTY_PUBLISH_KEY` → 鉴权密钥
- `AP_PARTY_ROOM` → 指定房间号

Agent 只需启动服务器，发布自动完成！
