'use strict';
/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PATHS = { plus: 'M12 5v14M5 12h14', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4', filter: 'M4 6h16M7 12h10M10 18h4', sort: 'M8 5v14M4.5 15.500 8 19l3.500-3.500M16 19V5M12.500 8.500 16 5l3.500 3.500', pause: 'M9 6v12M15 6v12', play: 'M8 5.500v13l10.500-6.500Z', x: 'M6 6l12 12M18 6 6 18', back: 'M15 5l-7 7 7 7', check: 'M5 12.500l4.500 4.500L19 7.500', trash: 'M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500', folder: 'M3.500 18.500v-13h6l2 2.500h9v10.500Z', file: 'M6 3.500h8l4 4v13H6ZM14 3.500v4h4', retry: 'M19 12a7 7 0 1 1-2-5M19 4v4h-4', info: 'M9 5.500l7 6.500-7 6.500' };
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;
const store = { get(k, d) { try { const v = localStorage.getItem('nasdl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('nasdl.' + k, JSON.stringify(v)); } catch { } } };
const size = b => { b = Math.max(0, +b || 0); const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 999.5 && i < 4) { b /= 1000; i++; } return (i < 2 || b >= 100 ? Math.round(b) : b.toFixed(b >= 10 ? 1 : 2).replace(/\.?0+$/, '')) + ' ' + u[i]; };
const speed = b => size(b) + '/s';
const span = s => { if (!isFinite(s) || s < 0) return '–'; if (s < 60) return Math.max(1, Math.round(s)) + ' sec'; if (s < 3600) return Math.round(s / 60) + ' min'; if (s < 86400) { const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h + ' hr' + (m ? ' ' + m + ' min' : ''); } const d = Math.round(s / 86400); return d + (d === 1 ? ' day' : ' days'); };
const dayStart = (back = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime() / 1000; };
const when = (s, full) => {
  if (!s) return '–'; const d = new Date(s * 1000), hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (full) return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + hm;
  if (s >= dayStart()) return 'Today ' + hm; if (s >= dayStart(1)) return 'Yest. ' + hm;
  return d.toLocaleDateString('en-GB', d.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: '2-digit' });
};

/* ---------- bridge to the iPhone shell ---------- */
const bridge = window.webkit?.messageHandlers?.nas || window.__testBridge;
const native = msg => bridge.postMessage(msg);
const form = o => Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

class ApiError extends Error { constructor(msg, code, extra) { super(msg); this.code = code; Object.assign(this, extra); } }
const COMMON = { 100: 'The NAS reported an unknown error.', 102: 'Download Station does not seem to be installed or running on this NAS.', 103: 'This NAS does not support that action.', 104: 'This NAS needs a newer Download Station for that.', 105: 'Your NAS account is not allowed to do that.', 119: 'Your sign-in has expired.' };
const AUTH = { 400: 'That username or password is not right.', 401: 'This NAS account is turned off.', 402: 'This account is not allowed to use Download Station.', 403: 'Enter your 2-step code.', 404: 'That 2-step code did not work. Try the next one.', 406: 'Your NAS requires 2-step sign-in. Set it up in DSM first.', 407: 'The NAS has blocked this connection after too many failed tries.', 408: 'Your NAS password has expired. Change it in DSM.', 409: 'Your NAS password has expired. Change it in DSM.', 410: 'Your NAS password must be changed in DSM first.' };
const TASK = { 400: 'The torrent file could not be uploaded.', 401: 'Download Station has reached its maximum number of downloads.', 402: 'You do not have permission to save to that folder.', 403: 'That folder does not exist on the NAS.', 404: 'That download no longer exists.', 405: 'That cannot be done to a download in this state.', 406: 'No default folder is set in Download Station. Choose a folder.', 407: 'The folder could not be changed.', 408: 'The file was not found on the NAS.' };
const NEED = ['SYNO.API.Auth', 'SYNO.DownloadStation.Info', 'SYNO.DownloadStation.Task', 'SYNO.DownloadStation.Statistic', 'SYNO.DownloadStation2.Task', 'SYNO.FileStation.List', F2, T2, B2, R2 + 'Feed', R2 + 'Item', R2 + 'Filter', SC, DI, FS + 'Rename', FS + 'CreateFolder', FS + 'CopyMove'];

class Nas {
  constructor(profile, demo) { this.p = profile; this.demo = demo; }
  async send(base, path, params, files, timeout = 15) {
    if (this.demo) { await new Promise(r => setTimeout(r, 60)); return this.demo.handle(path, params, files); }
    const headers = {}; if (this.token) headers['X-SYNO-TOKEN'] = this.token; if (params._sid) headers.Cookie = 'id=' + params._sid;
    const r = await native({ op: 'http', url: base + '/webapi/' + path, headers, timeout, ...(files?.length ? { fields: Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]), files } : { body: form(params) }) });
    if (r.error) throw new ApiError(r.message || 'Could not reach the NAS.', r.error, { fingerprint: r.fingerprint, host: r.host, changed: r.changed });
    let j; try { j = JSON.parse(r.body); } catch { throw new ApiError(r.status >= 400 ? `That address answered with error ${r.status}.` : 'That address answered, but it is not a Synology NAS.', 'notnas'); }
    return j;
  }
  static addresses(text) {
    let s = String(text || '').trim().replace(/\/+$/, ''); if (!s) return [];
    if (/^[a-z][\w-]*$/i.test(s) && !/^localhost$/i.test(s)) s += '.local';
    if (/quickconnect\.to/i.test(s)) throw new ApiError('QuickConnect IDs are not supported. Use the NAS address, such as 192.168.1.20.', 'address');
    if (/^https?:\/\//i.test(s)) { try { new URL(s); } catch { throw new ApiError('That address is not valid.', 'address'); } return [s]; }
    let u; try { u = new URL('https://' + s); } catch { throw new ApiError('That address is not valid.', 'address'); }
    const h = u.hostname, local = /^[\d.]+$/.test(h) || /\.(local|lan|home)$/i.test(h) || h.startsWith('[') || h === 'localhost';
    if (/:\d+$/.test(s)) return /:5000$/.test(s) ? ['http://' + s] : ['https://' + s, ...(local ? ['http://' + s] : [])];
    return local ? ['https://' + s + ':5001', 'http://' + s + ':5000'] : ['https://' + s, 'https://' + s + ':5001'];
  }
  async find() {
    if (this.demo) { this.apis = (await this.send('', 'query.cgi', { api: 'SYNO.API.Info', version: 1, method: 'query' })).data; this.base = 'demo'; return; }
    const list = [...new Set([...Nas.addresses(this.p.home), ...Nas.addresses(this.p.away)])];
    if (!list.length) throw new ApiError('Enter your NAS address.', 'address');
    // Ask every address at once (nothing private is sent), so moving between Wi-Fi and mobile data is quick.
    const got = list.map(() => null); let hit; const tries = list.map(async (base, i) => {
      try { const r = await this.send(base, 'query.cgi', { api: 'SYNO.API.Info', version: 1, method: 'query', query: NEED.join(',') }, null, 8); got[i] = r?.success && r.data?.['SYNO.API.Auth'] ? { base, apis: r.data } : { e: new ApiError('That address answered, but it is not a Synology NAS.', 'notnas') }; } catch (e) { got[i] = { e }; }
      if (got[i].apis) hit?.();
    });
    await Promise.race([Promise.all(tries), new Promise(r => { hit = () => setTimeout(r, 900); })]);
    const best = got.findIndex(g => g?.apis), hostOf = b => new URL(b).hostname, cert = got.findIndex((g, i) => g?.e?.code === 'cert' && (best < 0 || (i < best && hostOf(list[i]) === hostOf(list[best]))));
    if (cert >= 0) throw got[cert].e; if (best >= 0) { this.base = this.p.last = got[best].base; this.apis = got[best].apis; return; }
    throw (got.find(g => g?.e && g.e.code !== 'offline') || got.find(g => g?.e))?.e || new ApiError('Could not reach the NAS.', 'offline');
  }
  async login(otp) {
    if (!this.apis) await this.find();
    if (!this.apis['SYNO.DownloadStation.Task']) throw new ApiError(COMMON[102], 102);
    const a = this.apis['SYNO.API.Auth'];
    const r = await this.send(this.base, a.path, { api: 'SYNO.API.Auth', version: Math.min(a.maxVersion, 6), method: 'login', account: this.p.user, passwd: this.p.pass, session: 'DownloadStation', format: 'sid', enable_syno_token: 'yes', enable_device_token: 'yes', device_name: 'NAS Downloads iPhone', device_id: this.p.device || undefined, otp_code: otp || undefined });
    if (!r.success) { const c = r.error?.code; if (c === 404 && this.p.device && !otp) { this.p.device = ''; return this.login(); } throw new ApiError(AUTH[c] || COMMON[c] || `Sign-in failed (code ${c}).`, c, { auth: true }); }
    this.sid = r.data.sid; this.token = r.data.synotoken; const d = r.data.did || r.data.device_id; if (d) this.p.device = d;
  }
  async call(api, method, params = {}, files, max = 9, again) {
    if (!this.apis) await this.find(); if (!this.sid) await (this.signing ??= this.login().finally(() => { this.signing = null; }));
    const a = this.apis[api]; if (!a) throw new ApiError(COMMON[102], 102);
    const used = this.sid, r = await this.send(this.base, a.path, { api, version: Math.min(a.maxVersion, max), method, _sid: used, ...params }, files, files ? 60 : 15);
    if (r.success) return r.data;
    const c = r.error?.code;
    if ([105, 106, 107, 119].includes(c) && !again) { if (this.sid === used) this.sid = null; return this.call(api, method, params, files, max, true); }
    throw new ApiError((api.includes('DownloadStation') && TASK[c]) || COMMON[c] || `The NAS refused that (code ${c}).`, c);
  }
  tasks() { return this.call('SYNO.DownloadStation.Task', 'list', { offset: 0, limit: -1, additional: 'detail,transfer' }).then(d => d.tasks || []); }
  task(id) { return this.call('SYNO.DownloadStation.Task', 'getinfo', { id, additional: 'detail,transfer,file,tracker,peer' }).then(d => d.tasks?.[0]); }
  stats() { return this.call('SYNO.DownloadStation.Statistic', 'getinfo'); }
  config() { return this.call('SYNO.DownloadStation.Info', 'getconfig'); }
  setConfig(o) { return this.call('SYNO.DownloadStation.Info', 'setserverconfig', o); }
  async act(method, ids, extra) {
    const bad = []; for (let i = 0; i < ids.length; i += 50) { const r = await this.call('SYNO.DownloadStation.Task', method, { id: ids.slice(i, i + 50).join(','), ...extra }); for (const x of r || []) if (x.error) bad.push(x); }
    return bad;
  }
  addLink(uri, destination) { return this.call('SYNO.DownloadStation.Task', 'create', { uri: uri.replace(/,/g, '%2C'), destination: destination || undefined }); }
  async addFile(f, destination) {
    if (this.apis['SYNO.DownloadStation2.Task']) {
      try { return await this.call('SYNO.DownloadStation2.Task', 'create', { type: '"file"', file: '["torrent"]', destination: JSON.stringify(destination || S.cfg?.default_destination || ''), create_list: 'false', size: f.size }, [{ name: 'torrent', filename: f.name, data: f.data }]); }
      catch (e) { if (![100, 101, 102, 103, 104, 112, 113, 114, 120].includes(e.code)) throw e; }
    }
    return this.call('SYNO.DownloadStation.Task', 'create', { destination: destination || undefined }, [{ name: 'file', filename: f.name, data: f.data }]);
  }
  folders(path) { return path ? this.call('SYNO.FileStation.List', 'list', { folder_path: J(path), filetype: J('dir'), offset: 0, limit: 2000 }, null, 2).then(d => d.files) : this.call('SYNO.FileStation.List', 'list_share', { additional: '["volume_status"]' }, null, 2).then(d => d.shares); }
}

/* ---------- state ---------- */
const NUM = { 1: 'waiting', 2: 'downloading', 3: 'paused', 4: 'finishing', 5: 'finished', 6: 'hash_checking', 7: 'seeding', 8: 'seeding', 9: 'filehosting_waiting', 10: 'extracting', 11: 'waiting', 12: 'waiting', 13: 'finishing', 14: 'finishing' };
const STATUS = { waiting: ['Waiting', 'mut'], downloading: ['Downloading', 'blue'], paused: ['Paused', 'amber'], finishing: ['Finishing', 'blue'], finished: ['Done', 'green'], hash_checking: ['Checking', 'violet'], seeding: ['Seeding', 'violet'], filehosting_waiting: ['Waiting', 'mut'], extracting: ['Extracting', 'blue'], error: ['Problem', 'red'] };
const ERR = { disk_full: 'NAS disk is full', broken_link: 'Link is broken', destination_not_exist: 'Folder is missing', destination_denied: 'No access to folder', quota_reached: 'Storage quota reached', timeout: 'Timed out', torrent_duplicate: 'Already added', exceed_max_file_system_size: 'File too big for this disk', exceed_max_destination_size: 'File too big for this folder', exceed_max_temp_size: 'Temporary space is full', file_not_exist: 'File not found', not_supported_type: 'Link type not supported', required_premium_account: 'Needs a premium account', try_it_later: 'Try again later', name_too_long: 'Name is too long', ftp_encryption_not_supported_type: 'FTP encryption not supported', extract_failed: 'Could not extract', extract_wrong_password: 'Wrong unzip password', extract_disk_full: 'Disk filled while extracting', unknown: 'Unknown problem' };
const NOFILTER = { status: 'all', size: '', min: '', max: '', age: '', from: '', to: '', prog: '', folder: '', type: '', ratio: '', moving: false };
const S = { nas: null, demo: false, tasks: [], cfg: null, vol: null, hist: [], filter: { ...NOFILTER, ...store.get('filter', {}) }, sort: store.get('sort', { by: 'added', down: true }), compact: store.get('compact', false), q: '', picked: null, sheet: null, open: null, touching: false, fails: 0 };
const norm = t => {
  const d = t.additional?.detail || {}, x = t.additional?.transfer || {}, st = typeof t.status === 'number' ? (NUM[t.status] || 'error') : (STATUS[t.status] ? t.status : 'error');
  const total = +t.size || 0, over = /finished|seeding/.test(st), got = over ? total : +x.size_downloaded || 0, up = +x.size_uploaded || 0, dl = +x.speed_download || 0;
  return { id: t.id, title: t.title || 'Fetching details', status: st, why: t.status_extra?.error_detail, type: String(t.type || '').toLowerCase(), size: total, got, up, dl, ul: +x.speed_upload || 0, pct: over ? 1 : total ? Math.min(1, got / total) : 0, eta: dl > 0 && !over ? (total - got) / dl : Infinity, ratio: got ? up / got : 0, seeds: +d.connected_seeders || 0, leech: +d.connected_leechers || 0, peers: +d.total_peers || 0, added: +d.create_time || 0, done: +d.completed_time || 0, folder: d.destination || '', uri: d.uri || '', raw: t };
};
const isBT = t => t.type === 'bt';
const label = t => t.status === 'error' ? (ERR[t.why] || (t.why ? t.why.replace(/_/g, ' ') : 'Problem')) : t.status === 'downloading' && !t.dl ? 'No download speed' : STATUS[t.status][0];
const tint = t => `var(--${t.status === 'downloading' && !t.dl ? 'amber' : STATUS[t.status][1]})`;

/* ---------- filter and sort ---------- */
const GB = 1e9;
const SIZES = [['', 'Any size'], ['0-0.5', 'Under 500 MB'], ['0.5-2', '500 MB to 2 GB'], ['2-10', '2 to 10 GB'], ['10-50', '10 to 50 GB'], ['50-', 'Over 50 GB'], ['own', 'Custom']];
const AGES = [['', 'Any time'], ['0', 'Today'], ['6', 'Last 7 days'], ['29', 'Last 30 days'], ['89', 'Last 90 days'], ['own', 'Custom']];
const PROG = [['', 'Any'], ['none', 'Not started'], ['low', 'Under 50%'], ['high', '50% and over'], ['full', 'Complete']];
const RATIO = [['', 'Any'], ['low', 'Below 1'], ['high', '1 and over']];
const GROUPS = [['all', 'All', () => true], ['down', 'Downloading', t => /downloading|finishing|hash_checking|extracting/.test(t.status)], ['seed', 'Seeding', t => t.status === 'seeding'], ['wait', 'Waiting', t => /waiting/.test(t.status)], ['pause', 'Paused', t => t.status === 'paused'], ['done', 'Done', t => t.status === 'finished'], ['bad', 'Problems', t => t.status === 'error']];
const SORTS = { added: ['Date added', t => t.added], done: ['Date finished', t => t.done], size: ['Size', t => t.size], name: ['Name', t => t.title.toLowerCase()], dl: ['Download speed', t => t.dl], ul: ['Upload speed', t => t.ul], pct: ['Progress', t => t.pct], eta: ['Time left', t => t.eta], ratio: ['Ratio', t => t.ratio], seeds: ['Seeds', t => t.seeds] };
const typeName = t => ({ bt: 'Torrent', http: 'Web link', https: 'Web link', ftp: 'FTP', nzb: 'NZB', emule: 'eMule' }[t] || t.toUpperCase());
const dateSec = (s, end) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d + (end ? 1 : 0)).getTime() / 1000; };
function matches(t, f) {
  let lo = 0, hi = Infinity;
  if (f.size === 'own') { lo = (parseFloat(f.min) || 0) * GB; hi = f.max === '' || isNaN(parseFloat(f.max)) ? Infinity : parseFloat(f.max) * GB; } else if (f.size) { const [a, b] = f.size.split('-'); lo = a * GB; hi = b ? b * GB : Infinity; }
  if (f.size && (t.size < lo || (f.size === 'own' ? t.size > hi : t.size >= hi))) return false;
  if (f.age === 'own') { if (f.from && t.added < dateSec(f.from)) return false; if (f.to && t.added >= dateSec(f.to, true)) return false; } else if (f.age !== '' && t.added < dayStart(+f.age)) return false;
  if (f.prog && !({ none: t.pct === 0, low: t.pct < .5, high: t.pct >= .5, full: t.pct === 1 })[f.prog]) return false;
  if (f.folder && t.folder !== f.folder && !t.folder.startsWith(f.folder + '/')) return false;
  if (f.type && typeName(t.type) !== f.type) return false;
  if (f.ratio && (!isBT(t) || (f.ratio === 'low') !== (t.ratio < 1))) return false;
  return !(f.moving && !t.dl && !t.ul);
}
const searched = t => { const q = S.q.trim().toLowerCase(); return !q || q.split(/\s+/).every(w => (t.title + ' ' + t.folder).toLowerCase().includes(w)); };
const pool = () => S.tasks.filter(t => matches(t, S.filter) && searched(t));
function visible() {
  const g = GROUPS.find(g => g[0] === S.filter.status) || GROUPS[0], [, key] = SORTS[S.sort.by] || SORTS.added, dir = S.sort.down ? -1 : 1;
  const none = t => (S.sort.by === 'eta' && !isFinite(t.eta)) || (S.sort.by === 'done' && !t.done);
  return pool().filter(g[2]).sort((a, b) => { const na = none(a), nb = none(b); if (na !== nb) return na ? 1 : -1; const x = key(a), y = key(b); return (na || x === y ? 0 : x < y ? -dir : dir) || b.added - a.added || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }); });
}
function pillList() {
  const f = S.filter, p = [], name = (l, v) => l.find(x => x[0] === v)?.[1], dm = s => new Date(dateSec(s) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
  if (f.size === 'own') { if (f.min !== '' || f.max !== '') p.push(['size', f.max === '' ? `Over ${f.min} GB` : f.min === '' ? `Under ${f.max} GB` : `${f.min} to ${f.max} GB`]); } else if (f.size) p.push(['size', name(SIZES, f.size)]);
  if (f.age === 'own') { if (f.from || f.to) p.push(['age', 'Added ' + (f.from && f.to ? `${dm(f.from)} to ${dm(f.to)}` : f.from ? 'since ' + dm(f.from) : 'up to ' + dm(f.to))]); } else if (f.age !== '') p.push(['age', 'Added ' + name(AGES, f.age).toLowerCase()]);
  if (f.prog) p.push(['prog', name(PROG, f.prog)]); if (f.folder) p.push(['folder', f.folder]); if (f.type) p.push(['type', f.type]); if (f.ratio) p.push(['ratio', 'Ratio ' + name(RATIO, f.ratio).toLowerCase()]); if (f.moving) p.push(['moving', 'Moving now']);
  return p;
}
function setFilter(o) { Object.assign(S.filter, o); store.set('filter', S.filter); render(); }
const clearOne = k => setFilter(k === 'size' ? { size: '', min: '', max: '' } : k === 'age' ? { age: '', from: '', to: '' } : { [k]: NOFILTER[k] });

/* ---------- main screen ---------- */
const rows = new Map();
function makeRow(id) {
  const el = document.createElement('article'); el.className = 'row'; el.dataset.id = id;
  el.innerHTML = `<span class="pick">${icon('check')}</span><button class="main"><span class="name"></span><span class="bar"><i></i></span><span class="st"><span class="s"></span><span class="v"></span><span class="e"></span><span class="sp"></span></span><span class="short"></span><span class="specs">${['Size', 'Got', 'Left', 'Seeds', 'Peers', 'Ratio', 'Up', 'Type', 'Done', 'Added', 'Folder'].map(n => `<span${n === 'Folder' ? ' class="w"' : ''}><em>${n}</em><b></b></span>`).join('')}</span></button><button class="do"></button>`;
  el.querySelectorAll('.specs b').forEach(b => { b.style.fontWeight = 400; });
  const q = s => el.querySelector(s); el.f = { name: q('.name'), s: q('.s'), v: q('.v'), e: q('.e'), sp: q('.sp'), bar: q('.bar'), fill: q('.bar i'), short: q('.short'), specs: [...el.querySelectorAll('.specs b')], main: q('.main'), do: q('.do'), pick: q('.pick') };
  return el;
}
const put = (n, v) => { if (n.textContent !== v) n.textContent = v; };
function fillRow(el, t) {
  const f = el.f, c = tint(t), over = t.pct === 1; put(f.name, t.title); put(f.s, label(t)); f.s.style.color = c; f.bar.style.setProperty('--c', c); f.fill.style.width = (t.pct * 100).toFixed(1) + '%';
  put(f.v, over ? '' : Math.floor(t.pct * 100) + '%'); put(f.sp, [t.dl ? '↓ ' + speed(t.dl) : '', t.ul ? '↑ ' + speed(t.ul) : ''].filter(Boolean).join('    ')); f.sp.hidden = !f.sp.textContent; put(f.e, isFinite(t.eta) ? span(t.eta) + ' left' : '');
  put(f.short, `${over ? size(t.size) : size(t.got) + ' of ' + size(t.size)}, added ${when(t.added)}`);
  const bt = isBT(t); [size(t.size), size(t.got), size(t.size - t.got), bt ? String(t.seeds) : '–', bt ? t.leech + (t.peers ? ' of ' + t.peers : '') : '–', bt ? t.ratio.toFixed(2) : '–', size(t.up), typeName(t.type), when(t.done), when(t.added), t.folder || '–'].forEach((v, i) => put(f.specs[i], v));
  const a = t.status === 'finished' ? '' : t.status === 'error' ? 'retry' : t.status === 'paused' ? 'play' : 'pause';
  if (f.do.dataset.a !== a) { f.do.dataset.a = a; f.do.innerHTML = a ? icon(a) : ''; f.do.hidden = false; f.do.style.visibility = a ? '' : 'hidden'; f.do.setAttribute('aria-label', { play: 'Resume', pause: 'Pause', retry: 'Try again' }[a] || ''); }
  const on = !!S.picked?.has(t.id); el.classList.toggle('sel', on); if (S.picked) f.main.setAttribute('aria-pressed', on); else f.main.removeAttribute('aria-pressed');
}
function render() {
  const list = visible(), box = $('list'), base = pool(); box.className = 'list' + (S.compact ? ' compact' : '') + (S.picked ? ' selecting' : '');
  const keep = new Set(list.map(t => t.id)); for (const [id, el] of rows) if (!keep.has(id)) { el.remove(); rows.delete(id); }
  list.forEach((t, i) => { let el = rows.get(t.id); if (!el) rows.set(t.id, el = makeRow(t.id)); fillRow(el, t); if (!(S.touching && el.parentNode) && box.children[i] !== el) box.insertBefore(el, box.children[i] || null); });
  const chips = GROUPS.map(([k, n, fn]) => [k, n, base.filter(fn).length]).filter(c => c[2] || c[0] === 'all' || c[0] === S.filter.status), sig = JSON.stringify([chips, S.filter.status]);
  if ($('chips').dataset.sig !== sig) { const x = $('chips').scrollLeft; $('chips').dataset.sig = sig; $('chips').innerHTML = chips.map(([k, n, c]) => `<button class="chip" data-k="${k}" aria-pressed="${k === S.filter.status}">${n} ${c}</button>`).join(''); $('chips').scrollLeft = x; }
  const pills = pillList(), ps = JSON.stringify(pills); if ($('pills').dataset.sig !== ps) { $('pills').dataset.sig = ps; $('pills').innerHTML = pills.map(([k, n]) => `<button class="pill" data-k="${k}" aria-label="Remove filter ${esc(n)}">${esc(n)}${icon('x')}</button>`).join(''); $('btnFilter').innerHTML = icon('filter') + (pills.length ? `<span class="badge">${pills.length}</span>` : ''); $('btnFilter').setAttribute('aria-label', pills.length ? `Filters, ${pills.length} on` : 'Filters'); }
  const tot = list.reduce((a, t) => a + t.size, 0); put($('count'), list.length ? `${list.length === S.tasks.length ? list.length : list.length + ' of ' + S.tasks.length} ${S.tasks.length === 1 ? 'download' : 'downloads'}, ${size(tot)}, by ${SORTS[S.sort.by][0].toLowerCase()}` : '');
  put($('btnSelect'), S.picked ? 'Cancel' : 'Select'); $('btnSelect').hidden = !list.length && !S.picked;
  const e = $('empty'); e.hidden = !!list.length || !S.ready;
  if (!e.hidden) { const none = !S.tasks.length, k = String(none); if (e.dataset.k !== k) { e.dataset.k = k; e.innerHTML = none ? '<h2>No downloads yet</h2><p>Add a magnet link, a torrent file or a web link.</p><button class="btn go" data-a="add">Add download</button>' : '<h2>Nothing matches</h2><p>No download fits this search and these filters.</p><button class="btn" data-a="clear">Clear filters</button>'; } }
  if (S.picked) renderBulk(); hero();
}
function hero() {
  const dl = S.dl || 0, ul = S.ul || 0, [n, u] = speed(dl).split(' '); put($('spd'), n); put($('spdU'), u); put($('upl'), '↑ ' + speed(ul));
  const moving = S.tasks.filter(t => t.dl > 0).length; put($('act'), moving + ' downloading, ' + S.tasks.filter(t => t.status === 'seeding').length + ' seeding');
  const left = S.tasks.filter(t => /downloading|waiting/.test(t.status)).reduce((a, t) => a + Math.max(0, t.size - t.got), 0), live = S.tasks.filter(t => t.dl > 0).reduce((a, t) => Math.max(a, t.eta), 0);
  const facts = [['Left to download', size(left)], ['Time left', live ? span(live) : '–'], ['Free on NAS', S.vol ? size(S.vol.free) : '–']], sig = facts.join('|');
  if ($('facts').dataset.sig !== sig) { $('facts').dataset.sig = sig; $('facts').innerHTML = facts.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join(''); }
  const any = S.tasks.some(t => /downloading|waiting|seeding|hash_checking/.test(t.status)), pb = $('btnPauseAll'), m = any ? 'pause' : 'play'; if (pb.dataset.m !== m) { pb.dataset.m = m; pb.innerHTML = icon(m); pb.setAttribute('aria-label', any ? 'Pause all' : 'Resume all'); }
  drawGraph();
}
function drawGraph() {
  const g = $('graph'), w = g.clientWidth, h = 84, N = Math.min(60, Math.max(16, S.hist.length)), H = S.hist.slice(-N); if (!w) return;
  const max = Math.max(1e5, ...H.map(p => Math.max(p[0], p[1]))) * 1.12, X = i => w - (H.length - 1 - i) * w / (N - 1), Y = v => h - 2 - v / max * (h - 8), line = k => H.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p[k]).toFixed(1)).join('');
  g.setAttribute('viewBox', `0 0 ${w} ${h}`);
  g.innerHTML = H.length < 2 ? `<path d="M0 ${h - 2}H${w}" stroke="#262f4f" stroke-width="2"/>` : `<path d="${line(0)}L${w} ${h}L${X(0).toFixed(1)} ${h}Z" fill="#1c2c5c"/><path d="${line(1)}" fill="none" stroke="#a594ff" stroke-width="1.600"/><path d="${line(0)}" fill="none" stroke="#6b97ff" stroke-width="2.200" stroke-linejoin="round"/>`;
}
function status(kind, text) { $('conn').firstElementChild.className = 'dot ' + kind; put($('connText'), text); }
let toastT; function toast(m) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 3600); }

