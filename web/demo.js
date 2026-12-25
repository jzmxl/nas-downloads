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
    const view = (t, add) => {
      const o = { id: t.id, type: t.type, username: 'demo', title: t.title, size: t.size, status: t.status, status_extra: t.err ? { error_detail: t.err } : null, additional: {} }, a = o.additional;
      if (add.includes('detail')) a.detail = { destination: t.dest, uri: t.type === 'bt' ? 'magnet:?xt=urn:btih:' + t.id.padEnd(40, '0').replace(/[^0-9a-f]/g, 'a') : 'https://example.org/' + t.title, create_time: t.created, started_time: t.created + 8, completed_time: t.done, priority: 'auto', total_peers: t.total, connected_peers: t.seeds + t.leech, connected_seeders: t.seeds, connected_leechers: t.leech, seedelapsed: t.done ? 7200 : 0, total_pieces: 2048, unzip_password: '' };
      if (add.includes('transfer')) a.transfer = { size_downloaded: Math.round(t.got), size_uploaded: Math.round(t.up), speed_download: t.dl, speed_upload: t.ul, downloaded_pieces: Math.round(2048 * t.got / (t.size || 1)) };
      if (add.includes('file')) a.file = Array.from({ length: t.files }, (_, i) => ({ index: i, filename: t.files === 1 ? t.title : `part-${String(i + 1).padStart(3, '0')}.dat`, size: Math.round(t.size / t.files), size_downloaded: Math.round(Math.max(0, Math.min(t.size / t.files, t.got - i * t.size / t.files))), priority: 'normal', wanted: true }));
      if (add.includes('tracker')) a.tracker = t.type === 'bt' ? [{ url: 'https://tracker.example.org/announce', status: 'Success', update_timer: 1200, seeds: t.seeds * 4, peers: t.leech * 5 }, { url: 'udp://tracker.example.net:1337', status: 'Timed out', update_timer: 300, seeds: -1, peers: -1 }] : [];
      if (add.includes('peer')) a.peer = Array.from({ length: Math.min(8, t.seeds + t.leech) }, (_, i) => ({ address: `203.0.113.${i + 10}`, agent: ['qBittorrent 5.1', 'Transmission 4.1', 'Deluge 2.2'][i % 3], progress: i < t.seeds ? 1 : .4, speed_download: Math.round(t.dl / 8), speed_upload: Math.round(t.ul / 8) }));
      return o;
    };
    const fail = c => ({ success: false, error: { code: c } }), ok = data => ({ success: true, ...(data === undefined ? {} : { data }) });
    const V = (path, maxVersion) => ({ path, minVersion: 1, maxVersion });
    const apis = { 'SYNO.API.Auth': V('entry.cgi', 7), 'SYNO.DownloadStation.Info': V('DownloadStation/info.cgi', 2), 'SYNO.DownloadStation.Task': V('DownloadStation/task.cgi', 3), 'SYNO.DownloadStation.Statistic': V('DownloadStation/statistic.cgi', 1), 'SYNO.DownloadStation2.Task': V('entry.cgi', 2), 'SYNO.FileStation.List': V('entry.cgi', 2) };
    const folders = { '/downloads': ['iso', 'apps', 'maps', 'reference'], '/video': ['archive', 'films'], '/video/archive': ['old'], '/photo': [] };
    const hasFolder = d => { const p = '/' + d, i = p.lastIndexOf('/'); return p in folders || (folders[p.slice(0, i)] || []).includes(p.slice(i + 1)); };
    return {
      tasks, cfg, sessions,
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
          if (m === 'list_share') return ok({ offset: 0, total: 3, shares: ['downloads', 'video', 'photo'].map(name => ({ name, path: '/' + name, isdir: true, additional: { volume_status: { freespace: 3.21e12, totalspace: 7.98e12, readonly: false } } })) });
          return ok({ offset: 0, files: (folders[p.folder_path] || []).map(name => ({ name, path: p.folder_path + '/' + name, isdir: true })) });
        }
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
