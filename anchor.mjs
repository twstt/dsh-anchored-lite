/**
 * dsh-anchored-lite — anchored first request for DeepSeek Harness.
 *
 * The plugin row lives on the host (root) plane, so it observes every agent's
 * prompt assembly and tool calls. For sessions running the `anchored-lite`
 * preset it:
 *
 *   1. narrows the FIRST request to a single persona sentence (no standard
 *      prefix, todo section, or runtime context snapshots) plus the
 *      `shell + read` core — `edit` is added for fix work and `write` for
 *      build work. Plan mode is the one exception: its `plan:policy` section
 *      and `exit_plan_mode` tool stay visible, so a session that starts in
 *      plan mode can still present a plan on the anchored request;
 *   2. restores the full prompt and tool catalog once the first durable
 *      `tool/call` lands (or the first assistant reply, when configured).
 *
 * Every decision derives from durable session events, so the plugin is
 * stateless per request and safe to resume: a session that already used a tool
 * is never anchored again. Every hook degrades to the untouched assembly on
 * error — anchoring must never break a session.
 *
 * @module dsh-anchored-lite
 */

export const name = 'dsh-anchored-lite'
export const inject = ['systemPrompt', 'agentPresets']

/** Section name of the anchored persona. */
const PERSONA_SECTION = 'anchored-lite-persona'

/** Plan mode's guidance section, kept while plan mode is active. */
const PLAN_POLICY_SECTION = 'plan:policy'

/** Plan mode's exit tool, admitted on the anchored request while plan mode is active. */
const EXIT_PLAN_MODE = 'exit_plan_mode'

const BUILD_RE =
  /\b(?:build|create|implement|add|make|write|generate|scaffold|prototype|rewrite|port)\b|实现|创建|新建|添加|搭建|写一个|做一个|开发|生成|重构/gi
const FIX_RE =
  /\b(?:fix|bug|debug|error|errors|issue|issues|broken|crash|crashes|repair|regression|fail|fails|failing|test|tests)\b|修复|修一下|修好|报错|错误|异常|崩溃|失败|问题|调试|测试/gi

const BUILTIN_PERSONAS = {
  fix: 'You are a helpful software engineer assistant. Make the smallest change that fixes the stated problem. Keep the existing structure and behavior; do not add unrequested features or scaffolding.',
  build:
    'You are a helpful software engineer assistant. Start implementing immediately: pick the smallest reasonable design, produce working code, then run it and fix real failures. Do not add unrequested features or scaffolding, and do not spend the turn describing a plan the user did not ask for.',
  neutral:
    'You are a helpful software engineer assistant. Choose the smallest correct change that satisfies the request, and do not add unrequested features or scaffolding.',
}

const FLASH_APPEND =
  'Before repeating a step, check what you already did. Do not run environment checks (echo, whoami, uname, node --version, date) and do not run exhaustive grep/glob scans.'

const BUILTIN_CORE = { fix: ['edit'], build: ['write'], neutral: [] }

/**
 * Normalize the row config so a partial or absent config object behaves exactly
 * like the documented defaults (the plugin ships without a schemastery schema).
 * @param raw - the row config as loaded from the patch.
 * @returns a complete configuration object.
 */
export function normalizeConfig(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  const core = input.coreTools !== null && typeof input.coreTools === 'object' ? input.coreTools : {}
  const personas = input.personas !== null && typeof input.personas === 'object' ? input.personas : {}
  const text = (value, fallback) => (typeof value === 'string' && value.trim().length > 0 ? value : fallback)
  const strings = (value, fallback) =>
    Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.length > 0) : fallback
  const policy = input.bootstrapContexts
  return {
    presetId: text(input.presetId, 'anchored-lite'),
    promoteOnReply: typeof input.promoteOnReply === 'boolean' ? input.promoteOnReply : true,
    enforceToolFilter: typeof input.enforceToolFilter === 'boolean' ? input.enforceToolFilter : true,
    respectPlanMode: typeof input.respectPlanMode === 'boolean' ? input.respectPlanMode : true,
    bootstrapContexts: policy === 'all' ? 'all' : 'none',
    coreTools: {
      fix: strings(core.fix, BUILTIN_CORE.fix),
      build: strings(core.build, BUILTIN_CORE.build),
      neutral: strings(core.neutral, BUILTIN_CORE.neutral),
    },
    personas: {
      fix: text(personas.fix, BUILTIN_PERSONAS.fix),
      build: text(personas.build, BUILTIN_PERSONAS.build),
      neutral: text(personas.neutral, BUILTIN_PERSONAS.neutral),
    },
    flashAppend: text(input.flashAppend, FLASH_APPEND),
    debug: input.debug === true,
  }
}

