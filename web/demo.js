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
    for (const [k, v] of Object.entries({ 'FileStation.Info': 2, 'FileStation.Search': 2, 'FileStation.DirSize': 2, 'FileStation.Delete': 2, 'FileStation.Compress': 3, 'FileStation.Extract': 2, 'FileStation.Sharing': 3, 'FileStation.Favorite': 2, 'FileStation.Thumb': 3, 'FileStation.Download': 2, 'FileStation.Upload': 3, 'Storage.CGI.Storage': 1, 'Core.System': 3, 'Core.System.Utilization': 1, 'Core.System.Process': 1, 'Core.CurrentConnection': 1, 'Core.Package': 2, 'Core.Package.Control': 1, 'Docker.Container': 1, 'Docker.Container.Resource': 1, 'Core.TaskScheduler': 4, 'Core.SyslogClient.Log': 1, 'Core.SecurityScan.Status': 1, 'Core.Hardware.FanSpeed': 1, 'Core.Upgrade.Server': 3 })) if (!(opt.bare && /^(Docker|Core\.Hardware)/.test(k))) apis['SYNO.' + k] = V('entry.cgi', v);
    if (opt.nods) for (const k of Object.keys(apis)) if (k.includes('DownloadStation')) delete apis[k];
    const fs = new Map(), put = (p, size) => { const a = p.split('/'); for (let i = 2; i < a.length; i++) fs.set(a.slice(0, i).join('/'), fs.get(a.slice(0, i).join('/')) || { dir: true, time: t0 - 9e5 }); fs.set(p, size === undefined ? { dir: true, time: t0 - 9e5 } : { size: Math.round(size * GB), time: t0 - 4e4 }); };
    for (const d of ['downloads/iso', 'downloads/apps', 'downloads/maps', 'downloads/reference', 'video/archive/old', 'video/home', 'photo', 'video/Movies/Metropolis (1927)', 'video/TV/Harbour Lights (2021)/Season 1']) put('/' + d);
    const V1 = '/downloads/'; put('/video/Movies/Metropolis (1927)/Metropolis (1927).mkv', 9); put('/video/TV/Harbour Lights (2021)/Season 1/Harbour Lights (2021) S01E01.mkv', 1.1);
    put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/the.general.1926.1080p.bluray.x264-GRP.mkv', 8.4); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Subs/2_English.srt', .0001); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Subs/3_English.srt', .0001); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Subs/4_French.forced.srt', .0001); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/Sample/sample.mkv', .04); put(V1 + 'the.general.1926.1080p.bluray.x264-GRP/readme.nfo', .00001);
    for (let e = 2; e < 9; e++) { put(`${V1}Harbour.Lights.S01.1080p.WEB.h264-GRP/Harbour.Lights.S01E0${e}.1080p.WEB.h264-GRP.mkv`, 1.2); put(`${V1}Harbour.Lights.S01.1080p.WEB.h264-GRP/Harbour.Lights.S01E0${e}.1080p.WEB.h264-GRP.en.srt`, .0001); }
    put(V1 + 'Metropolis_1927_restored_1080p.mp4', 6.2); put(V1 + 'Night Train to Nowhere 2x05-06.avi', .9); put(V1 + 'VID_20261212.mp4', .8);
    const file = (p, gb, days) => { put(p, gb); fs.get(p).time = Math.round(t0 - days * DAY); };
    ['Coast walk', 'Winter market', 'Old town weekend', 'Garden'].forEach((a, i) => { for (let k = 1; k <= [14, 9, 11, 6][i]; k++) file(`/photo/${a}/IMG_${2400 + i * 160 + k * 3}.jpg`, .003 + (k * 7 % 5) / 1000, 4 + i * 38 + k / 9); }); file('/photo/Coast walk/Waves.mov', .31, 4); file('/photo/Coast walk/Lighthouse.mp4', .12, 4);
    ['01 First light', '02 Harbour', '03 Slow train', '04 Paper lanterns', '05 Home again'].forEach((n, i) => file(`/music/Field Notes/${n}.flac`, .028 + i / 300, 210)); file('/music/Field Notes/cover.jpg', .0008, 210); ['Morning mix.m3u8', 'Voice memo.m4a'].forEach((n, i) => file('/music/' + n, .002 + i / 50, 20));
    [['Boiler manual.pdf', .004, 300], ['Car insurance.pdf', .0006, 41], ['House budget.xlsx', .0002, 2], ['Packing list.txt', .000001, 6], ['Scans.zip', .084, 12], ['Letter to school.docx', .0001, 9], ['Receipts/Kettle.pdf', .0003, 15], ['Receipts/Garden chairs.pdf', .0002, 70], ['Receipts/Phone.pdf', .0004, 101]].forEach(x => file('/documents/' + x[0], x[1], x[2]));
    file('/backups/MacBook/MacBook.sparsebundle.tar', 412, .3); file('/backups/Phone/2026-12.zip', 38.2, 3); file('/video/home/First steps.mov', 1.4, 5); file('/video/home/Birthday.mp4', 2.8, 61); file('/video/home/Night Mail (1936).mkv', 3.1, 80);
    const text = {}; text['/documents/Packing list.txt'] = 'Passports\nChargers and the long cable\nRaincoats\nSnacks for the drive\nFirst aid kit\n\nBuy there: milk, bread, coffee'; put(V1 + 'Safety Last (1923) [720p].mkv', 2.2);
    const favs = [{ name: 'Coast walk', path: '/photo/Coast walk', status: 'valid' }, { name: 'Receipts', path: '/documents/Receipts', status: 'valid' }], links = [{ id: 'kQ3x8', name: 'Boiler manual.pdf', path: '/documents/Boiler manual.pdf', url: 'https://nas.example.com/sharing/kQ3x8', date_expired: '2027-01-14', status: 'valid', has_password: false }], finds = {}, jobs = {};
    const pk = [['DownloadStation', 'Download Station', '4.0.4-4725', 1], ['FileStation', 'File Station', '1.4.3-1610', 1], ['ContainerManager', 'Container Manager', '24.0.2-1543', 1], ['HyperBackup', 'Hyper Backup', '4.1.2-4036', 1], ['SynologyPhotos', 'Synology Photos', '1.8.1-0840', 1], ['SynologyDrive', 'Synology Drive Server', '3.5.2-26110', 0], ['MediaServer', 'Media Server', '2.2.1-3406', 1], ['SurveillanceStation', 'Surveillance Station', '9.2.3-11755', 0]].map(([id, name, version, on]) => ({ id, name, version, on: !!on }));
    const boxes = [['jellyfin', 'jellyfin/jellyfin:latest', 1, 3.2, 612e6], ['uptime-kuma', 'louislam/uptime-kuma:1', 1, .4, 121e6], ['vaultwarden', 'vaultwarden/server:latest', 1, .1, 38e6], ['paperless', 'paperless-ngx/paperless-ngx:latest', 0, 0, 0]].map(([name, image, on, cpu, memory]) => ({ name, image, on: !!on, cpu, memory }));
    let fan = 'quietfan', phase = Math.random() * 9; const GB_ = 1024 ** 3, disk = (n, tb, temp, o = {}) => ({ id: 'sata' + n, device: '/dev/sata' + n, name: 'Drive ' + n, longName: 'Drive ' + n, num_id: n, vendor: 'WDC', model: `WD${tb}0EFPX-68C4ZN0`, diskType: 'SATA', isSsd: false, size_total: String(tb * 1000204886016), status: 'normal', smart_status: 'normal', temp, exceed_bad_sector_thr: false, below_remain_life_thr: false, container: { order: 0, str: 'DS923+', type: 'internal' }, ...o });
    const disks = opt.disks || [disk(1, 4, 36), disk(2, 4, 37), disk(3, 8, 39), disk(4, 8, 38), { ...disk(5, 0, 41), id: 'nvme0n1', device: '/dev/nvme0n1', name: 'M.2 Drive 1', longName: 'M.2 Drive 1', vendor: 'Samsung', model: 'SSD 980 500GB', diskType: 'M.2 NVMe', isSsd: true, size_total: '500107862016' }];
    const later = (id, ms, fn, extra = {}) => { jobs[id] = { at: Date.now(), ms, fn, extra }; return { success: true, data: { taskid: id } }; };
    const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
    /* little landscapes, so the sample photos look like photos */
    const picture = path => { const h = hash(path), r = n => ((h >>> n) % 97) / 97, sky = [['#ffd9a0', '#ff8f6b', '#5b4a8a'], ['#cfe8ff', '#8fc0f0', '#2f6aa8'], ['#fbe3e8', '#c9a7d8', '#4b5a9b'], ['#e9f3d8', '#9fcfc0', '#2f6f73'], ['#1d2b53', '#3d4f8f', '#0d1530']][h % 5], y = 48 + r(3) * 16, hills = [0, 1, 2].map(k => { const b = y + k * 11, a = 7 + r(k * 4 + 2) * 9, f = r(k * 3 + 5) * 60; return `<path d="M-5 100V${b}C${10 + f / 3} ${b - a} ${24 + f / 4} ${b + a / 2} ${42} ${b - a / 3}S${70 + f / 5} ${b - a} 105 ${b + 2}V100Z" fill="${sky[2]}" fill-opacity="${.42 + k * .27}"/>`; }).join(''); return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="1200" height="1200" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${h % 5 === 4 ? sky[0] : sky[1]}"/><stop offset=".6" stop-color="${h % 5 === 4 ? sky[1] : sky[0]}"/></linearGradient></defs><rect width="100" height="100" fill="url(#s)"/><circle cx="${18 + r(7) * 64}" cy="${20 + r(11) * 22}" r="${5 + r(5) * 5}" fill="#fff" fill-opacity=".85"/>${hills}${h % 3 ? `<path d="M0 ${84 + r(9) * 6}h100v20H0z" fill="${sky[1]}" fill-opacity=".75"/>` : [0, 1, 2, 3, 4].map(k => `<path d="M${8 + k * 21 + r(k) * 8} 96l5-${15 + r(k + 6) * 12} 5 ${15 + r(k + 6) * 12}z" fill="${sky[2]}"/>`).join('')}</svg>`); };
    const hasFolder = d => !!fs.get('/' + d)?.dir, meta = (path, v) => ({ size: v.size || 0, time: { crtime: v.time, mtime: v.time }, owner: { user: 'demo', group: 'users' }, real_path: '/volume1' + path }), kids = p => [...fs].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')), relocate = (a, b, keep) => { for (const [k, v] of [...fs]) if (k === a || k.startsWith(a + '/')) { if (!keep) fs.delete(k); fs.set(b + k.slice(a.length), v); } }, moves = {};
    return {
      tasks, cfg, sessions, fs, disks, picture,
      text: p => { const path = JSON.parse(p.path)[0]; return text[path] ?? (/\.srt$/.test(path) ? '1\n00:00:02,000 --> 00:00:05,000\nGood evening.' : 'A sample file on a sample NAS.'); },
      past: () => Array.from({ length: 74 }, (_, i) => { const k = i / 6 + phase; return [Math.max(4e5, (i < 30 ? 6 : 21) * MB + Math.sin(k) * 5 * MB + Math.sin(k * 3.1) * 3 * MB - (i > 26 && i < 33 ? 9 * MB : 0)), Math.max(1e5, 2.4 * MB + Math.sin(k * 1.7) * 1.9 * MB)]; }),
      addFile: (p, bytes) => { put(p, bytes / GB); fs.get(p).time = now(); },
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
          if (m === 'list_share') return ok({ offset: 0, total: 7, shares: [...fs].filter(([k, v]) => v.dir && k.lastIndexOf('/') === 0).map(([k]) => k.slice(1)).map(name => ({ name, path: '/' + name, isdir: true, additional: { volume_status: { freespace: 6.04e12, totalspace: 15.9e12, readonly: false } } })) });
          let d; try { d = JSON.parse(p.folder_path); } catch { return fail(400); } if (!fs.get(d)?.dir) return fail(408);
          return ok({ offset: 0, files: kids(d).filter(([, v]) => v.dir || !/dir/.test(p.filetype || '')).map(([path, v]) => ({ name: path.slice(d.length + 1), path, isdir: !!v.dir, additional: meta(path, v) })) });
        }
        if (api.startsWith('SYNO.FileStation.')) {
          const g = k => { try { return JSON.parse(p[k]); } catch { return undefined; } }, A = api.slice(17), wipe = a => { for (const k of [...fs.keys()]) if (k === a || k.startsWith(a + '/')) fs.delete(k); }, under = a => [...fs].filter(([k]) => k.startsWith(a + '/'));
          if (A === 'Info') return ok({ hostname: 'Homebase', is_manager: !opt.basic, support_sharing: true });
          if (A === 'Favorite') { if (m === 'list') return ok({ total: favs.length, favorites: favs.map(f => ({ ...f })) }); if (m === 'add') { favs.push({ name: g('name'), path: g('path'), status: 'valid' }); return ok(); } favs.splice(favs.findIndex(f => f.path === g('path')), 1); return ok(); }
          if (A === 'Sharing') { if (m === 'list') return ok({ total: links.length, links: links.map(l => ({ ...l })) }); if (m === 'delete') { for (const i of g('id') || []) links.splice(links.findIndex(l => l.id === i), 1); return ok(); } if (!Array.isArray(g('path'))) return fail(401); const made = g('path').map(path => { const id = Math.random().toString(36).slice(2, 7), l = { id, name: path.split('/').pop(), path, url: 'https://nas.example.com/sharing/' + id, date_expired: g('date_expired') || '', status: 'valid', has_password: !!p.password }; links.push(l); return { ...l, error: 0 }; }); return ok({ links: made }); }
          if (A === 'Search') { if (m === 'start') { const roots = [].concat(g('folder_path')), pat = String(g('pattern') || '').toLowerCase(), id = 'S' + (++n); finds[id] = { at: Date.now(), l: [...fs].filter(([k, v]) => roots.some(r => k.startsWith(r + '/')) && (!pat || k.split('/').pop().toLowerCase().includes(pat)) && (p.filetype !== '"file"' || !v.dir) && (!p.size_from || v.size >= +p.size_from) && (!p.crtime_from || v.time >= +p.crtime_from)) }; return ok({ taskid: id }); } if (m === 'stop' || m === 'clean') return ok(); const q = finds[g('taskid')]; if (!q) return fail(599); const all = Date.now() - q.at > 900, l = all ? q.l : q.l.slice(0, 3); return ok({ finished: all, offset: 0, total: l.length, files: l.map(([path, v]) => ({ name: path.split('/').pop(), path, isdir: !!v.dir, additional: meta(path, v) })) }); }
          if (m === 'status' && jobs[g('taskid')]) { const j = jobs[g('taskid')], k = Math.min(1, (Date.now() - j.at) / j.ms); if (j.bad) return fail(j.bad); if (k === 1 && j.fn) { const f = j.fn; j.fn = null; const bad = f(); if (bad) { j.bad = bad; return fail(bad); } } return ok({ finished: k === 1, progress: k, ...(typeof j.extra === 'function' ? j.extra(k) : j.extra) }); } if (m === 'stop' && jobs[g('taskid')]) { delete jobs[g('taskid')]; return ok(); }
          if (A === 'Delete') { const l = g('path'); if (!l?.every(x => fs.has(x))) return fail(408); return later('D' + (++n), 600 + l.length * 90, () => { l.forEach(wipe); }, k => ({ total: 10, processed_num: Math.round(k * 10) })); }
          if (A === 'DirSize') { const u = under(g('path')[0]); return later('Z' + (++n), 700, null, k => ({ num_dir: Math.round(u.filter(x => x[1].dir).length * k), num_file: Math.round(u.filter(x => !x[1].dir).length * k), total_size: Math.round(u.reduce((a, x) => a + (x[1].size || 0), 0) * k) })); }
          if (A === 'Compress') { const l = g('path'), to = g('dest_file_path'); if (!l || !to) return fail(401); return later('C' + (++n), 1500, () => { put(to, l.reduce((a, x) => a + (fs.get(x)?.size || 0) + under(x).reduce((b, y) => b + (y[1].size || 0), 0), 0) / GB * .8); fs.get(to).time = now(); }); }
          if (A === 'Extract') { const f = g('file_path'); if (!fs.has(f)) return fail(408); const d = g('dest_folder_path') + '/' + f.split('/').pop().replace(/\.[^.]+$/, ''); return later('E' + (++n), 1300, () => { put(d); put(d + '/Page 1.pdf', .002); put(d + '/Page 2.pdf', .002); }); }
          if (A === 'CopyMove' && m === 'start' && (g('path').length > 1 || p.overwrite)) { const l = g('path'), d = g('dest_folder_path'), keep = p.remove_src !== 'true'; if (!fs.get(d)?.dir) return fail(408); return later('M' + (++n), 1200, () => { for (const a of l) { const b = d + a.slice(a.lastIndexOf('/')); if (fs.has(b)) { if (p.overwrite === 'false') continue; if (p.overwrite !== 'true') return 1003; wipe(b); } relocate(a, b, keep); } }); }
          if (api.endsWith('CreateFolder')) { const d = g('folder_path')[0] + '/' + g('name')[0]; if (fs.has(d) && p.force_parent !== 'true') return fail(1100); if (!fs.has(d)) put(d); return ok({ folders: [] }); }
          if (api.endsWith('Rename')) { const a = g('path')[0], b = a.slice(0, a.lastIndexOf('/') + 1) + g('name')[0]; if (!fs.has(a)) return fail(408); if (fs.has(b)) return fail(414); relocate(a, b); return ok({ files: [] }); }
          if (m === 'status') { const x = moves[g('taskid')]; return !x ? fail(599) : x.bad ? fail(x.bad) : ok({ finished: Date.now() - x.at > (opt.slowmo || 200), progress: .5 }); }
          const a = g('path')[0], d = g('dest_folder_path'), b = d + a.slice(a.lastIndexOf('/')), id = 'FileStation_' + (++n); moves[id] = { at: Date.now() }; if (!fs.has(a) || !fs.get(d)?.dir) moves[id].bad = 408; else if (fs.has(b)) moves[id].bad = 1003; else relocate(a, b, p.remove_src !== 'true'); return ok({ taskid: id });
        }
        const P = k => { try { return JSON.parse(p[k]); } catch { return undefined; } };
        if (/^SYNO\.(Core|Storage|Docker)\./.test(api)) {
          if (opt.basic) return fail(105); const t = Date.now() / 1000 + phase, wob = (f, a) => a * (Math.sin(t / f) + Math.sin(t / f * 2.7) * .5), dl = tasks.reduce((a, x) => a + x.dl, 0), ul = tasks.reduce((a, x) => a + x.ul, 0), C = api.replace('SYNO.', '');
          if (C === 'Core.System.Utilization') { const r = Math.max(0, dl * 1.04 + 6e5 + wob(3, 4e5)), x = Math.max(0, ul + 2.2e6 + wob(5, 1.6e6)); return ok({ cpu: { '15min_load': 62, '1min_load': 88, '5min_load': 71, other_load: Math.round(4 + wob(7, 2)), system_load: Math.round(8 + wob(4, 3)), user_load: Math.round(19 + wob(6, 9)) }, memory: { avail_real: 612000, avail_swap: 2090000, buffer: 41000, cached: 1530000, memory_size: 4194304, real_usage: Math.round(43 + wob(19, 3)), swap_usage: 6, total_real: 3895000, total_swap: 2413000 }, network: [{ device: 'total', rx: Math.round(r), tx: Math.round(x) }], disk: { disk: disks.map((d, i) => ({ device: d.id, display_name: d.name, read_byte: Math.round(Math.max(0, i === 2 ? 0 : 9e5 + wob(3 + i, 14e5))), write_byte: Math.round(Math.max(0, i === 2 ? 0 : r / 3 + wob(4 + i, 5e5))), utilization: Math.round(Math.max(0, 22 + wob(3 + i, 18))) })) } }); }
          if (C === 'Storage.CGI.Storage') return ok({ disks: disks.map(d => ({ ...d })), env: { bay_number: String(opt.bays || 4) }, storagePools: [{ id: 'reuse_1', disks: disks.filter(d => /sata/.test(d.id)).map(d => d.id), device_type: 'shr_with_1_disk_protect', status: 'normal' }], volumes: [{ id: 'volume_1', status: opt.vol || 'normal', device_type: 'shr_with_1_disk_protect', fs_type: 'btrfs', size: { total: String(15.9 * 1e12), used: String((opt.full || 9.86) * 1e12) } }] });
          if (C === 'Core.System') { if (m === 'info') return ok({ cpu_clock_speed: 2600, cpu_cores: '4', cpu_family: 'Ryzen', cpu_series: 'R1600', cpu_vendor: 'AMD', firmware_ver: 'DSM 7.3-81180', model: 'DS923+', ram_size: 4096, sys_temp: Math.round(41 + wob(40, 1)), temperature_warning: false, up_time: '530:12:44' }); this.powered = m; return ok(); }
          if (C === 'Core.CurrentConnection') return ok({ items: [['demo', '192.168.1.31', 'HTTP/HTTPS', 'Drivebay'], ['sam', '192.168.1.44', 'CIFS(SMB3)', 'video'], ['sam', '192.168.1.44', 'HTTP/HTTPS', 'File Station'], ['guest-tv', '192.168.1.60', 'CIFS(SMB3)', 'video'], ['ada', '10.8.0.6', 'HTTP/HTTPS', 'Synology Photos']].map(([who, from, type, descr], i) => ({ who, from, type, descr, time: `2026/12/31 0${i + 1}:1${i}:00` })), total: 5 });
          if (C === 'Core.System.Process') return ok({ process: [['jellyfin', 18, 625000], ['synofoto-task', 9, 210000], ['nginx', 2, 34000], ['postgres', 3, 148000], ['smbd', 4, 41000], ['transmissiond', 7, 96000], ['node', 1, 119000], ['syslog-ng', 0, 12000]].map(([command, cpu, mem], i) => ({ command, cpu, mem, pid: 900 + i })) });
          if (C === 'Core.Package') return ok({ packages: pk.map(x => ({ id: x.id, name: x.name, version: x.version, additional: { status: x.on ? 'running' : 'stop', startable: x.id !== 'FileStation' } })) }); if (C === 'Core.Package.Control') { let id; try { id = JSON.parse(p.id); } catch { return fail(114); } const x = pk.find(y => y.id === id); if (!x) return fail(4501); x.on = m === 'start'; return ok(); }
          if (C === 'Docker.Container') { if (m === 'list') return ok({ containers: boxes.map(b => ({ name: b.name, image: b.image, status: b.on ? 'running' : 'stopped', up_status: b.on ? 'Up 9 days' : 'Exited' })) }); let nm; try { nm = JSON.parse(p.name); } catch { return fail(114); } const b = boxes.find(y => y.name === nm); if (!b) return fail(1202); b.on = m !== 'stop'; if (b.on && !b.memory) { b.memory = 214e6; b.cpu = 1.1; } return ok(); } if (C === 'Docker.Container.Resource') return ok({ resources: boxes.map(b => ({ name: b.name, cpu: b.on ? b.cpu + Math.abs(wob(4, .4)) : 0, memory: b.on ? b.memory : 0 })) });
          if (C === 'Core.TaskScheduler') return m === 'run' ? ok() : ok({ total: 4, tasks: [['Back up photos', '2027-01-01 02:00', true, 'script'], ['Empty recycle bins', '2027-01-03 04:00', true, 'recycle'], ['Check drives (quick SMART test)', '2027-01-01 03:00', true, 'smart'], ['Renew certificate', '', false, 'script']].map(([name, next, enable, type], i) => ({ id: i + 1, name, next_trigger_time: next, enable, type, can_run: true, owner: 'root', real_owner: 'root' })) });
          if (C === 'Core.SyslogClient.Log') return ok({ total: 8, items: [['info', 'User [demo] logged in from [192.168.1.31] via [DSM].', 'demo', '2026/12/31 01:12:08'], ['info', 'Scheduled task [Back up photos] finished.', 'SYSTEM', '2026/12/31 02:04:51'], ['warn', 'User [guest] failed to log in from [192.168.1.90].', 'SYSTEM', '2026/12/30 22:47:19'], ['info', 'Package [Synology Photos] was updated to version 1.8.1-0840.', 'SYSTEM', '2026/12/30 04:00:32'], ['info', 'Data scrubbing on [Storage Pool 1] finished. No problems found.', 'SYSTEM', '2026/12/28 09:31:02'], ['err', 'Network cable on [LAN 2] was unplugged.', 'SYSTEM', '2026/12/27 18:20:44'], ['info', 'System started up.', 'SYSTEM', '2026/12/09 03:55:10'], ['warn', 'System was shut down by a power cut.', 'SYSTEM', '2026/12/09 01:02:37']].map(([level, descr, who, time]) => ({ level, descr, who, time })) });
          if (C === 'Core.SecurityScan.Status') return ok({ sysStatus: 'warning', lastScanTime: String(t0 - 3 * DAY), items: { malware: { category: 'malware', failSeverity: 'safe', fail: {} }, systemCheck: { category: 'systemCheck', failSeverity: 'safe', fail: {} }, userInfo: { category: 'userInfo', failSeverity: 'warning', fail: { warning: 1 } }, network: { category: 'network', failSeverity: 'safe', fail: {} }, update: { category: 'update', failSeverity: 'info', fail: { info: 1 } } } });
          if (C === 'Core.Hardware.FanSpeed') { if (m === 'set') { fan = String(p.dual_fan_speed).replace(/"/g, ''); return ok(); } return ok({ cool_fan: 'no', dual_fan_speed: fan, fan_type: 11 }); } if (C === 'Core.Upgrade.Server') return ok({ update: { available: true, version: 'DSM 7.3.1-86003' } });
          return fail(103);
        }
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
