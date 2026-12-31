'use strict';
/* Tidy up: names finished films and TV the way Jellyfin likes and files them.
   Rules: never delete, never overwrite, check every move, and keep enough to undo. */
const LEFT = 'Tidied leftovers';
const VIDEO = /\.(mkv|mp4|m4v|avi|mov|ts|m2ts|wmv|mpg|mpeg|webm|flv)$/i, SUBS = /\.(srt|ass|ssa|sub|idx|vtt|sup)$/i;
const JUNK = /\b(2160p|1440p|1080[pi]|720p|576p|480p|4k|uhd|hdr(10)?(\+|plus)?|dv|dovi|blu-?ray|b[dr]rip|bdremux|remux|web-?dl|web-?rip|web|hdtv|pdtv|dvd(rip|scr|r)?|hdrip|cam|telesync|x26[45]|h ?26[45]|hevc|avc|xvid|divx|av1|10bit|8bit|aac\d?|ac3|e-?ac-?3|ddp?\+?\d?|dts|truehd|atmos|flac|opus|proper|repack|extended|unrated|remastered|restored|imax|criterion|internal|limited|multi|dual|subbed|dubbed|complete|nf|amzn|dsnp|hmax|hulu|atvp|yify|yts|rarbg)\b/i;
const EXTRA = /(^|[\W_])(sample|trailer|featurettes?|extras?|behind the scenes|deleted scenes?|interviews?)([\W_]|$)/i;
const stem = n => n.replace(/\.[a-z0-9]{2,4}$/i, ''), extOf = n => (/\.[a-z0-9]{2,4}$/i.exec(n) || [''])[0].toLowerCase();
const safeName = s => s.replace(/\s*:\s*/g, ' - ').replace(/[\\/*?"<>|\x00-\x1f]/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '');
const two = n => String(n).padStart(2, '0'), key = s => s.toLowerCase().replace(/\(\d{4}\)/g, '').replace(/&/g, 'and').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^the /, '').replace(/[^a-z0-9]/g, '');
const SMALL = /^(a|an|and|as|at|but|by|for|from|in|nor|of|on|or|the|to|vs|with)$/;
const titled = s => /[A-Z]/.test(s) && (/[a-z]/.test(s) || !s.includes(' ') || /\d{5}/.test(s)) ? s : s.toLowerCase().split(' ').map((w, i, l) => i && i < l.length - 1 && SMALL.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const tidyTitle = s => titled(s.replace(/[\s\-–_([{]+$/, '').replace(/^[\s\-–_)\]}]+/, '').replace(/\s+/g, ' ').trim());

function readName(raw) {
  let s = raw.replace(/^\s*(\[[^\]]*\]|www\.[^\s]+?\.[a-z]{2,4})\s*-?\s*/i, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  const thisYear = new Date().getFullYear() + 1, junk = JUNK.exec(s), end = junk ? junk.index : s.length;
  const yearIn = (t, from = 1) => { let hit = null; for (const m of t.matchAll(/(^|[\s([{])((?:19|20)\d\d)(?=$|[\s)\]}])/g)) { const at = m.index + m[1].length; if (at >= from && +m[2] <= thisYear) hit = { year: +m[2], at }; } return hit; };
  let m = /\bS(\d{1,2})\s?E(\d{1,3})(?:\s?-?\s?E(\d{1,3})|-(\d{1,3}))?(?!\d)/i.exec(s) || /\b(\d{1,2})x(\d{2,3})(?:-(\d{2,3}))?\b/.exec(s) || /\bSeason (\d{1,2}),? Episode (\d{1,3})\b/i.exec(s), pack = null;
  if (!m) pack = /\bS(\d{1,2})(?:\s?-\s?S?\d{1,2})?\b/i.exec(s) || /\b(?:Season|Series) (\d{1,2})\b/i.exec(s);
  if (m || pack) {
    const h = m || pack, before = s.slice(0, h.index), y = yearIn(before), last = +(h[3] || h[4] || 0);
    return { kind: 'tv', title: tidyTitle(y ? before.slice(0, y.at) : before), year: y ? y.year : '', season: +h[1], ep: m ? +m[2] : null, to: m && last > +m[2] && last - m[2] < 10 ? last : null };
  }
  const y = yearIn(s.slice(0, end)) || yearIn(s); return { kind: 'film', title: tidyTitle(s.slice(0, y ? Math.min(y.at, junk && junk.index > 0 ? Math.max(junk.index, y.at) : y.at) : junk && junk.index > 0 ? end : s.length)), year: y ? y.year : '', season: null, ep: null, to: null };
}
const LANG = { en: 'english eng', fr: 'french fre fra', es: 'spanish spa', de: 'german ger deu', it: 'italian ita', pt: 'portuguese por', nl: 'dutch nld dut', ar: 'arabic ara', ur: 'urdu urd', hi: 'hindi hin', pa: 'punjabi pan', bn: 'bengali ben', tr: 'turkish tur', pl: 'polish pol', sv: 'swedish swe', da: 'danish dan', no: 'norwegian nor', fi: 'finnish fin', ru: 'russian rus', zh: 'chinese chi zho', ja: 'japanese jpn', ko: 'korean kor', el: 'greek gre ell', he: 'hebrew heb', ro: 'romanian rum ron', cs: 'czech cze ces', hu: 'hungarian hun' };
function subTail(name, videoStem) {
  let s = stem(name); if (videoStem && s.toLowerCase().startsWith(videoStem.toLowerCase())) s = s.slice(videoStem.length); const w = s.toLowerCase().split(/[^a-z]+/).filter(Boolean), last = w[w.length - 1]; let lang = '';
  for (const [k, v] of Object.entries(LANG)) if (w.some(x => v.split(' ').includes(x))) { lang = k; break; } if (!lang) { const t = w.filter(x => !/^(forced|sdh|cc|hi)$/.test(x)).pop() || (w.length === 1 ? last : ''); if (t && t.length === 2 && LANG[t]) lang = t; }
  return (lang ? '.' + lang : '') + (w.includes('forced') ? '.forced' : '') + (w.includes('sdh') || w.includes('cc') || (last === 'hi' && lang && lang !== 'hi') ? '.sdh' : '');
}

/* ---------- talking to the NAS ---------- */
const FS = 'SYNO.FileStation.', join = (a, b) => a.replace(/\/$/, '') + '/' + b, parent = p => p.slice(0, p.lastIndexOf('/')) || '/';
const FERR = { 402: 'The NAS is too busy.', 407: 'Your NAS account is not allowed to change files there.', 408: 'That file or folder is no longer there.', 411: 'That folder is read-only.', 414: 'A file with that name is already there.', 416: 'The NAS is full.', 1002: 'The new folder could not be written to.', 1003: 'A file with that name is already there.', 1100: 'The new folder could not be made.', 1200: 'The file could not be renamed.' };
const fsCall = (api, m, p, v) => S.nas.call(FS + api, m, p, null, v).catch(e => { throw FERR[e.code] ? new ApiError(FERR[e.code], e.code) : e; });
const ls = (path, dirs) => fsCall('List', 'list', { folder_path: J(path), offset: 0, limit: 10000, ...(dirs ? { filetype: J('dir') } : { additional: J(['size', 'time']) }) }, 2).then(r => (r.files || []).map(f => ({ name: f.name, dir: !!f.isdir, size: +f.additional?.size || 0, time: +(f.additional?.time?.crtime || f.additional?.time?.mtime) || 0 })));
const rename = (path, name) => fsCall('Rename', 'rename', { path: J([path]), name: J([name]) }, 2);
const mkdir = path => fsCall('CreateFolder', 'create', { folder_path: J([parent(path)]), name: J([path.slice(path.lastIndexOf('/') + 1)]), force_parent: 'true' }, 2);
async function transfer(path, to, keep) {
  const { taskid } = await fsCall('CopyMove', 'start', { path: J([path]), dest_folder_path: J(to), remove_src: String(!keep), accurate_progress: 'false' }, 3); let wait = 250, misses = 0;
  for (; ;) { await new Promise(r => setTimeout(r, wait)); wait = Math.min(2500, wait * 1.5); let r; try { r = await fsCall('CopyMove', 'status', { taskid: J(taskid) }, 3); misses = 0; } catch (e) { if (e.code !== 'offline' || ++misses > 20) throw e; continue; } if (r.finished) return; if (TD.busy && r.progress > 0) { TD.part = r.progress; drawBusy(); } }
}

/* ---------- finding things to tidy ---------- */
const TD = { items: null, off: new Set(), scanning: false, err: '', busy: null, shows: [] };
const tset = () => store.get('tidy', {}), film$ = /^(movies?|films?)$/i, tv$ = /^(tv|tv[ _-]?shows?|tv[ _-]?series|series|shows)$/i;
async function findFolders() {
  const t = tset(); if (t.movies && t.tv) return t; const def = S.cfg?.default_destination ? '/' + S.cfg.default_destination : '', out = { ...t };
  const look = async p => { for (const f of await ls(p, true).catch(() => [])) { if (!out.movies && film$.test(f.name)) out.movies = join(p, f.name); if (!out.tv && tv$.test(f.name)) out.tv = join(p, f.name); } };
  if (def) { const last = def.slice(def.lastIndexOf('/') + 1), up = parent(def); if (up !== '/') await look(up); if (!(out.movies && out.tv) && !film$.test(last) && !tv$.test(last)) await look(def); }
  for (const s of S.shares || []) { if (!out.movies && film$.test(s.name)) out.movies = s.path; if (!out.tv && tv$.test(s.name)) out.tv = s.path; } for (const s of (S.shares || []).slice(0, 12)) { if (out.movies && out.tv) break; await look(s.path); }
  if (out.movies || out.tv) store.set('tidy', out); return out;
}
const messy = n => JUNK.test(n.replace(/[._]/g, ' ')) || /S\d{1,2}(E\d+)?/i.test(n) && /\bS\d{1,2}(\s?E\d{1,3})?\b/i.test(n.replace(/[._]/g, ' ')) || /^\S+\.\S+\.\S+/.test(n) || /\bSeason \d+\b/i.test(n);
async function scanTidy(quiet) {
  if (TD.scanning || TD.busy || !S.nas?.apis?.[FS + 'List']) return; const nas = S.nas; TD.scanning = true; TD.err = ''; drawTidy();
  try {
    const t = await findFolders(), ignore = new Set(store.get('tidyskip', [])), slash = d => '/' + d.replace(/^\/+/, ''), items = []; let budget = 120;
    if (!t.movies || !t.tv) { TD.items = []; TD.setup = true; return; } TD.setup = false;
    const roots = [...new Set([t.movies, t.tv, ...(S.cfg?.default_destination ? [slash(S.cfg.default_destination)] : []), ...S.tasks.filter(x => /finished|seeding/.test(x.status) && x.folder).map(x => slash(x.folder))])];
    const state = new Map(S.tasks.map(x => [join(slash(x.folder), x.title).toLowerCase(), x.status])), groups = new Map();
    const walk = async (dir, deep = 0) => { if (budget-- <= 0) return []; const out = []; for (const f of await ls(dir)) { if (/^[@#.]/.test(f.name)) continue; if (f.dir) { if (deep < 2) out.push(...await walk(join(dir, f.name), deep + 1)); } else out.push({ ...f, at: dir }); } return out; };
    const add = (id, files, label, top, time) => {
      const vids = files.filter(f => VIDEO.test(f.name) && !EXTRA.test(f.name) && !EXTRA.test(f.at.slice(top.length))), big = Math.max(0, ...vids.map(f => f.size)), main = vids.filter(f => f.size >= big * .2), subs = files.filter(f => SUBS.test(f.name) && !EXTRA.test(f.name)); if (!main.length) return;
      const from = label ? readName(label) : null, read = main.map(f => ({ ...f, ...readName(stem(f.name)) })), tv = read.some(r => r.kind === 'tv') || from?.kind === 'tv', busy = state.get(id.toLowerCase());
      const base = { id, folder: label ? id : '', subs, time, label: label || main[0].name, seeding: busy === 'seeding' }, sum = l => l.reduce((a, f) => a + f.size, 0);
      if (tv) { const lead = read.find(r => r.title && r.kind === 'tv') || from || read[0], f = read.map(r => ({ at: r.at, name: r.name, size: r.size, season: r.kind === 'tv' ? r.season : from?.season ?? 1, ep: r.ep, to: r.to })), title = (from?.kind === 'tv' && from.title) || (lead.kind === 'tv' ? lead.title : '') || from?.title || ''; items.push({ ...base, kind: 'tv', title, year: from?.year || lead.year || '', season: f[0].season, files: f, size: sum(f), sure: !!title && f.every(x => x.ep != null) }); }
      else if (read.length === 1) { const own = read[0], r = from && from.year && !own.year ? from : own.year || !from ? own : from; items.push({ ...base, kind: 'film', title: r.title, year: r.year, season: 1, files: [{ at: own.at, name: own.name, size: own.size, season: 1, ep: null }], size: own.size, sure: !!r.title && !!r.year }); }
      else if (read.every(r => r.year) && new Set(read.map(r => key(r.title))).size === read.length) for (const r of read) items.push({ ...base, folder: '', id: join(r.at, r.name), label: r.name, subs: subs.filter(s => s.name.toLowerCase().startsWith(stem(r.name).toLowerCase())), kind: 'film', title: r.title, year: r.year, season: 1, files: [{ at: r.at, name: r.name, size: r.size, season: 1, ep: null }], size: r.size, sure: true });
      else items.push({ ...base, kind: 'film', title: from?.title || read[0].title, year: '', season: 1, files: read.map(r => ({ at: r.at, name: r.name, size: r.size, season: 1, ep: null })), size: sum(read), sure: false, many: true });
    };
    for (const root of roots) {
      const all = await ls(root).catch(e => { if (root === t.movies || root === t.tv) throw e; return []; }); if (nas !== S.nas) return; if (root === t.tv) TD.shows = all.filter(f => f.dir).map(f => f.name); if (root === t.movies) TD.films = all.filter(f => f.dir).map(f => f.name);
      const loose = all.filter(f => !f.dir), subs = loose.filter(f => SUBS.test(f.name)).map(f => ({ ...f, at: root }));
      for (const f of all) {
        const p = join(root, f.name), st = state.get(p.toLowerCase()); if (/^[@#.]/.test(f.name) || ignore.has(p) || (st && !/finished|seeding/.test(st)) || items.some(x => x.id === p)) continue;
        if (f.dir) { if (roots.some(r => r === p || r.startsWith(p + '/'))) continue; if (!messy(f.name) && (root === t.tv || root === t.movies || !st)) continue; const files = await walk(p); if (nas !== S.nas) return; add(p, files, f.name, p, f.time); }
        else if (VIDEO.test(f.name)) { const mine = subs.filter(s => s.name.toLowerCase().startsWith(stem(f.name).toLowerCase())), r = readName(stem(f.name)), seed = st === 'seeding'; if (r.kind === 'tv' && r.ep != null && r.title && !seed) { const k = key(r.title) + r.season; groups.set(k, [...(groups.get(k) || []), { ...f, at: root }, ...mine]); } else add(p, [{ ...f, at: root }, ...mine], '', root, f.time); }
      }
      for (const [, l] of groups) { const v = l.filter(f => VIDEO.test(f.name)), id = join(root, v[0].name); if (!ignore.has(id)) add(id, l, '', root, Math.max(...v.map(f => f.time))); } groups.clear();
    }
    TD.sdirs = {}; for (const n of new Set(items.filter(i => i.kind === 'tv').map(showFolder))) if (TD.shows.includes(n)) TD.sdirs[n] = await ls(join(t.tv, n), true).catch(() => []);
    TD.items = items.sort((a, b) => b.sure - a.sure || b.time - a.time); TD.off = new Set(items.filter(i => !i.sure || i.seeding).map(i => i.id)); TD.short = budget <= 0;
  } catch (e) { TD.err = e.message; if (quiet) TD.items ??= []; } finally { TD.scanning = false; drawTidy(); tidyBar(); }
}

/* ---------- where each file goes ---------- */
const shown = p => p.slice(1), showFolder = i => TD.shows.find(n => key(n) === key(i.title) && (!i.year || !/\(\d{4}\)/.test(n) || n.includes(`(${i.year})`))) || safeName(i.title) + (i.year ? ` (${i.year})` : ''), filmName = i => safeName(i.title) + (i.year ? ` (${i.year})` : '');
const seasons = i => [...new Set(i.files.map(f => f.season))].sort((a, b) => a - b), goes = i => { const t = tset(); return i.kind === 'film' ? join(t.movies, filmName(i)) : join(t.tv, showFolder(i)) + (seasons(i).length === 1 ? '/' + seasonDir(TD.sdirs?.[showFolder(i)], seasons(i)[0]) : ''); };
const seasonDir = (have, s) => (have || []).find(d => (/^(?:season|series)\s*0*(\d+)$/i.exec(d.name) || [])[1] == s || s === 0 && /^specials$/i.test(d.name))?.name || 'Season ' + two(s);
const heading = i => i.kind === 'film' ? filmName(i) || i.label : `${safeName(i.title) || i.label}${i.files.length === 1 && i.files[0].ep != null ? `, S${two(i.files[0].season)}E${two(i.files[0].ep)}${i.files[0].to ? '-E' + two(i.files[0].to) : ''}` : seasons(i).length > 1 ? `, seasons ${seasons(i)[0]} to ${seasons(i).at(-1)}` : `, season ${seasons(i)[0]}`}`;
const ready = i => !i.many && !!safeName(i.title) && (i.kind === 'film' || i.files.every(f => f.ep != null));
async function planFor(i) {
  const t = tset(), out = [], used = new Set(), seasonDirs = {}; let show;
  if (i.kind === 'tv') { show = join(t.tv, showFolder(i)); const have = TD.shows.includes(showFolder(i)) ? await ls(show, true) : []; for (const s of seasons(i)) seasonDirs[s] = join(show, seasonDir(have, s)); }
  const base = f => i.kind === 'film' ? filmName(i) : `${safeName(i.title)}${i.year ? ` (${i.year})` : ''} S${two(f.season)}E${two(f.ep)}${f.to ? '-E' + two(f.to) : ''}`, dir = f => i.kind === 'film' ? join(t.movies, filmName(i)) : seasonDirs[f.season];
  const put = (f, d, n) => { let k = join(d, n).toLowerCase(), c = 2; while (used.has(k)) { if (VIDEO.test(n)) throw new ApiError('Two files would end up with the same name.', 'same'); const b = f.base; n = b + '.' + (c++) + n.slice(b.length).replace(/^\.\d+(?=\.)/, ''); k = join(d, n).toLowerCase(); } used.add(k); out.push({ at: f.at, name: f.name, dir: d, to: n }); };
  for (const f of i.files) put(f, dir(f), base(f) + extOf(f.name));
  for (const s of i.subs) { let f = i.files[0]; if (i.files.length > 1) { const r = readName(stem(s.name)), q = r.ep != null ? r : readName(s.at.slice(s.at.lastIndexOf('/') + 1)); f = i.files.find(x => q.ep === x.ep && q.season === x.season); if (!f) continue; } put({ ...s, base: base(f) }, dir(f), base(f) + subTail(s.name, stem(f.name)) + extOf(s.name)); }
  return out.filter(o => join(o.at, o.name) !== join(o.dir, o.to));
}
async function tidyOne(i, log) {
  const plan = await planFor(i), dirs = [...new Set(plan.map(o => o.dir))];
  // Look before touching anything, so a clash stops the whole item rather than half of it.
  for (const d of dirs) { const have = await ls(d).catch(e => { if (e.code === 408 || e.code === 400) return []; throw e; }); for (const o of plan.filter(o => o.dir === d)) if (have.some(f => f.name.toLowerCase() === o.to.toLowerCase() && join(d, f.name) !== join(o.at, o.name))) throw new ApiError(`“${o.to}” is already there, so nothing was moved.`, 'clash');
    const mine = new Set(plan.map(o => join(o.at, o.name))), vids = have.filter(f => !f.dir && VIDEO.test(f.name) && !EXTRA.test(f.name) && !mine.has(join(d, f.name))), eps = vids.map(f => ({ n: f.name, ...readName(stem(f.name)) }));
    const dup = i.kind === 'film' ? vids[0]?.name : eps.find(e => i.files.some(f => e.ep != null && e.season === f.season && (e.ep === f.ep || (e.to && f.ep > e.ep && f.ep <= e.to) || (f.to && e.ep > f.ep && e.ep <= f.to))))?.n; if (dup) throw new ApiError(`You already have this one: “${dup}”. Nothing was moved.`, 'clash'); }
  for (const d of dirs) await mkdir(d);
  for (const o of plan) {
    const e = { from: o.at, name: o.name, dir: o.at, now: o.name, copy: i.seeding };
    if (i.seeding) { await transfer(join(o.at, o.name), o.dir, true); if (o.name !== o.to) await rename(join(o.dir, o.name), o.to); log.copies++; continue; }
    log.list.push(e); store.set('tidylog', log); if (o.name !== o.to) { await rename(join(o.at, o.name), o.to); e.now = o.to; store.set('tidylog', log); }
    if (o.at !== o.dir) { try { await transfer(join(o.at, o.to), o.dir); } catch (x) { const there = await ls(o.dir).catch(() => []); if (!there.some(f => f.name === o.to)) { try { if (o.name !== o.to) await rename(join(o.at, o.to), o.name); e.now = o.name; } catch { } store.set('tidylog', log); throw x; } } e.dir = o.dir; store.set('tidylog', log); }
  }
  for (const d of dirs) { const have = new Set((await ls(d)).map(f => f.name)); if (plan.some(o => o.dir === d && !have.has(o.to))) throw new ApiError('The NAS did not confirm the move. Check the folder before trying again.', 'check'); }
  // An emptied download folder left inside a library would show in Jellyfin as a blank title, so park it beside the library.
  const lib = parent(i.folder || '/'); if (i.folder && !i.seeding && [tset().movies, tset().tv].includes(lib) && parent(lib) !== '/') {
    const park = join(parent(lib), LEFT), name = i.folder.slice(lib.length + 1); try { await mkdir(park); if (!(await ls(park)).some(f => f.name.toLowerCase() === name.toLowerCase())) { await transfer(i.folder, park); log.list.push({ from: lib, name, dir: park, now: name, folder: true }); store.set('tidylog', log); } } catch { }
  }
}
async function runTidy() {
  const l = TD.items.filter(i => !TD.off.has(i.id) && ready(i)); if (!l.length || TD.busy) return; const log = { at: Date.now(), list: [], copies: 0 }, bad = []; let good = 0;
  for (const [n, i] of l.entries()) { TD.busy = { n: n + 1, of: l.length, name: heading(i) }; TD.part = 0; drawTidy(); try { await tidyOne(i, log); good++; const f = i.kind === 'tv' ? showFolder(i) : ''; if (f && !TD.shows.includes(f)) TD.shows.push(f); } catch (e) { bad.push([i, e.message]); if (e.code === 'offline') break; } }
  log.list = log.list.filter(e => e.dir !== e.from || e.now !== e.name); if (log.list.length) store.set('tidylog', log); TD.busy = null; await scanTidy(true); if (S.view !== 'tidy') return toast(`${good} tidied`);
  $('sheetBody').onclick = null; sheet('tidied', bad.length ? (good ? `${good} tidied, ${bad.length} not` : 'Nothing was tidied') : `${good} tidied`, `${good ? `<p class="hint">Jellyfin will pick ${good === 1 ? 'it' : 'them'} up the next time it scans your library.</p>` : ''}${bad.map(([i, m]) => `<div class="item"><p>${esc(heading(i))}</p><p class="hint" style="color:var(--amber)">${esc(m)}</p></div>`).join('')}<div class="acts">${log.list.length ? '<button class="btn" id="uGo">Undo</button>' : ''}<button class="btn go" id="uOk">Done</button></div>`);
  $('uOk').onclick = closeSheet; if ($('uGo')) $('uGo').onclick = () => { closeSheet(); undoTidy(); };
}
async function undoTidy() {
  const log = store.get('tidylog', null); if (!log?.list?.length || TD.busy) return; const left = []; let n = 0; const l = [...log.list].reverse();
  for (const e of l) { TD.busy = { n: ++n, of: l.length, name: e.name, undo: true }; TD.part = 0; drawTidy(); try { const have = e.dir === e.from ? [] : await ls(e.from); if (have.some(f => f.name.toLowerCase() === e.name.toLowerCase())) throw new ApiError(FERR[414], 414); if (e.now !== e.name) { await rename(join(e.dir, e.now), e.name); e.now = e.name; } if (e.dir !== e.from) await transfer(join(e.dir, e.name), e.from); } catch (x) { e.why = x.message; left.push(e); } }
  TD.busy = null; left.length ? store.set('tidylog', { ...log, list: left.reverse() }) : store.set('tidylog', null); await scanTidy(true); toast(left.length ? `${n - left.length} put back, ${left.length} could not be: ${left[0].why}` : 'Everything is back where it was');
}

/* ---------- screens ---------- */
function tidyBar() { const n = (TD.items || []).filter(i => i.sure && !i.seeding).length, b = $('tidyBar'), hide = !n || !!TD.busy; if (b.hidden !== hide) b.hidden = hide; put($('tidyN'), `${n} ${n === 1 ? 'film or show' : 'films and shows'} ready to tidy`); }
const drawBusy = () => { if ($('tBusy') && TD.busy) { put($('tBusy'), `${TD.busy.undo ? 'Putting back' : 'Tidying'} ${TD.busy.n} of ${TD.busy.of}: ${TD.busy.name}`); $('tFill').style.width = ((TD.busy.n - 1 + (TD.part || 0)) / TD.busy.of * 100).toFixed(1) + '%'; } };
function drawTidy() {
  if (S.view !== 'tidy') return; const v = $('v-tidy'), l = TD.items || [], t = tset(), pick = l.filter(i => !TD.off.has(i.id) && ready(i)), log = store.get('tidylog', null), top = scrollY;
  v.innerHTML = `<div class="bar2"><button class="ico" id="tBack" aria-label="Back to downloads">${icon('back')}</button><h1>Tidy up</h1><button class="ico" id="tAgain" aria-label="Look again">${icon('retry')}</button><button class="ico" id="tSet" aria-label="Choose folders">${icon('folder')}</button></div>
  ${TD.busy ? `<div class="pad"><p id="tBusy" aria-live="polite"></p><span class="bar"><i id="tFill"></i></span><p class="hint">Keep the app open until this finishes.</p></div>` : TD.err ? `<p class="pad err">${esc(TD.err)}</p>` : TD.setup ? '<div class="empty"><h2>Choose your folders</h2><p>Tell the app where your films and TV shows live.</p><button class="btn go" id="tSet2">Choose folders</button></div>' : !TD.items || (TD.scanning && !l.length) ? '<p class="pad hint">Looking through your folders</p>' : l.length ? `<p class="pad hint">Nothing moves until you tap Tidy. Tap a name to check or change it.</p>` : `<div class="empty"><h2>All tidy</h2><p>There is nothing new to sort in ${esc(shown(t.movies || ''))} or ${esc(shown(t.tv || ''))}.</p></div>`}
  ${TD.busy ? '' : '<div class="hits">' + l.map((i, n) => { const ok = ready(i), on = ok && !TD.off.has(i.id); return `<div class="trow"><button class="pick2" data-pick="${n}" aria-pressed="${on}" aria-label="${esc(heading(i))}">${icon('check')}</button><button class="tmain" data-edit="${n}"><span class="name">${esc(heading(i))}</span><span class="hint">${esc(i.label)}<br>${size(i.size)}${i.files.length > 1 ? `, ${i.files.length} ${i.kind === 'tv' ? 'episodes' : 'videos'}` : ''}${i.subs.length ? `, ${i.subs.length} ${i.subs.length === 1 ? 'subtitle' : 'subtitles'}` : ''}</span>${ok && (i.sure || i.checked) ? `<span class="goes">to ${esc(shown(goes(i)))}</span>` : `<span class="ask">${i.many ? 'Several videos here. Sort this one by hand.' : 'Not sure about this one. Tap to name it.'}</span>`}${i.seeding ? '<span class="ask">Still seeding, so it would be copied, not moved</span>' : ''}</button></div>`; }).join('') + '</div>'}${TD.short ? '<p class="pad hint">There is a lot here, so this is the first part. Tidy these, then look again.</p>' : ''}
  ${!TD.busy && log?.list?.length ? `<div class="pad"><button class="btn" id="tUndo" style="margin-top:18px">Undo last tidy (${log.list.filter(e => !e.folder).length} ${log.list.filter(e => !e.folder).length === 1 ? 'file' : 'files'}, ${when(log.at / 1000)})</button></div>` : ''}${!TD.busy && l.length ? `<div class="tgo"><button class="btn go" id="tGo">${pick.length ? `Tidy ${pick.length} ${pick.length === 1 ? 'item' : 'items'}` : 'Tick something to tidy'}</button></div>` : ''}`;
  scrollTo(0, top); drawBusy(); $('tBack').onclick = () => show(S.prev && S.prev !== 'tidy' ? S.prev : 'queue'); $('tAgain').onclick = () => scanTidy(); $('tSet').onclick = tidyFolders; if ($('tSet2')) $('tSet2').onclick = tidyFolders; if ($('tUndo')) $('tUndo').onclick = undoTidy; if ($('tGo')) $('tGo').onclick = () => pick.length ? runTidy() : toast('Tick at least one item');
  v.onclick = e => { const p = e.target.closest('[data-pick]'), q = e.target.closest('[data-edit]'); if (p) { const i = l[+p.dataset.pick]; if (!ready(i)) return i.many ? toast('This folder holds several videos. Sort it by hand.') : editTidy(i); TD.off.has(i.id) ? TD.off.delete(i.id) : TD.off.add(i.id); drawTidy(); } else if (q) editTidy(l[+q.dataset.edit]); };
}
function tidyFolders() {
  if (TD.busy) return; $('sheetBody').onclick = null; const t = tset(), row = (k, n) => `<button data-k="${k}">${icon('folder')}<span>${n}<br><small style="max-width:none">${esc(t[k] ? shown(t[k]) : 'Not chosen')}</small></span>${icon('info')}</button>`; sheet('tfold', 'Where things go', `<div class="menu">${row('movies', 'Films')}${row('tv', 'TV shows')}</div><p class="hint">The app also looks for finished files in your default download folder. Whatever is left of a download (samples, text files) stays put, or goes to “${LEFT}” beside your library if it was inside it. Nothing is ever deleted.</p><div class="acts"><button class="btn go" id="tDone">Done</button></div>`);
  $('sheetBody').querySelector('.menu').onclick = e => { const b = e.target.closest('[data-k]'); if (b) chooseFolder(b.dataset.k === 'tv' ? 'TV shows folder' : 'Films folder', '', d => { store.set('tidy', { ...tset(), [b.dataset.k]: '/' + d }); tidyFolders(); }, tidyFolders); }; $('tDone').onclick = () => { closeSheet(); scanTidy(); };
}
function editTidy(i) {
  if (TD.busy) return; $('sheetBody').onclick = null; const d = { kind: i.kind, title: i.title, year: i.year, season: i.season, ep: i.files[0].ep ?? '' }, one = i.files.length === 1;
  const draw = () => {
    sheet('tedit', 'Check the name', `<p class="hint" style="overflow-wrap:anywhere">${esc(i.label)}</p><h3>This is a</h3>${opts('kind', [['film', 'Film'], ['tv', 'TV show']], d.kind)}<div style="margin-top:16px"><label class="f">Title<input id="eT" value="${esc(d.title)}" autocapitalize="words" autocorrect="off"></label></div><div class="two"><label class="f">Year${d.kind === 'tv' ? ', optional' : ''}<input id="eY" inputmode="numeric" maxlength="4" value="${esc(d.year)}"></label>${d.kind === 'tv' && one ? `<label class="f">Season<input id="eS" inputmode="numeric" maxlength="2" value="${esc(d.season)}"></label><label class="f">Episode<input id="eE" inputmode="numeric" maxlength="3" value="${esc(d.ep)}"></label>` : ''}</div>${d.kind === 'tv' && !one && i.files.some(f => f.ep == null) ? '<p class="err">Some files here have no episode number in their name, so sort this one by hand.</p>' : ''}<h3>Files</h3>${i.files.slice(0, 60).map(f => `<div class="item"><p>${esc(f.name)}</p><p class="hint">${size(f.size)}${f.ep != null ? `, season ${f.season} episode ${f.ep}${f.to ? ' to ' + f.to : ''}` : ''}</p></div>`).join('')}<p class="err" id="eErr" role="alert"></p><div class="acts foot"><button class="btn" id="eNo">Leave it out</button><button class="btn go" id="eOk">Looks right</button></div>`);
    onOpts((k, v) => { keep(); d.kind = v; draw(); }); $('eNo').onclick = () => { store.set('tidyskip', [...store.get('tidyskip', []), i.id].slice(-500)); TD.items = TD.items.filter(x => x !== i); closeSheet(); drawTidy(); tidyBar(); toast('Left where it is'); };
    $('eOk').onclick = () => { keep(); const y = String(d.year).trim(), bad = !safeName(d.title) ? 'Enter a title.' : y && !/^(19|20)\d\d$/.test(y) ? 'Enter a four-digit year.' : d.kind === 'film' && !y ? 'Enter the year, so Jellyfin finds the right film.' : d.kind === 'tv' && one && !(/^\d{1,2}$/.test(d.season) && /^\d{1,3}$/.test(d.ep)) ? 'Enter the season and episode numbers.' : ''; if (bad) { $('eErr').textContent = bad; return; }
      Object.assign(i, { kind: d.kind, title: safeName(d.title), year: y ? +y : '', checked: true }); if (d.kind === 'tv' && one) Object.assign(i.files[0], { season: +d.season, ep: +d.ep }); if (ready(i) && !i.seeding) TD.off.delete(i.id); closeSheet(); drawTidy(); };
  }, keep = () => { d.title = $('eT').value; d.year = $('eY').value; if ($('eS')) { d.season = $('eS').value.trim(); d.ep = $('eE').value.trim(); } }; draw();
}
