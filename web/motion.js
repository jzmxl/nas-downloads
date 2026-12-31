'use strict';
/* Movement and the few controls that need it: real springs, rolling digits, sliding
   segments, the drawer you can pull down, hold menus, swipes and the dotted chart.
   Everything here gets to its end state at once when Reduce Motion is on. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- springs, worked out from damping and speed, then handed to CSS ---------- */
function spring(damping, speed) {
  const wd = speed * Math.sqrt(1 - damping * damping), T = 6.9 / (damping * speed);
  const x = t => 1 - Math.exp(-damping * speed * t) * (Math.cos(wd * t) + damping * speed / wd * Math.sin(wd * t));
  const pts = Array.from({ length: 41 }, (_, i) => i === 40 ? 1 : +x(T * i / 40).toFixed(4));
  const ok = window.CSS?.supports?.('transition-timing-function', 'linear(0, 1)');
  return { ms: Math.round(T * 1000), ease: ok ? `linear(${pts.join(',')})` : 'cubic-bezier(.3,1.35,.5,1)' };
}
const SPRING = { snap: spring(.86, 24), bounce: spring(.56, 18), soft: spring(.97, 15) };
for (const [k, s] of Object.entries(SPRING)) document.documentElement.style.setProperty('--' + k, `${s.ms}ms ${s.ease}`);
const move = (el, frames, kind = 'snap', o = {}) => calm.matches ? { finished: Promise.resolve(), cancel() { } } : el.animate(frames, { duration: SPRING[kind].ms, easing: SPRING[kind].ease, ...o });
const haptic = (kind = 'light') => { if (window.webkit?.messageHandlers?.nas) window.webkit.messageHandlers.nas.postMessage({ op: 'tap', kind }).catch(() => { }); };

/* ---------- numbers whose digits roll ---------- */
function roll(el, text) {
  text = String(text); if (!el || el.dataset.t === text) return; const old = el.dataset.t || ''; el.dataset.t = text;
  const shape = s => s.replace(/\d/g, '0');
  if (shape(old) !== shape(text)) el.innerHTML = `<span class="sr"></span><span class="reel" aria-hidden="true">${[...text].map(c => /\d/.test(c) ? `<i class="dg"><b>${'0123456789'.split('').map(n => `<s>${n}</s>`).join('')}</b></i>` : `<i class="ch">${c === ' ' ? '&nbsp;' : esc(c)}</i>`).join('')}</span>`;
  el.firstChild.textContent = text; const d = [...text].filter(c => /\d/.test(c)), cells = el.querySelectorAll('.dg>b');
  const set = () => cells.forEach((b, i) => { b.style.transform = `translateY(${-10 * d[i]}%)`; }); if (shape(old) !== shape(text) && old) { cells.forEach(b => { b.style.transition = 'none'; }); set(); requestAnimationFrame(() => cells.forEach(b => { b.style.transition = ''; })); } else if (!old) requestAnimationFrame(set); else set();
}

/* ---------- segmented control: the black pill slides to what you picked ---------- */
function thumb(el) {
  if (el.id === 'tabbar') { const l = [...el.querySelectorAll('button')], i = l.findIndex(b => b.getAttribute('aria-current') === 'page'); el.querySelector('.thumb')?.style.setProperty('--i', Math.max(0, i)); requestAnimationFrame(() => requestAnimationFrame(() => { el.dataset.set = 1; })); return; }
  const b = el.querySelector('[aria-pressed=true],[aria-current=page]'), t = el.querySelector('.thumb'); if (!t) return; if (!b || !b.offsetWidth) { t.style.opacity = b ? '' : 0; return; }
  t.style.opacity = 1; t.style.width = b.offsetWidth + 'px'; t.style.transform = `translateX(${b.offsetLeft}px)`; if (!el.dataset.set) requestAnimationFrame(() => requestAnimationFrame(() => { el.dataset.set = 1; }));
}
function seg(el, list, val, fn) {
  const sig = list.map(x => x.join('|')).join(); if (el.dataset.sig !== sig) {
    el.dataset.sig = sig; el.classList.add('seg'); el.setAttribute('role', 'group'); delete el.dataset.set;
    el.innerHTML = '<i class="thumb"></i>' + list.map(([v, n, ic]) => `<button type="button" data-v="${esc(v)}"${ic ? ` aria-label="${esc(n)}"` : ''}>${ic ? icon(ic) : esc(n)}</button>`).join('');
    el.onclick = e => { const b = e.target.closest('[data-v]'); if (b && b.getAttribute('aria-pressed') !== 'true') { haptic('select'); el.pick(b.dataset.v); } };
  }
  el.pick = fn; el.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === val)); thumb(el);
}
const thumbs = () => document.querySelectorAll('.seg,.tabbar').forEach(el => { delete el.dataset.set; thumb(el); }); addEventListener('resize', thumbs);

