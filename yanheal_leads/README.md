# Yanheal Leads Automation

当前主方案已改为：

**n8n → 本地 Chrome 自动化脚本 → leads JSON → Excel → Gmail**

## 核心文件
- `chrome_lead_finder.js`：本地 Chrome/Playwright 搜索脚本
- `chrome_config.example.json`：Chrome 版配置模板
- `n8n_workflow_chrome.json`：Chrome 版 n8n 工作流
- `N8N_CHROME_SETUP.md`：Chrome 版部署说明
- `run.py`：旧版 Brave API 脚本（保留）

## 推荐使用
优先使用 Chrome 版，不再依赖 Brave API。

## 初始化
```bash
cd /Users/vic/.openclaw/workspace/yanheal_leads
cp chrome_config.example.json chrome_config.json
npm install
npx playwright install chrome
node chrome_lead_finder.js chrome_config.json
```

## 输出
- `output/chrome_leads_YYYY-MM-DD.json`
- n8n 后续转成 XLSX 并邮件发送
