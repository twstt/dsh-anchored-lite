// Pure-function assertions for the anchoring rules.
//
//   node scripts/probe.mjs
//
// The module under test has no DSH imports, so plain Node is enough.

import assert from 'node:assert/strict'
import {
  applyPersona,
  bootstrapSections,
  bootstrapToolsFor,
  classifyTask,
  coreToolNames,
  keepContexts,
  messageText,
  normalizeConfig,
  personaFor,
  phaseOf,
  planModeActive,
} from '../anchor.mjs'

let passed = 0
const check = (label, run) => {
  run()
  passed += 1
  console.log(`ok   ${label}`)
}

// ---- task classification -------------------------------------------------
check('fix request (English)', () => assert.equal(classifyTask('Fix the crash when saving a file'), 'fix'))
check('fix request (Chinese)', () => assert.equal(classifyTask('修复登录时页面报错的问题'), 'fix'))
check('build request (English)', () => assert.equal(classifyTask('Create a new settings page for this app'), 'build'))
check('build request (Chinese)', () => assert.equal(classifyTask('实现一个可导出 CSV 的报表页面'), 'build'))
check('neutral request', () => assert.equal(classifyTask('Explain how the session log is stored'), 'neutral'))
check('empty request', () => assert.equal(classifyTask('   '), 'neutral'))

// ---- persona selection ---------------------------------------------------
const config = normalizeConfig({})
check('fix persona is the anchored fix sentence', () =>
  assert.match(personaFor('fix', 'deepseek-v4-pro', config), /smallest change that fixes the stated problem/))
check('build persona is the implementation-first sentence', () =>
  assert.match(personaFor('build', 'deepseek-v4-pro', config), /Start implementing immediately/))
check('unknown mode falls back to neutral', () =>
  assert.equal(personaFor('weird', '', config), config.personas.neutral))
check('flash model gets the reminder', () =>
  assert.match(personaFor('neutral', 'deepseek-v4-flash', config), /Do not run environment checks/))
check('non-flash model gets no reminder', () =>
  assert.doesNotMatch(personaFor('neutral', 'deepseek-v4-pro', config), /Do not run environment checks/))

// ---- bootstrap tool set --------------------------------------------------
const catalog = ['pwsh', 'bash', 'read', 'edit', 'write', 'grep', 'glob', 'todo_write']
const windowsCatalog = ['pwsh', 'read', 'edit', 'write', 'grep', 'glob', 'todo_write']
check('fix keeps shell, read, edit', () =>
  assert.deepEqual(coreToolNames('fix', windowsCatalog, config).names, ['pwsh', 'read', 'edit']))
check('build keeps shell, read, write', () =>
  assert.deepEqual(coreToolNames('build', windowsCatalog, config).names, ['pwsh', 'read', 'write']))
check('neutral keeps shell and read only', () =>
  assert.deepEqual(coreToolNames('neutral', windowsCatalog, config).names, ['pwsh', 'read']))
check('bash wins when both shells exist', () =>
  assert.deepEqual(coreToolNames('neutral', ['bash', 'pwsh', 'read'], config).names, ['bash', 'read']))
check('missing shell degrades to an empty core', () => {
  const core = coreToolNames('fix', ['read', 'edit'], config)
  assert.equal(core.shell, undefined)
  assert.deepEqual(core.names, [])
})
check('tool descriptors are accepted', () =>
  assert.deepEqual(coreToolNames('fix', [{ name: 'pwsh' }, { name: 'read' }, { name: 'edit' }], config).names, [
    'pwsh',
    'read',
    'edit',
  ]))

// ---- phase derivation ----------------------------------------------------
check('no events means bootstrap', () => assert.equal(phaseOf([], true), 'bootstrap'))
check('a tool call promotes', () => assert.equal(phaseOf([{ type: 'tool/call' }], true), 'promoted'))
check('a reply promotes when enabled', () => assert.equal(phaseOf([{ type: 'assistant/message' }], true), 'promoted'))
check('a reply keeps bootstrap when disabled', () =>
  assert.equal(phaseOf([{ type: 'assistant/message' }], false), 'bootstrap'))

// ---- persona section replacement ----------------------------------------
check('persona sections are replaced, not duplicated', () => {
  const sections = [
    { name: 'persona', order: 0, text: 'You are a coding agent powered by the {{model}} model.' },
    { name: 'todo', order: 20, text: 'x' },
    { name: 'deployment:persona', order: 30, text: 'y' },
  ]
  const next = applyPersona(sections, 'ANCHOR')
  assert.deepEqual(next.map(section => section.name), ['anchored-lite-persona', 'todo'])
  assert.equal(next[0].order, 0)
})

