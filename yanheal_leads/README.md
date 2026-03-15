# Yanheal Leads Automation

自动化流程：分析产品文档 → 生成搜索词 → 搜索潜在客户 → 提取联系方式 → 评分去重 → 生成日报 → 每天 20:00 发到 `158342790@qq.com`。

## 当前交付内容

- `config.example.json`：配置模板
- `run.py`：主入口脚本
- `templates/email_template.txt`：邮件正文模板
- `requirements.txt`：Python 依赖
- `cron.example.txt`：定时任务示例
- `output/`：输出目录

## 运行方式

```bash
cd /Users/vic/.openclaw/workspace/yanheal_leads
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp config.example.json config.json
python run.py --dry-run
```

## 真正发邮件前还需要

你需要在 `config.json` 里填：

- 搜索 API key（Brave）
- SMTP 参数（建议 QQ 邮箱授权码 / Gmail SMTP）
- 产品资料路径

## 当前默认行为

- `--dry-run`：只生成 leads 表格和邮件预览，不发邮件
- 不带 `--dry-run`：会实际发邮件

## 流程说明

1. 读取产品资料（当前先用配置里的产品画像）
2. 生成关键词组合
3. 用 Brave Search 搜索公司
4. 抓取官网与联系方式
5. 去重并评分
6. 输出 CSV 和邮件摘要
7. 按配置发到目标邮箱

## 备注

当前版本是“可运行骨架”，重点是先把链路打通。后续可继续增强：

- PDF/图片 OCR
- LinkedIn 更深抓取
- 多产品并行
- Google Sheets 同步
- 数据库存储
- n8n 接入
