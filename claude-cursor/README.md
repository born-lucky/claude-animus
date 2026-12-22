# Claude Cursor


Claude's own pointers on your Windows desktop. Every Claude chat or agent gets its own colored, named
cursor that glides to where it works, while you keep using yours. Claude can see the screen, click, type,
press keys, scroll and drag, through an MCP server (Claude Code and the Claude desktop app) or a tiny
command line (`cc.py`) for scripts.

- **Many cursors.** Each MCP connection gets its own cursor ("Claude · <project folder>"), and any call can
  pass `agent="name"` so subagents get theirs too. Real input still happens one action at a time (there is
  one keyboard and one real pointer), so agents queue safely instead of fighting.
- **Your pointer stays yours.** A click borrows the real pointer for a few milliseconds and puts it back.
  It waits while you hold a mouse button or a key.
- **Never types into the wrong app.** `cursor_type` and `cursor_key` can require a window title; typing stops
  at once if another window comes to the front or you start typing.
- **Game safe.** While a full-screen game is in front, every cursor hides and every action is refused.
  It binds no hotkeys; Ctrl+Alt+End (read by polling, nothing is captured) pauses and resumes all cursors.
- **Background mode: type while you type.** The `bg_` tools work inside a window that is not in front,
  with no keyboard, no real pointer and no focus change, so you keep typing in your app while one or many
  agents type and press buttons in theirs. `bring_up` then puts the finished window in front of you.
- **Eyes.** `screen_shot` returns an image of all monitors, one monitor, a window or a region; then
  `in_shot=True` lets Claude click pixel positions straight from that image.

## Safety built in

- The server tells every connected chat how to behave: prefer background tools, look before and after, never fight the person for the keyboard.
- Agents never approve their own permission prompts: pressing Allow/Approve in Claude windows or terminals, and accept/pay/permanently-delete buttons anywhere, is refused. Those go to the person with `bring_up`.

## Install

Needs Windows 10/11 and Python 3.10+ (and Claude Code for the MCP part).

```powershell
powershell -ExecutionPolicy Bypass -File claude-cursor\install.ps1 -Startup -DesktopApp
```

This makes `claude-cursor\.venv`, installs `mcp`, `pillow` and `uiautomation`, runs
`claude mcp add --scope user claude-cursor ...` so every Claude Code chat has the tools, copies the
`claude-cursor` skill to `~/.claude/skills`, starts the overlay, and with `-Startup` starts it at login.
`-DesktopApp` also adds it to the Claude desktop app (restart the app). `uninstall.ps1` undoes it.

Optional: add a line like this to `~/.claude/CLAUDE.md` so every chat reaches for it:
> To click, type or look at anything on this PC, use the Claude Cursor tools (`screen_shot`, then `cursor_click` / `cursor_type` ...). Subagents pass `agent="<name>"`.

### Set it up with Claude Code

Paste this into Claude Code in the folder where you cloned the repo:

> Install the Claude Cursor from `claude-cursor/`: run `claude-cursor\install.ps1 -Startup -DesktopApp`, check
> that `claude mcp get claude-cursor` says Connected, then call `cursor_state` and `screen_shot` once to prove it works.

## MCP tools

| Tool | What it does |
|---|---|
| `screen_shot(screen?, window?, x?, y?, w?, h?, max_size=1568)` | See the screen; remembers the mapping for `in_shot=True` |
| `cursor_click(x, y, button, double, mode, say, in_shot, agent)` | Glide and click |
| `cursor_type(text, window, enter, mode, agent)` | Type any Unicode text into the focused field |
| `cursor_key(keys, window, agent)` | `enter`, `ctrl+s`, `alt+tab`, `ctrl+shift+t`, `f5` ... |
| `cursor_scroll`, `cursor_drag`, `cursor_move` | Wheel, drag, move without clicking |
| `cursor_windows`, `cursor_focus(title)`, `cursor_screens` | Find and bring up windows, list monitors |
| `cursor_say(text)`, `cursor_visible`, `cursor_state`, `cursor_done` | Speech bubble, show/hide, status, remove your cursor |
| `capture(window?, screen?, label?)` | Save a screenshot to show the person (Pictures/Claude Captures) |

