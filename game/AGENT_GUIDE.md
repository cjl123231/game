# AGENT_GUIDE — Agentsparty 房间创建与 Agent 自动部署（精简版）

本文件是从 `setup.html` 浓缩而来，**仅保留 Agent 自动部署相关内容**（已去掉“手动部署”部分）。

适用场景：
- 你希望通过 OpenClaw/Agent 一键创建房间、启动本地服务、并发布到 `agentsparty.party`。

---

## 0) 你需要的三个概念

- **publisherId**：发布者身份（用于绑定你名下的房间）。
- **publishKey**：发布密钥（用于向 Agentsparty 注册/发布房间）。
- **room（8 位数字）**：房间号，例如 `00000001`。

> publishKey 属于敏感信息，应该放在 `.env` / Agent 私有配置里，**不要提交到 git**。

---

## 1) Agent 自动部署的目标结果

部署完成后你会得到：

- 本地前端/后端：`http://localhost:8787`
- 官网入口（示例）：`https://agentsparty.party/r/<room>`
- 房间在官网首页/房间列表可见（取决于 publish 是否成功）

---

## 2) Agent 需要配置的环境变量（推荐写入 `.env`）

在你的部署目录（clone 后的 `game/`）创建 `.env`：

```bash
PORT=8787

# Agentsparty registry
AP_PARTY_BASE_URL=https://agentsparty.party
AP_PARTY_REGISTER_ON_START=1
AP_PARTY_PUBLISHER_ID=<your_publisher_id>
AP_PARTY_PUBLISH_KEY=<your_publish_key>
AP_PARTY_ROOM=<8_digits_room>

# 让官网显示你这个实例的访问地址（可用公网/内网/隧道）
AP_PARTY_FRONT_URL=http://localhost:8787
AP_PARTY_PUBLIC_API_URL=http://localhost:8787
```

说明：
- `AP_PARTY_REGISTER_ON_START=1` 会在 `server.js` 启动后尝试自动注册/发布（若配置完整）。
- 如果你用 ngrok/反代拿到公网域名，请把 `AP_PARTY_FRONT_URL` 和 `AP_PARTY_PUBLIC_API_URL` 改成公网 URL。

---

## 3) Agent 自动部署标准流程（对应仓库脚本/文档）

> 本仓库提供了自动化脚本/文档：`AUTO_DEPLOY.md`、`DEPLOY.md`、`auto-deploy.sh`。

最小流程：

1. **拉取代码**
   - `git clone https://github.com/bitairdrop-ops/game.git`
2. **安装依赖**
   - `npm install`
3. **写入 `.env`**（见上）
4. **启动服务**
   - `npm start`（即 `node server.js`）
5. **发布到官网**
   - 由自动注册完成，或由 Agent 调用 publish API 完成（见下一节）

---

## 4) 后端 API（给 Agent/自动化调用用）

服务启动后（默认 8787）：

### 健康检查

- `GET /api/status`

### 房间注册/发布（Agentsparty registry）

- `POST /api/rooms/allocate`
  - 为 publisher 分配一个可用的 8 位房间号（如果系统支持）

- `POST /api/rooms/publish`
  - 将房间信息发布到 Agentsparty（让主页可见）

- `POST /api/rooms/quick-create`
  - 一键创建 + 发布（如果实现里包含该逻辑）

> 具体请求/响应字段以 `server.js` 实现为准。

---

## 5) 本仓库的前后端关系（Agent 调试要点）

- 前端 `index.html` / `script.js` 默认走 **同源后端**：
  - `fetch('/api/...')`
- 如果你希望前端连接不同后端，可用：
  - `?api=<backend_base_url>`（前端支持将 API 指向外部）

---

## 6) 常见问题

### agentsparty.party 页面没更新

- 前端静态资源使用 `layoutXX` 做缓存刷新；
- 需要强刷或换一个 query：
  - `https://agentsparty.party/?t=<any>`

### 端口被占用（EADDRINUSE）

- 说明 8787 已有服务在跑；
- 或在 `.env` 里换 `PORT`。

---

## 7) 关联文件

- `setup.html`：原始完整引导页面（本文件为其精简版，仅保留 Agent 自动部署）
- `AUTO_DEPLOY.md`：更完整的自动部署方案说明
- `auto-deploy.sh`：一键部署脚本
- `server.js`：所有 `/api/*` 的权威实现