/* ---------- drawer: pull it down to close ---------- */
function pullable(s, close, skip) {
  let y0 = 0, last = 0, at = 0, v = 0, live = false, on = false;
  s.addEventListener('touchstart', e => { const t = e.target; live = e.touches.length === 1 && !skip?.() && (!!t.closest('.sheetHead') || (s.scrollTop <= 0 && !t.closest('input,textarea,select,.slide,.limit,.chips'))); on = false; y0 = last = e.touches[0].clientY; at = e.timeStamp; v = 0; }, { passive: true });
  s.addEventListener('touchmove', e => {
    if (!live) return; const y = e.touches[0].clientY, dy = y - y0; if (!on) { if (dy < -4) { live = false; return; } if (dy < 7) return; on = true; y0 = y; }
    e.preventDefault(); const dt = Math.max(1, e.timeStamp - at); v = .7 * v + .3 * (y - last) / dt; last = y; at = e.timeStamp; const d = y - y0; s.style.transform = `translateY(${d > 0 ? d : d / 6}px)`;
  }, { passive: false });
  const end = () => { if (!on) return; on = live = false; const d = last - y0; if (d > s.offsetHeight * .35 || (v > .55 && d > 20)) return close(d); s.style.transform = ''; move(s, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], 'bounce'); };
  s.addEventListener('touchend', end); s.addEventListener('touchcancel', end);
}

/* ---------- hold for a menu ---------- */
function onHold(box, sel, fn) {
  let t, fired = false, x = 0, y = 0; const stop = () => { clearTimeout(t); t = 0; };
  box.addEventListener('pointerdown', e => { const el = e.target.closest(sel); fired = false; stop(); if (!el || e.button) return; x = e.clientX; y = e.clientY; t = setTimeout(() => { fired = true; haptic('medium'); fn(el, { x, y }); }, 430); });
  box.addEventListener('pointermove', e => { if (t && Math.hypot(e.clientX - x, e.clientY - y) > 9) stop(); }); for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, stop); addEventListener('scroll', stop, { passive: true });
  box.addEventListener('contextmenu', e => { const el = e.target.closest(sel); if (el) { e.preventDefault(); if (!fired && e.pointerType !== 'touch') { stop(); fn(el, { x: e.clientX, y: e.clientY }); } } });
  box.addEventListener('click', e => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
let popped; function closeMenu() { if (!popped) return; const [p, w, f] = popped; popped = null; w.remove(); p.style.pointerEvents = 'none'; const a = p.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: calm.matches ? 1 : 140, easing: 'ease-in', fill: 'forwards' }); a.finished.then(() => p.remove(), () => p.remove()); try { f?.focus({ preventScroll: true }); } catch { } }
/* items: [icon, label, action, 'red' | undefined] or null for a gap */
function menu(at, items, title) {
  closeMenu(); const w = document.createElement('div'), p = document.createElement('div'), r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y }; w.className = 'popShade'; p.className = 'pop'; p.setAttribute('role', 'menu');
  items = items.filter(x => x !== undefined && x !== false); p.innerHTML = (title ? `<p>${esc(title)}</p>` : '') + items.map((x, i) => x ? `<button role="menuitem" data-i="${i}"${x[3] === 'red' ? ' class="red"' : ''}${x[3] === 'on' ? ' aria-checked="true"' : ''}>${x[0] ? icon(x[0]) : x[0] === '' ? '<svg class="i"></svg>' : ''}<span>${esc(x[1])}</span></button>` : '<hr>').join('');
  document.body.append(w, p); const W = p.offsetWidth, H = p.offsetHeight, vw = innerWidth, vh = innerHeight, below = r.bottom + 8 + H < vh - 12 || r.top < vh / 2;
  const left = Math.min(vw - W - 12, Math.max(12, r.left + (r.right - r.left) / 2 > vw / 2 ? r.right - W : r.left)), top = Math.min(vh - H - 12, Math.max(12, below ? r.bottom + 8 : r.top - H - 8));
  p.style.left = left + 'px'; p.style.top = top + 'px'; p.style.transformOrigin = `${Math.round((r.left + r.right) / 2 - left)}px ${below ? 0 : H}px`; move(p, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, offset: .25 }, { opacity: 1, transform: 'none' }], 'bounce');
  popped = [p, w, document.activeElement]; w.onclick = closeMenu; p.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { const run = items[+b.dataset.i][2]; closeMenu(); run(); } }; p.querySelector('button')?.focus({ preventScroll: true });
}

