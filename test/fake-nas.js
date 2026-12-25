// Serves the pretend NAS over real HTTP so sign-in, uploads and errors can be tested end to end.
const http = require('http'), { makeNas } = require('../web/demo.js');
const nas = makeNas({ user: 'jz', pass: 'p&ss wörd', otp: process.env.OTP || '' });
http.createServer((q, s) => {
  const chunks = []; q.on('data', c => chunks.push(c)).on('end', () => {
    const body = Buffer.concat(chunks), u = new URL(q.url, 'http://x'), p = Object.fromEntries(u.searchParams), files = [], ct = q.headers['content-type'] || '';
    if (u.pathname === '/test/expire') { nas.sessions.clear(); return s.end('ok'); }
    if (u.pathname === '/test/state') return s.end(JSON.stringify({ cfg: nas.cfg, tasks: nas.tasks.map(t => [t.title, t.status, t.dest]) }));
    if (ct.startsWith('multipart/')) for (const part of body.toString('latin1').split('--' + ct.split('boundary=')[1])) { const m = /name="([^"]+)"(?:; filename="([^"]+)")?[\s\S]*?\r\n\r\n([\s\S]*)\r\n$/.exec(part); if (m) m[2] ? files.push({ name: m[1], filename: Buffer.from(m[2], 'latin1').toString(), data: m[3] }) : p[m[1]] = Buffer.from(m[3], 'latin1').toString(); }
    else Object.assign(p, Object.fromEntries(new URLSearchParams(body.toString())));
    s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(nas.handle(u.pathname.replace('/webapi/', ''), p, files)));
  });
}).listen(+process.env.PORT || 5600);
