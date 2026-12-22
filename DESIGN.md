# Animus design (Wave 4 / T1 Shell)

Animus is one app: the Feed is the one timeline where everything is tracked, Notes is the Obsidian vault plus Animus's own notes,
Anima is a tab inside. The look is the ORIGINAL showcase family (`ORIGINAL-showcase-index.html`): clean white glass, cool ink,
mint/teal "breath". All tokens live in the `/* ===== TOKENS ===== */` block at the top of `showcase/ui/index.html`.
Use the token (and the `*-rgb` triplet for a tint: `rgba(var(--accent-rgb),.12)`), never a raw accent value.
Nothing warm anywhere: `#D97757 #E0A458 #FFE7C2 #c07a20 rgba(192,122,32 rgba(90,60,40 rgba(43,35,32` must grep to nothing.

## Two accents, one set of tokens
Mint is the default. Icy white-blue is the alternate: `body[data-accent="icy"]` overrides the same tokens (Studio mirrors it on
`html[data-accent="icy"]`). Settings > Accent switches at once, no reload: `setAccent('mint'|'icy')` sets the attribute, keeps it in
`localStorage.accent`, posts `{ui:{accent}}` to `/api/conf` (kept in `showcase.json` as `ui.accent` once the server takes that key;
`conf.ui.accent` wins on load), tells the embedded Studio (`?accent=icy` on its URL, `postMessage({type:'animus:accent',accent})`
when it is already loaded) and emits `Animus.on('accent', ({accent}) => ...)`.

| token | mint (default) | icy | use |
|---|---|---|---|
| `--breath` | `linear-gradient(135deg,#7ee8c9,#5cc8e6 55%,#a8b8ff)` | `linear-gradient(135deg,#f6fbff,#c4e4ff 50%,#8fc9ff)` | the brand as a FILL: kind tags, version number, halo |
| `--breath-a/-b/-c` | `#7ee8c9 #5cc8e6 #a8b8ff` | `#f6fbff #c4e4ff #8fc9ff` | the three stops (canvas drawing, marks on ink) |
| `--breath-line` | `linear-gradient(180deg,#7ee8c9,#5cc8e6)` | `linear-gradient(180deg,#a9d8ff,#5fa8e6)` | the brand as an upright THIN mark: unseen edge, sidebar indicator |
| `--breath-bar` | `linear-gradient(90deg,#7ee8c9,#5cc8e6 55%,#a8b8ff)` | `linear-gradient(90deg,#a9d8ff,#5fa8e6)` | the brand as a small flat bar (4px and under): timers, kind marks, state bars |
| `--on-breath` | `#0d3b36` | `#143a5c` | text on a breath fill |
| `--accent` / `--accent-rgb` | `#1f9e8a` / `31,158,138` | `#2f86c8` / `47,134,200` | STATE only: active nav icon, saved/on, selection ring, focus ring |
| `--accent-ink` | `#147a6a` | `#24699e` | accent as text on a tint (toggle chips) |
| `--accent2` / `--accent2-rgb` | `#2a86b8` / `42,134,184` | `#5b9fd6` / `91,159,214` | secondary state: star on, work-in-progress edge, ext glyphs |
| `--primary` / `--primary-shade` | `linear-gradient(180deg,#2fb59e,#1f8f7d)` / `rgba(10,60,55,.2)` | `linear-gradient(180deg,#4b9fdc,#2b7cbd)` / `rgba(16,52,92,.24)` | the one primary button of a view |
| `--glow-rgb` / `--glow-mint` | `126,232,201` / `rgba(126,232,201,.25)` | `160,206,255` / `rgba(160,206,255,.28)` | the soft ring (name kept, value follows the accent) |
| `--edge-rgb` | `92,200,230` | `120,184,240` | aqua/ice edge glows: unseen, day hairlines, focus halo |
| `--wash-a` / `--wash-b` / `--page` | `#eef7f6` / `#eef0fb` / `#f4f6f9` | `#eef5fc` / `#eef0fb` / `#f5f7fa` | browser (not host) backdrop: two radial washes on the page colour |