/* ---------- going into a folder or page, and swiping back from the edge ---------- */
function slide(el, dir, draw) {
  if (calm.matches || !dir || !el.offsetWidth) { draw(); return; } const r = el.getBoundingClientRect(), g = el.cloneNode(true); g.removeAttribute('id'); g.querySelectorAll('[id]').forEach(x => x.removeAttribute('id')); g.classList.add('ghost'); Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px' }); g.setAttribute('aria-hidden', 'true'); g.inert = true;
  document.body.append(g); draw(); const x = innerWidth; move(g, [{ transform: 'none', opacity: 1 }, { transform: `translateX(${-dir * x * .3}px)`, opacity: 0 }], 'soft').finished.then(() => g.remove(), () => g.remove()); move(el, [{ transform: `translateX(${dir * x}px)` }, { transform: 'none' }], 'soft');
}
function edgeBack(el, can, go) {
  let x0 = 0, dx = 0, on = false, at = 0;
  el.addEventListener('touchstart', e => { on = e.touches.length === 1 && e.touches[0].clientX < 26 && can(); x0 = e.touches[0].clientX; dx = 0; at = e.timeStamp; }, { passive: true });
  el.addEventListener('touchmove', e => { if (!on) return; dx = Math.max(0, e.touches[0].clientX - x0); if (dx > 8) { e.preventDefault(); el.style.transform = `translateX(${dx}px)`; } }, { passive: false });
  const end = e => { if (!on) return; on = false; const fast = dx / Math.max(1, e.timeStamp - at) > .5, d = dx; el.style.transform = ''; if (d > innerWidth * .33 || (fast && d > 40)) { haptic('select'); go(); } else if (d) move(el, [{ transform: `translateX(${d}px)` }, { transform: 'none' }], 'snap'); }; el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}

/* ---------- swipe a row sideways: left for one action, right for another ---------- */
function swipeRows(box, rowSel, faceSel, act, ok) {
  let row, face, x0, y0, dx = 0, mode = 0; const LIM = 92;
  box.addEventListener('touchstart', e => { row = e.target.closest(rowSel); mode = 0; dx = 0; if (!row || e.touches.length > 1 || !ok()) { row = null; return; } face = row.querySelector(faceSel); x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; if (x0 < 26) row = null; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!row || mode === 2) return; const x = e.touches[0].clientX - x0, y = e.touches[0].clientY - y0; if (!mode) { if (Math.abs(y) > 8 && Math.abs(y) > Math.abs(x)) { mode = 2; return; } if (Math.abs(x) < 10) return; mode = 1; x0 += x; row.classList.add('swiping'); }
    e.preventDefault(); let d = e.touches[0].clientX - x0; if ((d < 0 && !row.dataset.l) || (d > 0 && !row.dataset.r)) d /= 8; const was = Math.abs(dx) > LIM; if (Math.abs(d) > LIM) d = Math.sign(d) * (LIM + (Math.abs(d) - LIM) * .35); dx = d; if (was !== Math.abs(dx) > LIM) haptic('select'); face.style.transform = `translateX(${d}px)`; row.classList.toggle('far', Math.abs(dx) > LIM); row.dataset.side = d < 0 ? 'l' : 'r';
  }, { passive: false });
  const end = () => { if (!row || mode !== 1) return; const r = row, f = face, d = dx, go = Math.abs(d) > LIM && (d < 0 ? r.dataset.l : r.dataset.r); row = null; f.style.transform = ''; const a = move(f, [{ transform: `translateX(${d}px)` }, { transform: 'none' }], 'bounce'); a.finished.then(() => r.classList.remove('swiping', 'far'), () => { }); if (go) act(r, go); }; box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
}

