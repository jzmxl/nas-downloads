'use strict';
/* Search, Feeds, Browser, files inside a torrent, trackers and NAS settings.
   Uses the helpers and state defined in app.js. */
const J = JSON.stringify;
const ICONS_EXTRA = { down: 'M12 4v11M7.500 10.500 12 15l4.500-4.500M5 19.500h14', feed: 'M5.500 18.500h.010M5 12a7 7 0 0 1 7 7M5 5.500A13.500 13.500 0 0 1 18.500 19', globe: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17ZM3.500 12h17M12 3.500c2.500 2.500 3.500 5.300 3.500 8.500s-1 6-3.500 8.500c-2.500-2.500-3.500-5.300-3.500-8.500s1-6 3.500-8.500Z', star: 'M12 4l2.400 5 5.600.700-4.100 3.800 1.100 5.500-5-2.800-5 2.800 1.100-5.500L4 9.700 9.600 9Z', bell: 'M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5ZM10 20.500h4' };

/* ---------- calls ---------- */
const F2 = 'SYNO.DownloadStation2.Task.BT.File', T2 = 'SYNO.DownloadStation2.Task.BT.Tracker', B2 = 'SYNO.DownloadStation2.BTSearch', R2 = 'SYNO.DownloadStation2.RSS.', SC = 'SYNO.DownloadStation2.Settings.Scheduler', DI = 'SYNO.DSM.Info';
const X = {
  files: id => S.nas.call(F2, 'list', { task_id: J(id), offset: 0, limit: 5000 }, null, 2).then(r => r.items || []),
  setFiles: (id, index, o) => S.nas.call(F2, 'set', { task_id: J(id), index: J(index), ...o }, null, 2),
  addTrackers: (id, l) => S.nas.call(T2, 'add', { task_id: J(id), tracker: J(l) }, null, 2),
  dropTracker: (id, l) => S.nas.call(T2, 'delete', { task_id: J(id), tracker: J(l) }, null, 2),
  start: k => S.nas.call(B2, 'start', { action: J('search'), keyword: J(k) }, null, 1).then(r => r.id),
  results: id => S.nas.call(B2, 'list', { id: J(id), offset: 0, limit: 1000, sort_by: J('seeds'), order: J('DESC') }, null, 1),
  stop: id => S.nas.call(B2, 'stop', { id: J(id) }, null, 1),
  feeds: () => S.nas.call(R2 + 'Feed', 'list', { offset: 0, limit: 500 }, null, 1).then(r => r.items || []),
  feedAdd: url => S.nas.call(R2 + 'Feed', 'add', { url: J(url) }, null, 1),
  feedDrop: id => S.nas.call(R2 + 'Feed', 'delete', { id: J([id]) }, null, 1),
  feedRefresh: id => id == null ? S.nas.call(R2 + 'Feed', 'updateall', {}, null, 1) : S.nas.call(R2 + 'Feed', 'update', { id: J([id]) }, null, 1),
  items: feed_id => S.nas.call(R2 + 'Item', 'list', { feed_id, offset: 0, limit: 1000 }, null, 1).then(r => r.items || []),
  rules: feed_id => S.nas.call(R2 + 'Filter', 'list', { feed_id, offset: 0, limit: 200 }, null, 1).then(r => r.items || r.filters || []),
  ruleAdd: (feed_id, o) => S.nas.call(R2 + 'Filter', 'add', { feed_id, name: J(o.name), match: J(o.match), not_match: J(o.not), destination: J(o.dest), is_regex: 'false' }, null, 1),
  ruleDrop: id => S.nas.call(R2 + 'Filter', 'delete', { id }, null, 1),
  sched: () => S.nas.call(SC, 'get', {}, null, 1), setSched: o => S.nas.call(SC, 'set', o, null, 1), info: () => S.nas.call(DI, 'getinfo', {}, null, 2)
};
const isApp = () => !!window.webkit?.messageHandlers?.nas;
const bytes = v => /^\d+$/.test(String(v ?? '')) ? +v : (([, n, u] = /([\d.]+)\s*([KMGT]?)i?B/i.exec(String(v ?? '')) || []) => n ? n * 1000 ** ' KMGT'.indexOf((u || ' ').toUpperCase()) : 0)();
const epochOf = v => typeof v === 'number' ? v : (Date.parse(String(v || '').replace(' ', 'T')) / 1000 || 0);
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/* ---------- tabs ---------- */
const TABS = { nas: ['Home', 'bays'], files: ['Files', 'folder'], dl: ['Downloads', 'down'], system: ['System', 'chip'] }, DLTABS = { queue: 'Queue', search: 'Search', feeds: 'Feeds', web: 'Browser' }, ORDER = ['nas', 'files', 'queue', 'search', 'feeds', 'web', 'tidy', 'system'], TOPS = {};
const tabOf = v => v in TABS ? v : 'dl', showDl = v => show(v || S.sub || 'queue');
function show(v) {
  const was = S.view, el = $('v-' + v); if (was && was !== v) { TOPS[was] = scrollY; S.prev = was; } if (S.picked) selecting(false); pickFiles(null); closeMenu(); S.view = v; if (v in DLTABS) S.sub = v;
  for (const k of ORDER) $('v-' + k).hidden = k !== v; $('dlHead').hidden = !(v in DLTABS); $('fab').hidden = v !== 'queue'; $('fab').setAttribute('aria-label', v === 'files' ? 'Add files or a folder' : 'Add download');
  $('tabbar').querySelectorAll('button').forEach(b => b.setAttribute('aria-current', b.dataset.v === tabOf(v) ? 'page' : 'false')); thumb($('tabbar')); if (v in DLTABS) seg($('dlSeg'), Object.entries(DLTABS), v, show);
  if (v === 'nas') drawNas(); if (v === 'files') { drawFiles(); if (!FM.items && !FM.path && S.nas) loadFolder(''); } if (v === 'system') drawSystem(); if (v === 'queue') { render(); drawGraph(); } if (v === 'search') drawSearch(); if (v === 'feeds') openFeeds(); if (v === 'web') drawWeb(); if (v === 'tidy') { drawTidy(); if (!TD.items && !TD.busy) scanTidy(); }
  if (was !== v) { scrollTo(0, TOPS[v] || 0); if (was) { el.style.setProperty('--from', ORDER.indexOf(v) < ORDER.indexOf(was) ? -1 : 1); el.classList.add('enter'); el.addEventListener('animationend', () => el.classList.remove('enter'), { once: true }); } }
}
const quickAdd = url => { draft.text = url; draft.files = []; addSheet(); };
const line = (title, sub, k, extra = '') => `<button class="hit" data-k="${esc(k)}"><span class="name">${title}</span><span class="hint">${sub}</span>${extra}</button>`;

/* ---------- search ---------- */
const Q = { word: '', list: [], id: null, busy: false, err: '', sort: 'seeds', cat: '', title: '', run: 0, done: false };
const QSORT = { seeds: ['Seeds', r => r.seeds], size: ['Size', r => r.size], date: ['Newest', r => r.date], name: ['Name', r => r.title.toLowerCase()] };
async function runSearch(word) {
  word = word.trim(); if (!word || !S.nas) return; const run = ++Q.run, old = Q.id; Object.assign(Q, { word, list: [], id: null, busy: true, err: '', cat: '', title: '', done: false });
  store.set('recent', [word, ...store.get('recent', []).filter(x => x !== word)].slice(0, 8)); drawSearch(); if (old) X.stop(old).catch(() => { });
  try {
    const id = Q.id = await X.start(word), end = Date.now() + 75000;
    for (; ;) {
      const r = await X.results(id); if (run !== Q.run) return X.stop(id).catch(() => { });
      Q.list = (r.results || r.items || []).map((x, i) => ({ i, title: String(x.title || 'Untitled'), size: bytes(x.size), date: epochOf(x.date), seeds: +x.seeds || 0, peers: +(x.peers ?? x.leechs) || 0, from: x.provider || '', cat: x.category || '', url: x.dlurl || x.download_uri || '', page: x.page || x.external_link || '' }));
      if (!r.is_running || Date.now() > end) break; drawResults(); await new Promise(r => setTimeout(r, 1800)); if (run !== Q.run) return X.stop(id).catch(() => { });
    }
    X.stop(id).catch(() => { }); if (Q.id === id) Q.id = null;
  } catch (e) { if (run === Q.run) Q.err = e.code === 102 ? 'This NAS’s Download Station does not offer search to apps.' : e.message; } finally { if (run === Q.run) { Q.busy = false; Q.done = true; drawSearch(); } }
}
function drawSearch() {
  if (S.view !== 'search') return; const recent = store.get('recent', []);
  $('v-search').innerHTML = `<form class="find" id="qForm"><label class="search">${icon('search')}<input id="qWord" type="search" enterkeyhint="search" placeholder="Search your NAS’s torrent sites" aria-label="Search torrents" value="${esc(Q.word)}" autocapitalize="off" autocorrect="off"></label><button class="btn go">Search</button></form>
  ${Q.done || Q.busy ? `<div class="chips" id="qSort" role="group" aria-label="Sort results">${Object.entries(QSORT).map(([k, v]) => `<button class="chip" data-v="${k}" aria-pressed="${k === Q.sort}">${v[0]}</button>`).join('')}</div><div class="find"><label class="search slim">${icon('filter')}<input id="qTitle" placeholder="Only titles containing" aria-label="Only titles containing" value="${esc(Q.title)}" autocapitalize="off" autocorrect="off"></label></div><div class="chips" id="qCats"></div>` : `<div class="pad">${recent.length ? `<h3>Recent</h3><div class="opts" id="qRecent">${recent.map(r => `<button class="chip" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}<p class="hint">Uses the BT search sites turned on in Download Station on your NAS. If nothing ever comes back, check them there: some of Synology’s built-in ones have stopped working.</p></div>`}<p class="count pad" id="qCount" aria-live="polite"></p><div id="qList" class="hits"></div>`;
  $('qForm').onsubmit = e => { e.preventDefault(); $('qWord').blur(); runSearch($('qWord').value); };
  if ($('qRecent')) $('qRecent').onclick = e => { const b = e.target.closest('.chip'); if (b) runSearch(b.dataset.v); };
  if ($('qSort')) { $('qSort').onclick = e => { const b = e.target.closest('.chip'); if (b) { Q.sort = b.dataset.v; drawSearch(); } }; $('qTitle').oninput = e => { Q.title = e.target.value; drawResults(); }; $('qCats').onclick = e => { const b = e.target.closest('.chip'); if (b) { Q.cat = b.dataset.v; drawResults(); } }; }
  $('qList').onclick = e => { const b = e.target.closest('[data-k]'); if (b) hitSheet(Q.list[+b.dataset.k]); }; drawResults();
}
function drawResults() {
  if (S.view !== 'search' || !$('qList')) return; const words = Q.title.toLowerCase().split(/\s+/).filter(Boolean), key = QSORT[Q.sort][1];
  const l = Q.list.filter(r => (!Q.cat || r.cat === Q.cat) && words.every(w => r.title.toLowerCase().includes(w))).sort((a, b) => { const x = key(a), y = key(b); return (x < y ? 1 : x > y ? -1 : 0) * (Q.sort === 'name' ? -1 : 1); });
  const cats = [...new Set(Q.list.map(r => r.cat).filter(Boolean))].sort(); if ($('qCats')) $('qCats').innerHTML = cats.length > 1 ? ['', ...cats].map(c => `<button class="chip" data-v="${esc(c)}" aria-pressed="${c === Q.cat}">${esc(c || 'All types')}</button>`).join('') : '';
  put($('qCount'), Q.err || (Q.busy ? `Searching${Q.list.length ? `, ${Q.list.length} so far` : ''}…` : Q.done ? (l.length ? `${l.length} ${l.length === 1 ? 'result' : 'results'}` : 'Nothing found') : ''));
  $('qList').innerHTML = l.slice(0, 200).map(r => line(esc(r.title), [r.size ? size(r.size) : '', `<b class="ok">${r.seeds} seeds</b>`, `${r.peers} peers`, r.date ? when(r.date) : '', esc(r.from)].filter(Boolean).join(', '), r.i)).join('') + (l.length > 200 ? '<p class="hint pad">Showing the first 200. Narrow it down with the title box.</p>' : '');
}
function hitSheet(r) {
  $('sheetBody').onclick = null; sheet('hit', r.title, `<dl class="kv">${[['Size', r.size ? size(r.size) : '–'], ['Added to site', when(r.date)], ['Seeds', r.seeds], ['Peers', r.peers], ['Found on', r.from || '–'], ['Type', r.cat || '–']].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><div class="acts">${/^https?:/i.test(r.page) && isApp() ? '<button class="btn" id="hPage">View page</button>' : ''}<button class="btn go" id="hAdd">${icon('plus')}Add download</button></div>`);
  $('hAdd').onclick = () => r.url ? quickAdd(r.url) : toast('This result has no download link'); if ($('hPage')) $('hPage').onclick = () => { closeSheet(); browse(r.page); };
}

/* ---------- feeds ---------- */
const FD = { list: null, open: null, items: null, q: '', err: '' };
async function openFeeds() { FD.open = null; drawFeeds(); try { FD.list = await X.feeds(); FD.err = ''; } catch (e) { FD.err = e.code === 102 ? 'This NAS’s Download Station does not offer feeds to apps.' : e.message; } drawFeeds(); }
async function openFeed(f) { FD.open = f; FD.items = null; FD.q = ''; drawFeeds(); scrollTo(0, 0); try { const l = await X.items(f.id); if (FD.open === f) FD.items = l.map((x, i) => ({ i, title: String(x.title || 'Untitled'), size: +x.size || 0, date: +x.date || 0, url: x.url || x.download_uri || '', fresh: x.is_new })).sort((a, b) => b.date - a.date); } catch (e) { FD.items = []; toast(e.message); } drawFeeds(); }
function drawFeeds() {
  if (S.view !== 'feeds') return; const f = FD.open, v = $('v-feeds');
  if (!f) {
    v.innerHTML = `<div class="bar2"><h3 style="flex:1;margin:0 0 0 4px">Your feeds</h3><button class="ico" id="fAll" aria-label="Refresh all feeds">${icon('retry')}</button><button class="ico" id="fNew" aria-label="Add feed">${icon('plus')}</button></div>${FD.err ? `<p class="pad err">${esc(FD.err)}</p>` : !FD.list ? '<p class="pad hint">Loading feeds</p>' : FD.list.length ? `<div class="hits">${FD.list.map((x, i) => line(esc(x.title || host(x.url)), `${esc(host(x.url))}, updated ${when(+x.last_update)}${x.is_updating ? ', updating now' : ''}`, i)).join('')}</div>` : '<div class="empty"><h2>No feeds yet</h2><p>Add an RSS feed and new items will show here, ready to download.</p><button class="btn go" id="fNew2">Add feed</button></div>'}`;
    for (const id of ['fNew', 'fNew2']) if ($(id)) $(id).onclick = feedSheet;
    $('fAll').onclick = async () => { try { await X.feedRefresh(); toast('Refreshing your feeds'); setTimeout(() => S.view === 'feeds' && !FD.open && openFeeds(), 3000); } catch (e) { toast(e.message); } };
    v.onclick = e => { const b = e.target.closest('.hit'); if (b) openFeed(FD.list[+b.dataset.k]); }; return;
  }
  v.innerHTML = `<div class="bar2"><button class="ico" id="fBack" aria-label="Back to feeds">${icon('back')}</button><h1>${esc(f.title || host(f.url))}</h1><button class="ico" id="fOne" aria-label="Refresh feed">${icon('retry')}</button><button class="ico" id="fMore" aria-label="Feed options">${icon('gear')}</button></div><div class="find"><label class="search slim">${icon('search')}<input id="fQ" type="search" placeholder="Search this feed" aria-label="Search this feed" value="${esc(FD.q)}"></label></div><div id="fItems" class="hits"></div>`;
  const draw = () => { const w = FD.q.toLowerCase().split(/\s+/).filter(Boolean), l = (FD.items || []).filter(x => w.every(k => x.title.toLowerCase().includes(k))); $('fItems').innerHTML = !FD.items ? '<p class="pad hint">Loading</p>' : l.slice(0, 300).map(x => line(esc(x.title), [x.fresh ? '<b class="ok">New</b>' : '', x.size > 0 ? size(x.size) : '', when(x.date)].filter(Boolean).join(', '), x.i)).join('') || '<p class="pad hint">Nothing here yet.</p>'; }; draw();
  $('fQ').oninput = e => { FD.q = e.target.value; draw(); }; $('fBack').onclick = openFeeds; $('fMore').onclick = () => feedOptions(f);
  $('fOne').onclick = async () => { try { await X.feedRefresh(f.id); toast('Refreshing this feed'); setTimeout(() => FD.open === f && openFeed(f), 3000); } catch (e) { toast(e.message); } };
  v.onclick = e => { const b = e.target.closest('.hit'); if (!b) return; const x = FD.items.find(y => y.i === +b.dataset.k); x.url ? quickAdd(x.url) : toast('This item has no download link'); };
}
function feedSheet() {
  $('sheetBody').onclick = null; sheet('feed', 'Add feed', `<label class="f">RSS feed address<input id="nUrl" inputmode="url" placeholder="https://…" autocapitalize="off" autocorrect="off"></label><p class="err" id="nErr" role="alert"></p><div class="acts"><button class="btn go" id="nGo">Add feed</button></div>`);
  $('nGo').onclick = async () => { const u = $('nUrl').value.trim(); if (!/^https?:\/\/\S+\.\S+/i.test(u)) { $('nErr').textContent = 'Enter the feed’s full address, starting with https://'; return; } $('nGo').disabled = true; try { await X.feedAdd(u); closeSheet(); toast('Feed added'); openFeeds(); } catch (e) { $('nErr').textContent = e.message; $('nGo').disabled = false; } };
}
async function feedOptions(f) {
  $('sheetBody').onclick = null; sheet('feedopt', f.title || host(f.url), '<p class="hint">Loading</p>'); let rules = [], err = ''; try { rules = await X.rules(f.id); } catch (e) { err = e.message; } if (S.sheet !== 'feedopt') return;
  $('sheetBody').innerHTML = `<h3>Download automatically</h3><p class="hint">New items whose title matches a rule are downloaded by your NAS, even when this app is closed.</p><div class="menu">${rules.map((r, i) => `<button data-i="${i}" aria-label="Remove rule ${esc(r.name)}"><span>${esc(r.name || r.match)}<br><small style="max-width:none">${esc(r.match || 'Anything')}${r.not_match ? ', not ' + esc(r.not_match) : ''}</small></span>${icon('trash')}</button>`).join('')}<button data-new="1">${icon('plus')}<span>Add a rule</span></button></div><p class="err">${esc(err)}</p><h3>Feed</h3><p class="hint" style="overflow-wrap:anywhere">${esc(f.url)}</p><div class="acts"><button class="btn red" id="fDrop">${icon('trash')}Remove feed</button></div><p class="hint">Downloads already added from it are not affected.</p>`;
  $('sheetBody').querySelector('.menu').onclick = async e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.new) return ruleSheet(f); if (b.dataset.sure) { try { await X.ruleDrop(rules[+b.dataset.i].id); toast('Rule removed'); } catch (x) { toast(x.message); } feedOptions(f); } else { b.dataset.sure = 1; b.querySelector('span').textContent = 'Tap again to remove this rule'; } };
  $('fDrop').onclick = async e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to remove'; return; } try { await X.feedDrop(f.id); closeSheet(); toast('Feed removed'); openFeeds(); } catch (x) { toast(x.message); } };
}
function ruleSheet(f, d = { match: '', not: '', dest: '' }) {
  $('sheetBody').onclick = null; const dest = d.dest || S.cfg?.default_destination || ''; sheet('rule', 'New rule', `<label class="f">Title contains<input id="rM" value="${esc(d.match)}" placeholder="ubuntu 26.04" autocapitalize="off"></label><label class="f">But not, optional<input id="rN" value="${esc(d.not)}" placeholder="beta" autocapitalize="off"></label><h3>Save to</h3><div class="menu"><button id="rD">${icon('folder')}<span>${esc(dest || 'Choose a folder')}</span>${icon('info')}</button></div><p class="err" id="rE" role="alert"></p><div class="acts"><button class="btn go" id="rS">Save rule</button></div>`, () => feedOptions(f));
  const now = () => ({ match: $('rM').value.trim(), not: $('rN').value.trim(), dest }); $('rD').onclick = () => { const n = now(); chooseFolder('Save to', '', x => ruleSheet(f, { ...n, dest: x }), () => ruleSheet(f, n)); };
  $('rS').onclick = async () => { const n = now(); if (!n.match) { $('rE').textContent = 'Enter some words the title must contain.'; return; } if (!n.dest) { $('rE').textContent = 'Choose a folder.'; return; } try { await X.ruleAdd(f.id, { name: n.match, ...n }); toast('Rule saved'); feedOptions(f); } catch (e) { $('rE').textContent = e.message; } };
}

