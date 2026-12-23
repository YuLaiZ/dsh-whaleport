import test from 'node:test'
import assert from 'node:assert/strict'
import { operations } from '../src/core.js'
import {
  detectReasoningRepeat,
  effortController,
  isActionableToolError,
  resolveAdaptiveTargets,
} from '../src/effort.js'
import { validate } from '../src/tools.js'
import { titleHost } from './host.js'

function createMockCtx() {
  const listeners = new Map()
  return {
    on(event, callback, options = {}) {
      const list = listeners.get(event) ?? []
      if (options?.prepend) list.unshift(callback)
      else list.push(callback)
      listeners.set(event, list)
      return () => {
        const idx = list.indexOf(callback)
        if (idx >= 0) list.splice(idx, 1)
      }
    },
    listeners,
    waterfall(event, payload, inner) {
      const cbs = [...(listeners.get(event) ?? [])]
      const next = () => {
        const cb = cbs.shift()
        return cb ? cb(payload, next) : inner()
      }
      return next()
    },
    emit(event, ...args) {
      for (const cb of listeners.get(event) ?? []) cb(...args)
    },
  }
}

function frozenConfig(effort = 'high', provider = 'opencode-go', model = 'deepseek-v4.1-flash') {
  return Object.freeze({ provider, model, reasoningEffort: effort })
}

async function emitReasoning(ctx, { sessionId, text, provider = 'opencode-go', model = 'deepseek-v4.1-flash' }) {
  const baseStream = (async function* () {
    if (text) yield { type: 'reasoning-delta', text }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })()
  const wrapped = await ctx.waterfall('llm/stream', { sessionId, provider, model }, () => baseStream)
  for await (const _chunk of wrapped) {
    // consume
  }
}

test('resolveAdaptiveTargets 自动挑选最低非 off 降级档位并拦截非法配置', () => {
  assert.deepEqual(
    resolveAdaptiveTargets({ efforts: ['off', 'low', 'high', 'max'] }, 'high'),
    { highEffort: 'high', lowEffort: 'low' },
  )
  assert.deepEqual(
    resolveAdaptiveTargets({ efforts: ['high', 'max'] }, 'max'),
    { highEffort: 'max', lowEffort: 'high' },
  )
  assert.deepEqual(
    resolveAdaptiveTargets({ efforts: ['off', 'low', 'medium', 'high'] }, 'high', 'medium'),
    { highEffort: 'high', lowEffort: 'medium' },
  )
  assert.throws(() => resolveAdaptiveTargets({ efforts: ['off', 'low', 'high'] }, 'off'), /non-off/)
  assert.throws(() => resolveAdaptiveTargets({ efforts: ['high'] }, 'high'), /lower supported/)
  assert.throws(() => resolveAdaptiveTargets({ efforts: ['low', 'high'] }, 'low'), /lower supported/)
  assert.throws(() => resolveAdaptiveTargets({ efforts: ['low', 'high'] }, 'high', 'high'), /lower than/)
  assert.throws(() => resolveAdaptiveTargets({ efforts: ['off', 'low', 'high'] }, 'high', 'off'), /non-off/)
})

test('isActionableToolError 与 detectReasoningRepeat 判定准确', () => {
  assert.equal(isActionableToolError({ name: 'bash', arguments: { command: 'npm test' } }, { isError: true }), true)
  assert.equal(
    isActionableToolError({ name: 'bash', arguments: { command: 'npm test' } }, { isError: false, value: { exitCode: 1, stderr: 'FAIL' } }),
    true,
  )
  assert.equal(
    isActionableToolError({ name: 'bash', arguments: { command: 'sleep 9' } }, { isError: false, value: { timedOut: true } }),
    true,
  )
  assert.equal(
    isActionableToolError({ name: 'bash', arguments: { command: 'rg missing src/' } }, { isError: false, value: { exitCode: 1, stderr: '' } }),
    false,
  )
  assert.equal(
    isActionableToolError({ name: 'edit_file' }, { isError: true, error: { code: 'APPROVAL_REJECTED', message: 'rejected by user' } }),
    false,
  )

  const loopChunk = 'Let me re-check every modified file and every edge condition carefully before making any further changes to the codebase. '
  assert.equal(detectReasoningRepeat(loopChunk.repeat(4)).repeated, true)
  assert.equal(detectReasoningRepeat('Normal concise reasoning step about updating the config.').repeated, false)
})