/* ---------- live updates ---------- */
let timer, busy = false, ticks = 0, epoch = 0;
async function poll() {
  clearTimeout(timer); if (!S.nas || document.hidden || busy) { if (busy) S.again = true; return; }
  busy = true; const nas = S.nas, mine = epoch;
  try {
    const [tasks, st] = await Promise.all([nas.tasks(), nas.stats().catch(() => null)]); if (nas !== S.nas) return;
    if (mine === epoch) { const was = S.tasks, now = tasks.map(norm); S.tasks = now; if (S.ready) { watchFinish(was, now); if (now.some(t => /finished|seeding/.test(t.status) && was.some(b => b.id === t.id && b.pct < 1))) setTimeout(() => scanTidy(true), 4000); } }
    S.dl = st ? +st.speed_download || 0 : S.tasks.reduce((a, t) => a + t.dl, 0); S.ul = st ? +st.speed_upload || 0 : S.tasks.reduce((a, t) => a + t.ul, 0);
    S.hist.push([S.dl, S.ul]); if (S.hist.length > 60) S.hist.shift(); S.fails = 0; S.ready = true;
    if (S.picked) for (const id of S.picked) if (!S.tasks.some(t => t.id === id)) S.picked.delete(id);
    const away = S.nas.p?.away && Nas.addresses(S.nas.p.away).includes(nas.base); status('ok', S.demo ? 'Sample downloads' : 'Connected' + (away ? ' (away)' : ''));
    if (ticks++ % 40 === 0) slow(nas); render(); if (S.sheet === 'detail') detail(true);
  } catch (e) {
    if (nas !== S.nas) return; S.fails++; S.err = e;
    if (e.auth || e.code === 'cert') { status('bad', e.auth ? 'Sign-in needed' : 'Check NAS certificate'); S.stop = true; if (!S.sheet) signIn(e); }
    else { status(S.fails > 2 ? 'bad' : '', S.fails > 2 ? 'Can’t reach your NAS, retrying' : 'Reconnecting'); if (e.code === 'offline' || e.code === 'notnas') nas.apis = null; if (S.fails > 3) nas.sid = null; }
  } finally { busy = false; clearTimeout(timer); if (S.again) { S.again = false; poll(); } else if (S.nas && !S.stop) timer = setTimeout(poll, S.fails ? Math.min(10000, 700 * 2 ** S.fails / 2) : 2500); }
}
async function slow(nas) {
  const [c, s] = await Promise.allSettled([nas.config(), nas.folders()]); if (nas !== S.nas) return;
  if (c.status === 'fulfilled') S.cfg = c.value;
  if (s.status === 'fulfilled') { S.shares = s.value; const d = (S.cfg?.default_destination || '').split('/')[0], v = (s.value.find(x => x.name === d) || s.value[0])?.additional?.volume_status; if (v) S.vol = { free: +v.freespace, total: +v.totalspace }; }
  hero(); const done = S.tasks.filter(t => /finished|seeding/.test(t.status)).map(t => t.id).sort().join(); if (S.doneSig !== done) { S.doneSig = done; scanTidy(true); }
}
function connect(nas, demo) { S.nas = nas; S.demo = demo; S.stop = false; S.tasks = []; S.hist = []; S.ready = false; S.vol = S.cfg = S.shares = null; S.fails = 0; ticks = 0; S.doneSig = null; TD.items = null; tidyBar(); status('', 'Connecting'); render(); poll(); }
async function run(method, ids, done, extra) {
  if (!ids.length) return; epoch++;
  try { const bad = await S.nas.act(method, ids, extra); toast(bad.length ? (bad.length === ids.length ? (TASK[bad[0].error] || 'The NAS refused that.') : `${ids.length - bad.length} ${done}, ${bad.length} could not be changed`) : ids.length > 1 ? `${ids.length} ${done}` : done[0].toUpperCase() + done.slice(1)); if (bridge && window.webkit) native({ op: 'tap' }); return !bad.length; }
  catch (e) { toast(e.message); return false; } finally { epoch++; poll(); }
}
const can = { pause: t => /downloading|waiting|seeding|hash_checking/.test(t.status), resume: t => /paused|error/.test(t.status) };

