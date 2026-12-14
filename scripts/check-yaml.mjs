// Validate the generated patch without booting the harness.
//
//   node scripts/check-yaml.mjs
//
// Parses `cordis.patch.yml` with the profile's js-yaml (the `!!js` tag is kept as
// a plain marker), then proves our preset differs from the shipped `standard`
// preset only in id/order/name/description.

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundleRoot = path.resolve(here, '..')
const dshRoot = 'D:\\大肥鱼\\resources\\app.asar\\dsh'
const standardPatch = path.join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh-web-app', 'presets', 'standard.patch.yml')

const require = createRequire('C:/Users/lenovo/.dsh/profiles/desktop/package.json')
const yaml = require('js-yaml')

const jsTag = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: data => ({ __js: data }) })
const schema = yaml.DEFAULT_SCHEMA.extend([jsTag])
const load = file => yaml.load(fs.readFileSync(file, 'utf8'), { schema })

const document = load(path.join(bundleRoot, 'cordis.patch.yml'))
const standardDocument = load(standardPatch)

const assert = (condition, message) => {
  if (!condition) throw new Error(`FAIL ${message}`)
  console.log(`ok   ${message}`)
}

assert(Array.isArray(document) && document.length === 1, 'patch is a one-entry insert document')
const insert = document[0]?.insert
assert(Array.isArray(insert) && insert.length === 2, 'patch inserts exactly two rows')

const [behaviour, preset] = insert
assert(behaviour.id === 'anchored-lite' && behaviour.name === 'dsh-anchored-lite', 'behaviour row mounts dsh-anchored-lite')
assert(behaviour.config?.presetId === 'anchored-lite', 'behaviour row targets the anchored-lite preset')
assert(preset.id === 'preset-anchored-lite' && preset.name === '@deepseek-ai/dsh-agent-preset', 'preset row declares @deepseek-ai/dsh-agent-preset')
assert(preset.config?.id === 'anchored-lite' && preset.config?.order === 40, 'preset id/order are ours')
assert(typeof preset.config?.name === 'string' && preset.config.name.length > 0, 'preset has a display name')
assert(typeof preset.config?.description === 'string' && preset.config.description.length > 0, 'preset has a description')

const standardRows = standardDocument[0].insert[0].config.plugins
const ours = preset.config.plugins
assert(ours.length === standardRows.length, `preset keeps all ${standardRows.length} standard rows`)
const same = JSON.stringify(ours) === JSON.stringify(standardRows)
assert(same, 'preset rows are byte-identical to the shipped standard rows')

const presetIds = ours.map(row => row.id)
assert(presetIds.includes('persona') && presetIds.includes('agent-instructions'), 'core standard rows survived the copy')
assert(!JSON.stringify(ours).includes('preset-standard'), 'no reference to the standard preset remains')
console.log('\nall checks passed')