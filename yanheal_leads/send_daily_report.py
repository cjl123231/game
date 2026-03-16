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
STATE_FILE = ROOT / 'data' / 'sent_contacts.json'


def contact_key(item: dict) -> str:
    return '|'.join([
        item.get('company_name', '').strip().lower(),
        item.get('contact_type', '').strip().lower(),
        item.get('email', '').strip().lower(),
        item.get('phone', '').strip().lower(),
        item.get('title', '').strip().lower(),
    ])


def load_state() -> set[str]:
    if not STATE_FILE.exists():
        return set()
    try:
        data = json.loads(STATE_FILE.read_text(encoding='utf-8'))
        return set(data.get('sent_keys', []))
    except Exception:
        return set()


def save_state(sent_keys: set[str]) -> None:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps({'sent_keys': sorted(sent_keys)}, ensure_ascii=False, indent=2), encoding='utf-8')


def main():
    subprocess.run(['node', 'chrome_lead_finder.js', 'chrome_config.json'], cwd=ROOT, check=True)
    now = datetime.now()
    stamp = now.strftime('%Y-%m-%d %H:%M')
    today = now.strftime('%Y-%m-%d')
    lead_file = OUTPUT / f'chrome_leads_{today}.json'
    leads = json.loads(lead_file.read_text(encoding='utf-8')) if lead_file.exists() else []

    sent_keys = load_state()
    fresh = []
    for item in sorted(leads, key=lambda x: x.get('score', 0), reverse=True):
        key = contact_key(item)
        if key and key not in sent_keys:
            fresh.append(item)

    selected = fresh[:10] if fresh else sorted(leads, key=lambda x: x.get('score', 0), reverse=True)[:5]
    for item in fresh[:10]:
        sent_keys.add(contact_key(item))
    save_state(sent_keys)

    countries = ', '.join(sorted({x.get('country') for x in selected if x.get('country')})[:5]) or 'N/A'
    industries = ', '.join(sorted({x.get('industry') for x in selected if x.get('industry') and x.get('industry') != 'unknown'})[:5]) or 'N/A'
    lines = '\n'.join(
        f"{i+1}. [{x.get('contact_type','general')}] {x.get('company_name','N/A')} - {x.get('title') or 'no title'} - {x.get('email') or x.get('website') or 'no contact'} - {x.get('score',0)}"
        for i, x in enumerate(selected)
    ) or '这轮没有新的合格联系人。'

    if fresh:
        intro = f"这是过去 3 小时新增并提纯过的采购/技术联系人。\n\n新增联系人：{len(fresh[:10])}"
        subject = f"[Yanheal Leads 3h Update] {stamp}"
    else:
        intro = '这轮没有发现新的合格联系人，以下为当前最高优先级联系人快照。'
        subject = f"[Yanheal Leads 3h Snapshot] {stamp}"

    body = f'''Hi,\n\n{intro}\n\n时间：{stamp}\n产品：Silicate Microspheres\n重点国家：{countries}\n重点行业：{industries}\n\nContacts:\n{lines}\n\nRegards,\nAuto Lead Finder'''

    msg = EmailMessage()
    msg['Subject'] = subject
    msg['From'] = os.environ['YANHEAL_GMAIL_USER']
    msg['To'] = os.environ.get('YANHEAL_REPORT_TO', '158342790@qq.com')
    msg.set_content(body)

    context = ssl.create_default_context()
    with smtplib.SMTP_SSL('smtp.gmail.com', 465, context=context) as server:
        server.login(os.environ['YANHEAL_GMAIL_USER'], os.environ['YANHEAL_GMAIL_APP_PASSWORD'])
        server.send_message(msg)


if __name__ == '__main__':
    main()
