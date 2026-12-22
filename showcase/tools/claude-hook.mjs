// Claude Code PostToolUse hook: when Claude writes or renders an image, video, audio clip, web page or PDF,
// send it to Anima Showcase so it pops up instead of hiding in a file path.
// Registered by install.ps1 for the tools Write and Bash. Never blocks Claude: always exits 0, quickly.
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.SHOWCASE_PORT || 8774;
const SHOW = /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|m4v|mp3|wav|ogg|m4a|flac|html?|pdf)$/i;
// test screenshots, temp files and dependencies would turn the showcase into noise
const SKIP = /([\\/](node_modules|\.git|__pycache__|\.cache|cache|temp|tmp|AppData)[\\/])|((^|[\\/._-])(shot|screenshot|tmp|temp|test|debug|probe|diff|frame|webfetch|fetch)[\w-]*\.\w+$)/i;

let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', async () => {
  try {
    const ev = JSON.parse(input || '{}');
    const cwd = ev.cwd || process.cwd();
    const files = new Set();
    const ti = ev.tool_input || {};
    if (ev.tool_name === 'Write' && ti.file_path) files.add(path.resolve(cwd, ti.file_path));
    if (ev.tool_name === 'Bash' && ti.command) {
      // files named in the command that exist and changed in the last 2 minutes (renders, exports, conversions)
      for (const m of String(ti.command).matchAll(/(?:"([^"]+)"|'([^']+)'|(\S+))/g)) {
        const tok = (m[1] || m[2] || m[3] || '').replace(/^[^\w~./\\:-]+|[;,)]+$/g, '').replace(/^-[\w-]+=/, '');
        if (SHOW.test(tok)) files.add(path.resolve(cwd, tok.replace(/^~(?=[\\/])/, process.env.USERPROFILE || process.env.HOME || '~')));
      }
    }
    const from = 'Claude Code · ' + path.basename(cwd);
    for (const f of files) {
      if (!SHOW.test(f) || SKIP.test(f)) continue;
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (!st.isFile() || st.size === 0 || Date.now() - st.mtimeMs > 120000) continue;
      if (/\.html?$/i.test(f) && st.size < 400) continue;
      await fetch(`http://127.0.0.1:${PORT}/api/show`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: f, from }), signal: AbortSignal.timeout(1500),
      }).catch(() => {});
    }
  } catch {}
  process.exit(0);
});