/* ---------- selecting several ---------- */
function renderBulk() {
  const sel = S.tasks.filter(t => S.picked.has(t.id)), n = sel.length, b = $('bulk'), all = visible().every(t => S.picked.has(t.id)); b.hidden = false; $('fab').hidden = true;
  const sig = n + '|' + all; if (b.dataset.sig === sig) return; b.dataset.sig = sig;
  b.innerHTML = `<button data-a="all">${icon('check')}${all && n ? 'Clear' : 'All'}</button><button data-a="resume">${icon('play')}Resume</button><button data-a="pause">${icon('pause')}Pause</button><button data-a="move">${icon('folder')}Move</button><button data-a="delete" class="red">${icon('trash')}Remove ${n || ''}</button>`;
}
function selecting(on, id) { S.picked = on ? new Set(id ? [id] : []) : null; $('bulk').hidden = !on; $('bulk').dataset.sig = ''; $('fab').hidden = on || S.view !== 'home'; $('tabbar').hidden = on; render(); }

/* ---------- sheets ---------- */
let lastFocus, backTo;
function sheet(name, title, html, back) {
  if (!S.sheet) lastFocus = document.activeElement; S.sheet = name; backTo = back; $('sheetTitle').textContent = title; $('sheetBody').innerHTML = html; $('sheet').classList.toggle('in', $('sheet').hidden); $('sheetBack').hidden = !back; $('sheet').hidden = $('shade').hidden = false; $('sheet').scrollTop = 0; $('sheetClose').hidden = name === 'signin' && !S.nas; document.body.style.overflow = matchMedia('(min-width:1000px)').matches ? '' : 'hidden'; document.body.classList.add('panel'); $('sheetClose').focus({ preventScroll: true });
}
function closeSheet() { if (S.sheet === 'signin' && !S.nas) return; S.sheet = S.open = null; $('sheet').hidden = $('shade').hidden = true; $('sheetBody').innerHTML = ''; document.body.style.overflow = ''; document.body.classList.remove('panel'); try { lastFocus?.focus({ preventScroll: true }); } catch { } }
const opts = (key, list, val) => `<div class="opts" data-key="${key}">${list.map(([v, n]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${v === val}">${esc(n)}</button>`).join('')}</div>`;
const onOpts = fn => $('sheetBody').querySelectorAll('.opts').forEach(o => o.addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) fn(o.dataset.key, b.dataset.v, o); }));

function filterSheet() {
  const f = S.filter, top = $('sheet').scrollTop, uniq = l => [...new Set(l)].filter(Boolean).sort();
  const folders = uniq(S.tasks.flatMap(t => { const p = t.folder.split('/'); return p.map((_, i) => p.slice(0, i + 1).join('/')); })), types = uniq(S.tasks.map(t => typeName(t.type)));
  sheet('filter', 'Filters', `<h3>Size</h3>${opts('size', SIZES, f.size)}${f.size === 'own' ? `<div class="two"><label class="f">Smallest, GB<input id="fMin" inputmode="decimal" value="${esc(f.min)}" placeholder="0"></label><label class="f">Largest, GB<input id="fMax" inputmode="decimal" value="${esc(f.max)}" placeholder="No limit"></label></div>` : ''}
  <h3>Date added</h3>${opts('age', AGES, f.age)}${f.age === 'own' ? `<div class="two"><label class="f">From<input id="fFrom" type="date" value="${esc(f.from)}"></label><label class="f">To<input id="fTo" type="date" value="${esc(f.to)}"></label></div>` : ''}
  <h3>Progress</h3>${opts('prog', PROG, f.prog)}<h3>Folder</h3>${opts('folder', [['', 'Any folder'], ...folders.map(x => [x, x])], f.folder)}
  ${types.length > 1 || f.type ? `<h3>Type</h3>${opts('type', [['', 'Any type'], ...types.map(x => [x, x])], f.type)}` : ''}<h3>Upload ratio</h3>${opts('ratio', RATIO, f.ratio)}<h3>Activity</h3>${opts('moving', [['', 'Any'], ['1', 'Moving now']], f.moving ? '1' : '')}
  <div class="acts foot"><button class="btn" id="fClear">Clear all</button><button class="btn go" id="fShow"></button></div>`);
  const show = () => { const n = visible().length; $('fShow').textContent = `Show ${n} ${n === 1 ? 'download' : 'downloads'}`; }; show(); $('sheet').scrollTop = top;
  onOpts((k, v) => { setFilter({ [k]: k === 'moving' ? !!v : v }); filterSheet(); });
  for (const [id, k] of [['fMin', 'min'], ['fMax', 'max'], ['fFrom', 'from'], ['fTo', 'to']]) $(id)?.addEventListener('input', e => { setFilter({ [k]: k.startsWith('m') ? e.target.value.replace(',', '.').replace(/[^\d.]/g, '') : e.target.value }); show(); });
  $('fClear').onclick = () => { setFilter({ ...NOFILTER, status: S.filter.status }); filterSheet(); }; $('fShow').onclick = closeSheet;
}
function sortSheet() {
  const s = S.sort, dirs = { name: ['A to Z', 'Z to A'], added: ['Oldest first', 'Newest first'], done: ['Oldest first', 'Newest first'], size: ['Smallest first', 'Largest first'], eta: ['Soonest first', 'Longest first'] }[s.by] || ['Lowest first', 'Highest first'];
  sheet('sort', 'Sort and layout', `<h3>Order</h3>${opts('down', [['0', dirs[0]], ['1', dirs[1]]], s.down ? '1' : '0')}<h3>Row detail</h3>${opts('compact', [['0', 'Full specs'], ['1', 'Compact']], S.compact ? '1' : '0')}<h3>Sort by</h3><div class="menu">${Object.entries(SORTS).map(([k, v]) => `<button data-by="${k}" aria-pressed="${k === s.by}"><span>${v[0]}</span>${k === s.by ? icon('check') : ''}</button>`).join('')}</div>`);
  onOpts((k, v) => { if (k === 'down') { S.sort.down = v === '1'; store.set('sort', S.sort); } else { S.compact = v === '1'; store.set('compact', S.compact); } render(); sortSheet(); });
  $('sheetBody').querySelector('.menu').onclick = e => { const b = e.target.closest('[data-by]'); if (!b) return; S.sort = { by: b.dataset.by, down: !['name', 'eta'].includes(b.dataset.by) }; store.set('sort', S.sort); render(); sortSheet(); };
}

/* one download */
async function detail(refresh, id, tab = 'info') {
  if (!refresh) { S.open = { id, tab, raw: null }; } const o = S.open; if (!o) return; const t0 = S.tasks.find(t => t.id === o.id); if (refresh && !t0) { closeSheet(); return toast('That download was removed'); }
  if (!refresh) { sheet('detail', t0.title, ''); drawDetail(t0); }
  try { const raw = await S.nas.task(o.id); if (S.open !== o || S.sheet !== 'detail') return; o.raw = raw; if (o.tab === 'files' && isBT(norm(raw)) && S.nas.apis?.[F2]) try { o.files = await X.files(o.id); } catch { } if (S.open !== o || S.sheet !== 'detail') return; if (!S.touching) drawDetail(norm(raw)); } catch (e) { if (!refresh) toast(e.message); }
}
function drawDetail(t) {
  const o = S.open, a = o.raw?.additional || {}, d = a.detail || {}, bt = isBT(t), files = a.file || [], pe = a.peer || [];
  const kv = [['Size', size(t.size)], ['Downloaded', size(t.got)], ['Left', size(Math.max(0, t.size - t.got))], ['Time left', span(t.eta)], ['Download speed', speed(t.dl)], ['Upload speed', speed(t.ul)], ['Uploaded', size(t.up)], ...(bt ? [['Ratio', t.ratio.toFixed(2)], ['Seeds connected', t.seeds], ['Peers connected', t.leech], ['Peers known', t.peers || '–'], ['Time seeding', d.seedelapsed > 0 ? span(d.seedelapsed) : '–'], ['Pieces', d.total_pieces > 0 ? `${a.transfer?.downloaded_pieces ?? 0} of ${d.total_pieces}` : '–']] : []), ['Type', typeName(t.type)], ['Added', when(t.added, true)], ['Started', when(+d.started_time, true)], ['Finished', when(t.done, true)], ['Added by', t.raw.username || '–'], ['Folder', t.folder || '–', 1]];
  const row = (h, s) => `<div class="item"><p>${h}</p><p class="hint">${s}</p></div>`, wait = o.raw ? '<p class="hint">Nothing to show.</p>' : '<p class="hint">Loading</p>';
  const body = { info: () => `<dl class="kv">${kv.map(([k, v, w]) => `<div${w ? ' class="w"' : ''}><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${t.uri ? `<button class="btn" style="margin-top:16px;width:100%" data-a="copy">Copy original link</button>` : ''}`, files: () => filesTab(o, t), peers: () => pe.map(p => row(esc(p.address) + ' <span style="color:var(--mut)">' + esc(p.agent) + '</span>', `${Math.round((+p.progress || 0) * 100)}% complete, ↓ ${speed(p.speed_download)}, ↑ ${speed(p.speed_upload)}`)).join('') || wait, trackers: () => trackersTab(o) }[o.tab]();
  const act = can.resume(t) ? ['resume', t.status === 'error' ? 'retry' : 'play', t.status === 'error' ? 'Try again' : 'Resume'] : can.pause(t) ? ['pause', 'pause', 'Pause'] : null;
  $('sheetTitle').textContent = t.title; $('sheetBody').style.setProperty('--c', tint(t));
  const html = `<div class="big"><b>${t.pct === 1 ? 100 : Math.floor(t.pct * 100)}%</b><span>${esc(label(t))}</span></div><span class="bar"><i style="width:${(t.pct * 100).toFixed(1)}%"></i></span><div class="acts">${act ? `<button class="btn go" data-a="${act[0]}">${icon(act[1])}${act[2]}</button>` : ''}<button class="btn" data-a="move">${icon('folder')}Move</button><button class="btn red" data-a="delete">${icon('trash')}Remove</button></div>
  <div class="tabs">${[['info', 'Specs'], ['files', files.length ? `Files ${files.length}` : 'Files'], ...(bt ? [['peers', 'Peers'], ['trackers', 'Trackers']] : [])].map(([k, n]) => `<button data-t="${k}" aria-pressed="${k === o.tab}">${n}</button>`).join('')}</div>${body}`;
  if (o.html !== html) { o.html = html; const foc = document.activeElement?.dataset; const k = foc && (foc.t ? `[data-t="${foc.t}"]` : foc.a ? `[data-a="${foc.a}"]` : ''); $('sheetBody').innerHTML = html; if (k) $('sheetBody').querySelector(k)?.focus({ preventScroll: true }); }
  $('sheetBody').onclick = e => {
    if (S.sheet !== 'detail' || detailTap(e, t)) return; const tab = e.target.closest('[data-t]'), b = e.target.closest('[data-a]'); if (tab) { o.tab = tab.dataset.t; drawDetail(o.raw ? norm(o.raw) : t); if (o.tab === 'files' && !o.files) detail(true); return; } if (!b) return;
    const k = b.dataset.a; if (k === 'pause') run('pause', [t.id], 'paused'); if (k === 'resume') run('resume', [t.id], 'resumed'); if (k === 'delete') removeSheet([t], () => detail(false, t.id)); if (k === 'move') move([t.id], () => detail(false, t.id)); if (k === 'copy') copy(t.uri);
  };
}
async function copy(s) { try { if (window.webkit?.messageHandlers?.nas) await native({ op: 'copy', text: s }); else await navigator.clipboard.writeText(s); toast('Link copied'); } catch { toast('Could not copy the link'); } }