// ---- runtime context trimming -------------------------------------------
check('none policy clears every context', () => assert.deepEqual(keepContexts([{ name: 'cwd' }], 'none'), []))
check('default policy clears every context', () => assert.deepEqual(keepContexts([{ name: 'cwd' }]), []))
check('all policy keeps every context', () =>
  assert.equal(keepContexts([{ name: 'cwd' }, { name: 'clock' }], 'all').length, 2))

// ---- message text --------------------------------------------------------
check('content blocks are joined', () =>
  assert.equal(messageText({ content: ['hello ', { type: 'text', text: 'world' }] }), 'hello world'))
check('absent content is empty', () => assert.equal(messageText({}), ''))

// ---- config normalization ------------------------------------------------
check('defaults are complete', () => {
  const defaults = normalizeConfig(undefined)
  assert.equal(defaults.presetId, 'anchored-lite')
  assert.equal(defaults.promoteOnReply, true)
  assert.equal(defaults.enforceToolFilter, true)
  assert.equal(defaults.bootstrapContexts, 'none')
  assert.deepEqual(defaults.coreTools, { fix: ['edit'], build: ['write'], neutral: [] })
})
check('invalid values fall back', () => {
  const bad = normalizeConfig({ presetId: '  ', promoteOnReply: 'yes', bootstrapContexts: 'sometimes', coreTools: { fix: 'edit' } })
  assert.equal(bad.presetId, 'anchored-lite')
  assert.equal(bad.promoteOnReply, true)
  assert.equal(bad.bootstrapContexts, 'none')
  assert.deepEqual(bad.coreTools.fix, ['edit'])
})
check('overrides are honoured', () => {
  const custom = normalizeConfig({ presetId: 'other', promoteOnReply: false, bootstrapContexts: 'none', coreTools: { fix: ['write'] } })
  assert.equal(custom.presetId, 'other')
  assert.equal(custom.promoteOnReply, false)
  assert.equal(custom.bootstrapContexts, 'none')
  assert.deepEqual(custom.coreTools.fix, ['write'])
})

// ---- plan mode -----------------------------------------------------------
check('no plan event means plan mode is off', () => assert.equal(planModeActive({ events: [] }), false))
check('the last plan/mode event wins', () => {
  assert.equal(planModeActive({ events: [{ type: 'plan/mode', data: { active: true } }] }), true)
  assert.equal(
    planModeActive({
      events: [
        { type: 'plan/mode', data: { active: true } },
        { type: 'plan/mode', data: { active: false } },
      ],
    }),
    false,
  )
})
check('plan mode tolerates unrelated events and a missing session', () => {
  assert.equal(planModeActive(undefined), false)
  assert.equal(planModeActive({ events: [{ type: 'turn/start' }, { type: 'plan/mode', active: true }] }), true)
})
check('plan mode keeps its policy section', () => {
  const sections = [
    { name: 'persona', text: 'p' },
    { name: 'todo', text: 't' },
    { name: 'plan:policy', text: 'Plan mode is on.' },
  ]
  const anchored = bootstrapSections(sections, 'ANCHOR', true)
  assert.deepEqual(anchored.map(section => section.name), ['anchored-lite-persona', 'plan:policy'])
  assert.equal(anchored[1], sections[2], 'the policy section object is reused unchanged')
})
check('plan mode off keeps only the persona', () => {
  const sections = [{ name: 'plan:policy', text: 'x' }]
  assert.deepEqual(bootstrapSections(sections, 'ANCHOR', false).map(section => section.name), ['anchored-lite-persona'])
})
const planCatalog = ['pwsh', 'read', 'edit', 'write', 'exit_plan_mode']
check('plan mode adds exit_plan_mode to the core', () => {
  assert.deepEqual(bootstrapToolsFor('fix', planCatalog, config, true).names, ['pwsh', 'read', 'edit', 'exit_plan_mode'])
  assert.deepEqual(bootstrapToolsFor('fix', planCatalog, config, false).names, ['pwsh', 'read', 'edit'])
})
check('exit_plan_mode is not invented when the catalog lacks it', () => {
  assert.deepEqual(bootstrapToolsFor('fix', ['pwsh', 'read', 'edit'], config, true).names, ['pwsh', 'read', 'edit'])
})
check('respectPlanMode defaults on', () => assert.equal(normalizeConfig({}).respectPlanMode, true))
check('respectPlanMode can be turned off', () => assert.equal(normalizeConfig({ respectPlanMode: false }).respectPlanMode, false))

console.log(`\n${passed} checks passed`)