### Background mode (no keyboard, pointer or focus)

| Tool | What it does |
|---|---|
| `bg_open(command, monitor?)` | Start an app for background work; focus goes straight back to you |
| `bg_find(window, name?, type?, id?)` | Fields, buttons, tabs, links in a window, each with a `ref` |
| `bg_type(window, text, ref?, name?, replace?, how?)` | Type into a field of a window that is not in front |
| `bg_press(window, ref?/name?)` | Press a button, link, checkbox, tab or menu item |
| `bg_click(window, ref?/name? or x, y, double?)` | Click a spot on a web page or classic window with posted mouse messages: your pointer never moves |
| `bg_drag(window, x, y, to_x, to_y)` | Press, move, release: select text on a page, move a slider |
| `bg_scroll(window, clicks, x?, y?)` | Scroll a background window |
| `bg_select(window, text)` | Select known text in a native field (UI Automation) |
| `bg_key(window, keys)` | `enter`, `tab`, `backspace` ... into a field |
| `bg_read(window, ref?/name?)` | Read a field's text |
| `bring_up(window, text?, monitor?, capture_it?)` | Put the finished window in front, maximized, point at it, optionally save a screenshot |

How: UI Automation (ValuePattern, InvokePattern, Toggle, Select ...) for native apps; for Chromium and
Electron web fields (Edge, Chrome, the Claude app's chat box) the window is told it is active without
really becoming the foreground window, and keys are posted to it.

| Works | Doesn't |
|---|---|
| Native Windows apps: Win32, WinForms, WPF, WinUI/Store apps (Notepad), Office | Games, and apps that draw their own UI (Unity, Unreal, canvas/WebGL) |
| Chromium/Electron fields while the window is at least partly visible | Minimized or fully covered Chromium windows, minimized Store apps |
| | Terminals (typing), some rich web editors that ignore the method used |

Chromium waits if you are holding Ctrl/Alt/Win/Shift (it reads modifiers from the real keyboard). Line
breaks are typed as Shift+Enter (a soft break, never a send) in multi-line web fields.

Safety: background tools refuse the window you are using, refuse to add to or replace text an agent
didn't type (your drafts), and if a window ever jumps to the front anyway, focus is handed straight back
to you. Buttons on web pages are pressed with a posted click, because UI Automation Invoke made Edge
come to the front. Browser tabs/toolbars, WinUI apps (new Notepad, Calculator) and right-click menus
can't take posted clicks: use `bg_press` there. Set `CLAUDE_CURSOR_BRINGUP_MONITOR` (same, left, right, primary, or a number) for `bring_up`.

`mode="post"` sends window messages instead of real input, so even the borrowed pointer never moves
(works in classic Win32 apps such as Notepad, Explorer and dialogs; not in most browsers or games).

Name the default cursor with the `CLAUDE_CURSOR_AGENT` environment variable.

## Command line

```powershell
$cc = "claude-cursor"; $py = "$cc\.venv\Scripts\python.exe"
& $py $cc\cc.py shot out=shot.png              # all monitors; prints the screen origin
& $py $cc\cc.py click x=800 y=400 agent=Helper
& $py $cc\cc.py type text="hello" window="Notepad" enter=true
& $py $cc\cc.py key keys=ctrl+s window="Notepad"
& $py $cc\cc.py windows | screens | foreground | state | pause | resume | bye agent=Helper | quit
```

## How it works

`claude_cursor.py` is a small Tk app: each cursor is a tiny click-through, always-on-top window that never
takes focus. It listens on `127.0.0.1:47811` (local only; requests need the header `X-Claude-Cursor: 1` and
are refused if they carry an `Origin`, so web pages cannot drive it). `claude_cursor_mcp.py` is the MCP
server; it starts the overlay if it is not running. Coordinates are physical pixels on the virtual desktop
(per-monitor DPI aware).
