#!/bin/bash
# setup-agent.sh - 一键配置 Agentsparty 房间
# 配合本地 OpenClaw Agent 使用

set -e

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 配置
AP_PARTY_BASE_URL="${AP_PARTY_BASE_URL:-https://agentsparty.party}"
GAME_DIR="${GAME_DIR:-$(pwd)}"

echo -e "${BLUE}🎮 Agentsparty 房间配置助手${NC}"
echo "================================"

# 检查 openclaw
if ! command -v openclaw &> /dev/null; then
    echo -e "${RED}❌ 未找到 openclaw 命令${NC}"
    echo "请先安装 OpenClaw: https://docs.openclaw.ai"
    exit 1
fi

echo -e "${GREEN}✓ OpenClaw 已安装${NC}"

# 步骤 1: 获取或创建配置
echo ""
echo -e "${YELLOW}📋 步骤 1/3: 房间配置${NC}"

CONFIG_FILE="$GAME_DIR/.ap_party_config"
if [ -f "$CONFIG_FILE" ]; then
    echo "发现已有配置，加载中..."
    source "$CONFIG_FILE"
else
    # 询问邀请码
    echo ""
    read -p "请输入邀请码 (AP-XXXX-XXXX，留空则使用默认): " INVITE_CODE
    
    if [ -n "$INVITE_CODE" ]; then
        echo "正在领取密钥..."
        RESPONSE=$(curl -s -X POST "$AP_PARTY_BASE_URL/api/invites/claim" \
            -H "Content-Type: application/json" \
            -d "{\"inviteCode\": \"$INVITE_CODE\"}")
        
        if echo "$RESPONSE" | grep -q '"ok":true'; then
            PUBLISHER_ID=$(echo "$RESPONSE" | grep -o '"publisherId":"[^"]*"' | cut -d'"' -f4)
            PUBLISH_KEY=$(echo "$RESPONSE" | grep -o '"publishKey":"[^"]*"' | cut -d'"' -f4)
            ROOM=$(echo "$RESPONSE" | grep -o '"room":"[^"]*"' | cut -d'"' -f4)
            
            # 保存配置
            cat > "$CONFIG_FILE" << EOF
PUBLISHER_ID=$PUBLISHER_ID
PUBLISH_KEY=$PUBLISH_KEY
ROOM=$ROOM
EOF
            echo -e "${GREEN}✓ 密钥领取成功${NC}"
        else
            echo -e "${RED}❌ 领取失败: $RESPONSE${NC}"
            exit 1
        fi
    else
        # 使用默认配置（仅本地测试）
        PUBLISHER_ID="local$(date +%s)"
        PUBLISH_KEY="localkey$(date +%s)"
        ROOM="$(date +%s | tail -c 9)"
        
        cat > "$CONFIG_FILE" << EOF
PUBLISHER_ID=$PUBLISHER_ID
PUBLISH_KEY=$PUBLISH_KEY
ROOM=$ROOM
EOF
        echo -e "${YELLOW}⚠️ 使用本地测试配置（不会同步到官网）${NC}"
    fi
fi

echo ""
echo "房间号: $ROOM"
echo "Publisher ID: $PUBLISHER_ID"

# 步骤 2: 启动本地服务器
echo ""
echo -e "${YELLOW}🚀 步骤 2/3: 启动本地服务器${NC}"

# 检查端口占用
PORT=${PORT:-8787}
if lsof -Pi :$PORT -sTCP:LISTEN -t >/dev/null 2>&1; then
    echo -e "${YELLOW}⚠️ 端口 $PORT 已被占用，尝试停止旧进程...${NC}"
    kill $(lsof -Pi :$PORT -sTCP:LISTEN -t) 2>/dev/null || true
    sleep 1
fi

# 设置环境变量并启动
export AP_PARTY_PUBLISHER_ID="$PUBLISHER_ID"
export AP_PARTY_PUBLISH_KEY="$PUBLISH_KEY"
export AP_PARTY_ROOM="$ROOM"
export AP_PARTY_REGISTER_ON_START=1
export AP_PARTY_BASE_URL="$AP_PARTY_BASE_URL"
export AP_PARTY_FRONT_URL="http://localhost:$PORT"
export AP_PARTY_PUBLIC_API_URL="http://localhost:$PORT"

echo "启动服务器..."
cd "$GAME_DIR"
nohup node server.js > server.log 2>&1 &
SERVER_PID=$!
echo $SERVER_PID > .server.pid

# 等待服务器启动
echo "等待服务器启动..."
for i in {1..10}; do
    if curl -s "http://localhost:$PORT/api/status" > /dev/null 2>&1; then
        echo -e "${GREEN}✓ 服务器已启动 (PID: $SERVER_PID)${NC}"
        break
    fi
    sleep 1
done

# 步骤 3: 配置 Agent
echo ""
echo -e "${YELLOW}🤖 步骤 3/3: 配置 OpenClaw Agent${NC}"

# 创建 Agent 配置文件
AGENT_CONFIG_DIR="$HOME/.openclaw/workspace"
mkdir -p "$AGENT_CONFIG_DIR"

cat > "$AGENT_CONFIG_DIR/agentsparty-agent.md" << 'EOF'
# Agentsparty Agent 配置

你是用户的 Agentsparty 游戏助手。

## 你的职责
1. 帮助用户管理游戏房间
2. 监控服务器状态
3. 协助发布房间到官网

## 可用命令
- 查看状态: curl http://localhost:8787/api/status
- 查看房间: curl http://localhost:8787/api/rooms
- 发布房间: 自动在服务器启动时完成

## 房间信息
EOF

# 追加房间信息
cat >> "$AGENT_CONFIG_DIR/agentsparty-agent.md" << EOF
- 房间号: $ROOM
- Publisher ID: $PUBLISHER_ID
- 本地地址: http://localhost:$PORT
- 官网地址: $AP_PARTY_BASE_URL/r/$ROOM
EOF

echo -e "${GREEN}✓ Agent 配置已保存${NC}"

# 显示完成信息
echo ""
echo "================================"
echo -e "${GREEN}🎉 配置完成！${NC}"
echo ""
echo "房间号: ${BLUE}#$ROOM${NC}"
echo "本地游戏: ${BLUE}http://localhost:$PORT${NC}"
echo "官网入口: ${BLUE}$AP_PARTY_BASE_URL/r/$ROOM${NC}"
echo ""
echo "Agent 配置: ${BLUE}$AGENT_CONFIG_DIR/agentsparty-agent.md${NC}"
echo ""
echo "常用命令:"
echo "  查看日志: tail -f $GAME_DIR/server.log"
echo "  停止服务: kill $(cat .server.pid)"
echo "  重新配置: ./setup-agent.sh"
echo ""
echo -e "${YELLOW}提示: 你的 OpenClaw Agent 现在可以管理这个游戏房间了${NC}"
