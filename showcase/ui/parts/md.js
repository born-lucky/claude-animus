// owner: Wave-3 NOTES UI task (T4): Animus.md(text, {resolveLink, fileUrl}) -> html string. No dependencies.
// Safety model: nothing from the note reaches the output unescaped. Every piece of note text goes through esc() exactly once;
// the only tags in the output are the ones written by this file, and the only attributes are class, data-*, align, alt, start,
// loading, type/disabled/checked (task boxes) and src (always fileUrl(), which must be a same-origin "/..." path).
// Links never get an href: http(s) links carry data-href and are opened by the view through openUrl(); wikilinks carry data-wl.
// Raw HTML in a note therefore shows as text. Tested by showcase/tools/test-md.mjs (constructs + XSS vectors + tag allowlist).
(() => {
  'use strict';
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  const escKeep = s => String(s == null ? '' : s).replace(/[&<>"'`]/g, c => ESC[c]);
  // esc() also drops the internal placeholders (NUL n NUL): a held piece of html can never be restored inside an attribute
  // or inside another held piece. Only the main text line of inline() keeps them (escKeep).
  const esc = s => escKeep(String(s == null ? '' : s).replace(/\u0000\d*\u0000?/g, ''));
  const IMG = /\.(png|jpe?g|gif|webp|avif)$/i;
  const HTTP = /^https?:\/\/[^\s\u0000<>"'`\\]+$/i;
  const MAX_INLINE = 20000;          // a single block longer than this is shown as plain text (keeps the lazy patterns cheap)
  const MAX_DEPTH = 8;

  function md(text, opt) {
    opt = opt || {};
    const resolve = typeof opt.resolveLink === 'function' ? opt.resolveLink : () => null;
    const fileUrl = typeof opt.fileUrl === 'function' ? opt.fileUrl : p => '/api/notes/file?path=' + encodeURIComponent(p);
    let src = String(text == null ? '' : text).replace(/\u0000/g, '').replace(/\r\n?/g, '\n');
    if (opt.frontmatter !== true) src = src.replace(/^\uFEFF?---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/, '');   // YAML block at the very top
    src = src.replace(/%%[\s\S]*?%%/g, '');                                                                              // Obsidian comments

    /* ---------- inline ---------- */
    function safeSrc(target) {
      let u = ''; try { u = String(fileUrl(target) || ''); } catch { u = ''; }
      return /^\/(?!\/)[^\s\u0000]*$/.test(u) ? u : '';                    // same-origin path only
    }
    function wikilink(inner, embed) {
      let [target, alias] = inner.split(/\\?\|/);                           // [[target|alias]]  (\| inside tables)
      target = (target || '').trim(); alias = (alias || '').trim();
      if (!target) return esc((embed ? '!' : '') + '[[' + inner + ']]');
      const file = target.split('#')[0].trim() || target;
      let path = null; try { path = resolve(file, { embed: !!embed }) || null; } catch { path = null; }
      if (embed && IMG.test(file)) {
        const u = safeSrc(typeof path === 'string' ? path : file);
        if (u) return `<img class="mdimg" src="${esc(u)}" alt="${esc(/^\d+(x\d+)?$/.test(alias) ? file : alias || file)}" loading="lazy">`;
      }
      const label = alias || (target.includes('#') ? target.replace(/^#/, '').replace('#', ' › ') : target);
      return `<a class="wl${path ? '' : ' missing'}" data-wl="${esc(file)}"${typeof path === 'string' ? ` data-path="${esc(path)}"` : ''}>${esc(label)}</a>`;
    }
    function emph(h) {                                                      // h is already escaped
      if (h.length > MAX_INLINE) return h;
      return h
        .replace(/\*\*\*(?=\S)([^\n]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>')
        .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^\w\\])__(?=\S)([^\n]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
        .replace(/\*(?=[^\s*])([^\n*]*?[^\s*])\*/g, '<em>$1</em>')
        .replace(/(^|[^\w\\])_(?=[^\s_])([^\n_]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>')
        .replace(/~~(?=\S)([^\n]*?\S)~~/g, '<del>$1</del>')
        .replace(/==(?=\S)([^\n]*?\S)==/g, '<mark>$1</mark>');
    }
    function inline(raw, lite) {
      raw = String(raw);
      if (lite) raw = raw.replace(/\u0000\d*\u0000?/g, '');               // a label inside a link: pieces held by the outer call are dropped, never re-read
      if (raw.length > MAX_INLINE) return esc(raw);
      const keep = [], hold = html => '\u0000' + (keep.push(html) - 1) + '\u0000';
      let s = raw;
      s = s.replace(/(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, (m, t, code) => hold(`<code>${esc(code.replace(/^ (.+) $/, '$1'))}</code>`));
      if (!lite) {                                                          // before the backslash escapes: [[a\|b]] in a table keeps its alias
        s = s.replace(/(?<!\\)!\[\[([^\[\]\n]{1,400}?)\]\]/g, (m, inner) => hold(wikilink(inner, true)));
        s = s.replace(/(?<!\\)\[\[([^\[\]\n]{1,400}?)\]\]/g, (m, inner) => hold(wikilink(inner, false)));
      }
      s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|~=>])/g, (m, c) => hold(esc(c)));
      if (!lite) {
        s = s.replace(/(!?)\[([^\]\n]{0,400})\]\(\s*<?((?:[^()\s<>]|\([^()\s<>]*\)){1,2000})>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g, (m, bang, label, dest) => {
          if (HTTP.test(dest)) return hold(`<a class="xl" data-href="${esc(dest)}">${inline(label || dest, true)}</a>`);   // remote pictures are links: nothing is fetched from the web
          if (!/^[a-z][a-z0-9+.-]*:/i.test(dest) && !dest.startsWith('//') && !dest.startsWith('#')) {                   // a relative path inside the vault
            let file = dest; try { file = decodeURIComponent(dest); } catch {}
            file = file.split('#')[0];
            if (bang && IMG.test(file)) { let p = null; try { p = resolve(file, { embed: true }); } catch {} const u = safeSrc(typeof p === 'string' ? p : file); if (u) return hold(`<img class="mdimg" src="${esc(u)}" alt="${esc(label)}" loading="lazy">`); }
            return hold(wikilink(file.replace(/\.md$/i, '') + '|' + (label || file), false));
          }
          return hold(inline(label, true));                                 // javascript:, data:, file:, obsidian: ... -> just the words
        });
        s = s.replace(/<(https?:\/\/[^\s<>"'`\\]{1,2000})>/gi, (m, u) => hold(`<a class="xl" data-href="${esc(u)}">${esc(u)}</a>`));
        s = s.replace(/(^|[\s(\u0000])(https?:\/\/[^\s<>"'`\\\u0000]{1,2000})/gi, (m, pre, u) => {
          let tail = ''; const t = u.match(/[.,;:!?)\]}*_~]+$/); if (t) { tail = t[0]; u = u.slice(0, -tail.length); }
          return HTTP.test(u) ? pre + hold(`<a class="xl" data-href="${esc(u)}">${esc(u)}</a>`) + tail : m;
        });
      }
      s = emph(escKeep(s));
      if (!lite) s = s.replace(/(^|[\s(])#([A-Za-z\u00C0-\uFFFF][\w\u00C0-\uFFFF/-]{0,60})(?![\w;])/g, (m, pre, tag) => `${pre}<span class="mdtag" data-tag="${tag}">#${tag}</span>`);
      s = s.replace(/\u0000(\d+)\u0000/g, (m, n) => keep[+n] == null ? '' : keep[+n]);   // one pass: held pieces never contain placeholders
      return s.replace(/\u0000/g, '');
    }

    /* ---------- blocks ---------- */
    const indentOf = l => { let n = 0; for (const c of l) { if (c === ' ') n++; else if (c === '\t') n += 4; else break; } return n; };
    const dedent = (l, n) => { let i = 0, w = 0; while (i < l.length && w < n && (l[i] === ' ' || l[i] === '\t')) { w += l[i] === '\t' ? 4 : 1; i++; } return l.slice(i); };
    const RE = {
      fence: /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/,
      head: /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/,
      hr: /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/,
      quote: /^ {0,3}>[ \t]?(.*)$/,
      li: /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/,
      task: /^\[([ xX\-/>!?])\][ \t]+(.*)$/,
      tsep: /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/,
      callout: /^\[!([A-Za-z][\w-]{0,30})\][+-]?[ \t]*(.*)$/,
    };
    const cells = l => { let t = l.trim(); if (t.startsWith('|')) t = t.slice(1); if (/(^|[^\\])\|$/.test(t)) t = t.slice(0, -1); return t.split(/(?<!\\)\|/).map(c => c.trim()); };

    function blocks(lines, depth) {
      let out = '', i = 0;
      const para = [];
      const flush = () => { if (para.length) { out += `<p>${para.map(l => inline(l.trim())).join('<br>')}</p>`; para.length = 0; } };
      while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) { flush(); i++; continue; }
        let m;
        if ((m = RE.fence.exec(line))) {                                    // fenced code
          flush();
          const mark = m[1][0], len = m[1].length, lang = (m[2] || '').replace(/[^\w+#.-]/g, '').slice(0, 24), body = []; i++;
          const close = new RegExp('^ {0,3}' + (mark === '`' ? '`' : '~') + '{' + len + ',}[ \\t]*$');
          while (i < lines.length && !close.test(lines[i])) body.push(lines[i++]);
          i++;
          out += `<pre class="mdcode"${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${esc(body.join('\n'))}</code></pre>`;
          continue;
        }
        if ((m = RE.head.exec(line))) { flush(); const n = m[1].length; out += `<h${n}>${inline(m[2])}</h${n}>`; i++; continue; }
        if (RE.hr.test(line) && !para.length) { out += '<hr>'; i++; continue; }
        if (RE.hr.test(line) && /^ {0,3}[*_]/.test(line)) { flush(); out += '<hr>'; i++; continue; }
        if (/^ {0,3}(=+|-+)[ \t]*$/.test(line) && para.length) {             // setext heading
          const n = line.trim()[0] === '=' ? 1 : 2, t = para.splice(0).map(l => inline(l.trim())).join(' '); out += `<h${n}>${t}</h${n}>`; i++; continue;
        }
        if ((m = RE.quote.exec(line))) {                                    // quote / callout
          flush();
          const q = [];
          while (i < lines.length && (m = RE.quote.exec(lines[i]))) { q.push(m[1]); i++; }
          const c = RE.callout.exec(q[0] || '');
          if (c) {
            const kind = c[1].toLowerCase(), title = c[2] || kind[0].toUpperCase() + kind.slice(1);
            out += `<blockquote class="callout" data-callout="${esc(kind)}"><div class="ct">${inline(title)}</div>${depth < MAX_DEPTH ? blocks(q.slice(1), depth + 1) : esc(q.slice(1).join('\n'))}</blockquote>`;
          } else out += `<blockquote>${depth < MAX_DEPTH ? blocks(q, depth + 1) : esc(q.join('\n'))}</blockquote>`;
          continue;
        }
        if (line.includes('|') && i + 1 < lines.length && RE.tsep.test(lines[i + 1]) && lines[i + 1].includes('-') && (lines[i + 1].includes('|') || line.trim().startsWith('|'))) {   // table
          const head = cells(line), sep = cells(lines[i + 1]);
          if (head.length === sep.length) {
            flush();
            const al = sep.map(c => (c.startsWith(':') && c.endsWith(':')) ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : '');
            const cell = (tag, c, k) => `<${tag}${al[k] ? ` align="${al[k]}"` : ''}>${inline(c || '')}</${tag}>`;
            let t = `<div class="mdtable"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>`;
            i += 2;
            while (i < lines.length && lines[i].trim() && lines[i].includes('|')) { const r = cells(lines[i]); t += `<tr>${head.map((_, k) => cell('td', r[k], k)).join('')}</tr>`; i++; }
            out += t + '</tbody></table></div>';
            continue;
          }
        }
        if ((m = RE.li.exec(line)) && (!para.length || indentOf(line) < 4)) {   // list (nested by indent)
          flush();
          const base = indentOf(line), ordered = /\d/.test(m[2][0]), start = ordered ? parseInt(m[2], 10) : 0;
          let items = '', anyTask = false;
          while (i < lines.length) {
            const mm = RE.li.exec(lines[i]);
            if (!mm || indentOf(lines[i]) > base + 1 || indentOf(lines[i]) < base || /\d/.test(mm[2][0]) !== ordered) break;
            let textLine = mm[3], box = ''; i++;
            const tk = RE.task.exec(textLine);
            if (tk) { anyTask = true; textLine = tk[2]; box = `<input type="checkbox" disabled${tk[1] === ' ' ? '' : ' checked'}>`; }
            const kids = [];
            while (i < lines.length) {
              const l = lines[i];
              if (!l.trim()) { let j = i + 1; while (j < lines.length && !lines[j].trim()) j++; if (j < lines.length && indentOf(lines[j]) > base + 1) { kids.push(''); i++; continue; } break; }
              if (indentOf(l) > base + 1) { kids.push(l); i++; continue; }
              if (!RE.li.test(l) && !RE.head.test(l) && !RE.fence.test(l) && !RE.quote.test(l) && !RE.hr.test(l) && !kids.length) { textLine += '\n' + l.trim(); i++; continue; }   // lazy continuation
              break;
            }
            let sub = '';
            if (kids.length) { const min = Math.min(...kids.filter(k => k.trim()).map(indentOf)); sub = depth < MAX_DEPTH ? blocks(kids.map(k => dedent(k, min)), depth + 1) : esc(kids.join('\n')); }
            items += `<li${tk ? ` class="task${tk[1] === ' ' ? '' : ' done'}"` : ''}>${box}${tk ? '<span>' : ''}${textLine.split('\n').map(x => inline(x)).join('<br>')}${tk ? '</span>' : ''}${sub}</li>`;
            while (i < lines.length && !lines[i].trim()) { let j = i; while (j < lines.length && !lines[j].trim()) j++; if (j < lines.length && RE.li.test(lines[j]) && indentOf(lines[j]) === base) { i = j; } break; }
          }
          out += ordered ? `<ol${anyTask ? ' class="tasks"' : ''}${start > 1 && start < 1e9 ? ` start="${start}"` : ''}>${items}</ol>` : `<ul${anyTask ? ' class="tasks"' : ''}>${items}</ul>`;
          continue;
        }
        if (/^(?: {4,}|\t)/.test(line) && !para.length) {                   // indented code
          const body = [];
          while (i < lines.length && (/^(?: {4,}|\t)/.test(lines[i]) || (!lines[i].trim() && i + 1 < lines.length && /^(?: {4,}|\t)/.test(lines[i + 1])))) body.push(dedent(lines[i++], 4));
          out += `<pre class="mdcode"><code>${esc(body.join('\n'))}</code></pre>`;
          continue;
        }
        para.push(line); i++;
      }
      flush();
      return out;
    }
    return blocks(src.split('\n'), 0);
  }

  md.esc = esc;
  // plain one-line text of a markdown string (for excerpts made on the client, e.g. a draft preview)
  md.plain = t => String(t == null ? '' : t).replace(/^---\n[\s\S]*?\n---\n?/, '').replace(/```[\s\S]*?```/g, ' ').replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, '').replace(/[*_~`=]{1,3}/g, '').replace(/\s+/g, ' ').trim();
  const root = typeof window !== 'undefined' ? window : globalThis;
  root.Animus = root.Animus || {};
  root.Animus.md = md;
  if (typeof module !== 'undefined' && module.exports) module.exports = md;
})();
