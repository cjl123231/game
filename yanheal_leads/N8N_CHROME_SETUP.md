# Yanheal Leads - Chrome 版 n8n 工作流

## 新流程
每天 20:00：
1. n8n 触发
2. 调用本地 `chrome_lead_finder.js`
3. 脚本用 Chrome 搜索 Google 和公司官网
4. 输出 `output/chrome_leads_YYYY-MM-DD.json`
5. n8n 读 JSON
6. 去重 + 过滤 >= 60 分
7. 转 XLSX
8. 用 Gmail 发到 `158342790@qq.com`

## 需要的本地依赖
在 `/Users/vic/.openclaw/workspace/yanheal_leads` 下执行：

```bash
npm install
npx playwright install chrome
cp chrome_config.example.json chrome_config.json
```

## Chrome 脚本说明
- 文件：`chrome_lead_finder.js`
- 默认使用 `channel: chrome`
- 默认 `headless: true`
- 如需调试可改 `chrome_config.json` 里的 `headless` 为 `false`

## n8n 工作流文件
- `n8n_workflow_chrome.json`

## 注意
- Google 搜索页可能出现验证码或地区差异；真实上线后建议降低 query 数量。
- 先手动执行一次再启用定时。
- 当前 Gmail SMTP 凭证已经内置为 `Gmail SMTP - bitwineairdrop`。
