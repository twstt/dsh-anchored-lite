// Assert that the DSH surfaces this bundle depends on still exist and still
// have the shapes the plugin assumes. Run it after a DSH upgrade, before
// trusting the bundle; a failure means `anchor.mjs` needs an edit, not just a
// preset refresh.
//
//   $env:ELECTRON_RUN_AS_NODE = '1'
//   & "<DSH executable>" scripts\check-api.mjs
//
// With `DSH_ROOT` pointing at an unpacked installation, plain `node` works too.

import fs from 'node:fs'
import path from 'node:path'
import { dshRoot as resolveDshRoot } from './lib/dsh-paths.mjs'

const dshRoot = resolveDshRoot()

const checks = [
  ['dsh-agent-preset-registry', 'src/index.ts', 'agentPresets service', /super\(ctx,\s*'agentPresets'\)/],
  ['dsh-agent-preset-registry', 'src/index.ts', 'presetForSession projection', /presetForSession\b/],
  ['dsh-agent-preset-registry', 'src/index.ts', 'agent-preset/selected event', /'agent-preset\/selected'/],
  ['dsh-agent', 'src/runtime-types.ts', 'AssembleContext.agent', /interface AssembleContext[\s\S]{0,400}?agent\?: Agent/],
  ['dsh-agent', 'src/runtime-types.ts', 'AssembleContext.modelSelection', /interface AssembleContext[\s\S]{0,400}?modelSelection\?:/],
  ['dsh-agent', 'src/runtime-types.ts', 'agent/inbox/inserted payload', /'agent\/inbox\/inserted'\(this: Scoped<Agent>, payload: \{ agent: Agent; message: UserMessage \}\)/],
  ['dsh-tools', 'src/events.ts', 'tools/pre-execute waterfall', /'tools\/pre-execute'\(this: Scoped<ToolsService>, exec: ToolExecution, next: \(\) => Promise<PreToolDecision>\)/],
  ['dsh-tools', 'src/contracts.ts', 'PreToolDecision deny shape', /\{ kind: 'deny'; reason: string/],
  ['dsh-system-prompt', 'src/index.ts', 'system-prompt/assemble waterfall', /'system-prompt\/assemble'/],
  ['dsh-system-prompt', 'src/index.ts', 'getSectionOrder', /getSectionOrder\s*\(/],
  ['dsh-system-prompt', 'src/index.ts', 'suppressRuntimeContext', /suppressRuntimeContext\s*\(/],
  ['dsh-plan-mode', 'src/index.ts', 'exit_plan_mode tool name', /EXIT_PLAN_MODE\s*=\s*'exit_plan_mode'/],
  ['dsh-plan-mode', 'src/index.ts', 'plan:policy section', /name:\s*'plan:policy'/],
]

let failed = 0

for (const [pkg, file, label, re] of checks) {
  const full = path.join(dshRoot, 'node_modules', '@deepseek-ai', pkg, file)
  let text
  try {
    text = fs.readFileSync(full, 'utf8')
  } catch (error) {
    console.log(`FAIL ${label} (${pkg}/${file}: ${error.code ?? error.message})`)
    failed++
    continue
  }
  if (re.test(text)) {
    console.log(`ok   ${label}`)
  } else {
    console.log(`FAIL ${label} (${pkg}/${file} no longer matches ${re})`)
    failed++
  }
}

if (failed > 0) {
  console.log(`\n${failed} check(s) failed: the plugin's assumptions changed; edit anchor.mjs or drop the surface.`)
  process.exit(1)
}

console.log('\nall API checks passed')
