# Help build Claude Animus

**English** · [日本語](CONTRIBUTING.ja.md)

You don't need to be an expert, and you don't need to write code. Issues and pull requests are welcome in **English or Japanese**. If you use a translator, that's fine.

## Where help matters most

**Japanese support**

| Job | Where to start |
|---|---|
| Give Anima a Japanese voice | `voice_server.py` always speaks as `en-us`. Kokoro has Japanese voices, but the text needs Japanese pronunciation first. VOICEVOX is another option. |
| Understand spoken Japanese | `listen_server.py` and `avatar-app/glass-box/listen_server.py` tell Whisper the language is `en` in several places. The wake word matching is also written for English. |
| Translate the app | Text is in `showcase/ui/`, `settings.html` and `install.ps1`. There is no translation system yet, so please open an issue first. |
| Test on Japanese Windows | Check the installer, a user folder with Japanese characters, and Japanese chat names on the approve card. |
| Fix unnatural Japanese | Any page ending in `.ja.md`. Small fixes are welcome. |

**For everyone**

- Install it on a clean PC and tell us exactly where you got stuck.
- Make a VRM avatar, a motion or a sound that others may use.
- Share ideas for how Anima should look, move and react.

## Before a large change

Open an issue and describe the idea in a few lines, so two people don't build the same thing.

## Sending a pull request

1. Fork the repo and create a branch.
2. Keep each pull request to one change.
3. Check the files you changed: `node --check <file>` for JavaScript, `python -m py_compile <file>` for Python. For Animus, also run `node showcase/tools/check.mjs`. Some of its checks may already fail, so compare with `main`.
4. Say what you tested and what you didn't.

[CLAUDE.md](CLAUDE.md) explains how the parts fit together, for people as well as for Claude Code. AI-assisted changes are welcome if you have read and tried them yourself.

## Rules for assets and privacy

- Only add models, motions, sounds and images that may be redistributed. Put the source and license in [THIRD_PARTY.md](THIRD_PARTY.md). Many items sold or shared on BOOTH can't be redistributed, even if you bought them.
- Leave out names, emails, home folder paths and keys, including in screenshots and logs.
- Your contribution to the code is shared under the [MIT License](LICENSE).

Be kind. Disagree with ideas, not people.
