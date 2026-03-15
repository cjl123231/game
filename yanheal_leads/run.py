#!/usr/bin/env python3
import argparse
import csv
import json
import re
import smtplib
import ssl
from collections import Counter
from dataclasses import dataclass, asdict
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path
from typing import List

import pandas as pd
import requests
from bs4 import BeautifulSoup


@dataclass
class Lead:
    date: str
    product: str
    keyword: str
    company_name: str
    website: str
    country: str
    city: str
    customer_type: str
    industry: str
    email: str
    phone: str
    whatsapp: str
    linkedin: str
    contact_page: str
    source_url: str
    score: int
    reason: str
    status: str = "new"


EMAIL_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I)
PHONE_RE = re.compile(r"\+?\d[\d\s()\-]{7,}\d")


def load_config(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def build_queries(cfg: dict) -> List[str]:
    product = cfg["product"]
    aliases = [product["name"].lower(), *[a.lower() for a in product.get("aliases", [])]]
    customer_types = product.get("customer_types", [])
    countries = product.get("priority_countries", [])
    industries = product.get("industries", [])

    queries = []
    for alias in aliases[:4]:
        for ctype in customer_types[:4]:
            queries.append(f'{alias} {ctype}')
        for industry in industries[:4]:
            queries.append(f'{alias} {industry}')
        for country in countries[:10]:
            queries.append(f'{alias} distributor {country}')
            queries.append(f'{alias} importer {country}')
    seen = []
    dedup = set()
    for q in queries:
        if q not in dedup:
            dedup.add(q)
            seen.append(q)
    return seen[: cfg["search"].get("max_queries", 40)]


def brave_search(api_key: str, query: str, count: int = 5, timeout: int = 20) -> list:
    url = "https://api.search.brave.com/res/v1/web/search"
    headers = {
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
        "X-Subscription-Token": api_key,
    }
    params = {"q": query, "count": count}
    r = requests.get(url, headers=headers, params=params, timeout=timeout)
    r.raise_for_status()
    data = r.json()
    return data.get("web", {}).get("results", [])


def fetch_page(url: str, timeout: int = 20) -> str:
    headers = {"User-Agent": "Mozilla/5.0 YanhealLeadBot/1.0"}
    try:
        r = requests.get(url, headers=headers, timeout=timeout)
        if "text/html" not in r.headers.get("content-type", ""):
            return ""
        return r.text[:300000]
    except Exception:
        return ""


def find_contact_page(base_url: str, html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for a in soup.find_all("a", href=True):
        text = (a.get_text(" ", strip=True) or "").lower()
        href = a["href"]
        if any(k in text for k in ["contact", "sales", "about"]):
            if href.startswith("http"):
                return href
            if href.startswith("/"):
                return base_url.rstrip("/") + href
    return ""


def extract_contacts(url: str, html: str) -> dict:
    text = BeautifulSoup(html, "html.parser").get_text(" ", strip=True)
    emails = EMAIL_RE.findall(text)
    phones = PHONE_RE.findall(text)
    linkedin = ""
    whatsapp = ""
    soup = BeautifulSoup(html, "html.parser")
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if "linkedin.com" in href and not linkedin:
            linkedin = href
        if "wa.me" in href or "whatsapp" in href.lower():
            whatsapp = href
    return {
        "email": emails[0] if emails else "",
        "phone": phones[0] if phones else "",
        "linkedin": linkedin,
        "whatsapp": whatsapp,
    }


def detect_customer_type(text: str, defaults: list) -> str:
    text = text.lower()
    for item in defaults:
        if item.lower() in text:
            return item
    mapping = ["distributor", "importer", "wholesaler", "manufacturer", "supplier"]
    for m in mapping:
        if m in text:
            return m
    return "unknown"


def detect_industry(text: str, industries: list) -> str:
    text = text.lower()
    for item in industries:
        if item.lower() in text:
            return item
    return "unknown"


def score_lead(text: str, country: str, cfg: dict, contact: dict) -> tuple[int, str]:
    score = 0
    reasons = []
    t = text.lower()
    industry_terms = ["coating", "construction", "refractory", "composite", "insulation", "building material", "adhesive", "mortar"]
    if any(term in t for term in industry_terms):
        score += 30
        reasons.append("行业相关")
    elif any(term in t for term in ["chemical", "raw material", "mineral"]):
        score += 20
        reasons.append("泛化工原料相关")

    type_terms = ["distributor", "importer", "wholesaler", "manufacturer", "supplier"]
    if any(term in t for term in type_terms):
        score += 20
        reasons.append("客户类型明确")

    completeness = sum(1 for key in ["email", "phone", "linkedin"] if contact.get(key))
    if contact.get("email") and contact.get("phone"):
        score += 20
        reasons.append("联系方式较完整")
    elif completeness >= 1:
        score += 10
        reasons.append("有可用联系方式")

    if country and country in cfg["product"].get("priority_countries", []):
        score += 15
        reasons.append("目标国家")

    if any(term in t for term in ["filler", "microsphere", "insulation", "refractory", "coating raw material"]):
        score += 10
        reasons.append("页面关键词匹配")

    return score, "；".join(reasons) if reasons else "基础匹配"


def normalize_company_name(title: str, url: str) -> str:
    if title:
        return re.sub(r"\s*[\-|–|·].*$", "", title).strip()
    return re.sub(r"https?://", "", url).split("/")[0]


def country_from_query(query: str, countries: list) -> str:
    for country in countries:
        if country.lower() in query.lower():
            return country
    return ""


def gather_leads(cfg: dict) -> List[Lead]:
    leads = []
    api_key = cfg["search"].get("brave_api_key", "")
    if not api_key or api_key == "REPLACE_ME":
        raise RuntimeError("请先在 config.json 中填写 Brave API key")

    today = datetime.now().strftime("%Y-%m-%d")
    queries = build_queries(cfg)
    for query in queries:
        results = brave_search(
            api_key,
            query,
            count=cfg["search"].get("results_per_query", 5),
            timeout=cfg["search"].get("timeout_seconds", 20),
        )
        for item in results:
            url = item.get("url", "")
            title = item.get("title", "")
            desc = item.get("description", "")
            if not url:
                continue
            html = fetch_page(url, cfg["search"].get("timeout_seconds", 20))
            if not html:
                continue
            contact = extract_contacts(url, html)
            page_text = (BeautifulSoup(html, "html.parser").get_text(" ", strip=True)[:4000] + " " + desc)
            country = country_from_query(query, cfg["product"].get("priority_countries", []))
            customer_type = detect_customer_type(page_text, cfg["product"].get("customer_types", []))
            industry = detect_industry(page_text, cfg["product"].get("industries", []))
            score, reason = score_lead(page_text, country, cfg, contact)
            lead = Lead(
                date=today,
                product=cfg["product"]["name"],
                keyword=query,
                company_name=normalize_company_name(title, url),
                website=url,
                country=country,
                city="",
                customer_type=customer_type,
                industry=industry,
                email=contact["email"],
                phone=contact["phone"],
                whatsapp=contact["whatsapp"],
                linkedin=contact["linkedin"],
                contact_page=find_contact_page(url, html),
                source_url=url,
                score=score,
                reason=reason,
            )
            leads.append(lead)
    return dedupe_leads(leads)


def dedupe_leads(leads: List[Lead]) -> List[Lead]:
    best = {}
    for lead in leads:
        key = lead.website or lead.company_name.lower()
        if key not in best or lead.score > best[key].score:
            best[key] = lead
    return list(best.values())


def write_reports(leads: List[Lead], cfg: dict, base_dir: Path) -> tuple[Path, Path, list]:
    min_score = cfg["report"].get("min_score", 60)
    filtered = sorted([l for l in leads if l.score >= min_score], key=lambda x: x.score, reverse=True)
    output_dir = base_dir / cfg["report"].get("output_dir", "output")
    output_dir.mkdir(parents=True, exist_ok=True)
    today = datetime.now().strftime("%Y-%m-%d")
    csv_path = output_dir / f"Yanheal_Leads_{today}.csv"
    xlsx_path = output_dir / f"Yanheal_Leads_{today}.xlsx"

    rows = [asdict(l) for l in filtered]
    with csv_path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=list(Lead.__annotations__.keys()))
        writer.writeheader()
        writer.writerows(rows)

    df = pd.DataFrame(rows)
    summary = pd.DataFrame([
        {"metric": "lead_count", "value": len(filtered)},
        {"metric": "top_count", "value": min(len(filtered), cfg["report"].get("top_n", 10))},
        {"metric": "countries", "value": ", ".join([c for c, _ in Counter([l.country for l in filtered if l.country]).most_common(5)])},
        {"metric": "industries", "value": ", ".join([i for i, _ in Counter([l.industry for l in filtered if l.industry and l.industry != 'unknown']).most_common(5)])},
    ])
    with pd.ExcelWriter(xlsx_path, engine="openpyxl") as writer:
        df.to_excel(writer, index=False, sheet_name="All Leads")
        df.head(cfg["report"].get("top_n", 10)).to_excel(writer, index=False, sheet_name="Top Leads")
        summary.to_excel(writer, index=False, sheet_name="Summary")

    return csv_path, xlsx_path, filtered


def render_email(leads: list, cfg: dict, csv_path: Path, base_dir: Path) -> str:
    template_path = base_dir / "templates" / "email_template.txt"
    template = template_path.read_text(encoding="utf-8")
    top_n = cfg["report"].get("top_n", 10)
    top = leads[:top_n]
    top_lines = []
    for i, lead in enumerate(top, 1):
        top_lines.append(f"{i}. {lead.company_name} - {lead.country or 'N/A'} - {lead.email or lead.website} - {lead.score}")
    countries = ", ".join([c for c, _ in Counter([l.country for l in leads if l.country]).most_common(5)]) or "N/A"
    industries = ", ".join([i for i, _ in Counter([l.industry for l in leads if l.industry and l.industry != 'unknown']).most_common(5)]) or "N/A"
    return template.format(
        date=datetime.now().strftime("%Y-%m-%d"),
        product_name=cfg["product"]["name"],
        lead_count=len(leads),
        top_count=min(len(leads), top_n),
        countries=countries,
        industries=industries,
        top_leads="\n".join(top_lines) if top_lines else "今天没有达到阈值的客户",
        csv_filename=csv_path.name,
    )


def send_email(cfg: dict, body: str, xlsx_path: Path):
    email_cfg = cfg["email"]
    msg = EmailMessage()
    date_str = datetime.now().strftime("%Y-%m-%d")
    msg["Subject"] = f"{email_cfg['subject_prefix']} {date_str}"
    msg["From"] = email_cfg["from"]
    msg["To"] = ", ".join(email_cfg["to"])
    msg.set_content(body)
    with xlsx_path.open("rb") as f:
        msg.add_attachment(
            f.read(),
            maintype="application",
            subtype="vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            filename=xlsx_path.name,
        )
    if email_cfg.get("smtp_ssl", True):
        context = ssl.create_default_context()
        with smtplib.SMTP_SSL(email_cfg["smtp_host"], email_cfg["smtp_port"], context=context) as server:
            server.login(email_cfg["smtp_username"], email_cfg["smtp_password"])
            server.send_message(msg)
    else:
        with smtplib.SMTP(email_cfg["smtp_host"], email_cfg["smtp_port"]) as server:
            server.starttls(context=ssl.create_default_context())
            server.login(email_cfg["smtp_username"], email_cfg["smtp_password"])
            server.send_message(msg)


def main():
    parser = argparse.ArgumentParser(description="Yanheal Leads Automation")
    parser.add_argument("--config", default="config.json", help="配置文件路径")
    parser.add_argument("--dry-run", action="store_true", help="只生成文件，不发邮件")
    args = parser.parse_args()

    base_dir = Path(__file__).resolve().parent
    cfg_path = base_dir / args.config
    if not cfg_path.exists():
        raise SystemExit("config.json 不存在。先复制 config.example.json 为 config.json 再填写密钥。")

    cfg = load_config(cfg_path)
    leads = gather_leads(cfg)
    csv_path, xlsx_path, filtered = write_reports(leads, cfg, base_dir)
    body = render_email(filtered, cfg, csv_path, base_dir)
    preview_path = base_dir / cfg["report"].get("output_dir", "output") / f"email_preview_{datetime.now().strftime('%Y-%m-%d')}.txt"
    preview_path.write_text(body, encoding="utf-8")

    print(f"生成客户总数: {len(leads)}")
    print(f"达到阈值客户数: {len(filtered)}")
    print(f"CSV: {csv_path}")
    print(f"XLSX: {xlsx_path}")
    print(f"邮件预览: {preview_path}")

    if not args.dry_run and cfg.get("email", {}).get("enabled", False):
        send_email(cfg, body, xlsx_path)
        print(f"邮件已发送到: {', '.join(cfg['email']['to'])}")
    else:
        print("dry-run 模式，未发送邮件。")


if __name__ == "__main__":
    main()