/* ---------- browser ---------- */
const browse = url => { if (url) S.page = url; return native({ op: 'browse', url }); };
function drawWeb() {
  if (S.view !== 'web') return; const fav = store.get('sites', []), v = $('v-web');
  v.innerHTML = `<form class="find" id="wF"><label class="search">${icon('globe')}<input id="wU" placeholder="Search or enter a website" aria-label="Search or enter a website" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"></label><button class="btn go">Go</button></form><div class="pad">${S.page ? `<button class="btn" id="wBack">Back to ${esc(host(S.page))}</button>` : ''}<p class="hint">Tap any magnet link or torrent file on a page and it comes straight here, ready to add.</p><h3>Saved sites</h3></div><div class="hits">${fav.map((s, i) => `<div class="site">${line(esc(s.name), esc(s.url), i)}<button class="ico" data-x="${i}" aria-label="Remove ${esc(s.name)}">${icon('x')}</button></div>`).join('') || '<p class="hint pad">None yet. Tap the star while you are on a page to save it here.</p>'}</div>`;
  const go = t => { t = t.trim(); if (!t) return; if (goodLink(t) && !/^https?:/i.test(t)) return quickAdd(t); const u = /^https?:\/\//i.test(t) ? t : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? 'https://' + t : 'https://duckduckgo.com/?q=' + encodeURIComponent(t); isApp() ? browse(u).then(drawWeb) : toast('The browser works in the iPhone app'); };
  if ($('wBack')) $('wBack').onclick = () => browse(); $('wF').onsubmit = e => { e.preventDefault(); go($('wU').value); }; v.onclick = e => { const x = e.target.closest('[data-x]'), b = e.target.closest('.hit'); if (x) { fav.splice(+x.dataset.x, 1); store.set('sites', fav); drawWeb(); } else if (b) go(fav[+b.dataset.k].url); };
}
function saveSite(s) { const l = store.get('sites', []).filter(x => x.url !== s.url); l.unshift({ name: String(s.name || host(s.url)).slice(0, 80), url: s.url }); store.set('sites', l.slice(0, 50)); drawWeb(); }

/* ---------- files inside a torrent ---------- */
const PR = { high: 'High', low: 'Low', normal: '' }, ext = n => (/\.([a-z0-9]{1,5})$/i.exec(n) || [, 'other'])[1].toLowerCase();
const fileList = o => (o.files || (o.raw?.additional?.file || []).map((f, i) => ({ index: i, name: f.filename, ...f }))).map(f => { const p = String(f.name || f.filename || ''), k = p.lastIndexOf('/'); return { i: f.index, dir: k < 0 ? '' : p.slice(0, k), name: p.slice(k + 1), size: +f.size || 0, got: +f.size_downloaded || 0, pr: f.priority || 'normal', want: f.wanted !== false && f.priority !== 'skip' }; });
function filesTab(o, t) {
  if (!o.raw) return '<p class="hint">Loading</p>'; const l = fileList(o); if (!l.length) return '<p class="hint">Nothing to show yet.</p>'; const edit = !!o.files, sel = o.sel ||= new Set(), shut = o.shut ||= new Set(), dirs = [...new Set(l.map(f => f.dir))].sort(), types = {}; for (const f of l) types[ext(f.name)] = (types[ext(f.name)] || 0) + 1;
  const on = a => a.length && a.every(f => sel.has(f.i)), tick = (yes, k, n) => edit ? `<button class="pick2" data-${k} aria-pressed="${!!yes}" aria-label="Select ${esc(n)}">${icon('check')}</button>` : ''; let left = 500;
  return (edit && l.length > 1 ? `<div class="opts" style="margin:8px 0">${`<button class="chip" data-sel="*" aria-pressed="${on(l)}">All ${l.length}</button>`}${Object.entries(types).length > 1 ? Object.entries(types).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([e, n]) => `<button class="chip" data-sel="${esc(e)}" aria-pressed="${on(l.filter(f => ext(f.name) === e))}">${esc(e)} ${n}</button>`).join('') : ''}</div>` : '')
    + dirs.map(d => { const a = l.filter(f => f.dir === d), hide = shut.has(d); return (dirs.length > 1 || d ? `<div class="dir">${tick(on(a), `dir="${esc(d)}"`, d || 'top folder')}<button class="fold" data-fold="${esc(d)}" aria-expanded="${!hide}">${icon('folder')}<span>${esc(d || 'Top folder')}</span><small>${a.length}, ${size(a.reduce((s, f) => s + f.size, 0))}</small></button></div>` : '') + (hide ? '' : a.slice(0, Math.max(0, left)).map(f => { left--; const pct = f.size ? Math.floor(Math.min(1, (t.pct === 1 && f.want ? f.size : f.got) / f.size) * 100) : 100; return `<div class="fileRow${f.want ? '' : ' off'}">${tick(sel.has(f.i), `file="${f.i}"`, f.name)}<div><p>${esc(f.name)}</p><p class="hint">${size(f.size)}, ${f.want ? pct + '%' : 'skipped'}${f.want && PR[f.pr] ? `, ${PR[f.pr].toLowerCase()} priority` : ''}</p></div></div>`; }).join('')); }).join('')
    + (l.length > 500 && left <= 0 ? '<p class="hint">Showing 500 files. Fold a folder to see more; All and the type buttons cover every file.</p>' : '') + (sel.size ? `<div class="acts foot fset">${[['want', 'Download'], ['skip', 'Skip'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']].map(([k, n]) => `<button class="btn" data-set="${k}">${n}</button>`).join('')}</div>` : '');
}
function trackersTab(o) {
  const l = o.raw?.additional?.tracker || [], can = !!S.nas.apis?.[T2]; if (!o.raw) return '<p class="hint">Loading</p>';
  return l.map((x, i) => `<div class="item trk"><div><p>${esc(x.url)}</p><p class="hint">${esc(x.status || 'No status')}${x.seeds >= 0 ? `, ${+x.seeds} seeds` : ''}${x.peers >= 0 ? `, ${+x.peers} peers` : ''}</p></div>${can ? `<button class="ico" data-untrack="${i}" aria-label="Remove tracker ${esc(x.url)}">${icon('trash')}</button>` : ''}</div>`).join('') + (l.length ? '' : '<p class="hint">No trackers.</p>') + (can ? `<div class="acts"><button class="btn" data-track="1">${icon('plus')}Add trackers</button></div>` : '');
}
/* returns true when the tap was handled */
function detailTap(e, t) {
  const o = S.open, q = s => e.target.closest(s), l = () => fileList(o), flip = a => { const all = a.every(f => o.sel.has(f.i)); for (const f of a) all ? o.sel.delete(f.i) : o.sel.add(f.i); drawDetail(norm(o.raw)); return true; }; let b;
  if (b = q('[data-sel]')) return flip(l().filter(f => b.dataset.sel === '*' || ext(f.name) === b.dataset.sel)); if (b = q('[data-dir]')) return flip(l().filter(f => f.dir === b.dataset.dir)); if (b = q('[data-file]')) return flip(l().filter(f => f.i === +b.dataset.file));
  if (b = q('[data-fold]')) { const d = b.dataset.fold; o.shut.has(d) ? o.shut.delete(d) : o.shut.add(d); drawDetail(norm(o.raw)); return true; }
  if (b = q('[data-set]')) { const k = b.dataset.set, ids = [...o.sel]; (async () => { try { if (k === 'skip') await X.setFiles(t.id, ids, { wanted: 'false' }); else { if (k === 'want' || l().some(f => o.sel.has(f.i) && !f.want)) await X.setFiles(t.id, ids, { wanted: 'true' }); if (k !== 'want') await X.setFiles(t.id, ids, { priority: J(k) }); } o.sel.clear(); toast(`${ids.length} ${ids.length === 1 ? 'file' : 'files'} updated`); } catch (x) { toast(x.message); } detail(true); })(); return true; }
  if (b = q('[data-untrack]')) { if (!b.dataset.sure) { b.dataset.sure = 1; b.style.color = 'var(--red)'; toast('Tap the bin again to remove this tracker'); return true; } const url = o.raw.additional.tracker[+b.dataset.untrack].url; X.dropTracker(t.id, [url]).then(() => S.nas.task(t.id)).then(r => { toast(r.additional.tracker?.some(x => x.url === url) ? 'The NAS kept that tracker. Remove it in Download Station.' : 'Tracker removed'); detail(true); }).catch(x => toast(x.message)); return true; }
  if (q('[data-track]')) { $('sheetBody').onclick = null; sheet('track', 'Add trackers', `<label class="f">Tracker addresses, one per line<textarea id="tT" placeholder="udp://tracker.example.org:1337/announce" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label><p class="err" id="tE" role="alert"></p><div class="acts"><button class="btn go" id="tG">Add</button></div>`, () => detail(false, t.id, 'trackers')); $('tG').onclick = async () => { const a = $('tT').value.split(/\s+/).filter(Boolean), bad = a.find(x => !/^(https?|udp|wss?):\/\/\S+/i.test(x)); if (!a.length || bad) { $('tE').textContent = bad ? `This is not a tracker address: ${bad.slice(0, 60)}` : 'Paste at least one tracker.'; return; } try { await X.addTrackers(t.id, a); toast(a.length === 1 ? 'Tracker added' : `${a.length} trackers added`); detail(false, t.id, 'trackers'); } catch (x) { $('tE').textContent = x.message; } }; return true; }
  return false;
}

/* ---------- finish alerts ---------- */
const ACTIVE = /downloading|waiting|finishing|hash_checking|extracting/;
function watchFinish(before, after) {
  if (!bridge || S.demo) return; const old = new Map(before.map(t => [t.id, t])), alerts = store.get('alerts', false);
  if (alerts) for (const t of after) { const b = old.get(t.id); if (b && ACTIVE.test(b.status) && b.pct < 1 && /finished|seeding/.test(t.status)) native({ op: 'notify', id: t.id, title: 'Download finished', body: t.title }); }
  const live = after.filter(t => ACTIVE.test(t.status)), sig = live.map(t => t.id).sort().join(); if (sig + store.get('health', false) !== S.watchSig) { S.watchSig = sig + store.get('health', false); native({ op: 'watch', on: alerts, health: store.get('health', false), bases: [S.nas.base, ...Nas.addresses(S.nas.p.home), ...Nas.addresses(S.nas.p.away)].filter((x, i, l) => x && l.indexOf(x) === i), tasks: live.map(t => ({ id: t.id, title: t.title })) }); }
  if (store.get('live', false)) { const m = after.filter(t => t.dl > 0); native({ op: 'live', count: m.length, title: m.length === 1 ? m[0].title : `${m.length} downloads`, speed: speed(S.dl || 0), got: m.reduce((a, t) => a + t.got, 0), size: m.reduce((a, t) => a + t.size, 0), eta: Math.round(m.reduce((a, t) => Math.max(a, t.eta), 0)) }); }
}

/* ---------- extra settings ---------- */
function moreSettings() {
  const a = store.get('alerts', false), l = store.get('live', false), sw = (k, n, on, sub = '') => `<button role="switch" aria-checked="${on}" data-sw="${k}"><span>${n}${sub ? `<br><small style="max-width:none;white-space:normal">${sub}</small>` : ''}</span><i class="sw"></i></button>`;
  return `${isApp() ? `<h3>Alerts</h3><div class="menu">${sw('alerts', 'Tell me when a download finishes', a)}${sw('health', 'Tell me if a drive or volume has a problem', store.get('health', false), 'While the app is closed, iPhone decides when it may check, so alerts can come late.')}${S.live ? sw('live', 'Lock Screen progress', l, 'Shows an estimate that counts down between updates.') : ''}</div>` : ''}<div id="moreBox"></div>`;
}
async function fillMore() {
  const me = S.sheetId = {}, [s, i] = await Promise.allSettled([X.sched(), X.info()]); if (S.sheet !== 'settings' || S.sheetId !== me || !$('moreBox')) return; const q = s.value, n = i.value;
  $('moreBox').innerHTML = (q ? `<h3>Queue</h3><div class="menu"><button data-m="queue"><span>Downloads at the same time</span><small>${+q.max_tasks || '–'}</small></button><button role="switch" aria-checked="${!!q.enable_schedule}" data-m="sched"><span>Weekly speed schedule<br><small style="max-width:none;white-space:normal">Uses the hours set in Download Station.</small></span><i class="sw"></i></button></div>` : '') + (n ? `<h3>About this NAS</h3><dl class="kv">${[['Model', n.model], ['DSM', String(n.version_string || '').replace(/^DSM\s*/, '')], ['Temperature', n.temperature ? n.temperature + ' °C' : ''], ['Running for', +n.uptime ? span(+n.uptime) : '']].filter(x => x[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '') + (S.shares ? `<h3>Storage</h3>${volumes()}` : '');
  $('moreBox').onclick = async e => {
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; e.stopPropagation(); const no = x => toast(x.code === 105 ? 'Only a NAS administrator can change this.' : x.message);
    if (m === 'sched') { try { await X.setSched({ enable_schedule: String(!q.enable_schedule) }); toast(q.enable_schedule ? 'Schedule off' : 'Schedule on'); } catch (x) { no(x); } return fillMore(); }
    $('sheetBody').onclick = null; const top = +q.max_tasks_limit || 80; sheet('queue', 'Downloads at the same time', `<label class="f">How many, 1 to ${top}<input id="kN" inputmode="numeric" value="${+q.max_tasks || ''}"></label><p class="hint">The rest wait their turn.</p><p class="err" id="kE" role="alert"></p><div class="acts"><button class="btn go" id="kG">Save</button></div>`, settings);
    $('kG').onclick = async () => { const v = Number($('kN').value); if (!Number.isInteger(v) || v < 1 || v > top) { $('kE').textContent = `Enter a whole number from 1 to ${top}.`; return; } try { await X.setSched({ max_tasks: v }); toast('Saved'); settings(); } catch (x) { $('kE').textContent = x.code === 105 ? 'Only a NAS administrator can change this.' : x.message; } };
  };
}
const volumes = () => { const seen = new Map(); for (const s of S.shares) { const v = s.additional?.volume_status; if (v?.totalspace) { const k = v.totalspace + '|' + v.freespace; seen.set(k, [...(seen.get(k) || []), s.name]); } } return [...seen].map(([k, n]) => { const [t, f] = k.split('|').map(Number); return `<div class="item"><p>${size(f)} free of ${size(t)}</p><span class="bar" style="--c:var(--violet)"><i style="width:${((1 - f / t) * 100).toFixed(1)}%"></i></span><p class="hint">${esc(n.slice(0, 6).join(', '))}${n.length > 6 ? ` and ${n.length - 6} more` : ''}</p></div>`; }).join(''); };
async function flipSwitch(k) { const on = !store.get(k, false); if (on && (k === 'alerts' || k === 'health')) { const r = await native({ op: 'allowAlerts' }); if (!r.ok) return toast('Turn on notifications for Drivebay in iPhone Settings first.'); } store.set(k, on); S.watchSig = null; if (k === 'live' && !on) native({ op: 'live', count: 0 }); settings(); }

/* ---------- find the NAS on this network ---------- */
async function scan() {
  const b = $('sScan'), box = $('sFound'); b.disabled = true; b.textContent = 'Looking'; box.innerHTML = ''; let l = [];
  try { l = (await native({ op: 'scan' })).found || []; } catch { } if (!$('sScan')) return; b.disabled = false; b.textContent = 'Look again';
  box.innerHTML = l.length ? `<div class="menu">${l.map((x, i) => `<button type="button" data-i="${i}">${icon('check')}<span>${esc(x.name)}</span><small>${esc(x.address)}</small></button>`).join('')}</div>` : '<p class="hint">Nothing found. Check you are on your home Wi-Fi and that Local Network is on for Drivebay in iPhone Settings, or type the address.</p>';
  box.onclick = e => { const x = e.target.closest('[data-i]'); if (x) { $('sHome').value = l[+x.dataset.i].address; box.innerHTML = ''; $('sUser').focus(); } };
}

function wireMore() {
  Object.assign(PATHS, ICONS_EXTRA); $('tabbar').innerHTML = '<i class="thumb"></i>' + Object.entries(TABS).map(([k, [n, i]]) => `<button data-v="${k}">${icon(i)}${n}</button>`).join('');
  $('tabbar').onclick = e => { const b = e.target.closest('[data-v]')?.dataset.v; if (!b) return; haptic('select'); if (tabOf(S.view) !== b) return b === 'dl' ? showDl() : show(b); if (S.view === 'feeds' && FD.open) return openFeeds(); if (S.view === 'tidy') return show('queue'); if (b === 'files' && FM.path) return goFolder('', -1); if (b === 'system' && Y.page) return backSys(); scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); }; $('tidyBar').onclick = () => show('tidy');
}
