// Rewrites the license block of a VRM 1.0 avatar (extensions.VRMC_vrm.meta in the
// glTF JSON chunk of the .vrm / GLB file) so it can be shared and remixed.
//
//   node tools/fix-vrm-license.mjs <in.vrm> <out.vrm>     rewrite + verify
//   node tools/fix-vrm-license.mjs --show <file.vrm>      print the current meta
//
// GLB layout: 12-byte header (magic "glTF", version 2, total length), then chunks of
// [length u32][type u32][data]. Chunk 0 is JSON (type 0x4E4F534A) padded with spaces
// to a 4-byte boundary; chunk 1 is BIN. We replace chunk 0 and fix both lengths.
import { readFileSync, writeFileSync } from 'node:fs'

const LICENSE = {
  avatarPermission: 'everyone',
  allowExcessivelyViolentUsage: false,
  allowExcessivelySexualUsage: false,
  commercialUsage: 'personalNonProfit',
  allowPoliticalOrReligiousUsage: false,
  allowAntisocialOrHateUsage: false,
  creditNotation: 'required',
  allowRedistribution: true,
  modification: 'allowModificationRedistribution',
  licenseUrl: 'https://vrm.dev/licenses/1.0/',
  authors: ['Kotone project contributors'],
  copyrightInformation: 'Kotone (c) Kotone project contributors. VRM Public License 1.0: personal non-profit use, credit required, redistribution and modification allowed.',
}

function readGlb(buf) {
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error('not a GLB/VRM file')
  const total = buf.readUInt32LE(8)
  if (total !== buf.length) throw new Error(`header length ${total} != file size ${buf.length}`)
  const jsonLen = buf.readUInt32LE(12)
  if (buf.readUInt32LE(16) !== 0x4E4F534A) throw new Error('first chunk is not JSON')
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen))
  const rest = buf.subarray(20 + jsonLen) // BIN chunk(s), untouched
  return { json, rest }
}

function writeGlb(json, rest) {
  let body = Buffer.from(JSON.stringify(json), 'utf8')
  const pad = (4 - (body.length % 4)) % 4
  if (pad) body = Buffer.concat([body, Buffer.alloc(pad, 0x20)])
  const head = Buffer.alloc(20)
  head.write('glTF', 0, 'ascii')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + body.length + rest.length, 8)
  head.writeUInt32LE(body.length, 12)
  head.writeUInt32LE(0x4E4F534A, 16)
  return Buffer.concat([head, body, rest])
}

const metaOf = j => j.extensions?.VRMC_vrm?.meta

const args = process.argv.slice(2)
if (args[0] === '--show') {
  const { json } = readGlb(readFileSync(args[1]))
  console.log(JSON.stringify(metaOf(json) ?? json.extensions?.VRM?.meta ?? null, null, 2))
  process.exit(0)
}
if (args.length !== 2) { console.error('usage: node tools/fix-vrm-license.mjs <in.vrm> <out.vrm> | --show <file.vrm>'); process.exit(2) }

const { json, rest } = readGlb(readFileSync(args[0]))
const meta = metaOf(json)
if (!meta) throw new Error('no extensions.VRMC_vrm.meta: this script handles VRM 1.0 files only')
Object.assign(meta, LICENSE)
delete meta.otherLicenseUrl
meta.contactInformation = ''
meta.references = []
writeFileSync(args[1], writeGlb(json, rest))

// Verify by reading the written file back.
const out = readFileSync(args[1])
const check = metaOf(readGlb(out).json)
for (const [k, v] of Object.entries(LICENSE)) {
  if (JSON.stringify(check[k]) !== JSON.stringify(v)) throw new Error(`verify failed on ${k}`)
}
if (out.readUInt32LE(12) % 4) throw new Error('JSON chunk not 4-byte aligned')
console.log('OK:', args[1], out.length, 'bytes')
console.log(JSON.stringify(check, null, 2))
