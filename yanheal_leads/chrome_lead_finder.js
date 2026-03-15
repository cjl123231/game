#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const PROCUREMENT_TITLES = [
  'procurement manager',
  'purchasing manager',
  'purchase manager',
  'strategic buyer',
  'buyer',
  'sourcing manager',
  'supply chain manager',
  'vendor development manager',
];
const TECHNICAL_TITLES = [
  'technical manager',
  'r&d manager',
  'research and development manager',
  'application engineer',
  'formulation chemist',
  'materials engineer',
  'process engineer',
  'technical sales manager',
  'lab manager',
  'technical support',
];

async function main() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (err) {
    console.error('Missing dependency: playwright');
    console.error('Install with: npm install playwright');
    process.exit(1);
  }

  const configPath = process.argv[2] || path.join(__dirname, 'chrome_config.json');
  if (!fs.existsSync(configPath)) {
    console.error(`Config file not found: ${configPath}`);
    process.exit(1);
  }

  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const queries = buildQueries(cfg).slice(0, cfg.search?.maxQueries || 20);
  const browser = await chromium.launch({
    headless: cfg.chrome?.headless !== false,
    channel: cfg.chrome?.channel || 'chrome',
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome Safari/537.36',
  });
  const page = await context.newPage();

  const leads = [];
  for (const query of queries) {
    const results = await googleSearch(page, query, cfg.search?.resultsPerQuery || 5);
    for (const result of results) {
      const pageData = await fetchPageData(context, result.url);
      if (!pageData.html) continue;
      if (isBadResult(result.url, pageData.html)) continue;
      const contacts = extractContacts({
        html: pageData.html,
        query,
        url: result.url,
        title: result.title,
        cfg,
        today,
        contactPage: pageData.contactPage,
        mergedText: pageData.mergedText,
      });
      for (const contact of contacts) {
        if (contact.score >= (cfg.report?.minScore || 45)) leads.push(contact);
      }
    }
  }

  await browser.close();
  const deduped = dedupe(leads);
  const outputDir = path.resolve(__dirname, cfg.report?.outputDir || 'output');
  fs.mkdirSync(outputDir, { recursive: true });
  const jsonPath = path.join(outputDir, `chrome_leads_${today}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(deduped, null, 2), 'utf8');
  console.log(JSON.stringify({ date: today, count: deduped.length, output: jsonPath }, null, 2));
}

function buildQueries(cfg) {
  const aliases = [cfg.product.name, ...(cfg.product.aliases || [])];
  const customerTypes = cfg.product.customerTypes || [];
  const countries = [
    ...(cfg.product.priorityCountries || []),
    ...(cfg.product.secondaryCountries || []),
  ];
  const extraTerms = cfg.search?.extraTerms || ['supplier', 'exporter', 'chemical distributor'];
  const roleTerms = ['procurement', 'purchasing', 'buyer', 'sourcing', 'technical', 'application engineer', 'r&d'];
  const queries = [];
  for (const alias of aliases.slice(0, 4)) {
    for (const type of customerTypes.slice(0, 5)) queries.push(`${alias} ${type}`);
    for (const term of extraTerms.slice(0, 5)) queries.push(`${alias} ${term}`);
    for (const country of countries.slice(0, 10)) {
      queries.push(`${alias} distributor ${country}`);
      queries.push(`${alias} importer ${country}`);
      queries.push(`${alias} supplier ${country}`);
      queries.push(`${alias} raw material supplier ${country}`);
      for (const role of roleTerms.slice(0, 5)) {
        queries.push(`${alias} ${role} ${country}`);
      }
    }
  }
  return [...new Set(queries)];
}

async function googleSearch(page, query, limit) {
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2500);
  } catch {
    return [];
  }
  const links = await page.locator('a').evaluateAll((els) =>
    els.map((a) => ({ href: a.href, text: (a.textContent || '').trim() })),
  );
  const cleaned = [];
  for (const item of links) {
    if (!item.href) continue;
    if (!item.href.startsWith('http')) continue;
    if (isIgnoredUrl(item.href)) continue;
    cleaned.push({ url: normalizeUrl(item.href), title: item.text || item.href });
  }
  const seen = new Set();
  return cleaned.filter((x) => {
    if (seen.has(x.url)) return false;
    seen.add(x.url);
    return true;
  }).slice(0, limit);
}

function isIgnoredUrl(url) {
  return [
    'google.com', 'youtube.com', 'translate.google', 'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
    'pinterest.com', 'alibaba.com', 'made-in-china.com', 'globalsources.com', 'wikipedia.org',
  ].some((s) => url.includes(s));
}

function isBadResult(url, html) {
  const lower = html.toLowerCase();
  if (/(captcha|unusual traffic|access denied|forbidden)/i.test(lower)) return true;
  if (/(directory listing|sign in to continue|enable javascript)/i.test(lower)) return true;
  if (/linkedin\.com\/in\//i.test(url)) return true;
  return false;
}

function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

async function fetchPageData(context, url) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(1500);
    const html = await page.content();
    const contactPage = await findContactPage(page, url);
    let mergedText = html;
    if (contactPage) {
      const contactHtml = await fetchHtml(context, contactPage);
      if (contactHtml) mergedText += '\n' + contactHtml;
    }
    return { html, contactPage, mergedText };
  } catch {
    return { html: '', contactPage: '', mergedText: '' };
  } finally {
    await page.close();
  }
}

async function fetchHtml(context, url) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(1200);
    return await page.content();
  } catch {
    return '';
  } finally {
    await page.close();
  }
}

async function findContactPage(page, baseUrl) {
  const href = await page.locator('a').evaluateAll((els) => {
    for (const a of els) {
      const text = (a.textContent || '').trim().toLowerCase();
      const href = a.getAttribute('href') || '';
      if (['contact', 'about', 'sales', 'company', 'procurement', 'purchase', 'purchasing', 'sourcing', 'technical', 'r&d', 'application', 'lab'].some((k) => text.includes(k) || href.toLowerCase().includes(k))) {
        return a.href || href;
      }
    }
    return '';
  });
  if (!href) return '';
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return '';
  }
}

function extractContacts({ html, query, url, title, cfg, today, contactPage, mergedText }) {
  const text = (mergedText || html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 50000);
  const lower = text.toLowerCase();
  const emails = allMatches(text, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
  const phone = match(text, /\+?\d[\d\s()\-]{7,}\d/);
  const linkedin = match(mergedText || html, /https?:\/\/[^"'\s>]*linkedin\.com[^"'\s>]*/i);
  const whatsapp = match(mergedText || html, /https?:\/\/[^"'\s>]*(wa\.me|whatsapp)[^"'\s>]*/i);
  const country = detectCountry(query, cfg);
  const customerType = detect(lower, ['distributor', 'importer', 'wholesaler', 'manufacturer', 'supplier', 'exporter', 'trading company']) || 'unknown';
  const industry = detect(lower, ['coatings', 'construction chemicals', 'refractory', 'composite materials', 'plastics', 'adhesives', 'mortar', 'insulation', 'chemical']) || 'unknown';
  const companyName = cleanupCompany(title, url);

  const contacts = [];
  const procurementEmail = pickBestEmail(emails, 'procurement');
  const technicalEmail = pickBestEmail(emails, 'technical');
  const fallbackEmail = pickBestEmail(emails, 'general');

  if (procurementEmail || /(procurement|purchasing|buyer|sourcing|supply chain|vendor)/i.test(lower)) {
    contacts.push(buildContact({
      type: 'procurement',
      email: procurementEmail || fallbackEmail,
      titleHint: detectTitle(lower, PROCUREMENT_TITLES),
      query, url, cfg, today, contactPage, country, customerType, industry, companyName, phone, linkedin, whatsapp, lower,
    }));
  }

  if (technicalEmail || /(technical|r&d|research and development|application engineer|formulation|lab manager|technical support|materials engineer)/i.test(lower)) {
    contacts.push(buildContact({
      type: 'technical',
      email: technicalEmail || fallbackEmail,
      titleHint: detectTitle(lower, TECHNICAL_TITLES),
      query, url, cfg, today, contactPage, country, customerType, industry, companyName, phone, linkedin, whatsapp, lower,
    }));
  }

  if (contacts.length === 0 && fallbackEmail) {
    contacts.push(buildContact({
      type: 'general',
      email: fallbackEmail,
      titleHint: '',
      query, url, cfg, today, contactPage, country, customerType, industry, companyName, phone, linkedin, whatsapp, lower,
    }));
  }

  return contacts.filter(Boolean);
}

function buildContact({ type, email, titleHint, query, url, cfg, today, contactPage, country, customerType, industry, companyName, phone, linkedin, whatsapp, lower }) {
  let score = 0;
  const reasons = [];
  if (/(coating|construction|refractory|composite|insulation|building material|adhesive|mortar)/i.test(lower)) {
    score += 25; reasons.push('行业相关');
  } else if (/(chemical|raw material|mineral|industrial material|specialty chemical)/i.test(lower)) {
    score += 18; reasons.push('原料相关');
  }
  if (/(distributor|importer|wholesaler|manufacturer|supplier|exporter|trading company)/i.test(lower)) {
    score += 18; reasons.push('客户类型明确');
  }
  if (type === 'procurement') {
    score += 22; reasons.push('采购联系人');
    if (isProcurementEmail(email)) { score += 20; reasons.push('采购邮箱'); }
  } else if (type === 'technical') {
    score += 20; reasons.push('技术联系人');
    if (isTechnicalEmail(email)) { score += 18; reasons.push('技术邮箱'); }
  } else if (email) {
    score += 8; reasons.push('通用联系人');
  }
  if (email && phone) {
    score += 15; reasons.push('联系方式较完整');
  } else if (email || phone || linkedin || contactPage) {
    score += 10; reasons.push('有可用联系方式');
  }
  if (titleHint) {
    score += 12; reasons.push('识别到职位');
  }
  if (contactPage) {
    score += 8; reasons.push('发现联系页');
  }
  if ((cfg.product.priorityCountries || []).includes(country)) {
    score += 15; reasons.push('第一目标国家');
  } else if ((cfg.product.secondaryCountries || []).includes(country)) {
    score += 8; reasons.push('第二目标国家');
  }
  if (/(filler|microsphere|microspheres|insulation|refractory|coating raw material|ceramic|silicate)/i.test(lower)) {
    score += 10; reasons.push('页面关键词匹配');
  }
  return {
    date: today,
    product: cfg.product.name,
    keyword: query,
    company_name: companyName,
    contact_name: '',
    title: titleHint || '',
    department: type,
    contact_type: type,
    website: url,
    country,
    city: '',
    customer_type: customerType,
    industry,
    email: email || '',
    phone: phone || '',
    whatsapp: whatsapp || '',
    linkedin: linkedin || '',
    contact_page: contactPage || '',
    source_url: url,
    score,
    reason: reasons.join('；') || '基础匹配',
    status: 'new',
  };
}

function detectTitle(text, titles) {
  return titles.find((t) => text.includes(t)) || '';
}

function detectCountry(query, cfg) {
  const countries = [
    ...(cfg.product.priorityCountries || []),
    ...(cfg.product.secondaryCountries || []),
  ];
  return countries.find((c) => query.toLowerCase().includes(c.toLowerCase())) || '';
}

function allMatches(text, re) {
  return [...new Set((text.match(re) || []).map((x) => x.trim()))];
}

function pickBestEmail(emails, mode = 'general') {
  const scored = [...emails].map((email) => ({ email, score: scoreEmail(email, mode) })).sort((a, b) => b.score - a.score);
  return scored[0]?.email || '';
}

function scoreEmail(email, mode = 'general') {
  const e = (email || '').toLowerCase();
  let score = 0;
  if (/procurement|purchase|purchasing|buyer|buying|sourcing|vendor|supplychain/.test(e)) score += 100;
  if (/technical|rd@|r&d|lab|application|engineer|formulation|qc|qa/.test(e)) score += 90;
  if (/sales|export|import/.test(e)) score += 40;
  if (/info|contact|office/.test(e)) score += 20;
  if (/(gmail|hotmail|outlook|yahoo)\./.test(e)) score -= 20;
  if (mode === 'procurement' && !isProcurementEmail(e)) score -= 50;
  if (mode === 'technical' && !isTechnicalEmail(e)) score -= 50;
  return score;
}

function isProcurementEmail(email) {
  return /procurement|purchase|purchasing|buyer|buying|sourcing|vendor|supplychain/i.test(email || '');
}
function isTechnicalEmail(email) {
  return /technical|rd@|r&d|lab|application|engineer|formulation|qc|qa/i.test(email || '');
}

function cleanupCompany(title, url) {
  const cleaned = (title || '').replace(/\s*[\-|–|·].*$/, '').trim();
  if (cleaned && cleaned.length > 2) return cleaned;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function match(text, re) {
  const m = text.match(re);
  return m ? m[0] : '';
}
function detect(text, words) { return words.find((w) => text.includes(w)); }
function dedupe(leads) {
  const best = new Map();
  for (const lead of leads) {
    const key = `${lead.website}|${lead.contact_type}|${lead.email || ''}`;
    if (!best.has(key) || best.get(key).score < lead.score) best.set(key, lead);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