function removeSheet(list, back) {
  const part = list.filter(t => t.pct < 1).length, n = list.length; $('sheetBody').onclick = null;
  sheet('remove', n === 1 ? 'Remove this download?' : `Remove ${n} downloads?`, `<p>${n === 1 ? esc(list[0].title) : esc(list.slice(0, 3).map(t => t.title).join(', ')) + (n > 3 ? ` and ${n - 3} more` : '')}</p><p class="hint">This takes ${n === 1 ? 'it' : 'them'} off the Download Station list. Files that have finished stay on your NAS.</p>${part ? `<p class="hint">${n === 1 ? 'It is' : part + (part === 1 ? ' is' : ' are')} not finished. You can keep what has downloaded so far, or discard it.</p>` : ''}<div class="acts" style="grid-auto-flow:row">${part ? '<button class="btn" id="rKeep">Remove, keep partial files</button><button class="btn red" id="rGo">Remove and discard partial files</button>' : '<button class="btn red" id="rGo">Remove from list</button>'}</div>`, back);
  const go = async force => { closeSheet(); if (S.picked) selecting(false); await run('delete', list.map(t => t.id), 'removed', { force_complete: force }); };
  $('rGo').onclick = () => go('false'); if (part) $('rKeep').onclick = () => go('true');
}

