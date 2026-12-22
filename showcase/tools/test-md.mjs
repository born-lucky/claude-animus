// owner: Wave-3 NOTES UI task (T4). Pure-function test of ui/parts/md.js: every construct + XSS vectors.   node showcase/tools/test-md.mjs
import { createRequire } from 'node:module';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
require(path.join(HERE, '..', 'ui', 'parts', 'md.js'));
const md = globalThis.Animus.md;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : '\n     ' + String(extra).slice(0, 400)); } };
const has = (name, src, want, opt) => { const h = md(src, opt); ok(name, typeof want === 'string' ? h.includes(want) : want.test(h), h); return h; };
const not = (name, src, bad, opt) => { const h = md(src, opt); ok(name, typeof bad === 'string' ? !h.includes(bad) : !bad.test(h), h); return h; };

/* ---------- the allowlist: every tag and attribute in any output must be one md.js writes ---------- */
const TAGS = new Set(['p', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'del', 'mark', 'code', 'pre', 'ul', 'ol', 'li', 'input', 'span', 'blockquote', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'a', 'img']);
const ATTRS = { '*': ['class'], a: ['data-wl', 'data-path', 'data-href'], img: ['src', 'alt', 'loading'], input: ['type', 'disabled', 'checked'], pre: ['data-lang'], blockquote: ['data-callout'], span: ['data-tag'], th: ['align'], td: ['align'], ol: ['start'] };
function audit(html) {
  const bad = [];
  if (html.includes('\u0000')) bad.push('NUL left in output');
  const re = /<\/?([a-zA-Z][\w:-]*)((?:\s+[^\s"'<>=\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*\/?>|<|>/g; let m;
  while ((m = re.exec(html))) {
    if (m[0] === '<' || m[0] === '>') { bad.push(`stray ${m[0]} at ${m.index}: ${html.slice(Math.max(0, m.index - 30), m.index + 30)}`); continue; }
    const tag = m[1].toLowerCase(); if (!TAGS.has(tag)) { bad.push('tag ' + tag); continue; }
    const ar = /([^\s"'<>=\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g; let a;
    while ((a = ar.exec(m[2]))) {
      const n = a[1].toLowerCase(), v = a[2] ?? a[3] ?? a[4] ?? '';
      if (!(ATTRS['*'].includes(n) || (ATTRS[tag] || []).includes(n))) bad.push(`attr ${tag}.${n}`);
      if (/^on/.test(n) || n === 'href' || n === 'style' || n === 'srcdoc') bad.push(`forbidden attr ${n}`);
      if (n === 'src' && !/^\/api\/notes\/file\?path=[^\s"'<>]*$/.test(v)) bad.push('src ' + v);
      if (n === 'data-href' && !/^https?:\/\//i.test(v)) bad.push('data-href ' + v);
      if (n === 'type' && v !== 'checkbox') bad.push('input type ' + v);
      if (n === 'class' && !/^[\w -]+$/.test(v)) bad.push('class ' + v);
    }
  }
  return bad;
}
const clean = (name, src, opt) => { const h = md(src, opt), b = audit(h); ok('audit: ' + name, !b.length, b.join(' | ') + '\n     ' + h); return h; };

/* ---------- constructs ---------- */
has('h1', '# Title', '<h1>Title</h1>'); has('h3', '### Three ###', '<h3>Three</h3>'); has('h6', '###### six', '<h6>six</h6>');
not('seven hashes is text', '####### no', '<h'); not('hash without space is not a heading', '#nospace', '<h1');
has('setext h1', 'Big\n===', '<h1>Big</h1>'); has('setext h2', 'Sub\n---', '<h2>Sub</h2>');
has('bold', 'a **b** c', '<strong>b</strong>'); has('bold underscore', 'a __b__ c', '<strong>b</strong>');
has('italic', 'a *b* c', '<em>b</em>'); has('italic underscore', 'a _b_ c', '<em>b</em>');
not('snake_case stays', 'my_var_name here', '<em>'); has('bold italic', '***x***', '<strong><em>x</em></strong>');
has('strike', '~~gone~~', '<del>gone</del>'); has('highlight', '==lit==', '<mark>lit</mark>');
has('bold with italic inside', '**a *b* c**', '<strong>a <em>b</em> c</strong>');
has('inline code', 'run `npm i` now', '<code>npm i</code>'); has('code keeps stars', '`**x**`', '<code>**x**</code>');
has('double tick code', '`` a ` b ``', '<code>a &#96; b</code>');
has('escaped star', 'a \\*b\\* c', 'a *b* c'); not('escaped star no em', 'a \\*b\\* c', '<em>');
has('fence', '```js\nconst a = 1 < 2;\n```', '<pre class="mdcode" data-lang="js"><code>const a = 1 &lt; 2;</code></pre>');
has('fence tilde', '~~~\n# not a heading\n~~~', '<code># not a heading</code>');
has('fence unclosed', '```\nopen', '<code>open</code>'); not('fence body is not parsed', '```\n**b** [[x]]\n```', /<strong>|data-wl/);
has('indented code', '    four spaces', '<pre class="mdcode"><code>four spaces</code></pre>');
has('ul', '- a\n- b', '<ul><li>a</li><li>b</li></ul>'); has('ul star', '* a\n* b', '<ul><li>a</li><li>b</li></ul>');
has('ol', '1. a\n2. b', '<ol><li>a</li><li>b</li></ol>'); has('ol start', '5. a\n6. b', '<ol start="5">');
has('nested list', '- a\n  - b\n  - c\n- d', '<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>');
has('nested ordered in bullet', '- a\n    1. one\n    2. two', '<li>a<ol><li>one</li><li>two</li></ol></li>');
has('loose list stays one list', '- a\n\n- b', '<ul><li>a</li><li>b</li></ul>');
has('task open', '- [ ] todo', '<li class="task"><input type="checkbox" disabled><span>todo</span></li>');
has('task done', '- [x] did', '<input type="checkbox" disabled checked>'); has('task list class', '- [ ] a', '<ul class="tasks">');
has('quote', '> said\n> more', '<blockquote><p>said<br>more</p></blockquote>');
has('nested quote', '> a\n> > b', '<blockquote><p>a</p><blockquote><p>b</p></blockquote></blockquote>');
has('callout', '> [!warning] Careful\n> body', '<blockquote class="callout" data-callout="warning"><div class="ct">Careful</div><p>body</p></blockquote>');
has('callout default title', '> [!note]\n> body', '<div class="ct">Note</div>'); has('callout fold marker', '> [!tip]- Fold\n> x', '<div class="ct">Fold</div>');
has('table', '| a | b |\n|---|:-:|\n| 1 | 2 |', '<table><thead><tr><th>a</th><th align="center">b</th></tr></thead><tbody><tr><td>1</td><td align="center">2</td></tr></tbody></table>');
has('table no outer pipes', 'a | b\n--- | ---\n1 | 2', '<td>1</td><td>2</td>'); has('table short row padded', '|a|b|\n|-|-|\n|1|', '<td>1</td><td></td>');
has('table wikilink alias', '|a|\n|-|\n|[[n\\|alias]]|', '>alias</a>');
has('hr', 'a\n\n---\n\nb', '<hr>'); has('hr stars', '***', '<hr>');
has('paragraph break', 'a\nb\n\nc', '<p>a<br>b</p><p>c</p>');
has('link', '[site](https://example.com/a?b=1&c=2)', '<a class="xl" data-href="https://example.com/a?b=1&amp;c=2">site</a>');
has('link with title', '[s](https://example.com "t")', 'data-href="https://example.com"'); has('autolink', '<https://example.com>', 'data-href="https://example.com"');
has('bare url', 'see https://example.com/x.', '<a class="xl" data-href="https://example.com/x">https://example.com/x</a>.');
has('bare url in parens', '(https://example.com)', 'data-href="https://example.com"');
not('no href anywhere', '[a](https://example.com) https://example.org', /\shref=/);   // data-href only; the view opens it through openUrl
has('wikilink', '[[Glass pill]]', '<a class="wl missing" data-wl="Glass pill">Glass pill</a>');
has('wikilink alias', '[[Glass pill|the pill]]', '>the pill</a>'); has('wikilink heading', '[[Note#Part]]', 'data-wl="Note">Note › Part</a>');
has('wikilink resolved', '[[Glass pill]]', '<a class="wl" data-wl="Glass pill" data-path="notes/Glass pill.md">', { resolveLink: t => t === 'Glass pill' ? 'notes/Glass pill.md' : null });
has('image embed', '![[shot.png]]', '<img class="mdimg" src="/api/notes/file?path=shot.png" alt="shot.png" loading="lazy">');
has('image embed size alias', '![[a b.png|300]]', 'src="/api/notes/file?path=a%20b.png" alt="a b.png"');
has('image embed resolved', '![[shot.png]]', 'path=attachments%2Fshot.png', { resolveLink: () => 'attachments/shot.png' });
has('note embed is a link', '![[Other note]]', '<a class="wl missing" data-wl="Other note">');
has('relative md image', '![alt](img/a.jpg)', 'src="/api/notes/file?path=img%2Fa.jpg" alt="alt"');
has('remote image is a link, not a fetch', '![cat](https://example.com/c.png)', '<a class="xl" data-href="https://example.com/c.png">cat</a>'); not('remote image no img', '![cat](https://example.com/c.png)', '<img');
has('relative md link is a wikilink', '[n](folder/Note.md)', 'data-wl="folder/Note"');
has('tag', 'about #idea/small here', '<span class="mdtag" data-tag="idea/small">#idea/small</span>'); not('number is not a tag', 'issue #12', 'mdtag');
not('frontmatter hidden', '---\ntags: [a]\nanimus-id: n-1\n---\n# T\nbody', 'animus-id'); has('frontmatter kept on ask', '---\na: 1\n---\nx', 'a: 1', { frontmatter: true });
not('obsidian comment hidden', 'a %%secret%% b', 'secret');
has('crlf', '# A\r\n\r\ntext\r\n', '<h1>A</h1><p>text</p>'); ok('empty', md('') === '' && md(null) === '' && md(undefined) === '');

/* ---------- XSS: everything comes out inert ---------- */
const X = [
  ['script tag', '<script>alert(1)</script>'],
  ['script in heading', '# <script>alert(1)</script>'],
  ['img onerror', '<img src=x onerror=alert(1)>'],
  ['img onerror quoted', '<img src="x" onerror="alert(1)">'],
  ['svg onload', '<svg/onload=alert(1)>'],
  ['iframe', '<iframe src="javascript:alert(1)"></iframe>'],
  ['javascript link', '[click](javascript:alert(1))'],
  ['javascript link mixed case', '[click](JaVaScRiPt:alert(1))'],
  ['javascript link with tab', '[click](java\tscript:alert(1))'],
  ['data link', '[x](data:text/html,<script>alert(1)</script>)'],
  ['vbscript link', '[x](vbscript:msgbox(1))'], ['file link', '[x](file:///c:/windows/system32/calc.exe)'], ['obsidian link', '[x](obsidian://open?vault=a)'],
  ['javascript image', '![x](javascript:alert(1))'],
  ['protocol-relative image', '![x](//evil.example/a.png)'],
  ['wikilink alias html', '[[a|<b>]]'], ['wikilink alias script', '[[a|<script>alert(1)</script>]]'], ['wikilink target html', '[[<img src=x onerror=alert(1)>]]'],
  ['wikilink attr break', '[[a" onmouseover="alert(1)|x]]'], ['wikilink single quote break', "[[a' onmouseover='alert(1)]]"],
  ['link url attr break', '[x](https://e.com/"onmouseover="alert(1))'], ['link url quote', "[x](https://e.com/'onmouseover='alert(1))"], ['link url angle', '[x](https://e.com/<script>)'],
  ['link label html', '[<img src=x onerror=alert(1)>](https://example.com)'],
  ['bare url with html', 'https://example.com/"><script>alert(1)</script>'],
  ['autolink javascript', '<javascript:alert(1)>'],
  ['image embed attr break', '![[x.png" onerror="alert(1)]]'], ['image embed traversal', '![[../../secret.png]]'], ['image alt break', '![a" onerror="alert(1)](pic.png)'],
  ['code span html', '`<script>alert(1)</script>`'], ['fence html', '```html\n<script>alert(1)</script>\n```'], ['fence lang break', '```"><script>alert(1)</script>\nx\n```'],
  ['table cell html', '| <b>a</b> |\n|---|\n| <img src=x onerror=alert(1)> |'],
  ['callout kind break', '> [!note"onclick="alert(1)] T\n> x'], ['callout title html', '> [!note] <script>alert(1)</script>\n> x'],
  ['tag break', '#tag"onclick="alert(1)'], ['tag html', '#<script>'],
  ['entity smuggle', '&lt;script&gt;alert(1)&lt;/script&gt; &#60;script&#62;'],
  ['html comment', '<!-- --><script>alert(1)</script>'], ['style tag', '<style>*{display:none}</style>'], ['form', '<form action="https://evil.example"><input name=a></form>'],
  ['a href html', '<a href="javascript:alert(1)">x</a>'], ['base tag', '<base href="https://evil.example/">'], ['meta refresh', '<meta http-equiv="refresh" content="0;url=https://evil.example">'],
  ['placeholder forgery', '\u00000\u0000 `a` \u00001\u0000 <script>'], ['placeholder forgery digits', 'x \u00009999\u0000 y'],
  ['held piece inside a link target', '[[](\\a[[onmouseover=alert(1) x]]-)'], ['held code inside a link target', '[x](a`onmouseover=alert(1)`b)'], ['held wikilink inside a link label', '[a [[b]] c](https://example.com)'],
  ['held link inside a wikilink', '[[a [x](https://e.com/) b]]'], ['held piece inside an image alt', '![a [[onerror=alert(1)]] b](p.png)'], ['held url inside a wikilink alias', '[[a|https://e.com/ onmouseover=alert(1)]]'],
  ['emphasis wrapping html', '**<script>alert(1)</script>**'], ['task with html', '- [x] <img src=x onerror=alert(1)>'],
  ['nested quote bomb', '>'.repeat(200) + ' <script>alert(1)</script>'], ['nested list bomb', Array.from({ length: 60 }, (_, i) => ' '.repeat(i * 2) + '- <b>x</b>').join('\n')],
  ['frontmatter html', '---\ntitle: <script>alert(1)</script>\n---\n<script>alert(2)</script>'],
  ['unicode line sep', 'a\u2028<script>alert(1)</script>'], ['backslash escapes html', '\\<script\\>alert(1)\\</script\\>'],
];
for (const [name, src] of X) {
  const h = clean(name, src);
  ok('inert: ' + name, !/<script|<img(?![^>]*class="mdimg")|<svg|<iframe|<style|<form|<base|<meta|<b>|javascript:[^<]*"|\son\w+\s*=\s*["']?alert/i.test(h.replace(/&[a-z#0-9]+;/gi, '')) || !/<(script|svg|iframe|style|form|base|meta|b)\b/i.test(h), h);
  ok('no live handler: ' + name, !/<[^>]*\son\w+\s*=/i.test(h.replace(/"[^"]*"/g, '""')), h);
  ok('no javascript: in an attribute: ' + name, !/<[^>]*=\s*"[^"]*(javascript|vbscript|data|file|obsidian):/i.test(h), h);
}
has('script shows as text', '<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;');
has('javascript link keeps only the words', '[click](javascript:alert(1))', '<p>click</p>');
has('wikilink alias html is text', '[[a|<b>]]', '<a class="wl missing" data-wl="a">&lt;b&gt;</a>');
not('image traversal stays inside the file endpoint', '![[../../secret.png]]', /src="(?!\/api\/notes\/file\?path=)/);
ok('fileUrl returning a remote url is refused', !md('![[a.png]]', { fileUrl: () => 'https://evil.example/a.png' }).includes('<img'));
ok('fileUrl returning // is refused', !md('![[a.png]]', { fileUrl: () => '//evil.example/a.png' }).includes('<img'));
ok('fileUrl returning javascript: is refused', !md('![[a.png]]', { fileUrl: () => 'javascript:alert(1)' }).includes('<img'));
ok('resolveLink result is escaped', !/data-path="[^"]*"\s*on/.test(md('[[a]]', { resolveLink: () => 'x" onclick="alert(1)' })) && audit(md('[[a]]', { resolveLink: () => 'x" onclick="alert(1)' })).length === 0);
ok('resolveLink that throws is survived', md('[[a]]', { resolveLink: () => { throw new Error('x'); } }).includes('data-wl="a"'));

/* ---------- the allowlist holds for every construct and for noise ---------- */
const ALL = ['# H **b** `c` [[w|a]] #tag', '- a\n  - [x] b\n    1. c\n> [!info] T\n> q\n\n| a | b |\n|--|--|\n| [l](https://e.com) | ![[i.png]] |\n\n```js\nx\n```\n\n---\n~~s~~ ==m== *i* _i_ __b__ https://example.com <https://example.org>'];
ALL.forEach((s, i) => clean('constructs ' + i, s));
let seed = 7; const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
const BITS = ['<', '>', '"', "'", '`', '&', '*', '_', '~', '=', '[', ']', '(', ')', '!', '|', '#', '-', '\n', ' ', '\t', '\\', '\u0000', '0', '1', 'a', 'on', 'javascript:', 'https://e.com/', '[[', ']]', '](', '```', '> ', '- [ ] ', '<script>', 'onerror=', '.png', '---', '%%', '[!x]'];
let fuzzBad = 0, fuzzSample = '';
for (let k = 0; k < 40000; k++) { let s = ''; const n = 2 + rnd(40); for (let j = 0; j < n; j++) s += BITS[rnd(BITS.length)]; let b; try { b = audit(md(s)); } catch (e) { b = ['threw ' + e.message]; } if (b.length) { fuzzBad++; fuzzSample = fuzzSample || JSON.stringify(s) + ' -> ' + b[0]; } }
ok('fuzz: 40,000 random strings stay inside the allowlist', fuzzBad === 0, fuzzBad + ' bad, first: ' + fuzzSample);

/* ---------- it stays fast on hostile input ---------- */
const timed = (name, src, ms) => { const t = performance.now(); const h = md(src); const d = performance.now() - t; ok(`${name} under ${ms} ms (${d.toFixed(0)} ms)`, d < ms); ok('audit: ' + name, audit(h).length === 0, audit(h)[0]); };
timed('big note (5,000 mixed lines)', Array.from({ length: 5000 }, (_, i) => i % 7 === 0 ? `## Heading ${i}` : i % 5 === 0 ? `- item **${i}** with [[link ${i}]]` : `Line ${i} with *some* text and https://example.com/${i}.`).join('\n'), 1500);
timed('one 400 KB line of stars', '**a '.repeat(100000), 1500);
timed('one 200 KB line of brackets', '[['.repeat(100000), 1500);
timed('50,000 unclosed backticks', '`a '.repeat(50000), 1500);
timed('20,000 short lines of unclosed emphasis', Array.from({ length: 20000 }, () => '**a *b _c ~~d ==e [x](').join('\n'), 2500);
timed('deep quotes', Array.from({ length: 3000 }, (_, i) => '>'.repeat(1 + (i % 40)) + ' q').join('\n'), 1500);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
