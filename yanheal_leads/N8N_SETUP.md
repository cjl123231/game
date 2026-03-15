# Yanheal Leads - n8n 部署说明

## 目标
每天晚上 20:00 自动执行：
- 生成搜索词
- Brave Search 搜索潜在客户
- 抓官网内容
- 抽取邮箱/电话/LinkedIn
- 评分过滤
- 生成 Excel
- 发到 `158342790@qq.com`

## 文件
- `n8n_workflow.json`：可导入 n8n 的工作流模板

## 导入步骤
1. 打开 n8n
2. Workflows → Import from File
3. 选择 `yanheal_leads/n8n_workflow.json`
4. 导入后先不要立刻激活，先补凭证

## 需要配置的 2 个关键凭证

### 1. Brave API Key
工作流里用了环境变量：
- `BRAVE_API_KEY`

你可以：
- 在 n8n 环境变量里设置
- 或直接把 `Brave Search` 节点里的 `X-Subscription-Token` 改成固定值

### 2. SMTP 凭证
`Send Email` 节点要绑定 SMTP 凭证。
建议：
- 发件邮箱用你自己的企业邮箱 / Gmail / QQ 邮箱
- 收件邮箱固定为：`158342790@qq.com`

如果用 QQ 邮箱：
- SMTP Host: `smtp.qq.com`
- Port: `465`
- SSL: 开
- 用户名: 你的 QQ 邮箱地址
- 密码: SMTP 授权码（不是登录密码）

## 工作流节点说明
1. `Every Day 20:00`
   - 每天 20:00 触发
2. `Set Product Profile`
   - 产品画像、目标国家、客户类型、收件邮箱
3. `Build Queries`
   - 自动组合搜索词
4. `Brave Search`
   - 搜索公司网页
5. `Fetch Website`
   - 抓取网页 HTML
6. `Extract Lead`
   - 提取邮箱/电话/LinkedIn/客户类型/评分
7. `Score >= 60`
   - 只保留有价值的 leads
8. `Deduplicate by Website`
   - 去重
9. `Convert to XLSX`
   - 导出 Excel
10. `Build Email Body`
   - 生成日报正文
11. `Send Email`
   - 发到 `158342790@qq.com`

## 建议你上线前先改的地方

### 搜索数量
当前每个 query 默认取 5 条结果，总 query 最多 40 条。
想保守一点：
- 改成 20 条 query
- 或者每次每个 query 只取 3 条结果

### 评分阈值
当前：
- `score >= 60`

如果结果太杂，可以改成：
- `score >= 70`

### 国家优先级
在 `Set Product Profile` 节点里调整。

## 风险提醒
- LinkedIn 公开页抓取稳定性一般，别太依赖它。
- 有些官网会拦截频繁抓取，必要时加 Wait 节点。
- Brave Search 是检索入口，不是企业数据库，质量需要跑几天再调词。

## 最务实的上线方式
1. 先手动执行一次
2. 看邮件结果质量
3. 调搜索词和评分
4. 再激活定时

## 如果你后面想继续增强
下一步可以加：
- OpenAI/Claude 节点做网页语义评分
- Google Sheets 节点同步 lead 库
- 去重时按 company_name + domain 双重校验
- 自动区分 distributor / manufacturer / importer
- PDF OCR 分析产品手册后自动更新搜索词