Same in both accents:
| token | value | use |
|---|---|---|
| `--ink` | `#18202b` | text, selected chip fill, `.tobottom` fill |
| `--ink2` | `#4a5566` | secondary text, idle icons in actions |
| `--dim` | `#7b8696` | meta, captions, placeholders |
| `--line` | `rgba(255,255,255,.75)` | glass borders |
| `--hair` | `rgba(24,32,43,.10)` | separators, inputs |
| `--glass` | `rgba(255,255,255,.58)` | panels (`.glass`, sidebar) |
| `--glass2` | `rgba(255,255,255,.80)` | menus, settings, frames, cmpbar |
| `--well` | `rgba(240,244,248,.65)` | inset wells (file list, diff body, tags, segmented control) |
| `--warn` / `--warn-rgb` / `--warn-ink` | `#6d7fd8` / `109,127,216` / `#5566c4` | cool periwinkle: "not pushed", "not saved as a version yet", work-in-progress badge. Never amber. |
| `--glow` | `rgba(255,255,255,.9)` | the white glow |
| `--add` / `--addbg` | `#2f9e6a` / `rgba(47,158,106,.12)` | diff additions (meaning, not accent: does not follow the theme) |
| `--del` / `--delbg` | `#c2556a` / `rgba(194,85,106,.10)` | diff deletions, failures |
| `--stage-bg` | `rgba(248,250,252,.55)` | `body.host #stage`: frosted veil, desktop shows through (+ `backdrop-filter:blur(30px) saturate(1.6)`) |
| `--stage-bg-solid` | `linear-gradient(180deg,#fbfcfd,#f1f4f8)` | `body.host.solid #stage` fallback (Windows transparency off) |
| `--sw-mint` / `--sw-icy` | the two breath gradients | only the two swatches in Settings > Accent |
Shadows are always `rgba(20,40,60,a)`. Usage keeps its own data hue (`--u-bar #2f95c8`, `parts/usage.css`): data, not accent.
Icon: always `ui/anima-icon-*.png` (v10 icy white, never drawn or recoloured: no colour filters on it). Every `.amark`
sits on the brand tile from `showcase/ui/parts/brand.css`: `--brand-tile` (Aero gloss + icy grey-blue glass),
`--brand-tile-edge` (white inner hairline + soft cool shadow) and `--brand-ice` (the faint icy edge of brand glows).
Use those tokens for any new icon placement; the only filter allowed on the image is a white `drop-shadow`.

## Navigation (one unit)
Sidebar, top to bottom: the brand (it is the heading of the first group) · **Feed, Notes, Gallery, Saved** · WORK: **Changes, Studio, Usage** ·
at the foot **Anima**, directly on top of `#animadock` (her tab and her dock read as one place; the dock is `parts/anima.*`).
`NAV` draws it; `SECTIONS` (`feed saved gallery changes usage studio anima notes agents mind board history`) is append-only because the host and the server
index into it; `ORDER` is the sidebar order (which way a view slides). At 940px and under the sidebar folds to 66px icons, Anima stays at the foot.

## Header: one pattern for every view
`[H1 #vtitle + subtitle #vsub] ........ [actions #vactions] [search .search] [settings] [full screen] [close]`, then one row of chips `#filters`.
- H1 is the view name (`--fs-h1`), the subtitle one quiet line (`--fs-meta`, hidden at 940px and under).
- Actions are plain `.btn` (34px in the header) or `.icon-btn`; at most one `.btn.primary`.
- Search is there only when the view has one (`body.nosearch` hides it); `/` focuses it.
- Built-in views fill these in `renderHead` / `renderFilters`; a part view gives `subtitle()`, `actions()`, `filters()`, `search` (below).
  No per-view special cases: Usage and Notes go through the same path.

