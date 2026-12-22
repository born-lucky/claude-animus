// Imported first by hub.mjs: every hub module reads KOTONE_HOME at load time. In this repo the home folder is the
// repo root (settings.json, logs\, sounds\, scripts\ live there); set KOTONE_HOME to use another folder.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
if (!process.env.KOTONE_HOME) process.env.KOTONE_HOME = join(dirname(fileURLToPath(import.meta.url)), '..')
export const KHOME = process.env.KOTONE_HOME
