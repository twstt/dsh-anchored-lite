// Wiring assertions: mount the plugin against a fake context and drive the
// hooks exactly as the host would.
//
//   node scripts/probe-wiring.mjs
//
// No DSH imports are needed; the fake context only implements what `apply`
// touches.

import assert from 'node:assert/strict'
import { apply } from '../anchor.mjs'

let passed = 0
const check = async (label, run) => {
  await run()
  passed += 1
  console.log(`ok   ${label}`)
}

const catalogTools = [
  { name: 'pwsh' },
  { name: 'read' },
  { name: 'edit' },
  { name: 'write' },
  { name: 'exit_plan_mode' },
]

/** Build a fake context that records hook handlers. */
const mount = config => {
  const handlers = new Map()
  const ctx = {
    logger: () => ({ info() {}, warn() {} }),
    on: (name, handler) => handlers.set(name, handler),
    agentPresets: { presetForSession: () => 'anchored-lite' },
  }
  apply(ctx, config)
  return handlers
}

/** One assembly whose `next()` returns the standard request for a session. */
const assembly = (agent, tools = catalogTools) => ({
  sections: [
    { name: 'persona', order: 0, text: 'You are a coding agent powered by the {{model}} model.' },
    { name: 'plan:policy', order: 40, text: 'Plan mode guidance.' },
  ],
  contexts: [{ name: 'cwd' }],
  tools,
})

const agentFor = session => ({
  session,
  model: { current: () => ({ model: 'probe' }) },
  options: {},
})

await check('first request is persona-only with the neutral core', async () => {
  const handlers = mount({})
  const session = { events: [] }
  const out = await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session)),
  )
  assert.deepEqual(out.sections.map(section => section.name), ['anchored-lite-persona'])
  assert.deepEqual(out.contexts, [])
  assert.deepEqual(out.tools.map(tool => tool.name), ['pwsh', 'read'])
})

await check('a build request adds write', async () => {
  const handlers = mount({})
  const session = {
    events: [{ type: 'user/message', data: { message: { content: [{ type: 'text', text: '实现一个设置页' }] } } }],
  }
  const out = await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session)),
  )
  assert.deepEqual(out.tools.map(tool => tool.name), ['pwsh', 'read', 'write'])
})

await check('plan mode keeps the policy section and exit_plan_mode', async () => {
  const handlers = mount({})
  const session = { events: [{ type: 'plan/mode', data: { active: true } }] }
  const out = await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session)),
  )
  assert.deepEqual(out.sections.map(section => section.name), ['anchored-lite-persona', 'plan:policy'])
  assert.deepEqual(out.tools.map(tool => tool.name), ['pwsh', 'read', 'exit_plan_mode'])
})

await check('plan mode without the exit tool keeps the full request', async () => {
  const handlers = mount({})
  const session = { events: [{ type: 'plan/mode', data: { active: true } }] }
  const tools = catalogTools.filter(tool => tool.name !== 'exit_plan_mode')
  const out = await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session), tools),
  )
  assert.equal(out.sections.length, 2)
  assert.equal(out.tools.length, tools.length)
})

await check('a durable tool call restores the full request', async () => {
  const handlers = mount({})
  const session = { events: [{ type: 'tool/call', data: { name: 'read' } }] }
  const out = await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session)),
  )
  assert.deepEqual(out.sections.map(section => section.name), ['anchored-lite-persona', 'plan:policy'])
  assert.equal(out.contexts.length, 1)
  assert.equal(out.tools.length, catalogTools.length)
})

await check('respectPlanMode: false still trims plan mode', async () => {
  const handlers = mount({ respectPlanMode: false })
  const session = { events: [{ type: 'plan/mode', data: { active: true } }] }
  const out = await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session)),
  )
  assert.deepEqual(out.sections.map(section => section.name), ['anchored-lite-persona'])
  assert.deepEqual(out.tools.map(tool => tool.name), ['pwsh', 'read'])
})

await check('the execution guard denies a trimmed tool on the first request', async () => {
  const handlers = mount({})
  const session = { events: [] }
  await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session)),
  )
  const verdict = await handlers.get('tools/pre-execute')(
    { name: 'bash', agent: agentFor(session) },
    async () => next => next,
  )
  assert.equal(verdict.kind, 'deny')
  assert.match(verdict.reason, /anchored/)
})

await check('the execution guard admits exit_plan_mode while plan mode is active', async () => {
  const handlers = mount({})
  const session = { events: [{ type: 'plan/mode', data: { active: true } }] }
  await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () =>
    assembly(agentFor(session)),
  )
  let ran = false
  await handlers.get('tools/pre-execute')({ name: 'exit_plan_mode', agent: agentFor(session) }, async () => {
    ran = true
    return 'ok'
  })
  assert.equal(ran, true)
})

await check('other presets are untouched', async () => {
  const handlers = new Map()
  const ctx = {
    logger: () => ({ info() {}, warn() {} }),
    on: (name, handler) => handlers.set(name, handler),
    agentPresets: { presetForSession: () => 'standard' },
  }
  apply(ctx, {})
  const session = { events: [] }
  const original = assembly(agentFor(session))
  const out = await handlers.get('system-prompt/assemble')({}, { agent: agentFor(session) }, async () => original)
  assert.equal(out, original)
})

console.log(`\n${passed} wiring checks passed`)