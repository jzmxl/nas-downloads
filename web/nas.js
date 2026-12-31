'use strict';
/* Home: the NAS drawn as it stands, with each drive's health, then storage,
   processor, memory, network, temperature, downloads and who is connected. */
const CORE = 'SYNO.Core.', UTIL = CORE + 'System.Utilization', STORE = 'SYNO.Storage.CGI.Storage', SYS = CORE + 'System', CONN = CORE + 'CurrentConnection', FINFO = 'SYNO.FileStation.Info', UPG = CORE + 'Upgrade.Server';
const N = { hist: [], open: null };
const freshNas = () => { Object.assign(N, { info: null, dsm: null, util: null, store: null, conns: null, update: null, host: '', manager: null, denied: false, hist: [], open: null, sig: '', seen: false }); if (S.demo && S.nas?.demo) N.hist = S.nas.demo.past(); };
const has = api => !!S.nas?.apis?.[api];
const OKAY = /^(normal|initialized|not_use|not_used|sys_partition_normal|safe|passed|background|scrubbing|deleting|creating|repairing|expanding|none|)$/i;
const VSTAT = { normal: 'Healthy', background: 'Healthy, checking data', scrubbing: 'Healthy, checking data', degrade: 'Degraded', degraded: 'Degraded', crashed: 'Crashed', attention: 'Needs attention', warning: 'Needs attention', read_only: 'Read-only', repairing: 'Repairing', expanding: 'Expanding', creating: 'Being created' };
const words = s => { s = String(s || '').replace(/_/g, ' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : '–'; };
const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;
const uptime = i => { const m = /^(\d+):(\d+)/.exec(i?.up_time || ''); return m ? +m[1] * 3600 + +m[2] * 60 : +i?.uptime || 0; };
const diskBad = d => { const st = String(d.status || ''), sm = String(d.smart_status || ''); if (/crash|fail|critical|damage/i.test(st + sm)) return 2; return !OKAY.test(st) || !OKAY.test(sm) || d.exceed_bad_sector_thr || d.below_remain_life_thr ? 1 : 0; };
const tempOf = d => +d.temp > 0 ? +d.temp : null;

/* ---------- drives into bays ---------- */
function bayPlan() {
  const l = (N.store?.disks || []).filter(d => !/usb/i.test(d.diskType || d.container?.type || '')), m2 = d => /nvme|m\.?2|cache/i.test([d.id, d.name, d.longName].join(' ')), ext = d => +d.container?.order > 0;
  const main = l.filter(d => !m2(d) && !ext(d)), num = (d, i) => +(/(\d+)\s*$/.exec(d.name || '') || [])[1] || +d.num_id || i + 1, slots = main.map((d, i) => [num(d, i), d]), top = Math.max(0, ...slots.map(x => x[0]));
  let n = +N.store?.env?.bay_number || main.length; if (l.some(ext) || n > 24) n = top; n = Math.max(n, top, 1); const units = new Map(); for (const d of l.filter(ext)) units.set(d.container.str || 'Expansion', [...(units.get(d.container.str || 'Expansion') || []), d]);
  return { main: Array.from({ length: Math.min(n, 24) }, (_, i) => slots.find(s => s[0] === i + 1)?.[1] || null), m2: l.filter(m2), units: [...units] };
}
const vols = () => (N.store?.volumes || []).map(v => ({ id: v.id, name: v.vol_desc || words(v.id || v.vol_path).replace(/(\D)(\d)/, '$1 $2').replace(/ +/g, ' '), total: +v.size?.total || 0, used: +v.size?.used || 0, status: v.status, raid: v.device_type, fs: v.fs_type })).filter(v => v.total);
function volList() {
  const v = vols(); if (v.length) return v; const seen = new Map();
  for (const s of S.shares || []) { const x = s.additional?.volume_status; if (x?.totalspace) seen.set(x.totalspace + '|' + x.freespace, { id: 'v' + seen.size, name: seen.size ? 'Storage ' + (seen.size + 1) : 'Storage', total: +x.totalspace, used: x.totalspace - x.freespace, status: '' }); } return [...seen.values()];
}
const RAID = { shr: 'SHR', shr_without_disk_protect: 'SHR, no drive to spare', shr_with_1_disk_protect: 'SHR, survives 1 drive failing', shr_with_2_disk_protect: 'SHR, survives 2 drives failing', basic: 'Basic, no drive to spare', raid_1: 'RAID 1', raid_5: 'RAID 5', raid_6: 'RAID 6', raid_10: 'RAID 10', raid_0: 'RAID 0, no drive to spare', raid_linear: 'JBOD, no drive to spare' };

/* worst thing first, in one plain sentence */
function verdict() {
  const d = N.store?.disks || [], bad = d.filter(x => diskBad(x) === 2), warn = d.filter(x => diskBad(x) === 1), v = volList(), sick = v.find(x => !OKAY.test(x.status || '')), full = v.find(x => x.used / x.total >= .9), hot = N.info?.temperature_warning || N.dsm?.temperature_warn;
  if (!S.nas) return ['Not connected yet', '']; if (S.fails > 2) return ['Can’t reach your NAS right now', 'bad']; if (bad.length) return [`${bad[0].name} has failed`, 'bad']; if (sick) return [`${sick.name}: ${(VSTAT[sick.status] || words(sick.status)).toLowerCase()}`, /crash/.test(sick.status) ? 'bad' : 'warn'];
  if (warn.length) return [`${warn[0].name} needs attention`, 'warn']; if (hot) return ['Running too hot', 'bad']; if (full) return [`${full.name} is ${Math.round(full.used / full.total * 100)}% full`, 'warn'];
  if (d.length) return [d.length === 1 ? 'Your drive is healthy' : `All ${d.length} drives are healthy`, '']; if (N.denied) return ['Sign in with an administrator account to see drive health', '']; return [S.ready || N.util ? 'Up and running' : 'Checking on it', ''];
}

/* ---------- screen ---------- */
const ring = (pct, r = 40, c) => { const L = 2 * Math.PI * r; return `<svg class="ring" viewBox="0 0 92 92" aria-hidden="true"${c ? ` style="--c:${c}"` : ''}><circle cx="46" cy="46" r="${r}"/><circle class="v" cx="46" cy="46" r="${r}" stroke-dasharray="${L.toFixed(1)}" stroke-dashoffset="${(L * (1 - Math.max(.004, Math.min(1, pct)))).toFixed(1)}"/></svg>`; };
const setRing = (el, pct) => { const c = el?.querySelector('.v'); if (c) c.style.strokeDashoffset = (c.getAttribute('stroke-dasharray') * (1 - Math.max(.004, Math.min(1, pct)))).toFixed(1); };
function bayHtml(d, i) {
  if (!d) return '<div class="bay none">Empty</div>'; const b = diskBad(d), t = tempOf(d), cap = size(d.size_total).split(' ');
  return `<button class="bay${b ? b === 2 ? ' bad' : ' warn' : ''}" data-d="${esc(d.id)}" aria-expanded="${N.open === d.id}" aria-label="${esc(d.name || 'Drive ' + (i + 1))}, ${size(d.size_total)}, ${b ? 'needs attention' : 'healthy'}${t ? `, ${t} degrees` : ''}"><span class="led"><i></i><i></i></span><span><b>${cap[0].replace(/\.\d+/, x => +x >= .05 ? x : '')} ${cap[1] || ''}</b><small>${t ? t + '°' : isSsd(d) ? 'SSD' : '–'}</small></span></button>`;
}
const isSsd = d => d.isSsd === true || d.is_ssd === true || /ssd|nvme/i.test([d.diskType, d.id, d.model].join(' '));
function drawNas() {
  if (S.view !== 'nas') return; const v = $('v-nas'), plan = bayPlan(), vl = volList(), sig = JSON.stringify([plan.main.map(d => d && [d.id, diskBad(d), d.temp, d.size_total]), plan.m2.map(d => [d.id, diskBad(d), d.temp]), plan.units.map(u => u[1].map(d => [d.id, diskBad(d), d.temp])), vl.map(x => [x.id, x.status]), !!N.util, !!N.conns, N.denied, !!S.nas]);
  if (N.sig !== sig) {
    N.sig = sig; const n = plan.main.length, box = plan.main.some(Boolean) || N.store;
    v.innerHTML = `<h1 id="nName"></h1><p class="lede" id="nSay"></p>
    <div class="stage"><div class="nas"><div class="bays${n < 3 ? ' wide' : n > 5 ? ' many' : ''}">${box ? plan.main.map(bayHtml).join('') : '<div class="bay none">Drives show here</div>'}</div>${plan.m2.length ? `<div class="m2">${plan.m2.map(bayHtml).join('')}</div>` : ''}<div class="lip"><b id="nModel"></b><span><i></i>Status</span><span><i id="nLan"></i>LAN</span><button class="power" id="nPower" aria-label="Power"></button></div></div>
    ${plan.units.map(([name, l]) => `<div class="nas" style="margin-top:22px"><div class="bays many" style="height:120px">${l.map(bayHtml).join('')}</div><div class="lip"><b>${esc(name)}</b></div></div>`).join('')}</div>
    <div class="drawer" id="nDrive"><div></div></div>
    <div class="grid">${vl.length ? `<button class="card w2" id="nVols">${vl.map((x, i) => `<div class="vol" data-i="${i}"><span class="face">${ring(0, 40, x.used / x.total >= .9 ? 'var(--amber)' : '')}<b class="num" data-pct></b></span><span><h2>${esc(x.name)}</h2><p class="num big1" data-free></p><p data-of></p></span></div>`).join('')}</button>` : ''}
    ${N.util ? `<button class="card small" id="nCpu"><h2 class="cap">Processor</h2><div class="dial" id="nDial" role="img"></div><p class="dialV num"><span id="nCpuV"></span><small>%</small></p></button><button class="card small" id="nMem"><h2 class="cap">Memory</h2><span class="num"><span id="nMemV"></span><small class="unit">%</small></span><div class="cells" id="nCells" aria-hidden="true">${'<i></i>'.repeat(50)}</div><p class="key"><span style="--k:var(--ink)">Apps</span><span style="--k:var(--dim)">Cache</span></p></button>
    <section class="card w2"><div class="netTop"><div><h2 class="cap"><em style="--k:var(--blue)"></em>Coming in</h2><p class="num"><span id="nRx"></span><small class="unit" id="nRxU"></small></p></div><div><h2 class="cap"><em style="--k:var(--ink)"></em>Going out</h2><p class="num"><span id="nTx"></span><small class="unit" id="nTxU"></small></p></div></div><canvas class="dots" id="nNet" role="img" aria-label="Network traffic over the last few minutes"></canvas></section>` : ''}
    <section class="card w2 now" id="nDl"><div><h2 id="nDlT"></h2><p id="nDlS"></p></div><button class="round" id="nDlB" aria-label="Pause all"></button><span class="bar" style="grid-column:1/-1"><i id="nDlF"></i></span></section>
    ${N.util || N.info || N.dsm ? `<section class="card small"><h2 class="cap">Temperature</h2><span class="num"><span id="nTemp"></span><small class="unit">°C</small></span><div class="scale"><i id="nTempI"></i></div><p class="key" id="nUp"></p></section>` : ''}
    ${N.conns ? '<button class="card small" id="nConn"><h2 class="cap">Connected now</h2><div class="faces" id="nFaces"></div><p class="key" id="nWho"></p></button>' : ''}</div>
    ${N.denied && !N.store ? '<div class="empty"><h2>Limited view</h2><p>Your account can use files and downloads, but Synology only shows drive health and system readings to administrators.</p><button class="btn" id="nSign">Change account</button></div>' : ''}`;
    $('nPower').innerHTML = icon('power'); $('nPower').onclick = () => { show('system'); powerSheet(); }; v.onclick = nasTap; if (N.open) openBay(N.open, true);
    const stage = v.querySelector('.stage'); if (!N.seen && plan.main.some(Boolean)) { N.seen = true; v.querySelectorAll('.bay').forEach((b, i) => move(b, [{ transform: 'translateY(-16px) scale(1.080)', opacity: 0 }, { opacity: 1, offset: .2 }, { transform: 'none', opacity: 1 }], 'bounce', { delay: 60 + i * 55, fill: 'backwards' })); } void stage;
  }
  fillNas();
}
function fillNas() {
  if (S.view !== 'nas' || !$('nName')) return; const u = N.util, i = N.info || {}, vl = volList(), [say, kind] = verdict();
  put($('nName'), N.host || i.model || N.dsm?.model || (S.nas ? 'Your NAS' : 'Drivebay')); put($('nSay'), say); $('nSay').className = 'lede ' + kind; put($('nModel'), [i.model || N.dsm?.model, plainDsm()].filter(Boolean).join(', ') || 'Synology NAS'); $('nLan').style.background = S.fails ? 'var(--amber)' : '';
  $('v-nas').querySelectorAll('.vol').forEach(el => { const x = vl[+el.dataset.i]; if (!x) return; const p = x.used / x.total; setRing(el, p); roll(el.querySelector('[data-pct]'), Math.round(p * 100) + '%'); roll(el.querySelector('[data-free]'), size(x.total - x.used)); put(el.querySelector('[data-of]'), `free of ${size(x.total)}${x.status && x.status !== 'normal' ? `. ${VSTAT[x.status] || words(x.status)}` : ''}`); });
  if (u && $('nDial')) {
    const cpu = cpuOf(u), m = memOf(u), net = netOf(u); dial($('nDial'), cpu / 100, `Processor ${cpu}%`); roll($('nCpuV'), cpu); roll($('nMemV'), m.used); const a = Math.round(m.used / 2), c = Math.round((m.used + m.cache) / 2); [...$('nCells').children].forEach((d, k) => { const cls = k < a ? 'a' : k < c ? 'c' : ''; if (d.className !== cls) d.className = cls; });
    const [r, ru] = speed(net.rx).split(' '), [t, tu] = speed(net.tx).split(' '); roll($('nRx'), r); put($('nRxU'), ' ' + ru); roll($('nTx'), t); put($('nTxU'), ' ' + tu); dots($('nNet'), N.hist, { grid: true });
    for (const d of u.disk?.disk || []) { const el = $('v-nas').querySelector(`.bay[data-d="${CSS.escape(d.device)}"] .led i+i`); if (el) { const b = (+d.read_byte || 0) + (+d.write_byte || 0); el.style.opacity = b < 2e4 ? .16 : Math.min(1, .45 + (+d.utilization || 0) / 60); if (b >= 2e4 && !calm.matches) el.animate([{ opacity: .15 }, { opacity: 1 }, { opacity: .3 }, { opacity: 1 }, { opacity: .2 }], { duration: 2400, easing: 'steps(6)', iterations: 1 }); } }
    if (N.open) liveDrive();
  }
  const live = S.tasks.filter(t => t.dl > 0), busy = S.tasks.filter(t => /downloading|waiting|hash_checking/.test(t.status)), got = busy.reduce((s, t) => s + t.got, 0), all = busy.reduce((s, t) => s + t.size, 0), pct = all ? got / all : 1, dlOn = has('SYNO.DownloadStation.Task') || !S.nas?.apis;
  put($('nDlT'), !dlOn ? 'Download Station is not installed' : live.length === 1 ? live[0].title : live.length ? plural(live.length, 'download') + ' running' : busy.length ? `${busy.length} waiting` : S.tasks.length ? 'Downloads all done' : 'No downloads'); put($('nDlS'), live.length ? `${speed(S.dl || 0)}, ${span(Math.max(...live.map(t => t.eta)))} left` : S.tasks.length ? `${plural(S.tasks.filter(t => t.pct === 1).length, 'finished')}`.replace('finisheds', 'finished') : dlOn ? 'Add one from the Downloads tab' : 'Install it from Package Center on your NAS');
  $('nDlF').style.width = (busy.length ? pct * 100 : 0).toFixed(1) + '%'; $('nDlF').parentNode.hidden = !busy.length; $('nDlB').hidden = !S.tasks.length; const mode = S.tasks.some(can.pause) ? 'pause' : 'play', k = busy.length || S.tasks.some(t => t.status === 'paused') ? mode : 'down'; if ($('nDlB').dataset.m !== k) { $('nDlB').dataset.m = k; $('nDlB').innerHTML = icon(k); $('nDlB').setAttribute('aria-label', { pause: 'Pause all', play: 'Resume all', down: 'Open downloads' }[k]); }
  if ($('nTemp')) { const t = +i.sys_temp || +N.dsm?.temperature || Math.max(0, ...(N.store?.disks || []).map(d => tempOf(d) || 0)), warn = i.temperature_warning || i.sys_tempwarn; roll($('nTemp'), t || '–'); $('nTempI').style.left = `${Math.max(0, Math.min(1, (t - 15) / 60)) * 100}%`; $('nTempI').style.setProperty('--c', warn || t >= 65 ? 'var(--red)' : ''); const up = uptime(i) || uptime(N.dsm); put($('nUp'), up ? 'Up for ' + span(up) : ''); }
  if ($('nFaces')) { const w = who(), sig = w.map(x => x[0]).join(); if ($('nFaces').dataset.sig !== sig) { $('nFaces').dataset.sig = sig; $('nFaces').innerHTML = w.slice(0, 3).map(([n]) => `<i>${esc(n.slice(0, 1).toUpperCase())}</i>`).join('') + (w.length > 3 ? `<i>+${w.length - 3}</i>` : '') || '<p class="key">Nobody</p>'; } put($('nWho'), w.length ? `${plural(w.length, 'person', 'people')}, ${plural(N.conns.length, 'connection')}` : 'Just this app'); }
}
const who = () => { const m = new Map(); for (const c of N.conns || []) if (c.who) m.set(c.who, (m.get(c.who) || 0) + 1); return [...m]; };
const plainDsm = () => { const s = N.dsm?.version_string || N.info?.firmware_ver || ''; const m = /DSM\s*([\d.]+)/.exec(s); return m ? 'DSM ' + m[1] : ''; };
const cpuOf = u => Math.min(100, (+u.cpu?.user_load || 0) + (+u.cpu?.system_load || 0) + (+u.cpu?.other_load || 0));
const memOf = u => { const m = u.memory || {}, tot = +m.total_real || +m.memory_size || 1; return { used: Math.round(+m.real_usage || 0), cache: Math.min(100 - (+m.real_usage || 0), Math.round(((+m.cached || 0) + (+m.buffer || 0)) / tot * 100)), total: tot * 1024, swap: +m.swap_usage || 0 }; };
const netOf = u => { const t = (u.network || []).find(x => x.device === 'total') || (u.network || [])[0] || {}; return { rx: +t.rx || 0, tx: +t.tx || 0 }; };

function nasTap(e) {
  const b = e.target.closest('.bay[data-d]'); if (b) return openBay(N.open === b.dataset.d ? null : b.dataset.d); if (e.target.closest('#nSign')) return signIn();
  if (e.target.closest('#nDlB')) { const m = $('nDlB').dataset.m; return m === 'down' ? showDl('queue') : pauseAll(); } if (e.target.closest('#nDl')) return showDl('queue'); if (e.target.closest('#nVols')) return volSheet(); if (e.target.closest('#nCpu')) return loadSheet('cpu'); if (e.target.closest('#nMem')) return loadSheet('mem'); if (e.target.closest('#nConn')) { show('system'); return openSys('conns'); }
}
function openBay(id, quiet) {
  N.open = id; const v = $('v-nas'); v.querySelectorAll('.bay[data-d]').forEach(b => b.setAttribute('aria-expanded', b.dataset.d === id)); const box = $('nDrive'), d = (N.store?.disks || []).find(x => x.id === id); if (!quiet) haptic(id ? 'medium' : 'light');
  if (!d) { box.classList.remove('open'); return; } const b = diskBad(d), pool = (N.store.storagePools || []).find(p => p.disks?.includes(d.id));
  box.firstChild.innerHTML = `<section class="card"><h2 style="font-size:1.120rem;font-weight:600">${esc(d.longName || d.name)}</h2><p class="lede ${b ? b === 2 ? 'bad' : 'warn' : ''}">${b ? b === 2 ? 'This drive has failed. Replace it as soon as you can.' : d.exceed_bad_sector_thr ? 'Too many bad sectors. Plan to replace it.' : d.below_remain_life_thr ? 'Near the end of its life. Plan to replace it.' : `Status: ${words(OKAY.test(d.status) ? d.smart_status : d.status)}` : 'Healthy'}</p><dl class="kv" style="margin-top:8px">${[['Size', size(d.size_total)], ['Temperature', tempOf(d) ? tempOf(d) + ' °C' : '–'], ['Reading', '–', 'dR'], ['Writing', '–', 'dW'], ['Kind', [/nvme/i.test(d.id) ? 'NVMe' : d.diskType, isSsd(d) ? 'SSD' : 'hard drive'].filter(Boolean).join(' ')], ['SMART check', OKAY.test(d.smart_status || '') ? 'Passed' : words(d.smart_status)], ...(d.remain_life?.value > 0 || +d.remain_life > 0 ? [['Life left', (d.remain_life?.value || d.remain_life) + '%']] : []), ...(pool ? [['Used in', words(pool.id || 'storage pool').replace('Reuse', 'Storage pool').replace(/(\D)(\d+)$/, '$1$2')]] : []), ['Model', [d.vendor, d.model].filter(Boolean).map(x => String(x).trim()).join(' '), '', 1]].map(([k, x, i, w]) => `<div${w ? ' class="w"' : ''}><dt>${k}</dt><dd${i ? ` id="${i}"` : ''}>${esc(x)}</dd></div>`).join('')}</dl></section>`;
  liveDrive(); requestAnimationFrame(() => box.classList.add('open'));
}
function liveDrive() { const d = (N.util?.disk?.disk || []).find(x => x.device === N.open || x.device === N.store?.disks?.find(y => y.id === N.open)?.device?.replace('/dev/', '')); if (d && $('dR')) { put($('dR'), speed(+d.read_byte || 0)); put($('dW'), speed(+d.write_byte || 0)); } }
function volSheet() {
  sheet('vols', 'Storage', volList().map(v => `<h3>${esc(v.name)}</h3><div class="big"><b>${size(v.total - v.used)}</b><span style="color:var(--mut)">free of ${size(v.total)}</span></div><span class="bar" style="--c:${v.used / v.total >= .9 ? 'var(--amber)' : 'var(--ink)'}"><i style="width:${(v.used / v.total * 100).toFixed(1)}%"></i></span><dl class="kv">${[['Used', size(v.used)], ['State', VSTAT[v.status] || words(v.status || 'normal')], ['Protection', RAID[v.raid] || (v.raid ? words(v.raid) : '–')], ['File system', v.fs || '–']].map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`).join('') + (S.shares?.length ? `<h3>Shared folders</h3><div class="menu">${S.shares.map(s => `<button data-p="${esc(s.path)}">${folderIcon(s.name)}<span>${esc(s.name)}</span>${icon('info')}</button>`).join('')}</div>` : ''));
  $('sheetBody').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { closeSheet(); openInFiles(b.dataset.p); } };
}
async function loadSheet(k) {
  const u = N.util; if (!u) return; const m = memOf(u), gb = kb => size(kb * 1024), i = N.info || {};
  const facts = k === 'cpu' ? [['Apps', `${+u.cpu.user_load || 0}%`], ['System', `${+u.cpu.system_load || 0}%`], ['Waiting on drives', `${+u.cpu.other_load || 0}%`], ['Load, 1 minute', ((+u.cpu['1min_load'] || 0) / 100).toFixed(2)], ['Load, 5 minutes', ((+u.cpu['5min_load'] || 0) / 100).toFixed(2)], ['Load, 15 minutes', ((+u.cpu['15min_load'] || 0) / 100).toFixed(2)], ['Chip', [i.cpu_vendor, i.cpu_family, i.cpu_series].filter(Boolean).join(' ') || '–', 1], ['Cores', i.cpu_cores || '–'], ['Speed', i.cpu_clock_speed ? (i.cpu_clock_speed / 1000).toFixed(1) + ' GHz' : '–']] : [['In use', m.used + '%'], ['Cache', gb(+u.memory.cached + +u.memory.buffer || 0)], ['Total', gb(+u.memory.total_real || +u.memory.memory_size)], ['Free', gb(+u.memory.avail_real || 0)], ['Swap in use', m.swap + '%'], ['Swap size', gb(+u.memory.total_swap || 0)]];
  sheet('load', k === 'cpu' ? 'Processor' : 'Memory', `<dl class="kv">${facts.map(([a, b, w]) => `<div${w ? ' class="w"' : ''}><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl><h3>Working hardest</h3><div id="lTop"><i class="spin"></i></div>`);
  try { const r = await S.nas.call(SYS + '.Process', 'list', {}, null, 1), l = (r.process || r.items || []).map(p => ({ name: p.command || p.name || '?', cpu: +p.cpu || 0, mem: (+p.mem || 0) * 1024 })); const key = k === 'cpu' ? 'cpu' : 'mem'; l.sort((a, b) => b[key] - a[key]); if ($('lTop')) $('lTop').innerHTML = l.slice(0, 8).map(p => `<div class="item" style="display:flex;justify-content:space-between;gap:12px"><p>${esc(p.name)}</p><p style="flex:none;color:var(--mut)">${k === 'cpu' ? (p.cpu > 100 ? p.cpu / 10 : p.cpu) + '%' : size(p.mem)}</p></div>`).join('') || '<p class="hint">Nothing to show.</p>'; } catch (e) { if ($('lTop')) $('lTop').innerHTML = `<p class="hint">${esc(e.code === 103 || e.code === 102 ? 'This NAS does not list its running programs.' : e.message)}</p>`; }
}

/* ---------- keeping it live ---------- */
let nTimer, nTick = 0;
const quiet = p => p.catch(e => { if ([105, 402, 407].includes(e.code)) N.denied = true; return null; });
async function nasPoll() {
  clearTimeout(nTimer); const nas = S.nas; if (!nas || document.hidden || S.stop) { nTimer = setTimeout(nasPoll, 3000); return; }
  try {
    if (!nas.apis) await nas.find(); const slowTurn = nTick % 12 === 0; nTick++; const j = [];
    if (S.view === 'nas' || slowTurn) j.push(has(UTIL) && quiet(nas.call(UTIL, 'get', {}, null, 1)).then(r => { if (r && nas === S.nas) { N.util = r; const n = netOf(r); N.hist.push([n.rx, n.tx]); if (N.hist.length > 120) N.hist.shift(); } }));
    if (slowTurn) {
      j.push(has(STORE) && quiet(nas.call(STORE, 'load_info', {}, null, 1)).then(r => { if (r && nas === S.nas) { N.store = r; watchHealth(); } }), has(SYS) && quiet(nas.call(SYS, 'info', {}, null, 1)).then(r => { if (r && nas === S.nas) N.info = r; }), has(DI) && quiet(nas.call(DI, 'getinfo', {}, null, 2)).then(r => { if (r && nas === S.nas) N.dsm = r; }), has(CONN) && quiet(nas.call(CONN, 'get', {}, null, 1).catch(e => e.code === 103 ? nas.call(CONN, 'list', {}, null, 1) : Promise.reject(e))).then(r => { if (r && nas === S.nas) N.conns = r.items || r.users || []; }));
      if (!N.host && has(FINFO)) j.push(quiet(nas.call(FINFO, 'get', {}, null, 2)).then(r => { if (r && nas === S.nas) { N.host = r.hostname || ''; N.manager = r.is_manager; } }));
    }
    await Promise.all(j); if (nas !== S.nas) return; drawNas(); if (S.view === 'system') sysTick();
  } catch { } finally { clearTimeout(nTimer); if (nas === S.nas) nTimer = setTimeout(nasPoll, 2500); }
}
/* tell the iPhone what to look for while the app is closed, and warn straight away while it is open */
function watchHealth() {
  if (!bridge || S.demo || !store.get('health', false)) return; const [say, kind] = verdict(), was = store.get('healthSaid', ''); if (kind && say !== was && S.fails === 0) native({ op: 'notify', id: 'health', title: N.host || 'Your NAS', body: say }); if (say !== was) store.set('healthSaid', kind ? say : '');
}