test('模式 2 全流程：规划 high → 执行 low → 报错升 high → 熔断冷却/整 turn 锁死 → 新 turn 恢复', async () => {
  const ctx = createMockCtx()
  const ctrl = effortController(ctx, {
    planSteps: 2,
    errorBoostSteps: 1,
    maxErrorBoostsPerTurn: 2,
    meltdownChars: 100,
    cooldownSteps: 2,
    lockTurnOnRepeatOrSecondMeltdown: true,
  })
  ctrl.set('s1', { provider: 'opencode-go', model: 'deepseek-v4.1-flash', highEffort: 'high', lowEffort: 'low' })
  const agent = { session: { id: 's1' } }

  // Step 1-2 规划期保持 high
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 1 }, async () => frozenConfig('high'))).reasoningEffort, 'high')
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 2 }, async () => frozenConfig('high'))).reasoningEffort, 'high')

  // Step 3 执行期降 low，且不修改 frozen baseConfig
  const base3 = frozenConfig('high')
  const res3 = await ctx.waterfall('agent/request', { agent, turn: 1, step: 3 }, async () => base3)
  assert.equal(res3.reasoningEffort, 'low')
  assert.equal(base3.reasoningEffort, 'high')

  // 工具失败 → Step 4 临时升 high，Step 5 回到 low
  ctx.emit('tools/result', { agent, name: 'bash', arguments: { command: 'npm test' } }, { isError: false, value: { exitCode: 1, stderr: 'err' } })
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 4 }, async () => frozenConfig('high'))).reasoningEffort, 'high')
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 5 }, async () => frozenConfig('high'))).reasoningEffort, 'low')

  // 首次超长思考触发冷却（2 步），压过工具报错升档
  await emitReasoning(ctx, { sessionId: 's1', text: 'x'.repeat(120) })
  ctx.emit('tools/result', { agent, name: 'bash', arguments: { command: 'npm test' } }, { isError: true })
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 6 }, async () => frozenConfig('high'))).reasoningEffort, 'low')
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 7 }, async () => frozenConfig('high'))).reasoningEffort, 'low')

  // 冷却结束，第 2 次报错升 high
  ctx.emit('tools/result', { agent, name: 'bash', arguments: { command: 'npm test' } }, { isError: true })
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 8 }, async () => frozenConfig('high'))).reasoningEffort, 'high')

  // 第 2 次超长思考 → 整 turn 锁死 low
  await emitReasoning(ctx, { sessionId: 's1', text: 'y'.repeat(120) })
  ctx.emit('tools/result', { agent, name: 'bash', arguments: { command: 'npm test' } }, { isError: true })
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 1, step: 9 }, async () => frozenConfig('high'))).reasoningEffort, 'low')

  // 新 turn 重置，恢复规划期 high
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 2, step: 1 }, async () => frozenConfig('high'))).reasoningEffort, 'high')

  // 复读一次直接锁死本 turn
  const repeatText = 'Checking the same file and re-verifying every single line without calling a tool or concluding the answer yet. '
  await emitReasoning(ctx, { sessionId: 's1', text: repeatText.repeat(4) })
  assert.equal((await ctx.waterfall('agent/request', { agent, turn: 2, step: 2 }, async () => frozenConfig('high'))).reasoningEffort, 'low')

  ctrl.dispose()
})

