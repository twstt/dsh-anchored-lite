// Generate `cordis.patch.yml` from the shipped `standard` agent preset.
//
// The DSH preset files are the single source of truth for the composition, so
// we never hand-copy the ~130 rows. This script reads the preset straight out of
// the running build (its app.asar) and rewrites only the fields that identify
// our own preset. Run it with the harness binary so the virtual asar path is
// readable (or set DSH_ROOT and use a plain node):
//
//   $env:ELECTRON_RUN_AS_NODE = '1'
//   & "<DSH executable>" scripts\gen-patch.mjs
//
// Re-run it after a DSH upgrade to pick up new standard rows.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dshRoot as resolveDshRoot, standardPresetPath } from './lib/dsh-paths.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundleRoot = path.resolve(here, '..')
const dshRootPath = resolveDshRoot()
const standardPatch = standardPresetPath()
const dshVersion = JSON.parse(fs.readFileSync(path.join(dshRootPath, 'package.json'), 'utf8')).version

const lines = fs.readFileSync(standardPatch, 'utf8').split(/\r?\n/)
const anchorIndex = lines.findIndex(line => line.startsWith('          - id: persona'))
if (anchorIndex < 0) throw new Error('standard preset no longer starts its plugin rows with `- id: persona`; inspect it and update this script')

const rows = lines
  .slice(anchorIndex)
  .join('\n')
  .replace(/\s+$/, '')

const header = `# dsh-anchored-lite — host-plane anchoring row plus the \`anchored-lite\` agent preset.
#
# The plugin row mounts on the root plane (like \`anchored-standard\` did) so it
# observes every agent's prompt assembly and tool calls, and filters behaviour by
# the session's preset. The preset rows below are a complete copy of the shipped
# \`standard\` composition from DSH ${dshVersion}; only id/order/name/description
# differ. Regenerate with \`scripts/gen-patch.mjs\` after a DSH upgrade.
- insert:
    - id: anchored-lite
      name: dsh-anchored-lite
      config:
        presetId: anchored-lite
    - id: preset-anchored-lite
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: anchored-lite
        order: 40
        name: 锚定模式
        description: 首次请求只暴露 shell 与 read（修复类加 edit、构建类加 write），首个工具调用或回复后恢复完整工具目录与提示词。
        plugins:
`

fs.writeFileSync(path.join(bundleRoot, 'cordis.patch.yml'), `${header}${rows}\n`, 'utf8')
console.log(`wrote cordis.patch.yml (${rows.split('\n').length} preset rows, DSH ${dshVersion})`)