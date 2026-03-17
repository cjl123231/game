#!/usr/bin/env python3
import json
import os
import re
import smtplib
import ssl
import subprocess
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path

ROOT = Path('/Users/vic/.openclaw/workspace/yanheal_leads')
OUTPUT = ROOT / 'output'
STATE_FILE = ROOT / 'data' / 'sent_contacts.json'
PENDING_FILE = ROOT / 'data' / 'pending_contacts.json'
NODE_BIN = '/Users/vic/.nvm/versions/node/v20.20.1/bin/node'
ENV_FILE = Path('/Users/vic/.yanheal_leads.env')
EMAIL_RE = re.compile(r'^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$', re.I)
MIN_CONTACTS_TO_SEND = 3


def is_valid_email(value: str) -> bool:
    email = (value or '').strip()
    if not email or '[email' in email.lower() or 'protected]' in email.lower():
        return False
    return bool(EMAIL_RE.match(email))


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


def load_pending() -> list[dict]:
    if not PENDING_FILE.exists():
        return []
    try:
        data = json.loads(PENDING_FILE.read_text(encoding='utf-8'))
        return data.get('pending', [])
    except Exception:
        return []


def save_pending(items: list[dict]) -> None:
    PENDING_FILE.parent.mkdir(parents=True, exist_ok=True)
    PENDING_FILE.write_text(json.dumps({'pending': items}, ensure_ascii=False, indent=2), encoding='utf-8')


def load_env_file():
    if not ENV_FILE.exists():
        return
    for line in ENV_FILE.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key.strip(), value)


def main():
    load_env_file()
    subprocess.run([NODE_BIN, 'chrome_lead_finder.js', 'chrome_config.json'], cwd=ROOT, check=True)
    now = datetime.now()
    stamp = now.strftime('%Y-%m-%d %H:%M')
    today = now.strftime('%Y-%m-%d')
    lead_file = OUTPUT / f'chrome_leads_{today}.json'
    leads = json.loads(lead_file.read_text(encoding='utf-8')) if lead_file.exists() else []
    leads = [x for x in leads if is_valid_email(x.get('email', ''))]

    sent_keys = load_state()
    pending = load_pending()
    pending_keys = {contact_key(x) for x in pending}
    fresh = []
    for item in sorted(leads, key=lambda x: x.get('score', 0), reverse=True):
        key = contact_key(item)
        if key and key not in sent_keys and key not in pending_keys:
            fresh.append(item)
            pending.append(item)
            pending_keys.add(key)

    if len(pending) >= MIN_CONTACTS_TO_SEND:
        selected = pending[:10]
        pending = pending[len(selected):]
        intro = f"这是累计满 3 个后发送的联系人批次（产量优先）。\n\n本次发送联系人：{len(selected)}\n本轮新增入池：{len(fresh)}"
        subject = f"[Yanheal Leads Hourly Batch] {stamp}"
        for item in selected:
            sent_keys.add(contact_key(item))
        save_state(sent_keys)
        save_pending(pending)
    else:
        save_pending(pending)
        selected = []

    if len(selected) < MIN_CONTACTS_TO_SEND:
        print(f"skip send: pending valid contacts {len(pending)} after enqueue, fresh added {len(fresh)}, need at least {MIN_CONTACTS_TO_SEND}")
        return

    countries = ', '.join(sorted({x.get('country') for x in selected if x.get('country')})[:5]) or 'N/A'
    industries = ', '.join(sorted({x.get('industry') for x in selected if x.get('industry') and x.get('industry') != 'unknown'})[:5]) or 'N/A'
    lines = '\n'.join(
        f"{i+1}. [{x.get('contact_type','general')}] {x.get('company_name','N/A')} - {x.get('title') or 'no title'} - {x.get('email')} - {x.get('score',0)}"
        for i, x in enumerate(selected)
    )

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

    print(f"sent email with {len(selected)} valid contacts")


if __name__ == '__main__':
    main()