test('prepend: true 包裹宿主 disposeRequest，且未注册会话与切换模型后不受影响', async () => {
  const ctx = createMockCtx()
  // 模拟宿主内置 agent/request 监听器（总是覆盖回会话选中值 high）
  ctx.on('agent/request', async (_payload, next) => {
    const resolved = await next()
    return { ...resolved, provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' }
  })

  const ctrl = effortController(ctx, { planSteps: 1 })
  // 确认插件通过 prepend: true 插在模拟宿主 disposeRequest 之前（队首最外层）
  assert.equal(ctx.listeners.get('agent/request').length, 2)
  ctrl.set('managed', { provider: 'opencode-go', model: 'deepseek-v4.1-flash', highEffort: 'high', lowEffort: 'low' })

  const managedAgent = { session: { id: 'managed' } }
  const manualAgent = { session: { id: 'manual-ui' } }

  // 受管会话在执行期被降为 low，不被内层 disposeRequest 覆盖
  assert.equal((await ctx.waterfall('agent/request', { agent: managedAgent, turn: 1, step: 2 }, async () => frozenConfig('high'))).reasoningEffort, 'low')
  // 非受管手动会话保持原样 high
  assert.equal((await ctx.waterfall('agent/request', { agent: manualAgent, turn: 1, step: 2 }, async () => frozenConfig('high'))).reasoningEffort, 'high')

  // 非受管会话的 llm/stream 原样返回，不做包装
  const rawStream = (async function* () { yield { type: 'text-delta', text: 'hi' } })()
  const outStream = await ctx.waterfall('llm/stream', { sessionId: 'manual-ui', provider: 'opencode-go', model: 'deepseek-v4.1-flash' }, () => rawStream)
  assert.equal(outStream, rawStream)

  ctrl.dispose()
})

test('operations 集成：dispatch/status/resume 支持 effortMode 与 fallbackEffort 并正确回滚', async () => {
  const h = titleHost()
  h.ctx.llm.resolveModelInfo = () => ({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }], defaultEffort: 'high' } })
  const api = operations(h.ctx, { poll: 10, grace: 10 })

  // 校验 tools.js 参数约束
  assert.throws(() => validate('dispatch', { cwd: process.cwd(), model: 'zai/glm', prompt: 'hi', fallbackEffort: 'low' }), /requires effortMode/)
  assert.throws(() => validate('resume', { sessionId: 's', prompt: 'hi', effortMode: 'fixed', fallbackEffort: 'low' }), /cannot be used/)

  // dispatch 启用自适应，自动选 low
  const receipt = await api.dispatch({
    cwd: process.cwd(),
    model: 'zai/glm',
    effort: 'high',
    effortMode: 'adaptive',
    prompt: 'Fix bugs',
  })
  assert.equal(receipt.effortMode, 'adaptive')
  assert.equal(receipt.fallbackEffort, 'low')

  h.finish()
  const snap = await api.status({ sessionId: 's' })
  assert.equal(snap.effortMode, 'adaptive')
  assert.equal(snap.fallbackEffort, 'low')

  // resume 不传 effortMode 时保留自适应
  const kept = await api.resume({ sessionId: 's', prompt: 'Continue' })
  assert.equal(kept.effortMode, 'adaptive')
  assert.equal(kept.fallbackEffort, 'low')

  // resume 显式切回 fixed 清除自适应
  const fixed = await api.resume({ sessionId: 's', effortMode: 'fixed', prompt: 'Now fixed' })
  assert.equal(fixed.effortMode, undefined)
  assert.equal(fixed.fallbackEffort, undefined)

  // dispatch 非法 fallbackEffort 在创建会话前快速失败
  let created = false
  const origCreate = h.ctx.sessionController.create
  h.ctx.sessionController.create = (arg) => { created = true; return origCreate(arg) }
  await assert.rejects(
    () => api.dispatch({ cwd: process.cwd(), model: 'zai/glm', effort: 'low', effortMode: 'adaptive', prompt: 'Fail fast' }),
    /lower supported reasoning effort/,
  )
  assert.equal(created, false)

  api.dispose()
})