/* folder chooser */
function chooseFolder(title, path, done, back) {
  $('sheetBody').onclick = null; sheet('folder', title, '<p class="hint">Loading folders</p>', back);
  const cur = path, me = S.sheetId = {};
  S.nas.folders(cur).then(l => {
    if (S.sheet !== 'folder' || S.sheetId !== me) return;
    $('sheetBody').innerHTML = `${cur ? `<p class="hint">${esc(cur.slice(1))}</p>` : ''}<div class="menu">${cur ? `<button data-up="1">${icon('back')}<span>Up a level</span></button>` : ''}${l.map(f => `<button data-p="${esc(f.path)}">${icon('folder')}<span>${esc(f.name)}</span>${icon('info')}</button>`).join('')}</div>${l.length ? '' : '<p class="hint">No folders inside this one.</p>'}${cur ? `<div class="acts foot"><button class="btn go" data-use="1">Use this folder</button></div>` : ''}`;
    $('sheetBody').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.use) { $('sheetBody').onclick = null; done(cur.slice(1)); } else if (b.dataset.up) chooseFolder(title, cur.slice(0, cur.lastIndexOf('/')), done, back); else if (b.dataset.p) chooseFolder(title, b.dataset.p, done, back); };
  }).catch(e => {
    if (S.sheet !== 'folder' || S.sheetId !== me) return;
    $('sheetBody').innerHTML = `<p class="hint">The folder list is not available: ${esc(e.message)} You can type the folder instead.</p><label class="f">Folder, starting with the shared folder<input id="typed" placeholder="downloads/iso" autocapitalize="off" autocorrect="off"></label><div class="acts"><button class="btn go" id="useTyped">Use this folder</button></div>`;
    $('useTyped').onclick = () => { const v = $('typed').value.trim().replace(/^\/+|\/+$/g, ''); if (v) done(v); };
  });
}
const move = (ids, back) => chooseFolder(ids.length === 1 ? 'Move to' : `Move ${ids.length} downloads to`, '', async dest => { closeSheet(); if (S.picked) selecting(false); await run('edit', ids, 'moved', { destination: dest }); }, back);

