// Serves the pretend NAS over real HTTP so sign-in, uploads and errors can be tested end to end.
const http = require('http'), { makeNas } = require('../web/demo.js');
const nas = makeNas({ user: 'jz', pass: 'p&ss wörd', otp: process.env.OTP || '', basic: !!process.env.BASIC, nods: !!process.env.NODS }), saved = [], clip = require('fs').readFileSync(__dirname + '/clip.mp4'); let report = '{}', ranges = 0;
http.createServer((q, s) => {
  const chunks = []; q.on('data', c => chunks.push(c)).on('end', () => {
    const body = Buffer.concat(chunks), u = new URL(q.url, 'http://x'), p = Object.fromEntries(u.searchParams), files = [], ct = q.headers['content-type'] || '';
    if (u.pathname === '/test/expire') { nas.sessions.clear(); return s.end('ok'); }
    if (u.pathname === '/test/state') return s.end(JSON.stringify({ cfg: nas.cfg, tasks: nas.tasks.map(t => [t.title, t.status, t.dest]) }));
    if (u.pathname === '/test/report') { if (body.length) report = body.toString(); return s.end(report); }
    if (u.pathname === '/test/files') return s.end(JSON.stringify({ saved, ranges, files: [...nas.fs.keys()] }));
    // pictures and file contents, which the real NAS also sends as plain data rather than JSON
    if (/FileStation\.(Thumb|Download)$/.test(p.api || new URLSearchParams(ct.includes('urlencoded') ? body.toString() : '').get('api') || '')) {
      const all = { ...Object.fromEntries(new URLSearchParams(ct.includes('urlencoded') ? body.toString() : '')), ...p }, sid = all._sid || /(?:^|; )id=([^;]+)/.exec(q.headers.cookie || '')?.[1]; if (!nas.sessions.has(sid)) { s.setHeader('content-type', 'application/json'); return s.end('{"error":{"code":119},"success":false}'); }
      const path = [].concat(JSON.parse(all.path))[0]; if (!nas.fs.has(path)) { s.statusCode = 404; return s.end(); }
      if (all.api.endsWith('Thumb')) { s.setHeader('content-type', 'image/svg+xml'); return s.end(decodeURIComponent(nas.picture(path).split(',').slice(1).join(','))); }
      let data = Buffer.from(/\.(txt|srt)$/.test(path) ? nas.text({ path: JSON.stringify([path]) }) : 'x'.repeat(300000)); if (/\.mp4$/.test(path)) { data = clip; ranges++; } const r = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''); s.setHeader('content-type', 'application/octet-stream'); s.setHeader('accept-ranges', 'bytes'); if (!r) { s.setHeader('content-length', data.length); return s.end(data); } const a = +r[1], b = Math.min(data.length - 1, r[2] ? +r[2] : data.length - 1); s.statusCode = 206; s.setHeader('content-range', `bytes ${a}-${b}/${data.length}`); s.setHeader('content-length', b - a + 1); return s.end(data.subarray(a, b + 1));
    }
    if (ct.startsWith('multipart/')) for (const part of body.toString('latin1').split('--' + ct.split('boundary=')[1])) { const m = /name="([^"]+)"(?:; filename="([^"]+)")?[\s\S]*?\r\n\r\n([\s\S]*)\r\n$/.exec(part); if (m) m[2] ? files.push({ name: m[1], filename: Buffer.from(m[2], 'latin1').toString(), data: m[3] }) : p[m[1]] = Buffer.from(m[3], 'latin1').toString(); }
    else Object.assign(p, Object.fromEntries(new URLSearchParams(body.toString())));
    if (p.api === 'SYNO.FileStation.Upload') { const sid = /(?:^|; )id=([^;]+)/.exec(q.headers.cookie || '')?.[1], f = files[0]; s.setHeader('content-type', 'application/json'); if (!nas.sessions.has(sid)) return s.end('{"error":{"code":119},"success":false}'); if (!f || f.name !== 'file' || !nas.fs.get(p.path)?.dir) return s.end('{"error":{"code":401},"success":false}'); const to = p.path + '/' + f.filename; saved.push([to, f.data.length, p.overwrite]); if (!nas.fs.has(to) || p.overwrite === 'true') nas.addFile(to, f.data.length); return s.end('{"data":{"blSkip":false},"success":true}'); }
    s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(nas.handle(u.pathname.replace('/webapi/', ''), p, files)));
  });
}).listen(+process.env.PORT || 5600);
