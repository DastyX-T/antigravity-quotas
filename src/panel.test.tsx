// Panel UI tests using Orca's official mount & mockHost test kit.
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import { buildDashboard, normalizeSettings, parseAgyUsageOutput } from './metrics'
import * as panelModule from './panel'
import type { QuotaDashboard } from './protocol'

const NOW = Date.parse('2026-11-28T05:24:03Z')
let view: TestPanel | undefined

afterEach(async () => {
  if (view) {
    await view.unmount()
    view = undefined
  }
})

function makeLiveDashboard(): QuotaDashboard {
  const parsed = parseAgyUsageOutput(
    JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                {
                  id: 'gemini-weekly',
                  name: 'Weekly Limit Remaining',
                  window: 'weekly',
                  remaining_fraction: 0.84,
                  reset_time: '2026-12-05T02:40:03Z'
                },
                {
                  id: 'gemini-5h',
                  name: 'Five Hour Limit Remaining',
                  window: '5h',
                  remaining_fraction: 0.39,
                  reset_time: '2026-11-28T07:40:03Z'
                }
              ]
            }
          ]
        }
      }
    }),
    NOW,
    'wsl'
  )

  return buildDashboard({
    nowMs: NOW,
    platform: 'win32',
    sessions: [
      {
        sessionId: 'codex-1',
        agent: 'codex',
        title: 'Backend fix',
        workspaceId: 'ws-1',
        hostId: 'local',
        branch: 'main',
        createdAt: NOW - 2 * 60 * 60 * 1000,
        updatedAt: NOW - 15 * 60 * 1000,
        messageCount: 10,
        totalTokens: 400_000,
        running: false
      }
    ],
    sessionsTruncated: false,
    sessionsError: null,
    activeAgents: [],
    settings: normalizeSettings({}),
    liveCli: parsed.ok ? parsed.data : null,
    cliError: null,
    externalFile: null,
    fileError: null,
    manualSnapshot: null
  })
}

test('renders live 5h and weekly Antigravity limits and switches time windows', async () => {
  const host = mockHost({
    requests: {
      'quotas.get': () => makeLiveDashboard()
    }
  })

  view = await mount(panelModule, { host, locale: 'en-US' })
  assert.ok(view.find({ text: /Gemini Models/ }))
  assert.ok(view.find({ text: /39%/ }))
  assert.ok(view.find({ text: /84%/ }))
  assert.ok(view.find({ text: /2h 16m/ }))

  await view.select({ label: 'Usage period' }, '7d')
  assert.equal(view.valueOf({ label: 'Usage period' }), '7d')

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})