/* ---------- slide to confirm, for things you should not do by accident ---------- */
function slideConfirm(el, label, fn) {
  el.className = 'slide'; el.innerHTML = `<span>${esc(label)}</span><button type="button" aria-label="${esc(label)}">${icon('info')}</button>`; const k = el.querySelector('button'), s = el.querySelector('span'); let x0 = 0, on = false, d = 0, done = false; const max = () => el.clientWidth - k.offsetWidth - 10;
  k.addEventListener('pointerdown', e => { if (done) return; on = true; x0 = e.clientX; k.setPointerCapture(e.pointerId); }); k.addEventListener('pointermove', e => { if (!on) return; d = Math.max(0, Math.min(max(), e.clientX - x0)); k.style.transform = `translateX(${d}px)`; s.style.opacity = 1 - d / max() * 1.4; });
  const fire = () => { done = true; k.style.transform = `translateX(${max()}px)`; s.style.opacity = 0; haptic('done'); fn(); }, end = () => { if (!on) return; on = false; if (d > max() * .9) return fire(); k.style.transform = ''; s.style.opacity = ''; move(k, [{ transform: `translateX(${d}px)` }, { transform: 'none' }], 'bounce'); d = 0; }; k.addEventListener('pointerup', end); k.addEventListener('pointercancel', end); k.addEventListener('keydown', e => { if (e.key === 'Enter' && !done) fire(); });
}

/* ---------- dotted chart: down speed rises from the line, up speed hangs below it ---------- */
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function dots(cv, hist, o = {}) {
  const w = cv.clientWidth, h = cv.clientHeight; if (!w) return; const dpr = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const pitch = 7, cols = Math.floor((w + 2) / pitch), rows = Math.floor(h / pitch), low = Math.max(2, Math.round(rows * .28)), up = rows - low, H = hist.slice(-cols), top = Math.max(o.floor || 5e5, ...H.map(p => p[0])), low2 = Math.max(o.floor || 5e5, ...H.map(p => p[1]));
  const want = Array.from({ length: cols }, (_, i) => { const p = H[i - (cols - H.length)]; return p ? [Math.max(p[0] ? 1 : 0, p[0] / top * up), Math.max(p[1] ? 1 : 0, p[1] / low2 * low)] : [0, 0]; }), from = cv.now?.length === cols ? cv.now : want.map(() => [0, 0]), t0 = performance.now(), run = calm.matches ? 1 : 420, id = cv.run = {};
  const blue = cssVar('--blue'), ink = cssVar('--ink'), dim = cssVar('--dim'), x = cv.getContext('2d');
  const frame = t => {
    if (cv.run !== id) return; const k = Math.min(1, (t - t0) / run), e = 1 - (1 - k) ** 3; cv.now = want.map((p, i) => [from[i][0] + (p[0] - from[i][0]) * e, from[i][1] + (p[1] - from[i][1]) * e]); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const above = r < up, n = above ? up - r : r - up + 1, v = cv.now[c][above ? 0 : 1], lit = v >= n - .5; if (!lit && (above ? n > 1 : true) && !(o.grid)) continue; x.globalAlpha = lit ? 1 : .55; x.fillStyle = lit ? above ? blue : ink : dim; x.beginPath(); x.arc(c * pitch + 2.5, r * pitch + 3, 2, 0, 7); x.fill(); }
    x.globalAlpha = 1; if (k < 1) requestAnimationFrame(frame);
  }; requestAnimationFrame(frame); if (calm.matches || document.hidden) frame(t0 + run);
}

/* ---------- dial made of ticks ---------- */
function dial(el, pct, label) {
  const n = 41, lit = Math.round(Math.max(0, Math.min(1, pct)) * (n - 1)); if (!el.firstChild) { let s = ''; for (let i = 0; i < n; i++) { const a = (-210 + i * 240 / (n - 1)) * Math.PI / 180, c = Math.cos(a), d = Math.sin(a); s += `<line x1="${(60 + c * 46).toFixed(1)}" y1="${(60 + d * 46).toFixed(1)}" x2="${(60 + c * 55).toFixed(1)}" y2="${(60 + d * 55).toFixed(1)}" style="transition-delay:${i * 7}ms"/>`; } el.innerHTML = `<svg viewBox="0 0 120 94" aria-hidden="true">${s}<circle r="4.500"/></svg>`; }
  el.querySelectorAll('line').forEach((l, i) => l.classList.toggle('on', i <= lit)); const c = el.querySelector('circle'); c.style.transform = `rotate(${-210 + Math.max(0, Math.min(1, pct)) * 240}deg)`; if (label) el.setAttribute('aria-label', label);
}
