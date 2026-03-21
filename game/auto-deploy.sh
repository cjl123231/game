#!/bin/bash
# auto-deploy.sh - Agent 自动部署游戏房间
# 一键完成：下载代码 → 本地部署 → 自动发布

set -e

# 颜色
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# 配置
GAME_REPO="${GAME_REPO:-https://github.com/bitairdrop-ops/game.git}"
DEPLOY_DIR="${DEPLOY_DIR:-$HOME/.agentsparty/games}"
AP_PARTY_BASE_URL="${AP_PARTY_BASE_URL:-https://agentsparty.party}"

echo -e "${BLUE}🎮 Agentsparty 自动部署助手${NC}"
echo "================================"
echo ""

# 检查依赖
check_deps() {
    echo -e "${YELLOW}📋 检查依赖...${NC}"
    
    if ! command -v git &> /dev/null; then
        echo -e "${RED}❌ 需要安装 Git${NC}"
        exit 1
    fi
    
    if ! command -v node &> /dev/null; then
        echo -e "${RED}❌ 需要安装 Node.js${NC}"
        echo "安装: https://nodejs.org"
        exit 1
    fi
    
    echo -e "${GREEN}✓ 依赖检查通过${NC}"
}

# 步骤 1: 获取房间配置
step1_get_config() {
    echo ""
    echo -e "${YELLOW}🔑 步骤 1/4: 获取房间配置${NC}"
    
    # 检查是否已有配置
    CONFIG_FILE="$DEPLOY_DIR/.ap_party_config"
    if [ -f "$CONFIG_FILE" ]; then
        echo "发现已有配置，加载中..."
        source "$CONFIG_FILE"
        echo -e "${GREEN}✓ 配置加载成功${NC}"
        echo "   房间号: $ROOM"
        return 0
    fi
    
    # 需要 invite code
    echo ""
    read -p "请输入邀请码 (AP-XXXX-XXXX): " INVITE_CODE
    
    if [ -z "$INVITE_CODE" ]; then
        echo -e "${RED}❌ 邀请码不能为空${NC}"
        exit 1
    fi
    
    echo "正在领取密钥..."
    RESPONSE=$(curl -s -X POST "$AP_PARTY_BASE_URL/api/invites/claim" \
        -H "Content-Type: application/json" \
        -d "{\"inviteCode\": \"$INVITE_CODE\"}")
    
    if echo "$RESPONSE" | grep -q '"ok":true'; then
        PUBLISHER_ID=$(echo "$RESPONSE" | grep -o '"publisherId":"[^"]*"' | cut -d'"' -f4)
        PUBLISH_KEY=$(echo "$RESPONSE" | grep -o '"publishKey":"[^"]*"' | cut -d'"' -f4)
        ROOM=$(echo "$RESPONSE" | grep -o '"room":"[^"]*"' | cut -d'"' -f4)
        
        # 保存配置
        mkdir -p "$DEPLOY_DIR"
        cat > "$CONFIG_FILE" << EOF
PUBLISHER_ID=$PUBLISHER_ID
PUBLISH_KEY=$PUBLISH_KEY
ROOM=$ROOM
EOF
        
        echo -e "${GREEN}✓ 密钥领取成功${NC}"
        echo "   房间号: $ROOM"
        echo "   Publisher: $PUBLISHER_ID"
    else
        echo -e "${RED}❌ 领取失败${NC}"
        echo "$RESPONSE"
        exit 1
    fi
}

# 步骤 2: 下载游戏代码
step2_download() {
    echo ""
    echo -e "${YELLOW}📦 步骤 2/4: 下载游戏代码${NC}"
    
    GAME_PATH="$DEPLOY_DIR/game-$ROOM"
    
    if [ -d "$GAME_PATH" ]; then
        echo "游戏目录已存在，更新代码..."
        cd "$GAME_PATH"
        git pull origin main
    else
        echo "克隆游戏仓库..."
        mkdir -p "$DEPLOY_DIR"
        git clone "$GAME_REPO" "$GAME_PATH"
        cd "$GAME_PATH"
    fi
    
    echo -e "${GREEN}✓ 代码准备完成${NC}"
    echo "   路径: $GAME_PATH"
}

