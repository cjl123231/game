#!/usr/bin/env python3
import json
import os
import smtplib
import ssl
import subprocess
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path

ROOT = Path('/Users/vic/.openclaw/workspace/yanheal_leads')
OUTPUT = ROOT / 'output'


def main():
    subprocess.run(['node', 'chrome_lead_finder.js', 'chrome_config.json'], cwd=ROOT, check=True)
    today = datetime.now().strftime('%Y-%m-%d')
    lead_file = OUTPUT / f'chrome_leads_{today}.json'
    leads = json.loads(lead_file.read_text(encoding='utf-8')) if lead_file.exists() else []
    top = sorted(leads, key=lambda x: x.get('score', 0), reverse=True)[:8]
    countries = ', '.join(sorted({x.get('country') for x in leads if x.get('country')})[:5]) or 'N/A'
    industries = ', '.join(sorted({x.get('industry') for x in leads if x.get('industry') and x.get('industry') != 'unknown'})[:5]) or 'N/A'
    lines = '\n'.join(
        f"{i+1}. [{x.get('contact_type','general')}] {x.get('company_name','N/A')} - {x.get('title') or 'no title'} - {x.get('email') or x.get('website') or 'no contact'} - {x.get('score',0)}"
        for i, x in enumerate(top)
    ) or '今天没有筛出合格联系人。'

    body = f'''Hi,\n\n这是今天自动整理的 Yanheal 采购/技术联系人日报。\n\n日期：{today}\n产品：Silicate Microspheres\n新增联系人：{len(leads)}\n重点国家：{countries}\n重点行业：{industries}\n\nTop Contacts:\n{lines}\n\nRegards,\nAuto Lead Finder'''

    msg = EmailMessage()
    msg['Subject'] = f'[Yanheal Leads Report] {today}'
    msg['From'] = os.environ['YANHEAL_GMAIL_USER']
    msg['To'] = os.environ.get('YANHEAL_REPORT_TO', '158342790@qq.com')
    msg.set_content(body)

    context = ssl.create_default_context()
    with smtplib.SMTP_SSL('smtp.gmail.com', 465, context=context) as server:
        server.login(os.environ['YANHEAL_GMAIL_USER'], os.environ['YANHEAL_GMAIL_APP_PASSWORD'])
        server.send_message(msg)


if __name__ == '__main__':
    main()
