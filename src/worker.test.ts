// Worker integration tests using Orca's official mountWorker & mockHost test kit.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const NOW = Date.now()

const SAMPLE_SESSIONS = [
  {
    sessionId: 'agy-1',
    agent: 'antigravity',
    title: 'Antigravity session',
    workspaceId: 'ws-1',
    hostId: 'runtime:Ubuntu-Orca-1',
    branch: 'main',
    createdAt: NOW - 30 * 60 * 1000,
    updatedAt: NOW - 2 * 60 * 1000,
    messageCount: 10,
    totalTokens: 0,
    running: true
  },
  {
    sessionId: 'codex-1',
    agent: 'codex',
    title: 'Codex session',
    workspaceId: 'ws-1',
    hostId: 'local',
    branch: 'main',
    createdAt: NOW - 45 * 60 * 1000,
    updatedAt: NOW - 5 * 60 * 1000,
    messageCount: 8,
    totalTokens: 200_000,
    running: false
  }
]

test('loads sessions, updates status bar, and manages manual snapshots when CLI polling is disabled', async () => {
  const host = mockHost({
    settings: { agyCommandMode: 'off' },
    results: {
      'agent.listSessions': { sessions: SAMPLE_SESSIONS, truncated: false },
      'agents.list': { agents: [] }
    }
  })

  const worker = await mountWorker(main, { host })
  const initial = await worker.request('quotas.get', { force: true })

  assert.equal(initial.antigravity.source, 'unavailable')
  assert.equal(initial.windows['5h'].totalTokens, 200_000)
  assert.equal(initial.windows['5h'].antigravityMessages, 10)
  assert.ok(host.callsOf('statusBar.update').length >= 1)

  const saved = await worker.request('quotas.saveManualSnapshot', {
    remainingPct: 72,
    weeklyRemainingPct: 85,
    resetInMinutes: 120,
    planLabel: 'Google AI Pro'
  })
  assert.equal(saved.antigravity.source, 'manual')
  assert.equal(saved.antigravity.remainingPct, 72)
  assert.equal(saved.antigravity.tone, 'success')

  const cleared = await worker.request('quotas.clearManualSnapshot')
  assert.equal(cleared.antigravity.source, 'unavailable')

  const cmdOut = await worker.command('quotas.refresh')
  assert.equal(typeof cmdOut, 'string')
  assert.ok(String(cmdOut).includes('200k'))

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
