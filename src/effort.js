export const effortDefaults = {
  planSteps: 2,
  errorBoostSteps: 1,
  maxErrorBoostsPerTurn: 3,
  meltdownChars: 5000,
  meltdownMs: 25000,
  cooldownSteps: 4,
  repeatWindowChars: 64,
  repeatMinCount: 3,
  lockTurnOnRepeatOrSecondMeltdown: true,
  maxSessions: 256,
}

function positiveInt(value, fallback) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

function nonNegativeInt(value, fallback) {
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : fallback
}

function normalizeOptions(raw = {}) {
  return {
    planSteps: nonNegativeInt(raw.planSteps, effortDefaults.planSteps),
    errorBoostSteps: nonNegativeInt(raw.errorBoostSteps, effortDefaults.errorBoostSteps),
    maxErrorBoostsPerTurn: nonNegativeInt(raw.maxErrorBoostsPerTurn, effortDefaults.maxErrorBoostsPerTurn),
    meltdownChars: positiveInt(raw.meltdownChars, effortDefaults.meltdownChars),
    meltdownMs: positiveInt(raw.meltdownMs, effortDefaults.meltdownMs),
    cooldownSteps: nonNegativeInt(raw.cooldownSteps, effortDefaults.cooldownSteps),
    repeatWindowChars: positiveInt(raw.repeatWindowChars, effortDefaults.repeatWindowChars),
    repeatMinCount: positiveInt(raw.repeatMinCount, effortDefaults.repeatMinCount),
    lockTurnOnRepeatOrSecondMeltdown: raw.lockTurnOnRepeatOrSecondMeltdown !== false,
    maxSessions: positiveInt(raw.maxSessions, effortDefaults.maxSessions),
  }
}

export function resolveAdaptiveTargets(info, baseEffort, fallbackEffort) {
  const efforts = Array.isArray(info?.efforts) ? info.efforts : []
  if (typeof baseEffort !== 'string' || !baseEffort.trim() || baseEffort === 'off')
    throw Error('Adaptive effort requires a non-off base reasoning effort.')
  const baseIndex = efforts.indexOf(baseEffort)
  if (baseIndex === -1) throw Error('Unsupported reasoning effort.')
  if (fallbackEffort !== undefined) {
    if (typeof fallbackEffort !== 'string' || !fallbackEffort.trim() || fallbackEffort === 'off')
      throw Error('fallbackEffort must be a supported non-off reasoning effort.')
    const fallbackIndex = efforts.indexOf(fallbackEffort)
    if (fallbackIndex === -1) throw Error('Unsupported fallbackEffort.')
    if (fallbackIndex >= baseIndex) throw Error('fallbackEffort must be lower than the base reasoning effort.')
    return { highEffort: baseEffort, lowEffort: fallbackEffort }
  }
  const lowEffort = efforts.slice(0, baseIndex).find((id) => id !== 'off')
  if (!lowEffort) throw Error('Adaptive effort requires a lower supported reasoning effort.')
  return { highEffort: baseEffort, lowEffort }
}

