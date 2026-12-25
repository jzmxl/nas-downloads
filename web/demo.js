/* A pretend Synology NAS that answers the same web API calls as the real one.
   Used by "Try with sample downloads" and by the automated tests. */
(function (root) {
  'use strict';
  const GB = 1e9, MB = 1e6, DAY = 86400;
  function makeNas(opt = {}) {
    const now = () => Math.floor(Date.now() / 1000), t0 = now();
    const cfg = { bt_max_download: 0, bt_max_upload: 2048, default_destination: 'downloads', emule_enabled: false, http_max_download: 0 };
    const sessions = new Set(); let n = 0, last = Date.now();
    const T = (title, gb, pct, status, ageDays, dest, o = {}) => {
      const size = Math.round(gb * GB), created = Math.round(t0 - ageDays * DAY);
      return { id: 'dbid_' + (++n), title, size, got: Math.round(size * pct), up: Math.round(size * (o.ratio || 0)), status, created,
        done: pct === 1 ? created + Math.round(gb * 200) : 0, dest, type: o.type || 'bt', rate: (o.rate || 0) * MB, uprate: (o.uprate || 0) * MB,
        seeds: o.seeds || 0, leech: o.leech || 0, total: o.total || 0, err: o.err, dl: 0, ul: 0, files: o.files || 1 };
    };
    const tasks = [
      T('ubuntu-26.04-desktop-amd64.iso', 6.1, .72, 'downloading', .02, 'downloads/iso', { rate: 18, uprate: .6, seeds: 48, leech: 9, total: 212, ratio: .08 }),
      T('debian-13.2.0-amd64-DVD-1.iso', 3.9, .31, 'downloading', .06, 'downloads/iso', { rate: 6.4, uprate: .3, seeds: 21, leech: 4, total: 96, ratio: .03 }),
      T('OpenStreetMap planet extract 2026-12', 84.2, .06, 'downloading', .4, 'downloads/maps', { rate: 0, seeds: 0, leech: 3, total: 11, files: 9 }),
      T('fedora-workstation-live-x86_64-43.iso', 2.4, .46, 'paused', 1.3, 'downloads/iso', { total: 64, ratio: .1 }),
      T('Wikipedia English text dump (all articles)', 24.6, 0, 'waiting', .1, 'downloads/reference', { files: 27 }),
      T('linuxmint-22.3-cinnamon-64bit.iso', 2.9, 1, 'seeding', 2.2, 'downloads/iso', { uprate: .4, leech: 6, seeds: 30, total: 88, ratio: 1.42 }),
      T('LibreOffice_26.2_Win_x86-64.msi', .36, 1, 'finished', 5.1, 'downloads/apps', { type: 'https' }),
      T('raspios-trixie-arm64-full.img.xz', 3.1, 1, 'finished', 9, 'downloads/iso', { ratio: 2.05 }),
      T('NASA Apollo flight films (public domain)', 41.7, 1, 'seeding', 16, 'video/archive', { uprate: .1, leech: 2, seeds: 5, total: 19, ratio: .77, files: 14 }),
      T('Project Gutenberg ebooks 2026', 11.8, .88, 'error', 21, 'downloads/reference', { err: 'disk_full', files: 60 }),
      T('kiwix-wikivoyage-en.zim', .92, 1, 'finished', 33, 'downloads/reference', { type: 'http' }),
      T('archlinux-2026.12.01-x86_64.iso', 1.3, 1, 'finished', 24, 'downloads/iso', { ratio: 3.4 }),
      T('blender-5.1-linux-x64.tar.xz', .41, 1, 'finished', 48, 'downloads/apps', { type: 'https' }),
      T('Prelinger home movie collection', 63.5, .54, 'paused', 71, 'video/archive', { total: 8, ratio: .2, files: 120 }),
    ];
    function tick() {
      const dt = Math.min(5, (Date.now() - last) / 1000); last = Date.now();
      const active = tasks.filter(t => t.status === 'downloading' && t.rate), wave = 1 + .18 * Math.sin(Date.now() / 4100) + .08 * Math.sin(Date.now() / 1300);
      const want = active.reduce((a, t) => a + t.rate, 0) * wave, cap = cfg.bt_max_download * 1024, k = cap && want > cap ? cap / want : 1;
      for (const t of tasks) {
        t.dl = t.ul = 0;
        if (t.status === 'downloading' && t.rate) {
          t.dl = Math.round(t.rate * wave * k); t.got = Math.min(t.size, t.got + t.dl * dt);
          if (t.got >= t.size) { t.status = t.type === 'bt' ? 'seeding' : 'finished'; t.done = now(); t.dl = 0; }
        }
        if (/downloading|seeding/.test(t.status)) { t.ul = Math.round(t.uprate * wave); t.up += t.ul * dt; }
      }
    }
    const fname = (t, i) => t.files === 1 ? t.title : i === 0 ? 'readme.txt' : `${i % 3 ? 'data' : 'data/extras'}/part-${String(i).padStart(3, '0')}.${i % 4 ? 'dat' : 'pdf'}`;
    const fpri = (t, i) => ((t.fp ||= {})[i] ||= { priority: 'normal', wanted: true }), trk = t => t.trackers ||= [{ url: 'https://tracker.example.org/announce', status: 'Success', update_timer: 1200, seeds: t.seeds * 4, peers: t.leech * 5 }, { url: 'udp://tracker.example.net:1337', status: 'Timed out', update_timer: 300, seeds: -1, peers: -1 }];
    const sched = { enable_schedule: false, schedule: '1'.repeat(168), download_rate: 0, upload_rate: 0, max_tasks: 5, max_tasks_limit: 80, order: 'request' };
    const feeds = [{ id: 1, title: 'Linux releases', url: 'https://example.org/linux.rss', last_update: t0 - 1800 }, { id: 2, title: 'Public domain films', url: 'https://example.net/films.xml', last_update: t0 - 7200 }], rules = [{ id: 1, feed_id: 1, name: 'ubuntu', match: 'ubuntu', not_match: 'beta', destination: 'downloads/iso' }]; let fid = 2;
    const items = f => ['Ubuntu 26.04.1 desktop', 'Debian 13.2 netinst', 'Fedora 43 Workstation', 'Linux Mint 22.3 Cinnamon', 'Arch Linux December 2026', 'openSUSE Leap 16'].map((x, i) => ({ id: f * 100 + i, title: f === 2 ? ['Night train (1927)', 'The harbour (1925)', 'City symphony (1926)', 'A walk in the park (1922)', 'Snow fields (1924)', 'The bakers (1921)'][i] : x, date: t0 - i * 90000 - 3600, size: (i + 1) * 7e8, url: `https://example.org/${f}/${i}.torrent`, is_new: i < 2 }));
    const searches = {};
    const view = (t, add) => {
      const o = { id: t.id, type: t.type, username: 'demo', title: t.title, size: t.size, status: t.status, status_extra: t.err ? { error_detail: t.err } : null, additional: {} }, a = o.additional;
      if (add.includes('detail')) a.detail = { destination: t.dest, uri: t.type === 'bt' ? 'magnet:?xt=urn:btih:' + t.id.padEnd(40, '0').replace(/[^0-9a-f]/g, 'a') : 'https://example.org/' + t.title, create_time: t.created, started_time: t.created + 8, completed_time: t.done, priority: 'auto', total_peers: t.total, connected_peers: t.seeds + t.leech, connected_seeders: t.seeds, connected_leechers: t.leech, seedelapsed: t.done ? 7200 : 0, total_pieces: 2048, unzip_password: '' };
      if (add.includes('transfer')) a.transfer = { size_downloaded: Math.round(t.got), size_uploaded: Math.round(t.up), speed_download: t.dl, speed_upload: t.ul, downloaded_pieces: Math.round(2048 * t.got / (t.size || 1)) };
      if (add.includes('file')) a.file = Array.from({ length: t.files }, (_, i) => ({ index: i, filename: fname(t, i), size: Math.round(t.size / t.files), size_downloaded: Math.round(Math.max(0, Math.min(t.size / t.files, t.got - i * t.size / t.files))), ...fpri(t, i) }));
      if (add.includes('tracker')) a.tracker = t.type === 'bt' ? trk(t).slice() : [];
      if (add.includes('peer')) a.peer = Array.from({ length: Math.min(8, t.seeds + t.leech) }, (_, i) => ({ address: `203.0.113.${i + 10}`, agent: ['qBittorrent 5.1', 'Transmission 4.1', 'Deluge 2.2'][i % 3], progress: i < t.seeds ? 1 : .4, speed_download: Math.round(t.dl / 8), speed_upload: Math.round(t.ul / 8) }));
      return o;
    };
    const fail = c => ({ success: false, error: { code: c } }), ok = data => ({ success: true, ...(data === undefined ? {} : { data }) });
    const V = (path, maxVersion) => ({ path, minVersion: 1, maxVersion });
    const apis = { 'SYNO.API.Auth': V('entry.cgi', 7), 'SYNO.DownloadStation.Info': V('DownloadStation/info.cgi', 2), 'SYNO.DownloadStation.Task': V('DownloadStation/task.cgi', 3), 'SYNO.DownloadStation.Statistic': V('DownloadStation/statistic.cgi', 1), 'SYNO.DownloadStation2.Task': V('entry.cgi', 2), 'SYNO.FileStation.List': V('entry.cgi', 2), 'SYNO.DownloadStation2.Task.BT.File': V('entry.cgi', 2), 'SYNO.DownloadStation2.Task.BT.Tracker': V('entry.cgi', 2), 'SYNO.DownloadStation2.BTSearch': V('entry.cgi', 1), 'SYNO.DownloadStation2.RSS.Feed': V('entry.cgi', 1), 'SYNO.DownloadStation2.RSS.Item': V('entry.cgi', 1), 'SYNO.DownloadStation2.RSS.Filter': V('entry.cgi', 1), 'SYNO.DownloadStation2.Settings.Scheduler': V('entry.cgi', 1), 'SYNO.DSM.Info': V('entry.cgi', 2), 'SYNO.FileStation.Rename': V('entry.cgi', 2), 'SYNO.FileStation.CreateFolder': V('entry.cgi', 2), 'SYNO.FileStation.CopyMove': V('entry.cgi', 3) };
    const fs = new Map(), put = (p, size) => { const a = p.split('/'); for (let i = 2; i < a.length; i++) fs.set(a.slice(0, i).join('/'), fs.get(a.slice(0, i).join('/')) || { dir: true, time: t0 - 9e5 }); fs.set(p, size === undefined ? { dir: true, time: t0 - 9e5 } : { size: Math.round(size * GB), time: t0 - 4e4 }); };
    for (const d of ['downloads/iso', 'downloads/apps', 'downloads/maps', 'downloads/reference', 'video/archive/old', 'video/home', 'photo', 'video/Movies/Metropolis (1927)', 'video/TV/Harbour Lights (2021)/Season 1']) put('/' + d);
    const V1 = '/downloads/'; put('/video/Movies/Metropolis (1927)/Metropolis (1927).mkv', 9); put('/video/TV/Harbour Lights (2021)/Season 1/Harbour Lights (2021) S01E01.mkv', 1.1);
    put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/the.general.1926.1080p.bluray.x264-GRP.mkv', 8.4); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Subs/2_English.srt', .0001); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Subs/3_English.srt', .0001); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Subs/4_French.forced.srt', .0001); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Sample/sample.mkv', .04); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/readme.nfo', .00001);
    for (let e = 2; e < 9; e++) { put(`${V1}Harbour.Lights.S01.1080p.WEB.h264-GRP/Harbour.Lights.S01E0${e}.1080p.WEB.h264-GRP.mkv`, 1.2); put(`${V1}Harbour.Lights.S01.1080p.WEB.h264-GRP/Harbour.Lights.S01E0${e}.1080p.WEB.h264-GRP.en.srt`, .0001); }
    put(V1 + 'Metropolis_1927_restored_1080p.mp4', 6.2); put(V1 + 'Night Train to Nowhere 2x05-06.avi', .9); put(V1 + 'VID_20261212.mp4', .8); put(V1 + 'Safety Last (1923) [720p].mkv', 2.2);
    const hasFolder = d => !!fs.get('/' + d)?.dir, kids = p => [...fs].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')), relocate = (a, b, keep) => { for (const [k, v] of [...fs]) if (k === a || k.startsWith(a + '/')) { if (!keep) fs.delete(k); fs.set(b + k.slice(a.length), v); } }, moves = {};
    return {
      tasks, cfg, sessions, fs,
      handle(path, p, files = []) {
        tick();
        const api = p.api, m = String(p.method || '').toLowerCase();
        if (api === 'SYNO.API.Info') return ok(apis);
        if (!apis[api]) return fail(102);
        if (path !== apis[api].path) return fail(102);
        if (+p.version > apis[api].maxVersion) return fail(104);
        if (api === 'SYNO.API.Auth') {
          if (m === 'logout') { sessions.delete(p._sid); return ok(); }
          if (opt.user && (p.account !== opt.user || p.passwd !== opt.pass)) return fail(400);
          if (opt.otp && p.device_id !== 'trusted-1' && !p.otp_code) return fail(403);
          if (opt.otp && p.device_id !== 'trusted-1' && p.otp_code !== opt.otp) return fail(404);
          const sid = 'sid' + Math.random().toString(36).slice(2); sessions.add(sid);
          return ok({ sid, synotoken: 'tok', did: opt.otp ? 'trusted-1' : undefined });
        }
        if (!sessions.has(p._sid)) return fail(119);
        const ids = String(p.id || '').split(',').filter(Boolean), pick = () => ids.map(i => tasks.find(t => t.id === i));
        const each = f => ok(ids.map(id => { const t = tasks.find(x => x.id === id); return { id, error: t ? (f(t) || 0) : 404 }; }));
        if (api === 'SYNO.DownloadStation.Statistic') return ok({ speed_download: tasks.reduce((a, t) => a + t.dl, 0), speed_upload: tasks.reduce((a, t) => a + t.ul, 0) });
        if (api === 'SYNO.DownloadStation.Info') {
          if (m === 'getinfo') return ok({ is_manager: true, version: 4720, version_string: '4.0.3-4720' });
          if (m === 'getconfig') return ok({ ...cfg });
          for (const k of ['bt_max_download', 'bt_max_upload', 'default_destination']) if (k in p) cfg[k] = k[0] === 'd' ? p[k] : +p[k];
          return ok();
        }
        if (api === 'SYNO.FileStation.List') {
          if (m === 'list_share') return ok({ offset: 0, total: 3, shares: [...fs].filter(([k, v]) => v.dir && k.lastIndexOf('/') === 0).map(([k]) => k.slice(1)).map(name => ({ name, path: '/' + name, isdir: true, additional: { volume_status: { freespace: 3.21e12, totalspace: 7.98e12, readonly: false } } })) });
          let d; try { d = JSON.parse(p.folder_path); } catch { return fail(400); } if (!fs.get(d)?.dir) return fail(408);
          return ok({ offset: 0, files: kids(d).filter(([, v]) => v.dir || !/dir/.test(p.filetype || '')).map(([path, v]) => ({ name: path.slice(d.length + 1), path, isdir: !!v.dir, additional: { size: v.size || 0, time: { crtime: v.time, mtime: v.time } } })) });
        }
        if (api.startsWith('SYNO.FileStation.')) {
          const g = k => { try { return JSON.parse(p[k]); } catch { return undefined; } };
          if (api.endsWith('CreateFolder')) { const d = g('folder_path')[0] + '/' + g('name')[0]; if (fs.has(d) && p.force_parent !== 'true') return fail(1100); if (!fs.has(d)) put(d); return ok({ folders: [] }); }
          if (api.endsWith('Rename')) { const a = g('path')[0], b = a.slice(0, a.lastIndexOf('/') + 1) + g('name')[0]; if (!fs.has(a)) return fail(408); if (fs.has(b)) return fail(414); relocate(a, b); return ok({ files: [] }); }
          if (m === 'status') { const x = moves[g('taskid')]; return !x ? fail(599) : x.bad ? fail(x.bad) : ok({ finished: Date.now() - x.at > 200, progress: .5 }); }
          const a = g('path')[0], d = g('dest_folder_path'), b = d + a.slice(a.lastIndexOf('/')), id = 'FileStation_' + (++n); moves[id] = { at: Date.now() }; if (!fs.has(a) || !fs.get(d)?.dir) moves[id].bad = 408; else if (fs.has(b)) moves[id].bad = 1003; else relocate(a, b, p.remove_src !== 'true'); return ok({ taskid: id });
        }
        const P = k => { try { return JSON.parse(p[k]); } catch { return undefined; } };
        if (api === 'SYNO.DSM.Info') return ok({ model: 'DS923+', ram: 4096, temperature: 41, uptime: 1908000, version_string: 'DSM 7.3-81180' });
        if (api.endsWith('Scheduler')) { if (m === 'get') return ok({ ...sched }); if ('max_tasks' in p) sched.max_tasks = +p.max_tasks; if ('enable_schedule' in p) sched.enable_schedule = p.enable_schedule === 'true'; return ok(); }
        if (api.includes('Task.BT.')) {
          const t = tasks.find(x => x.id === P('task_id')); if (!t) return fail(404); if (+p.version !== 2) return fail(104);
          if (api.endsWith('File')) { if (m === 'list') return ok({ total: t.files, items: view(t, ['file']).additional.file.map(({ filename, ...f }) => ({ ...f, name: filename })) }); const ix = P('index'); if (!Array.isArray(ix) || ('wanted' in p) === ('priority' in p)) return fail(101); for (const i of ix) 'wanted' in p ? fpri(t, i).wanted = p.wanted === 'true' : fpri(t, i).priority = P('priority'); return ok(); }
          const l = P('tracker'); if (!Array.isArray(l)) return fail(101); if (m === 'add') for (const url of l) trk(t).push({ url, status: 'Waiting', update_timer: 0, seeds: -1, peers: -1 }); else t.trackers = trk(t).filter(x => !l.includes(x.url)); return ok();
        }
        if (api.endsWith('BTSearch')) {
          if (m === 'start') { const id = 's' + (++n), k = P('keyword'); if (!k) return fail(101); searches[id] = { at: Date.now(), k }; return ok({ id }); } const s = searches[P('id')]; if (!s) return fail(101); if (m === 'stop') { delete searches[P('id')]; return ok(); }
          const all = /zzz/.test(s.k) ? [] : Array.from({ length: 24 }, (_, i) => ({ title: `${s.k} ${['desktop amd64 iso', 'server arm64 iso', 'netinst iso', 'source tree', 'user guide pdf', 'live image'][i % 6]} ${26 - Math.floor(i / 6)}.04`, size: String(Math.round((i * 7 % 23 + 1) * 2.7e8)), date: new Date((t0 - i * 200000) * 1000).toISOString().slice(0, 19).replace('T', ' '), seeds: (i * 37) % 211, peers: (i * 13) % 40, provider: ['Example Tracker', 'Open Library'][i % 2], category: i % 6 === 4 ? 'Books' : 'Software', dlurl: 'magnet:?xt=urn:btih:' + String(i).padStart(40, 'a') + '&dn=' + encodeURIComponent(s.k + ' ' + i), page: 'https://example.org/' + i })), age = Date.now() - s.at;
          return ok({ is_running: age < 2500, total: all.length, results: age < 1200 ? all.slice(0, 6) : all });
        }
        if (api.endsWith('RSS.Feed')) { if (m === 'list') return ok({ total: feeds.length, items: feeds.map(f => ({ ...f })) }); if (m === 'add') { const url = P('url'); if (!url) return fail(101); feeds.push({ id: ++fid, title: new URL(url).hostname, url, last_update: now() }); return ok({ id: fid }); } if (m === 'delete') { for (const i of P('id')) feeds.splice(feeds.findIndex(f => f.id === i), 1); return ok(); } for (const f of feeds) f.last_update = now(); return ok(); }
        if (api.endsWith('RSS.Item')) return ok({ total: 6, items: items(+p.feed_id) });
        if (api.endsWith('RSS.Filter')) { if (m === 'list') return ok({ items: rules.filter(r => r.feed_id === +p.feed_id) }); if (m === 'delete') { rules.splice(rules.findIndex(r => r.id === +p.id), 1); return ok(); } rules.push({ id: ++n, feed_id: +p.feed_id, name: P('name'), match: P('match'), not_match: P('not_match'), destination: P('destination') }); return ok(); }
        const add = String(p.additional || '').split(',');
        if (m === 'list') return ok({ total: tasks.length, offset: 0, tasks: tasks.map(t => view(t, add)) });
        if (m === 'getinfo') { const x = pick(); return x.every(Boolean) ? ok({ tasks: x.map(t => view(t, add)) }) : fail(404); }
        if (m === 'pause') return each(t => { if (/finished|error/.test(t.status)) return 405; t.status = 'paused'; });
        if (m === 'resume') return each(t => { if (t.status === 'finished') return 405; t.err = undefined; t.status = t.got >= t.size && t.size ? 'seeding' : 'downloading'; if (!t.rate && t.status === 'downloading') { t.rate = 3 * MB; t.seeds = 6; t.leech = 2; } });
        if (m === 'delete') return each(t => { tasks.splice(tasks.indexOf(t), 1); });
        const dest = String(p.destination || cfg.default_destination).replace(/^"|"$/g, '');
        if (m === 'edit') return hasFolder(dest) ? each(t => { t.dest = dest; }) : fail(403);
        if (m === 'create') {
          if (!hasFolder(dest)) return fail(403);
          let title, type = 'bt';
          if (api === 'SYNO.DownloadStation2.Task') { if (p.type !== '"file"' || p.file !== '["torrent"]' || !files.length || files[0].name !== 'torrent') return fail(101); title = files[0].filename.replace(/\.torrent$/i, ''); }
          else if (p.uri) { const dn = /[?&]dn=([^&]+)/.exec(p.uri); title = dn ? decodeURIComponent(dn[1].replace(/\+/g, ' ')) : p.uri.startsWith('magnet:') ? p.uri.slice(0, 60) : decodeURIComponent(p.uri.split('/').pop()) || p.uri; if (!p.uri.startsWith('magnet:')) type = 'https'; }
          else return fail(101);
          const t = T(title, 1.7, 0, 'downloading', 0, dest, { rate: 5.2, uprate: .1, seeds: 14, leech: 3, total: 40, type }); tasks.unshift(t); return ok();
        }
        return fail(103);
      }
    };
  }
  root.makeNas = makeNas;
  if (typeof module !== 'undefined') module.exports = { makeNas };
})(typeof window !== 'undefined' ? window : globalThis);
