#!/usr/bin/env node
const http = require('http');
const smtplib = require('nodemailer');

const PORT = process.env.MAILER_PORT || 8788;
const transporter = smtplib.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  auth: {
    user: process.env.YANHEAL_GMAIL_USER || 'bitwineairdrop@gmail.com',
    pass: process.env.YANHEAL_GMAIL_APP_PASSWORD || 'dfyi qlph ujsy cgwn',
  },
});

function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, service: 'mailer' });
  if (req.method === 'POST' && req.url === '/send') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        const info = await transporter.sendMail({
          from: process.env.YANHEAL_GMAIL_USER || 'bitwineairdrop@gmail.com',
          to: data.to || '158342790@qq.com',
          subject: data.subject || 'Yanheal test',
          text: data.text || 'test',
        });
        send(res, 200, { ok: true, messageId: info.messageId });
      } catch (e) {
        send(res, 500, { ok: false, error: String(e) });
      }
    });
    return;
  }
  send(res, 404, { ok: false, error: 'Not found' });
});
server.listen(PORT, '127.0.0.1', () => console.log(`mailer listening on http://127.0.0.1:${PORT}`));
