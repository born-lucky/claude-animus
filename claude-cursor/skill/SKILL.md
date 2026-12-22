---
name: claude-cursor
description: Use whenever you need to click, type, press keys, scroll, drag or look at the screen on this Windows PC (open an app, press a button, fill a field, check what is on screen). Drives Claude's own named cursor.
---
# Claude Cursor

Claude's own on-screen pointers. Each chat/agent gets its own colored, named cursor; the person keeps theirs. Real input runs one action at a time, so many agents can share the PC safely.

## With the MCP tools (`claude-cursor` server)
1. `screen_shot()` all monitors, or `screen_shot(screen=N)`, `screen_shot(window="Notepad")`, `screen_shot(x=,y=,w=,h=)`.
2. Act on what you saw, using pixels from that image with `in_shot=True`:
   - `cursor_click(x, y, in_shot=True)` (also `button="right"`, `double=True`)
   - `cursor_type("text", window="part of title", enter=True)` (click the field first)
   - `cursor_key("ctrl+s", window="part of title")`
   - `cursor_scroll(x, y, amount=-5, in_shot=True)`, `cursor_drag(x1, y1, x2, y2, in_shot=True)`
   - `cursor_focus("title")` brings a window to the front; `cursor_windows()` lists them; `cursor_screens()` lists monitors.
3. `screen_shot` again to verify. Never report success without looking.
4. `cursor_done()` when finished, so your cursor leaves the screen.

Subagents and parallel work: pass `agent="<your name>"` on every call to get your own cursor.
`cursor_say("Opening settings")` shows a small bubble next to your cursor.

## Background mode: work WITHOUT the keyboard, pointer or focus
Use this whenever the person might be typing or gaming-adjacent, and to let many agents work at once.
The person keeps typing in their app; you type and press inside another window.
1. `bg_open("notepad")` (or use a window that is already open). Focus goes straight back to the person.
2. `bg_find(window="title part or hwnd")` lists fields/buttons with refs.
3. `bg_type(window, "text", ref=...)` types (line breaks become soft Shift+Enter breaks in web chat boxes),
   `bg_press(window, name="Send")` presses buttons, `bg_key(window, "enter")`, `bg_read(window)` checks.
   Clicking and selecting never need the real pointer either: `bg_click(window, ref=... or x=, y=)`
   (also `double=True`) clicks a spot on a web page or classic window, `bg_drag(window, x, y, to_x, to_y)`
   selects a span, `bg_scroll(window, clicks=-3, x=, y=)` scrolls, `bg_select(window, "words")` selects
   known text in native fields (on web pages use bg_drag). Use cursor_click only if these can't reach it.
   Never type into a box that already holds the person's words (bg_type refuses; others_text=True only
   when they asked you to edit that text), and never into the window they are in.
4. When it is ready for the person: `bring_up(window, text="Draft is ready", capture_it=True)` puts it in
   front and saves a screenshot; `capture(window=...)` saves one any time (Pictures/Claude Captures).
Works: native Windows apps (Notepad, dialogs, Office, WPF/WinForms) and Chromium/Electron fields (Edge,
Chrome, the Claude app's chat box) while the window is at least partly visible (not minimized, not fully
covered). Doesn't work: games, apps that draw their own UI (Unity, Unreal, canvas apps), terminals, and
minimized Store apps or web pages. If a bg_ call says it can't, fall back to the normal cursor tools only
when the person isn't typing (they stop by themselves if the person types or focus moves).

## Without MCP tools (scripts, PowerShell-only chats)
```
$cc = "<folder where claude-cursor is installed>"
& "$cc\.venv\Scripts\python.exe" "$cc\cc.py" shot out="$env:TEMP\s.png" [screen=1 | window="Notepad"]
& "$cc\.venv\Scripts\python.exe" "$cc\cc.py" click x=800 y=400 agent="My name"
& "$cc\.venv\Scripts\python.exe" "$cc\cc.py" type text="hello" window="Notepad" enter=true
& "$cc\.venv\Scripts\python.exe" "$cc\cc.py" key keys=ctrl+s window="Notepad"
& "$cc\.venv\Scripts\python.exe" "$cc\cc.py" windows | screens | foreground | state | bye agent="My name"
& "$cc\.venv\Scripts\python.exe" "$cc\cc.py" bg-type window="Notepad" text="hi"   # also bg-find, bg-press name=, bg-read, bg-key keys=enter, bg-open command=, bringup title=
```
`cc.py shot` prints the screen origin: screen x = x + image x (no scaling).

## Coordinates
Physical virtual-desktop pixels: the primary monitor's top-left is 0,0; other monitors can be negative or past its width. `cursor_screens()` lists them.

## Never on the person's behalf
Never press Allow/Approve on Claude permission prompts, UAC, payments, "I agree"/terms or permanent deletes.
The tools refuse them; bring_up the window and let the person press it. Ordinary "Yes"/"OK"/"Save" in an
app you are working in is fine.

## When it says no
- "full-screen game is in front": the person is playing. Wait; never use force.
- "Paused by the user": they pressed Ctrl+Alt+End. Wait for them.
- "is not in front" / "stopped after N chars": focus moved or they started typing. Look again, refocus, retry the rest.
- Steps only the person may do (UAC, passwords, payments, accepting terms): bring them up, don't click them.