/* add */
const draft = { text: '', files: [], dest: null };
const parseLinks = s => s.split(/\s+/).filter(Boolean).map(x => /^([0-9a-f]{40}|[a-z2-7]{32})$/i.test(x) ? 'magnet:?xt=urn:btih:' + x : x);
const goodLink = x => /^(magnet:\?|https?:\/\/|ftps?:\/\/|sftp:\/\/|ed2k:\/\/)\S+/i.test(x);
function addSheet() {
  if (!S.nas) return; $('sheetBody').onclick = null;
  sheet('add', 'Add download', `<label class="f">Magnet, torrent or web links, one per line<textarea id="aText" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="magnet:?xt=…"></textarea></label><div class="acts">${window.webkit?.messageHandlers?.nas ? '<button class="btn" id="aPaste">Paste</button>' : ''}<button class="btn" id="aPick">${icon('file')}Torrent file</button></div><input id="aFile" type="file" multiple hidden><div class="files" id="aFiles"></div><h3>Save to</h3><div class="menu"><button id="aDest">${icon('folder')}<span></span>${icon('info')}</button></div><p class="err" id="aErr" role="alert"></p><div class="acts foot"><button class="btn go" id="aGo">Start download</button></div>`);
  const T = $('aText'); T.value = draft.text; T.oninput = () => { draft.text = T.value; $('aErr').textContent = ''; };
  const files = () => { $('aFiles').innerHTML = draft.files.map((f, i) => `<button data-i="${i}" aria-label="Remove ${esc(f.name)}">${icon('file')}<span>${esc(f.name)}</span>${icon('x')}</button>`).join(''); }; files();
  $('aFiles').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { draft.files.splice(+b.dataset.i, 1); files(); } };
  $('aDest').querySelector('span').textContent = draft.dest || (S.cfg?.default_destination ? `${S.cfg.default_destination} (default)` : 'Default folder');
  $('aDest').onclick = () => chooseFolder('Save to', '', d => { draft.dest = d; addSheet(); }, addSheet);
  if ($('aPaste')) $('aPaste').onclick = async () => { const r = await native({ op: 'paste' }); if (r.text) { T.value = draft.text = (T.value.trim() ? T.value.trim() + '\n' : '') + r.text.trim(); } else $('aErr').textContent = 'There is no link on the clipboard.'; };
  $('aPick').onclick = () => $('aFile').click();
  $('aFile').onchange = async e => { for (const f of e.target.files) { if (!/\.(torrent|nzb)$/i.test(f.name)) { $('aErr').textContent = `${f.name} is not a torrent file.`; continue; } if (f.size > 2e7) { $('aErr').textContent = `${f.name} is too big to be a torrent file.`; continue; } const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); }); draft.files.push({ name: f.name, size: f.size, data }); } e.target.value = ''; files(); };
  $('aGo').onclick = async () => {
    const links = parseLinks(T.value), bad = links.find(l => !goodLink(l)), err = m => { $('aErr').textContent = m; };
    if (!links.length && !draft.files.length) return err('Paste a link or choose a torrent file first.'); if (bad) return err(`This is not a link Download Station can use: ${bad.slice(0, 60)}`);
    const go = $('aGo'); go.disabled = true; go.textContent = 'Sending to NAS'; let n = 0; epoch++;
    try { while (links.length) { await S.nas.addLink(links[0], draft.dest); links.shift(); n++; draft.text = links.join('\n'); } while (draft.files.length) { await S.nas.addFile(draft.files[0], draft.dest); draft.files.shift(); n++; } draft.text = ''; if (S.sheet === 'add') closeSheet(); toast(n === 1 ? 'Download added' : `${n} downloads added`); }
    catch (e) { if (S.sheet === 'add') { T.value = draft.text; files(); go.disabled = false; go.textContent = 'Start download'; err((n ? `${n} added, then: ` : '') + e.message); } else toast(e.message); } finally { epoch++; poll(); }
  };
}