## Cards
One content card everywhere: radius `--r-card` (20px), `--e2`, white glass gradient: feed posts, version cards, usage cards, notes cards.
Panels (sidebar, gallery viewer and aside, her room, embedded frames) use `--r` (22px) and `--e3`. Emphasised content (unseen, saved,
the usage headline) uses `--lift`. Rows inside a card and slim one-line rows are `--e0`/`--e1`.

## Hierarchy: what goes on top (z-order, bottom to top)
| token | value | who |
|---|---|---|
| `--z-backdrop` | 0 | desktop / page background |
| `--z-stage` | 1 | `#stage` (a fixed stacking context; everything below sits inside it) |
| `--z-chrome` | 2 | `.side` (sidebar), `header` |
| `--z-content` | 3 | `main`, `footer`, `.feedwrap`, `.pane` (content scrolls under a 14px fade at its top edge) |
| `--z-float` | 4 | `.tobottom`, `.cmpbar` (floating over content) |
| `--z-dock` | 6 | Anima dock overlays (avatar/popouts that leave the sidebar: append them to `#stage`, the sidebar clips) |
| `--z-menu` | 20 | `.sendmenu`, `.settings` |
| `--z-tray` | 25 | `.droptray` (drag target beats menus) |
| `--z-toast` | 30 | `.toast` |
| `--z-fx` | 40 | `#fx` motion layer (pointer-events:none) |
Note `.settings`, `.tobottom`, `.cmpbar` live inside `#stage`; `.sendmenu`, `.droptray`, `.toast`, `#fx` are outside it.

## Type scale
| token | size | use |
|---|---|---|
| `--fs-h1` | 24px / 700 | view title `#vtitle` (one per view) |
| `--fs-h2` | 20px / 700 | gallery aside title, version name |
| `--fs-title` | 16.5px / 650 | card title (`.post h3`) |
| `--fs-body` | 14px | note text, body |
| `--fs-meta` | 12.5px | subtitles, `.phead`, `.vmeta`, facts |
| `--fs-cap` | 11px / 700 caps | captions: nav groups, kind tags, menu labels |
Anima's name keeps its serif display face (clamp 40–68px); it is a page hero, not a title.

## Elevation
| token | look | who |
|---|---|---|
| `--e0` | none | worker rows (`.wrow`), rows inside a card |
| `--e1` | inset highlight + 1–3px shadow | chips, search, buttons, icon-button hover |
| `--e2` | inset highlight + `0 10px 30px` | content cards: feed posts, version cards, usage cards |
| `--e3` (= `--shadow`) | `0 18px 50px` + `0 2px 8px` | panels (sidebar, viewer, aside, frames, her room), cmpbar, menus |
| `--lift` | e2 + faint accent halo | emphasised content: unseen + saved posts, the usage headline |

## Emphasis rules
1. One primary (`.btn.primary`, `--primary`) per view: Gallery "Open in its app", Anima "Talk", Notes "New note", peek "View",
   compare bar "Ask Anima" (transient). Everything else is a plain glass `.btn`.
2. Unseen and saved/pinned items sit above the rest: `.post.unseen` and `.post.pinned` use `--lift`; unseen also gets a
   2px `--breath-line` left edge; gallery thumbs show a `--breath-bar` when unseen. Feed-ext cards (`.tpost`) get the same two classes.
3. Accent is for state only (active, on, saved, selected, focus). Decorative colour is the breath, nothing else.
4. Picks are ink (`.chip.on` = ink fill, like the original); on/off toggles (`.chip.tog.on`) are a soft accent tint.
5. Glows are white or the faint accent ring; never warm. Rings: `0 0 0 Npx var(--glow-mint)`.
6. Warnings are cool (`--warn`), failures are `--del`.

## Motion
Unchanged: `T`/`E` tables (measured from `ui/sounds/*.wav`) drive every `--t-*` / `--e-*`. Retint only.

