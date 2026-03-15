#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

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
      const html = await fetchHtml(context, result.url);
      if (!html) continue;
      const lead = extractLead({ html, query, url: result.url, title: result.title, cfg, today });
      if (lead.score >= (cfg.report?.minScore || 60)) leads.push(lead);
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
  const countries = cfg.product.priorityCountries || [];
  const queries = [];
  for (const alias of aliases.slice(0, 4)) {
    for (const type of customerTypes.slice(0, 4)) queries.push(`${alias} ${type}`);
    for (const country of countries.slice(0, 8)) {
      queries.push(`${alias} distributor ${country}`);
      queries.push(`${alias} importer ${country}`);
    }
  }
  return [...new Set(queries)];
}

async function googleSearch(page, query, limit) {
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);
  } catch {
    return [];
  }
  const links = await page.locator('a').evaluateAll((els) => els.map((a) => ({ href: a.href, text: (a.textContent || '').trim() })));
  const cleaned = [];
  for (const item of links) {
    if (!item.href) continue;
    if (!item.href.startsWith('http')) continue;
    if (item.href.includes('google.com')) continue;
    if (item.href.includes('youtube.com')) continue;
    if (item.href.includes('translate.google')) continue;
    cleaned.push({ url: item.href, title: item.text || item.href });
  }
  const seen = new Set();
  return cleaned.filter((x) => {
    if (seen.has(x.url)) return false;
    seen.add(x.url);
    return true;
  }).slice(0, limit);
}

async function fetchHtml(context, url) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(1500);
    return await page.content();
  } catch {
    return '';
  } finally {
    await page.close();
  }
}

function extractLead({ html, query, url, title, cfg, today }) {
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 25000);
  const email = match(text, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phone = match(text, /\+?\d[\d\s()\-]{7,}\d/);
  const linkedin = match(html, /https?:\/\/[^"'\s>]*linkedin\.com[^"'\s>]*/i);
  const whatsapp = match(html, /https?:\/\/[^"'\s>]*(wa\.me|whatsapp)[^"'\s>]*/i);
  const lower = text.toLowerCase();
  const country = (cfg.product.priorityCountries || []).find((c) => query.toLowerCase().includes(c.toLowerCase())) || '';
  const customerType = detect(lower, ['distributor', 'importer', 'wholesaler', 'manufacturer', 'supplier']) || 'unknown';
  const industry = detect(lower, ['coatings', 'construction chemicals', 'refractory', 'composite materials', 'plastics', 'adhesives', 'mortar', 'insulation']) || 'unknown';
  let score = 0;
  const reasons = [];
  if (/(coating|construction|refractory|composite|insulation|building material|adhesive|mortar)/i.test(lower)) { score += 30; reasons.push('行业相关'); }
  else if (/(chemical|raw material|mineral)/i.test(lower)) { score += 20; reasons.push('泛化工原料相关'); }
  if (/(distributor|importer|wholesaler|manufacturer|supplier)/i.test(lower)) { score += 20; reasons.push('客户类型明确'); }
  if (email && phone) { score += 20; reasons.push('联系方式较完整'); }
  else if (email || phone || linkedin) { score += 10; reasons.push('有可用联系方式'); }
  if (country) { score += 15; reasons.push('目标国家'); }
  if (/(filler|microsphere|insulation|refractory|coating raw material)/i.test(lower)) { score += 10; reasons.push('页面关键词匹配'); }
  return {
    date: today,
    product: cfg.product.name,
    keyword: query,
    company_name: (title || '').replace(/\s*[\-|–|·].*$/, '').trim() || new URL(url).hostname,
    website: url,
    country,
    city: '',
    customer_type: customerType,
    industry,
    email: email || '',
    phone: phone || '',
    whatsapp: whatsapp || '',
    linkedin: linkedin || '',
    contact_page: '',
    source_url: url,
    score,
    reason: reasons.join('；') || '基础匹配',
    status: 'new',
  };
}

function match(text, re) {
  const m = text.match(re);
  return m ? m[0] : '';
}
function detect(text, words) { return words.find((w) => text.includes(w)); }
function dedupe(leads) {
  const best = new Map();
  for (const lead of leads) {
    const key = lead.website || lead.company_name;
    if (!best.has(key) || best.get(key).score < lead.score) best.set(key, lead);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