/* settings, limits, sign-in */
function settings() {
  $('sheetBody').onclick = null; const c = S.cfg, lim = v => +v ? speed(v * 1024) : 'No limit', p = S.nas?.p || {};
  sheet('settings', 'Settings', `<h3>Torrent speed limits</h3><div class="menu"><button data-a="limits"><span>Download</span><small>${c ? lim(c.bt_max_download) : 'Not available'}</small></button><button data-a="limits"><span>Upload</span><small>${c ? lim(c.bt_max_upload) : 'Not available'}</small></button></div><h3>Downloads</h3><div class="menu"><button data-a="dest"><span>Default folder</span><small>${esc(c?.default_destination || 'Not set')}</small></button><button data-a="cleardone"><span>Clear finished from list</span><small>${S.tasks.filter(t => t.status === 'finished').length}</small></button><button data-a="tidy"><span>Tidy up films and TV</span>${icon('info')}</button></div>${moreSettings()}<h3>${S.demo ? 'Sample downloads' : 'Your NAS'}</h3>${S.demo ? `<p class="hint">These downloads are made up, so you can try everything safely.${bridge ? '' : ' Connecting to your NAS works in the iPhone app.'}</p>${bridge ? '<div class="acts"><button class="btn go" data-a="signin">Connect to my NAS</button></div>' : ''}` : `<dl class="kv"><div class="w"><dt>Address in use</dt><dd>${esc(S.nas.base || p.home)}</dd></div><div><dt>Account</dt><dd>${esc(p.user)}</dd></div><div><dt>Free space</dt><dd>${S.vol ? `${size(S.vol.free)} of ${size(S.vol.total)}` : '–'}</dd></div></dl>${/^http:/.test(S.nas.base || '') ? '<p class="hint">This connection is not encrypted. That is usually fine on your own Wi-Fi, but not over the internet.</p>' : ''}<div class="acts"><button class="btn" data-a="signin">Edit</button><button class="btn red" data-a="signout">Sign out</button></div>`}`);
  fillMore();
  $('sheetBody').onclick = async e => {
    const sw = e.target.closest('[data-sw]')?.dataset.sw; if (sw) return flipSwitch(sw);
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; $('sheetBody').onclick = null;
    if (a === 'limits') return limits(); if (a === 'tidy') { closeSheet(); return show('tidy'); } if (a === 'signin') return signIn(); if (a === 'dest') return chooseFolder('Default folder', '', async d => { try { await S.nas.setConfig({ default_destination: d }); S.cfg = { ...S.cfg, default_destination: d }; toast('Default folder changed'); } catch (x) { toast(x.code === 105 ? 'Only a NAS administrator can change this.' : x.message); } settings(); }, settings);
    if (a === 'cleardone') { const l = S.tasks.filter(t => t.status === 'finished'); if (l.length) return removeSheet(l, settings); toast('Nothing finished to clear'); return settings(); }
    if (a === 'signout') { const n = S.nas; S.nas = null; clearTimeout(timer); if (n.sid) n.send(n.base, n.apis['SYNO.API.Auth'].path, { api: 'SYNO.API.Auth', version: 1, method: 'logout', session: 'DownloadStation', _sid: n.sid }).catch(() => { }); await native({ op: 'forget' }); S.tasks = []; S.ready = false; S.hist = []; S.dl = S.ul = 0; status('', 'Not connected'); render(); signIn(); }
  };
}
function limits() {
  const c = S.cfg || {}, v = x => +x ? String(+(x * 1024 / 1e6).toFixed(2)) : ''; $('sheetBody').onclick = null;
  sheet('limits', 'Torrent speed limits', `<p class="hint">Leave a box empty for no limit. This changes the limit for everyone using this NAS.</p><div class="two"><label class="f">Download, MB/s<input id="lD" inputmode="decimal" placeholder="No limit" value="${v(c.bt_max_download)}"></label><label class="f">Upload, MB/s<input id="lU" inputmode="decimal" placeholder="No limit" value="${v(c.bt_max_upload)}"></label></div><p class="err" id="lE" role="alert"></p><div class="acts"><button class="btn go" id="lGo">Save limits</button></div>`, settings);
  $('lGo').onclick = async () => {
    const num = id => { const s = $(id).value.trim().replace(',', '.'); if (!s) return 0; const n = Number(s); return isFinite(n) && n >= 0 ? (n ? Math.max(1, Math.round(n * 1e6 / 1024)) : 0) : NaN; }, d = num('lD'), u = num('lU');
    if (isNaN(d) || isNaN(u)) { $('lE').textContent = 'Enter a number, such as 5 or 2.5.'; return; }
    try { await S.nas.setConfig({ bt_max_download: d, bt_max_upload: u }); S.cfg = { ...S.cfg, bt_max_download: d, bt_max_upload: u }; toast('Speed limits saved'); settings(); } catch (e) { $('lE').textContent = e.code === 105 ? 'Only a NAS administrator can change speed limits.' : e.message; }
  };
}
function signIn(problem) {
  $('sheetBody').onclick = null; const p = S.nas && !S.demo ? S.nas.p : {};
  sheet('signin', 'Connect to your NAS', `<form id="sf"><label class="f">Home address<input id="sHome" value="${esc(p.home)}" placeholder="192.168.1.20" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="url"></label>${isApp() ? '<div class="acts"><button class="btn" type="button" id="sScan">Find my NAS on this Wi-Fi</button></div><div id="sFound"></div>' : ''}<label class="f" style="margin-top:12px">Away address, optional<input id="sAway" value="${esc(p.away)}" placeholder="nas.example.com or Tailscale address" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="url"></label><label class="f">DSM username<input id="sUser" value="${esc(p.user)}" autocapitalize="off" autocorrect="off" autocomplete="username"></label><label class="f">DSM password<input id="sPass" type="password" value="${esc(p.pass)}" autocomplete="current-password"></label><label class="f" id="sOtpBox" hidden>2-step code<input id="sOtp" inputmode="numeric" autocomplete="one-time-code"></label><div id="sCert"></div><p class="err" id="sErr" role="alert"></p><div class="acts foot"><button class="btn go" id="sGo" type="submit">Connect</button></div></form><p class="hint">Your sign-in is saved only in this iPhone’s Keychain.</p>${S.nas ? '' : '<div class="acts"><button class="btn" id="sDemo">Try with sample downloads</button></div>'}`);
  const fail = e => {
    $('sErr').textContent = e.code === 'cert' ? '' : e.message; if (e.code === 403 || e.code === 404) { $('sOtpBox').hidden = false; $('sOtp').value = ''; $('sOtp').focus(); }
    $('sCert').innerHTML = e.code === 'cert' ? `<h3>${e.changed ? 'The NAS certificate has changed' : 'Is this your NAS?'}</h3><p class="hint">${e.changed ? `${esc(e.host)} is showing a different security certificate from the one you trusted. That is normal if you renewed it. If you did not, stop here.` : `${esc(e.host)} uses a security certificate that Apple cannot check. That is normal for a NAS on your own network.`}</p><p class="fp">${esc(e.fingerprint)}</p><div class="acts"><button type="button" class="btn" id="sTrust">Trust this certificate</button></div>` : '';
    if ($('sTrust')) $('sTrust').onclick = async () => { await native({ op: 'trust', host: e.host, fingerprint: e.fingerprint }); $('sCert').innerHTML = ''; $('sf').requestSubmit(); };
  };
  if (problem) fail(problem);
  if ($('sScan')) $('sScan').onclick = scan;
  if ($('sDemo')) $('sDemo').onclick = () => { startDemo(); closeSheet(); };
  $('sf').onsubmit = async ev => {
    ev.preventDefault(); const v = id => $(id).value.trim(), go = $('sGo'), err = m => { $('sErr').textContent = m; }; if (!v('sHome') && !v('sAway')) return err('Enter your NAS address.'); if (!v('sUser') || !$('sPass').value) return err('Enter your DSM username and password.');
    const np = { home: v('sHome'), away: v('sAway'), user: v('sUser'), pass: $('sPass').value, device: p.user === v('sUser') ? p.device : '' }, nas = new Nas(np); go.disabled = true; go.textContent = 'Connecting'; err('');
    try { await nas.login(v('sOtp')); await native({ op: 'save', value: JSON.stringify(np) }); connect(nas, false); closeSheet(); if (draft.pending) { draft.pending = false; addSheet(); } }
    catch (e) { fail(e); } finally { go.disabled = false; go.textContent = 'Connect'; }
  };
}
function startDemo() { connect(new Nas({}, window.makeNas()), true); }