/** Read the model-facing text out of a message's content blocks. */
export function messageText(message) {
  const content = message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map(part =>
      typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : '',
    )
    .join('')
}

/** Extract a tool name from either a prompt tool descriptor or a bare string. */
function toolName(tool) {
  if (typeof tool === 'string') return tool
  return typeof tool?.name === 'string' ? tool.name : ''
}

/**
 * Classify the first user request as build work, fix work, or neither.
 * Keyword counts decide; ties and no-hits fall back to `neutral`.
 * @param source - the first user message text.
 * @returns `'build' | 'fix' | 'neutral'`.
 */
export function classifyTask(source) {
  const text = typeof source === 'string' ? source : ''
  if (text.trim().length === 0) return 'neutral'
  const build = (text.match(BUILD_RE) ?? []).length
  const fix = (text.match(FIX_RE) ?? []).length
  if (build === 0 && fix === 0) return 'neutral'
  if (build > fix) return 'build'
  if (fix > build) return 'fix'
  return 'neutral'
}

/**
 * Pick the persona sentence for a mode, appending the flash-model reminder when
 * the selected model id looks like a flash variant.
 * @param mode - `'build' | 'fix' | 'neutral'`.
 * @param modelId - the model id in use for the request, if known.
 * @param config - normalized config.
 * @returns the persona text.
 */
export function personaFor(mode, modelId, config) {
  const settings = config?.personas ? config : normalizeConfig(config)
  const key = mode === 'build' || mode === 'fix' ? mode : 'neutral'
  const base = settings.personas[key]
  const append = /flash/i.test(typeof modelId === 'string' ? modelId : '') ? settings.flashAppend : ''
  return append.length > 0 ? `${base} ${append}` : base
}

/**
 * Resolve the bootstrap tool set for a mode against the tools that are actually
 * visible right now.
 * @param mode - `'build' | 'fix' | 'neutral'`.
 * @param tools - the assembled prompt tools.
 * @param config - normalized config.
 * @returns `{ names, shell, catalog }`; `catalog` is every visible tool name and
 *   `names` is empty when no shell tool exists.
 */
export function coreToolNames(mode, tools, config) {
  const settings = config?.coreTools ? config : normalizeConfig(config)
  const catalog = (Array.isArray(tools) ? tools : []).map(toolName).filter(tool => tool.length > 0)
  const shell = catalog.includes('bash') ? 'bash' : catalog.includes('pwsh') ? 'pwsh' : undefined
  if (shell === undefined) return { names: [], shell, catalog }
  const key = mode === 'build' || mode === 'fix' ? mode : 'neutral'
  const keep = new Set([shell, 'read', ...settings.coreTools[key]])
  return { names: catalog.filter(tool => keep.has(tool)), shell, catalog }
}

/**
 * Resolve the anchored tool set, adding plan mode's exit tool while plan mode
 * is active so the anchored request can still present a plan.
 * @param mode - `'build' | 'fix' | 'neutral'`.
 * @param tools - the assembled prompt tools.
 * @param config - normalized config.
 * @param planMode - whether plan mode is committed as active.
 * @returns `{ names, shell, catalog }`; `names` never includes a tool the
 *   catalog does not expose.
 */
export function bootstrapToolsFor(mode, tools, config, planMode = false) {
  const core = coreToolNames(mode, tools, config)
  if (!planMode || core.shell === undefined) return core
  if (!core.catalog.includes(EXIT_PLAN_MODE) || core.names.includes(EXIT_PLAN_MODE)) return core
  return { ...core, names: [...core.names, EXIT_PLAN_MODE] }
}

/**
 * Read plan mode from durable `plan/mode` events, last one wins — the same fold
 * the plan-mode projection uses, so the anchored request agrees with the
 * `exit_plan_mode` tool's own admission check.
 * @param session - the agent's session.
 * @returns whether plan mode is committed as active.
 */
export function planModeActive(session) {
  const events = Array.isArray(session?.events) ? session.events : []
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'plan/mode') continue
    const active = event?.data?.active ?? event?.active
    return active === true
  }
  return false
}

