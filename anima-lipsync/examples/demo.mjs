// Watch the mouth follow a line in the terminal. Nothing to install, no sound, no avatar.   node examples/demo.mjs [fixture id]
import { createReceiver, bar } from './receiver.mjs'
import { loadLine, sendLine } from './send.mjs'

const fx = loadLine(process.argv[2] || 'bmp2'), secs = fx.samples / fx.rate
const r = await createReceiver({ port: 0 })
console.log(fx.text)
const at = await sendLine(fx, r.port)
while (Date.now() < at + secs * 1000 + 200) {
  const t = (Date.now() - at) / 1000, said = fx.tokens.filter(x => x[1] - 0.054 <= t).map(x => x[0]).join('')
  console.log(`${t.toFixed(2).padStart(6)} s  ${bar(r.mouth())}  ${said.slice(-24)}`)
  await new Promise(ok => setTimeout(ok, 50))
}
await r.close()