/* ---------- wiring ---------- */
$('fab').innerHTML = icon('plus'); $('btnSettings').innerHTML = icon('gear'); $('btnFilter').innerHTML = icon('filter'); $('btnSort').innerHTML = icon('sort'); $('icSearch').innerHTML = icon('search'); $('sheetClose').innerHTML = icon('x'); $('sheetBack').innerHTML = icon('back'); $('btnPauseAll').innerHTML = icon('pause');
$('fab').onclick = addSheet; $('btnFilter').onclick = filterSheet; $('btnSort').onclick = sortSheet; $('sheetClose').onclick = $('shade').onclick = closeSheet; $('sheetBack').onclick = () => { $('sheetBody').onclick = null; backTo?.(); };
$('btnSettings').onclick = () => S.nas ? settings() : signIn(); $('conn').onclick = () => { if (S.stop || !S.nas) return signIn(S.err); settings(); };
$('btnPauseAll').onclick = () => { if (!S.nas) return; const k = $('btnPauseAll').dataset.m === 'pause' ? 'pause' : 'resume', ids = S.tasks.filter(k === 'pause' ? can.pause : t => t.status === 'paused').map(t => t.id); ids.length ? run(k, ids, k === 'pause' ? 'paused' : 'resumed') : toast('Nothing to change'); };
$('btnSelect').onclick = () => selecting(!S.picked); $('q').oninput = e => { S.q = e.target.value; render(); };
$('chips').onclick = e => { const b = e.target.closest('[data-k]'); if (b) setFilter({ status: b.dataset.k }); }; $('pills').onclick = e => { const b = e.target.closest('[data-k]'); if (b) clearOne(b.dataset.k); };
$('empty').onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (a === 'add') addSheet(); if (a === 'clear') { S.q = $('q').value = ''; setFilter({ ...NOFILTER }); } };
$('bulk').onclick = e => {
  const a = e.target.closest('[data-a]')?.dataset.a, sel = S.tasks.filter(t => S.picked.has(t.id)); if (!a) return; if (a === 'all') { const v = visible(); S.picked = v.every(t => S.picked.has(t.id)) ? new Set() : new Set(v.map(t => t.id)); return render(); }
  if (!sel.length) return toast('Choose at least one download'); if (a === 'delete') return removeSheet(sel); if (a === 'move') return move(sel.map(t => t.id)); const ok = sel.filter(can[a]); if (!ok.length) return toast(`None of these can be ${a}d`); selecting(false); run(a, ok.map(t => t.id), a + 'd');
};
let hold; const list = $('list');
list.addEventListener('pointerdown', e => { hold = null; const r = e.target.closest('.row'); S.touching = true; if (r && !S.picked && !e.target.closest('.do')) hold = setTimeout(() => { hold = 'fired'; if (window.webkit?.messageHandlers?.nas) native({ op: 'tap' }); selecting(true, r.dataset.id); }, 480); });
const endHold = () => { S.touching = false; if (hold !== 'fired') { clearTimeout(hold); hold = null; } }; for (const n of ['pointerup', 'pointercancel']) addEventListener(n, endHold); addEventListener('scroll', () => { if (hold !== 'fired') { clearTimeout(hold); hold = null; } }, { passive: true }); $('sheet').addEventListener('pointerdown', () => { S.touching = true; }); list.addEventListener('contextmenu', e => e.preventDefault());
list.onclick = e => {
  const r = e.target.closest('.row'); if (!r) return; if (hold === 'fired') { hold = null; return; } const id = r.dataset.id, d = e.target.closest('.do');
  if (S.picked) { S.picked.has(id) ? S.picked.delete(id) : S.picked.add(id); return render(); } if (d) return run(d.dataset.a === 'pause' ? 'pause' : 'resume', [id], d.dataset.a === 'pause' ? 'paused' : 'resumed'); if (e.target.closest('.main')) detail(false, id);
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') S.sheet ? closeSheet() : S.picked && selecting(false); if (e.key === 'Tab' && S.sheet) { const f = [...$('sheet').querySelectorAll('button,input,textarea,select')].filter(x => x.offsetParent && !x.disabled); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.nas && !S.stop) poll(); }); const ro = new ResizeObserver(drawGraph); ro.observe($('graph'));

/* links and torrent files opened from other apps */
window.receive = m => { if (m.page) { S.page = m.page; return drawWeb(); } if (m.site) return saveSite(m.site); if (S.view !== 'home') S.view === 'web' || show('home'); if (m.link) draft.text = (draft.text.trim() ? draft.text.trim() + '\n' : '') + m.link; if (m.file) draft.files.push(m.file); if (S.nas) addSheet(); else draft.pending = true; };
wireMore();
(async () => {
  if (!bridge) return startDemo();
  const r = await native({ op: 'load' }); S.live = r.live; let p; try { p = JSON.parse(r.value); } catch { }
  if (p) { connect(new Nas(p), false); if (draft.pending) { draft.pending = false; addSheet(); } } else { status('', 'Not connected'); render(); signIn(); if (r.demo) { startDemo(); closeSheet(); if (r.view) show(r.view); if (r.page) browse(r.page); } }
  native({ op: 'ready' });
})();