## Hooks for parts (see `/* ===== HOOK BUS ===== */` in index.html)
The parts never edit `index.html`. They load after the main script, in this order: brand, feed, md, notes, window, anima, usage, sound
(`ui/parts/<name>.{css,js}`; a missing part only logs a 404, nothing depends on it).

`window.Animus`:
- `on(ev, fn) -> off()` · `emit(ev, data)` · `state() -> {mode, view, host, items, conf, T, E}` · `sound?(name, el)`.
- Events: `view {view, from}` (after the view is drawn) · `stage {open, mode, view}` · `sse` (every `/api/events` message, after the
  built-in handling) · `hidden {by}` · `go {view, arg}` · `note-from {kind:'item', id, title} | {kind:'commit', repo, hash, title}` ·
  `accent {accent}`.
- `view(name, impl)` registers a view. `impl = { show(), hide(), subtitle?() -> string, actions?() -> html, filters?() -> html,
  search?: { placeholder, value() -> string, onInput(v) } }`. `show()` runs when the section comes on screen (also when the app
  opens on it) and must be idempotent; `hide()` when it leaves or the app closes. Any section that is not built in
  (`feed saved gallery changes studio anima`) is a part view and is drawn only through this. Chips from `filters()` must not use
  `data-f`, `data-ft` or `data-cf`; the part handles their clicks. `body.has-<name>` is set once a view is registered.
- `refresh()` redraws the sidebar, header, chips and search of the view on screen (call it when a subtitle / actions / filters /
  search value changed).
- `go(view, arg) -> bool`: opens the app on that view (animated when it is already open), then emits `go {view, arg}`. Built-in
  targets: `go('feed'|'saved'|'gallery', {id})` brings that item into view (feed filters are cleared);
  `go('changes', {id} | {repo, hash})` scrolls to that version and lights it (filters are cleared once when it is not on the page).
  Part views read `arg` from the `go` event (`go('notes', {path})`).
- `noteFrom(d)`: what the two "note" buttons do: the Notes view comes on screen, then `note-from` is emitted with `d`.
- `feedChanged()`: the ext posts changed. Redraws the chips and, on Feed/Saved, the feed in place: scroll kept, output cards that
  stay are not re-created (a playing video keeps playing).
- `feedExt = { list(view, q) -> Post[], html(post) -> string, chips(view) -> [{k, label, n}], match?(post, k) -> bool,
  arrange?(entries, view) -> entries }` (set by `parts/feed.js`). `Post` needs `id`, `at` (ISO), `type`, `pinned`.
  `renderFeed` merges `visible()` outputs with `list()` by `at`, oldest first, under shared day dividers; `entries` are
  `{at, item} | {at, post}`. Ext cards are `<article class="post tpost" data-id data-type>` and use `data-tact`, never `data-act`;
  they share the unseen observer and `markSeen` through `data-id`; the shell adds `.unseen` (only for posts newer than the first
  time the timeline was shown, `localStorage.extSince`) and `.pinned`.
- Type chips: state `ftype` = `all | output | <k>`; the row is All · Outputs · the ext chips (`data-ft`). The kind chips (Images,
  Video, ...) show only under Outputs, and always in Gallery. With no ext chips the feed shows the kind chips as before.
  A post matches a chip when `match(post, k)` says so, else when `post.type === k`. Saved = pinned outputs + pinned ext posts.
- Keys: plain keys only (`/` search, `Esc` close, arrows in Gallery); never Ctrl/Shift binds. Typing in an input, textarea, select
  or contenteditable is never a shortcut; a part that handled a key calls `preventDefault()` in a capture listener and the shell
  leaves it alone.
Top-level names of the main script (`$`, `esc`, `api`, `getJSON`, `toast`, `I`, `AM`, `EICON`, `T`, `E`, `wa`, `play`, `setView`,
`items`, `conf`, `view`, `mode`, `seen`, `ftype`, `noteFrom`, `accentNow`, `setAccent` ...) are global lexical bindings, readable from the parts.