/**
 * Build the anchored request's section list: the persona alone, plus plan
 * mode's guidance while plan mode is active so the exit tool has its policy.
 * @param sections - assembled prompt sections.
 * @param text - the persona text.
 * @param planMode - whether plan mode is active.
 * @returns a new section list.
 */
export function bootstrapSections(sections, text, planMode) {
  const list = Array.isArray(sections) ? sections : []
  const planPolicy = planMode ? list.filter(section => section?.name === PLAN_POLICY_SECTION) : []
  return [{ name: PERSONA_SECTION, text, order: 0 }, ...planPolicy]
}

/**
 * Derive the phase from durable session events: any tool call (or, when
 * configured, any assistant reply) promotes the session out of anchoring.
 * @param events - `session.events`.
 * @param promoteOnReply - whether an assistant reply also promotes.
 * @returns `'bootstrap'` or `'promoted'`.
 */
export function phaseOf(events, promoteOnReply = true) {
  const list = Array.isArray(events) ? events : []
  if (list.some(event => event?.type === 'tool/call')) return 'promoted'
  if (promoteOnReply && list.some(event => event?.type === 'assistant/message')) return 'promoted'
  return 'bootstrap'
}

/**
 * Replace every persona section with the anchored persona at the front.
 * @param sections - assembled prompt sections.
 * @param text - the persona text.
 * @returns a new section list.
 */
export function applyPersona(sections, text) {
  const rest = (Array.isArray(sections) ? sections : []).filter(
    section => !/persona/i.test(typeof section?.name === 'string' ? section.name : ''),
  )
  return [{ name: PERSONA_SECTION, text, order: 0 }, ...rest]
}

/**
 * Trim runtime context for the anchored request. `PromptContext.required`
 * defaults to `true`, so there is no reliable "optional" subset to filter on;
 * the anchored request ships without context providers at all, and the normal
 * turn restores them wholesale.
 * @param contexts - assembled prompt contexts.
 * @param policy - `'none'` (default) or `'all'`.
 * @returns the contexts to keep.
 */
export function keepContexts(contexts, policy = 'none') {
  const list = Array.isArray(contexts) ? contexts : []
  return policy === 'all' ? list : []
}

/** Find the first user message text in a session's durable events. */
export function sessionSourceText(session) {
  const events = Array.isArray(session?.events) ? session.events : []
  for (const event of events) {
    if (event?.type !== 'user/message') continue
    const text = messageText(event?.data?.message).trim()
    if (text.length > 0) return text
  }
  return ''
}