export function detectReasoningRepeat(text, windowChars = effortDefaults.repeatWindowChars, minCount = effortDefaults.repeatMinCount) {
  if (typeof text !== 'string' || text.length < windowChars * minCount)
    return { repeated: false, maxCount: 0 }
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (normalized.length < windowChars * minCount)
    return { repeated: false, maxCount: 0 }
  const step = Math.max(8, Math.floor(windowChars / 2))
  const seen = new Set()
  let maxCount = 0
  for (let i = 0; i <= normalized.length - windowChars; i += step) {
    const seg = normalized.slice(i, i + windowChars)
    if (seen.has(seg)) continue
    seen.add(seg)
    if ((seg.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 12) continue
    let count = 0
    let pos = 0
    while (true) {
      const hit = normalized.indexOf(seg, pos)
      if (hit === -1) break
      count += 1
      pos = hit + windowChars
      if (count >= minCount) return { repeated: true, maxCount: count }
    }
    if (count > maxCount) maxCount = count
  }
  return { repeated: false, maxCount }
}

function resultText(result) {
  const parts = []
  if (typeof result?.error?.message === 'string') parts.push(result.error.message)
  if (Array.isArray(result?.content)) {
    for (const block of result.content) {
      if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    }
  }
  if (typeof result?.value?.text === 'string') parts.push(result.value.text)
  return parts.join('\n')
}

function isShellTool(name) {
  const lower = String(name ?? '').toLowerCase()
  return lower === 'bash' || lower === 'shell' || lower === 'run_command' ||
    lower === 'pwsh' || lower === 'exec' || lower.includes('bash') || lower.includes('shell')
}

export function isActionableToolError(exec, result) {
  const toolName = String(exec?.name ?? '')
  const code = String(result?.error?.code ?? '').toUpperCase()
  const text = resultText(result)
  if (
    code.includes('APPROVAL') || code.includes('REJECT') || code.includes('CANCEL') ||
    /\b(rejected|cancelled|canceled|denied by user)\b/i.test(text)
  ) return false
  if (result?.isError === true) return true
  if (isShellTool(toolName)) {
    const val = result?.value
    if (val?.timedOut === true) return true
    const exitCode = val?.exitCode ?? val?.exit_code
    if (typeof exitCode === 'number' && Number.isFinite(exitCode) && exitCode !== 0) {
      const stderr = String(val?.stderr?.text ?? val?.stderr ?? '').trim()
      const cmd = String(exec?.arguments?.command ?? exec?.arguments?.cmd ?? '').trimStart()
      if (exitCode === 1 && stderr === '' && /^(?:rg|grep|git grep)\s/.test(cmd)) return false
      return true
    }
  }
  return false
}

function sessionIdOf(agent) {
  const id = agent?.session?.id ?? agent?.id
  return id !== undefined && id !== null ? String(id) : ''
}

function createTurnState(spec) {
  return {
    provider: spec.provider,
    model: spec.model,
    highEffort: spec.highEffort,
    lowEffort: spec.lowEffort,
    turn: 0,
    errorBoostRemaining: 0,
    errorBoostCount: 0,
    cooldownRemaining: 0,
    lockedLowForTurn: false,
    meltdownCount: 0,
    lastStepHadToolError: false,
  }
}

function resetTurn(st, turn) {
  st.turn = turn
  st.errorBoostRemaining = 0
  st.errorBoostCount = 0
  st.cooldownRemaining = 0
  st.lockedLowForTurn = false
  st.meltdownCount = 0
  st.lastStepHadToolError = false
}

export function effortController(ctx, overrides = {}) {
  const cfg = normalizeOptions(overrides)
  const sessions = new Map()
  const off = []

  function nextEffortFor(st, step) {
    if (st.lockedLowForTurn) {
      st.lastStepHadToolError = false
      st.errorBoostRemaining = 0
      return st.lowEffort
    }
    if (st.cooldownRemaining > 0) {
      st.cooldownRemaining -= 1
      st.lastStepHadToolError = false
      st.errorBoostRemaining = 0
      return st.lowEffort
    }
    if (st.lastStepHadToolError) {
      st.lastStepHadToolError = false
      if (st.errorBoostCount < cfg.maxErrorBoostsPerTurn && cfg.errorBoostSteps > 0) {
        st.errorBoostCount += 1
        st.errorBoostRemaining = Math.max(st.errorBoostRemaining, cfg.errorBoostSteps)
      }
    }
    if (step <= cfg.planSteps) return st.highEffort
    if (st.errorBoostRemaining > 0) {
      st.errorBoostRemaining -= 1
      return st.highEffort
    }
    return st.lowEffort
  }

  if (typeof ctx?.on === 'function') {
    off.push(ctx.on('agent/request', async (payload, next) => {
      const baseConfig = await next()
      try {
        if (!baseConfig || typeof baseConfig !== 'object') return baseConfig
        const sid = sessionIdOf(payload?.agent)
        const st = sid ? sessions.get(sid) : undefined
        if (!st) return baseConfig
        if (baseConfig.provider !== st.provider || baseConfig.model !== st.model) return baseConfig
        const turn = typeof payload?.turn === 'number' ? payload.turn : (st.turn || 1)
        if (turn !== st.turn) resetTurn(st, turn)
        const step = typeof payload?.step === 'number' && payload.step > 0 ? payload.step : 1
        const effort = nextEffortFor(st, step)
        if (effort && effort !== baseConfig.reasoningEffort)
          return { ...baseConfig, reasoningEffort: effort }
        return baseConfig
      } catch {
        return baseConfig
      }
    }, { prepend: true }))

    off.push(ctx.on('llm/stream', (options, next) => {
      const stream = next()
      try {
        const sid = options?.sessionId !== undefined && options?.sessionId !== null ? String(options.sessionId) : ''
        const st = sid ? sessions.get(sid) : undefined
        if (!st || options?.provider !== st.provider || options?.model !== st.model) return stream
        return (async function* observe() {
          let firstAt = 0
          let lastAt = 0
          let reasoning = ''
          try {
            for await (const chunk of stream) {
              if (chunk?.type === 'reasoning-delta' && typeof chunk.text === 'string') {
                const now = Date.now()
                if (!firstAt) firstAt = now
                lastAt = now
                reasoning += chunk.text
              }
              yield chunk
            }
          } finally {
            try {
              const reasoningMs = firstAt ? Math.max(0, lastAt - firstAt) : 0
              const repeat = detectReasoningRepeat(reasoning, cfg.repeatWindowChars, cfg.repeatMinCount)
              const meltdown = repeat.repeated || reasoning.length >= cfg.meltdownChars || reasoningMs >= cfg.meltdownMs
              if (meltdown) {
                st.meltdownCount += 1
                st.errorBoostRemaining = 0
                if (cfg.lockTurnOnRepeatOrSecondMeltdown && (repeat.repeated || st.meltdownCount >= 2))
                  st.lockedLowForTurn = true
                else
                  st.cooldownRemaining = Math.max(st.cooldownRemaining, cfg.cooldownSteps)
              }
            } catch {
              // Observation errors must never break the stream.
            }
          }
        })()
      } catch {
        return stream
      }
    }, { global: true }))

    off.push(ctx.on('tools/result', (exec, result) => {
      try {
        const sid = sessionIdOf(exec?.agent)
        const st = sid ? sessions.get(sid) : undefined
        if (!st) return
        if (isActionableToolError(exec, result)) st.lastStepHadToolError = true
      } catch {
        // Observation errors must never break tool execution.
      }
    }))
  }

  function set(id, spec) {
    if (!sessions.has(id) && sessions.size >= cfg.maxSessions) {
      const oldest = sessions.keys().next().value
      if (oldest !== undefined) sessions.delete(oldest)
    }
    sessions.set(id, createTurnState(spec))
  }
  function has(id) {
    return sessions.has(id)
  }
  function describe(id) {
    const st = sessions.get(id)
    return st ? { effortMode: 'adaptive', fallbackEffort: st.lowEffort } : {}
  }
  function snapshot(id) {
    const st = sessions.get(id)
    return st ? { ...st } : undefined
  }
  function restore(id, prev) {
    if (prev) sessions.set(id, { ...prev })
    else sessions.delete(id)
  }
  return {
    set,
    has,
    describe,
    snapshot,
    restore,
    delete: (id) => sessions.delete(id),
    dispose() {
      sessions.clear()
      for (const remove of off.splice(0)) if (typeof remove === 'function') remove()
    },
  }
}
