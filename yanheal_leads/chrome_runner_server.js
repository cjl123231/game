#!/usr/bin/env node
const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8787;
const ROOT = __dirname;

function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    return send(res, 200, { ok: true, service: 'chrome-runner' });
  }
  if (req.method === 'GET' && req.url === '/latest') {
    const today = new Date().toISOString().slice(0, 10);
    const leadPath = path.join(ROOT, 'output', `chrome_leads_${today}.json`);
    if (!fs.existsSync(leadPath)) return send(res, 200, { ok: true, date: today, leads: [] });
    try {
      const leads = JSON.parse(fs.readFileSync(leadPath, 'utf8'));
      return send(res, 200, { ok: true, date: today, leads });
    } catch (e) {
      return send(res, 500, { ok: false, error: String(e) });
    }
  }
  if (req.method === 'POST' && req.url === '/run') {
    const cfg = path.join(ROOT, 'chrome_config.json');
    const example = path.join(ROOT, 'chrome_config.example.json');
    if (!fs.existsSync(cfg) && fs.existsSync(example)) fs.copyFileSync(example, cfg);

    const child = spawn(process.execPath, [path.join(ROOT, 'chrome_lead_finder.js'), cfg], {
      cwd: ROOT,
      env: process.env,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => {
      if (code !== 0) return send(res, 500, { ok: false, code, stdout, stderr });
      let parsed = null;
      try { parsed = JSON.parse(stdout); } catch {}
      return send(res, 200, { ok: true, code, stdout, stderr, result: parsed });
    });
    return;
  }
  send(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`chrome-runner listening on http://127.0.0.1:${PORT}`);
});