/**
 * Mount the anchoring behaviour.
 * @param ctx - the plugin context (host plane).
 * @param rawConfig - the row config.
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  /** @type {WeakMap<object, string>} */
  const firstTexts = new WeakMap()
  /** @type {WeakMap<object, 'build' | 'fix' | 'neutral'>} */
  const modes = new WeakMap()
  /** @type {WeakMap<object, Set<string>>} */
  const bootstrapTools = new WeakMap()
  const warned = new Set()

  const emit = (level, message) => {
    try {
      const logger = typeof ctx.logger === 'function' ? ctx.logger(name) : undefined
      if (typeof logger?.[level] === 'function') logger[level](message)
      else if (level === 'warn') console.warn(`[${name}] ${message}`)
    } catch {
      // Logging must never break a request.
    }
  }
  const warnOnce = (key, message) => {
    if (warned.has(key)) return
    warned.add(key)
    emit('warn', `${key}: ${message}`)
  }
  const debug = message => {
    if (config.debug) emit('info', message)
  }

  const presetIdOf = session => {
    let id
    try {
      id = ctx.agentPresets?.presetForSession?.(session)
    } catch (error) {
      warnOnce('preset', error instanceof Error ? error.message : String(error))
    }
    if (typeof id === 'string' && id.length > 0) return id
    const header = session?.header?.agentPreset
    return typeof header === 'string' ? header : null
  }
  const isAnchored = agent => {
    if (!agent?.session) return false
    try {
      return presetIdOf(agent.session) === config.presetId
    } catch (error) {
      warnOnce('anchored', error instanceof Error ? error.message : String(error))
      return false
    }
  }

  const modelIdOf = agent => {
    try {
      const selection = agent?.model?.current?.()
      if (typeof selection?.model === 'string') return selection.model
    } catch {
      // A model selection that cannot be read simply disables the flash reminder.
    }
    const raw = agent?.options?.model
    if (typeof raw === 'string') return raw
    if (raw !== null && typeof raw === 'object') {
      const value = raw.model ?? raw.id ?? raw.name
      if (typeof value === 'string') return value
    }
    return ''
  }

  const modeFor = session => {
    const known = modes.get(session)
    if (known !== undefined) return known
    const first = firstTexts.get(session) ?? sessionSourceText(session)
    const mode = classifyTask(first)
    modes.set(session, mode)
    return mode
  }

  const remember = (agent, message) => {
    const session = agent?.session
    if (!session || firstTexts.has(session)) return
    if (message?.source?.kind !== 'user') return
    const text = messageText(message).trim()
    if (text.length > 0) firstTexts.set(session, text)
  }

  ctx.on('agent/inbox/inserted', payload => {
    try {
      remember(payload?.agent, payload?.message)
    } catch (error) {
      warnOnce('inbox', error instanceof Error ? error.message : String(error))
    }
  })

  ctx.on('agent/pre-step', async (payload, next) => {
    try {
      const messages = Array.isArray(payload?.messages) ? payload.messages : []
      const user = messages.find(message => message?.source?.kind === 'user' || message?.role === 'user')
      remember(payload?.agent, user)
    } catch (error) {
      warnOnce('pre-step', error instanceof Error ? error.message : String(error))
    }
    return next()
  })

  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const assembled = await next()
    try {
      const agent = context?.agent
      const session = agent?.session
      if (!session || !isAnchored(agent)) return assembled
      const mode = modeFor(session)
      const persona = personaFor(mode, modelIdOf(agent), config)

      if (phaseOf(session.events, config.promoteOnReply) === 'promoted') {
        bootstrapTools.delete(session)
        return { ...assembled, sections: applyPersona(assembled.sections, persona) }
      }

      const planMode = config.respectPlanMode && planModeActive(session)
      const core = bootstrapToolsFor(mode, assembled.tools, config, planMode)
      if (core.shell === undefined || core.names.length === 0) {
        warnOnce(
          'core-tools',
          `no usable shell/read core (shell=${core.shell ?? 'none'}, tools=${core.names.join(',') || 'none'}); keeping the full catalog`,
        )
        return assembled
      }
      if (planMode && !core.names.includes(EXIT_PLAN_MODE)) {
        // Anchoring without the exit tool would strand plan mode; keep the full
        // request instead.
        warnOnce(
          'plan-exit',
          `plan mode is active but ${EXIT_PLAN_MODE} is not in the catalog; keeping the full request`,
        )
        return assembled
      }

      bootstrapTools.set(session, new Set(core.names))
      debug(
        `bootstrap mode=${mode} plan=${planMode} persona=${persona.slice(0, 40)}… tools=${core.names.join(',')}`,
      )
      return {
        ...assembled,
        sections: bootstrapSections(assembled.sections, persona, planMode),
        contexts: keepContexts(assembled.contexts, config.bootstrapContexts),
        tools: (Array.isArray(assembled.tools) ? assembled.tools : []).filter(tool =>
          core.names.includes(toolName(tool)),
        ),
      }
    } catch (error) {
      warnOnce('assemble', error instanceof Error ? error.stack ?? error.message : String(error))
      return assembled
    }
  })

  ctx.on('tools/pre-execute', async (exec, next) => {
    try {
      if (!config.enforceToolFilter) return next()
      const agent = exec?.agent
      const session = agent?.session
      if (!session || !isAnchored(agent)) return next()
      if (phaseOf(session.events, config.promoteOnReply) === 'promoted') return next()
      const allowed = bootstrapTools.get(session)
      if (allowed === undefined) return next()
      const tool = typeof exec?.name === 'string' ? exec.name : ''
      // Plan mode must always be able to present and exit, even if the mode
      // changed after this request's anchored tool set was built.
      if (tool === EXIT_PLAN_MODE && planModeActive(session)) return next()
      if (tool.length === 0 || allowed.has(tool)) return next()
      const list = [...allowed].join(', ')
      return {
        kind: 'deny',
        reason: `首轮锚定模式（anchored-lite）：本轮只开放 ${list}。请先用其中一个开工，首个工具调用后会自动恢复完整工具目录。Anchored first request: only ${list} are available; the full tool catalog returns after the first tool call.`,
      }
    } catch (error) {
      warnOnce('guard', error instanceof Error ? error.message : String(error))
      return next()
    }
  })
}