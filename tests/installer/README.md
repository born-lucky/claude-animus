# Installer test for Claude Animus

Tests a download the way a stranger would use it, in Windows Sandbox: a clean, throwaway Windows that is separate
from this PC. Nothing in it can reach the live Anima, the Claude chats, calendars or accounts, and closing it erases it.

## Try it yourself
Double-click **Test the installer**. A window with a clean Windows opens and shows what to do.
Close that window to reset. It is always the real public download, the one a stranger gets.

## Before every release
1. Put the exact zip that will be published in `candidates\` as `ClaudeAnimus-<version>-windows.zip`.
2. Double-click **Run release checks**. It works out of sight and silently, and opens a report at the end.
3. Publish that same file only when the report says it is ready to release.

From a script: `powershell -File start.ps1 -Mode auto -Zip <file>`. Exit code 0 = ready, 1 = something must be fixed,
2 = a check did not finish. Every run is kept in `runs\`.

| Part | What it proves |
|---|---|
| static | The zip is complete, has no personal information and does not need the old AIRI app. |
| bare | A PC with nothing installed: double-clicking the installer is enough. |
| ready | Install, start, speak, Animus window, second install, sign-in, uninstall. |
| update | From 1.2.0 with AIRI open, into a new folder: settings kept, only the new version runs. |
| over | From 1.2.0, unzipped over the same folder. |
| last | From the version that is public now, into a new folder. |

It does not start while a game is running, and stops if one starts. It asks for 7 GB free on drive C (6 GB to try it by hand) and stops itself if less than 3 GB is left.
`private-words.txt` (optional, never share it) lists names that must not be in a download, one per line.

## Set it up with Claude Code
Needs Windows 11 Pro, Node.js 20 or newer and about 7 GB free on drive C. Paste this into Claude Code:

> Set up the installer test in this folder. Check that Windows Sandbox is turned on; if it is not, tell me which Windows
> feature to turn on and that the PC must restart, and wait for me. Then run `node static/selftest.mjs` and
> `node report/selftest.mjs`, and run `start.ps1 -Mode auto`. Tell me in plain words what the report says.
> Never run the Claude Animus installer on this PC itself, only inside the sandbox.

## Tested with
Claude Animus 1.3.0 on Windows 11: 157 checks passed, none failed.
What it cannot check: how the speakers sound, the microphone, and the "Windows protected your PC" page after a browser download.