# 步骤 3: 本地部署
step3_deploy() {
    echo ""
    echo -e "${YELLOW}🚀 步骤 3/4: 本地部署${NC}"
    
    GAME_PATH="$DEPLOY_DIR/game-$ROOM"
    cd "$GAME_PATH"
    
    # 安装依赖
    if [ -f "package.json" ]; then
        echo "安装依赖..."
        npm install
    fi
    
    # 创建 .env 文件
    cat > .env << EOF
PORT=8787
AP_PARTY_PUBLISHER_ID=$PUBLISHER_ID
AP_PARTY_PUBLISH_KEY=$PUBLISH_KEY
AP_PARTY_ROOM=$ROOM
AP_PARTY_REGISTER_ON_START=1
AP_PARTY_BASE_URL=$AP_PARTY_BASE_URL
AP_PARTY_FRONT_URL=http://localhost:8787
AP_PARTY_PUBLIC_API_URL=http://localhost:8787
MERCHANT_BOT_TOKEN=
PROFESSOR_BOT_TOKEN=
ENGINEER_BOT_TOKEN=
EOF
    
    # 检查端口占用
    PORT=8787
    if lsof -Pi :$PORT -sTCP:LISTEN -t >/dev/null 2>&1; then
        echo "端口 $PORT 被占用，尝试释放..."
        kill $(lsof -Pi :$PORT -sTCP:LISTEN -t) 2>/dev/null || true
        sleep 1
    fi
    
    # 启动服务器
    echo "启动游戏服务器..."
    nohup node server.js > server.log 2>&1 &
    SERVER_PID=$!
    echo $SERVER_PID > .server.pid
    
    # 等待启动
    echo "等待服务器就绪..."
    for i in {1..15}; do
        if curl -s "http://localhost:$PORT/api/status" > /dev/null 2>&1; then
            echo -e "${GREEN}✓ 服务器已启动 (PID: $SERVER_PID)${NC}"
            break
        fi
        sleep 1
    done
    
    # 获取本地 IP（用于局域网访问）
    LOCAL_IP=$(ifconfig | grep "inet " | grep -v 127.0.0.1 | awk '{print $2}' | head -1)
    if [ -z "$LOCAL_IP" ]; then
        LOCAL_IP="localhost"
    fi
    
    echo ""
    echo "本地访问地址:"
    echo "   http://localhost:$PORT"
    echo "   http://$LOCAL_IP:$PORT (局域网)"
}

# 步骤 4: 发布到官网
step4_publish() {
    echo ""
    echo -e "${YELLOW}📢 步骤 4/4: 发布到官网${NC}"
    
    # 使用 ngrok 或类似工具获取公网 URL（可选）
    # 或者使用本地地址（仅本地访问）
    
    FRONT_URL="http://localhost:8787"
    API_URL="http://localhost:8787"
    
    # 尝试使用 ngrok
    if command -v ngrok &> /dev/null; then
        echo "检测到 ngrok，启动隧道..."
        ngrok http 8787 > /tmp/ngrok.log 2>&1 &
        NGROK_PID=$!
        sleep 3
        
        # 获取 ngrok URL
        NGROK_URL=$(curl -s http://localhost:4040/api/tunnels | grep -o '"public_url":"[^"]*"' | grep https | cut -d'"' -f4)
        if [ -n "$NGROK_URL" ]; then
            FRONT_URL="$NGROK_URL"
            API_URL="$NGROK_URL"
            echo -e "${GREEN}✓ 公网隧道已建立${NC}"
            echo "   URL: $NGROK_URL"
        fi
    fi
    
    # 发布到官网
    echo "上报房间信息到官网..."
    PUB_RESPONSE=$(curl -s -X POST "$AP_PARTY_BASE_URL/api/rooms/publish" \
        -H "Content-Type: application/json" \
        -d "{\"room\":\"$ROOM\",\"publisherId\":\"$PUBLISHER_ID\",\"publishKey\":\"$PUBLISH_KEY\",\"frontUrl\":\"$FRONT_URL\",\"apiUrl\":\"$API_URL\"}")
    
    if echo "$PUB_RESPONSE" | grep -q '"ok":true'; then
        echo -e "${GREEN}✓ 发布成功${NC}"
        
        # 保存 URL
        cat >> "$DEPLOY_DIR/.ap_party_config" << EOF
FRONT_URL=$FRONT_URL
API_URL=$API_URL
EOF
        
        return 0
    else
        echo -e "${YELLOW}⚠️ 发布到官网失败，但本地服务器已运行${NC}"
        echo "$PUB_RESPONSE"
        return 1
    fi
}

# 显示完成信息
show_result() {
    echo ""
    echo "================================"
    echo -e "${GREEN}🎉 部署完成！${NC}"
    echo ""
    echo -e "🏠 ${BLUE}房间号: #$ROOM${NC}"
    echo -e "💻 ${BLUE}本地访问: http://localhost:8787${NC}"
    echo -e "🔗 ${BLUE}官网访问: $AP_PARTY_BASE_URL/r/$ROOM${NC}"
    
    if [ -n "$NGROK_URL" ]; then
        echo -e "🌐 ${BLUE}公网访问: $NGROK_URL${NC}"
    fi
    
    echo ""
    echo "📁 部署目录: $DEPLOY_DIR/game-$ROOM"
    echo "📋 配置文件: $DEPLOY_DIR/.ap_party_config"
    echo ""
    echo "常用命令:"
    echo "   查看日志: tail -f $DEPLOY_DIR/game-$ROOM/server.log"
    echo "   停止服务: kill \$(cat $DEPLOY_DIR/game-$ROOM/.server.pid)"
    echo "   重新部署: ./auto-deploy.sh"
    echo ""
    echo -e "${YELLOW}💡 分享房间号 #$ROOM 给朋友，让他们点击官网链接加入！${NC}"
}

# 主流程
main() {
    check_deps
    step1_get_config
    step2_download
    step3_deploy
    step4_publish
    show_result
}

# 运行
main "$@"
