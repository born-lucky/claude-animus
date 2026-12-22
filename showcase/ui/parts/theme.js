// owner: THEME (Dec 19). Light / Dark switch for Animus. Dark = Claude's own dark theme, copied (parts/theme.css holds the
// tokens). Settings > Theme. Kept in localStorage 'theme' and in showcase.json (ui.theme) when the server takes it.
// The other parts still have some light colours written straight into their rules (white glass, pale washes, icy
// blues). When dark is on, this file reads every same-origin stylesheet once and writes a dark copy of just those
// declarations (scoped to html[data-theme="dark"]) into one <style>, placed before theme.css so theme.css has the last
// word. Parts that load later are picked up as they arrive. Light mode never runs any of this.
// Animus.theme() -> 'light' | 'dark';  Animus.theme('dark' | 'light');  Animus.on('theme', ({theme}) => ...)
(() => {
  const A = window.Animus;
  if (!A) return;
  const root = document.documentElement;
  const KEY = 'theme';
  const SCOPE = 'html[data-theme="dark"]';
  const now = () => root.dataset.theme === 'dark' ? 'dark' : 'light';
  const log = (what, e) => console.warn('[theme]', what, e);

  // ---------- colour mapping ----------
  const COLOR_RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\([^()]*\)/gi;
  function parse(s) {
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length <= 4) h = h.split('').map(c => c + c).join('');
      const n = parseInt(h.slice(0, 6), 16);
      return [n >> 16 & 255, n >> 8 & 255, n & 255, h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1];
    }
    if (/var\(/.test(s)) return null;
    const p = s.replace(/^rgba?\(|\)$/g, '').split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    if (p.length < 3 || p.some(isNaN)) return null;
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  function hsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  const rgba = (c, a) => `rgba(${c},${+Math.min(1, Math.max(0, a)).toFixed(3)})`;
  function mapColour(kind, lit, grad) {
    const c = parse(lit);
    if (!c) return lit;
    const [h, s, l] = hsl(c), a = c[3];
    const cool = s > 0.3 && h >= 165 && h <= 265 && l > 0.2 && l < 0.92;   // the icy blues / teals: Claude uses its clay here
    if (cool) return kind === 'text' ? rgba('232,149,122', a) : rgba('217,119,87', kind === 'bg' ? a * 0.9 : a);
    if (kind === 'bg') {
      if (grad && l >= 0.9) return rgba('255,255,255', a * 0.03);   // glossy white sheens: Claude's surfaces are flat
      if (l >= 0.9) return rgba('48,48,46', a);
      if (l >= 0.75) return rgba('38,38,36', a);
      if (l >= 0.5) return rgba('31,30,29', a);
      return lit;
    }
    if (kind === 'border') return l >= 0.6 ? rgba('222,220,210', Math.min(0.3, a * 0.2 + 0.05)) : rgba('222,220,210', Math.min(0.25, a * 1.2));
    if (kind === 'shadow') return l >= 0.6 ? rgba('255,255,255', a * 0.05) : rgba('0,0,0', a * 2.2);
    if (kind === 'text') {
      if (l < 0.2) return rgba('250,249,245', a);
      if (l < 0.5) return rgba('194,192,182', a);
      return lit;
    }
    return lit;
  }
  const kindOf = p => /^background/.test(p) ? 'bg' : /^(border|outline|column-rule)/.test(p) ? 'border'
    : /shadow$/.test(p) ? 'shadow' : /^(color|fill|stroke|caret-color|text-decoration-color|-webkit-text-fill-color)$/.test(p) ? 'text' : null;

  // a part's own colour tokens (--u-card, --u-bar ...): guess the use from the name
  const varKind = p => /ink|text|fg|font/.test(p) ? 'text' : /line|border|edge|hair|rim|ring/.test(p) ? 'border'
    : /shadow|glow|lift|^--e\d/.test(p) ? 'shadow' : 'bg';

  // ---------- selectors ----------
  function splitTop(sel) {   // split at commas that are not inside (...) or [...]
    const out = []; let d = 0, cur = '';
    for (const ch of sel) {
      if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--;
      if (ch === ',' && !d) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim()).filter(Boolean);
  }
  function scope(sel) {
    return splitTop(sel).map(s => {
      if (s.startsWith(':root')) return SCOPE + s.slice(5);
      if (/^html(?![\w-])/.test(s)) return SCOPE + s.slice(4);
      return SCOPE + ' ' + s;
    }).join(',');
  }

  // ---------- the dark copy ----------
  const seen = new WeakSet();
  let out = null;
  function rulesOf(list, acc) {
    for (const r of list) {
      if (r.cssRules && !r.selectorText) {   // @media / @supports: keep the wrapper
        const inner = []; rulesOf(r.cssRules, inner);
        if (inner.length && r.conditionText != null) acc.push(`@${r.constructor.name === 'CSSSupportsRule' ? 'supports' : 'media'} ${r.conditionText}{${inner.join('')}}`);
        continue;
      }
      if (!r.selectorText || !r.style) continue;
      const decl = [];
      const clipText = /text/.test(r.style.getPropertyValue('background-clip') + r.style.getPropertyValue('-webkit-background-clip'));   // gradient lettering
      for (let i = 0; i < r.style.length; i++) {
        const p = r.style[i];
        let k = p.startsWith('--') ? varKind(p) : kindOf(p);
        if (k === 'bg' && clipText) k = 'text';
        if (!k) continue;
        const v = r.style.getPropertyValue(p);
        if (!v || !COLOR_RE.test(v)) { COLOR_RE.lastIndex = 0; continue; }
        COLOR_RE.lastIndex = 0;
        const grad = /gradient\(/.test(v) && /transparent|,\s*0\)/.test(v);   // a sheen: fades to nothing
        const nv = v.replace(COLOR_RE, m => mapColour(k, m, grad));
        if (nv !== v) decl.push(`${p}:${nv}${r.style.getPropertyPriority(p) ? '!important' : ''}`);
      }
      // "ink pill" rules (background: var(--ink); color: #fff): the ink turns light in dark mode, so the text turns dark
      const bgv = r.style.getPropertyValue('background') || r.style.getPropertyValue('background-color');
      const fg = r.style.getPropertyValue('color');
      if (/var\(--ink\)/.test(bgv) && fg && /^(#fff\b|#ffffff|white|rgba?\(255,\s*255,\s*255)/i.test(fg.trim())) decl.push('color:#1f1e1d');
      if (decl.length) acc.push(`${scope(r.selectorText)}{${decl.join(';')}}`);
    }
  }
  function own(sheet) {
    const n = sheet.ownerNode;
    return n && (n === out || (n.href && /\/ui\/parts\/theme\.css/.test(n.href)));
  }
  function build() {
    if (now() !== 'dark') return;
    const link = document.querySelector('link[href*="/ui/parts/theme.css"]');
    if (!out) {
      out = document.createElement('style'); out.id = 'themeDarkCopy';
      if (link) link.parentNode.insertBefore(out, link); else document.head.appendChild(out);
    }
    const acc = [];
    for (const sh of document.styleSheets) {
      if (seen.has(sh) || own(sh)) continue;
      let list;
      try { list = sh.cssRules; } catch (e) { seen.add(sh); log('skip sheet ' + sh.href, e); continue; }
      if (!list) continue;
      seen.add(sh);
      rulesOf(list, acc);
    }
    if (acc.length) out.textContent += acc.join('\n') + '\n';
  }
  // parts that arrive later (the wave-2/3 loader adds links and scripts after DOMContentLoaded)
  new MutationObserver(ms => {
    for (const m of ms) for (const n of m.addedNodes) {
      if (n.tagName === 'LINK' && n.rel === 'stylesheet') n.addEventListener('load', build, { once: true });
      else if (n.tagName === 'STYLE' && n !== out) setTimeout(build, 0);
    }
  }).observe(document.head, { childList: true });
  addEventListener('load', build);

  // ---------- switch ----------
  function set(t, quiet) {
    t = t === 'dark' ? 'dark' : 'light';
    const was = now();
    root.dataset.theme = t; document.body.dataset.theme = t;
    try { localStorage.setItem(KEY, t); } catch (e) { log('save', e); }
    if (t === 'dark') build();
    document.querySelectorAll('#settings [data-theme-pick]').forEach(b => b.classList.toggle('on', b.dataset.themePick === t));
    if (was !== t) { try { A.emit && A.emit('theme', { theme: t }); } catch (e) { log('emit', e); } }
    const api = A.ui && A.ui.api;
    if (!quiet && api) api('/api/conf', { ui: { theme: t } }).catch(e => log('conf', e));
  }
  A.theme = t => t === undefined ? now() : set(t);

  // Settings > Theme, right under Accent (the settings panel redraws itself, so the row is put back each time)
  function addRow() {
    const box = document.getElementById('settings');
    if (!box || box.querySelector('[data-theme-row]')) return;
    const row = document.createElement('div');
    row.className = 'setrow'; row.dataset.themeRow = '1';
    row.innerHTML = '<span>Theme<small>Light is the icy glass. Dark is Claude\'s dark look.</small></span><span class="seg" role="group" aria-label="Theme">'
      + [['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button class="${now() === k ? 'on' : ''}" data-theme-pick="${k}"><i class="sw ${k}"></i>${l}</button>`).join('') + '</span>';
    const accent = box.querySelector('.setrow [data-accent]');
    const after = accent && accent.closest('.setrow');
    if (after) after.after(row); else box.appendChild(row);
  }
  const box = document.getElementById('settings');
  if (box) {
    new MutationObserver(addRow).observe(box, { childList: true, subtree: true });
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-theme-pick]');
      if (!b) return;
      set(b.dataset.themePick);
      try { if (A.ui && A.ui.play) A.ui.play('tap', b); } catch (err) { log('sound', err); }
    });
    addRow();
  }

  // start: localStorage first (no flash), then showcase.json if it says otherwise
  let saved = 'light';
  try { saved = localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { log('read', e); }
  const asked = new URLSearchParams(location.search).get('theme');   // ?theme=dark|light (screenshots, tests)
  if (asked === 'dark' || asked === 'light') saved = asked;
  set(saved, true);
  const getJSON = A.ui && A.ui.getJSON;
  if (getJSON && !asked) getJSON('/api/conf').then(c => { const t = c && c.ui && c.ui.theme; if ((t === 'dark' || t === 'light') && t !== now()) set(t, true); }, e => log('conf read', e));
})();
