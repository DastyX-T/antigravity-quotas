// Unit tests for agy /usage parsing, window aggregation, and status bar formatting.
import { assert, describe, test } from 'orca/testing'
import {
  aggregateWindow,
  buildDashboard,
  buildStatusBarPayload,
  formatCountdown,
  formatTokens,
  normalizeSettings,
  parseAgyUsageOutput,
  parseExternalQuotaJson,
  resolveAntigravityQuota
} from './metrics'
import type { AgentSessionRecord } from './protocol'

const NOW = Date.parse('2026-11-28T05:24:03Z')
const HOUR = 60 * 60 * 1000

const SAMPLE_AGY_JSON = JSON.stringify({
  conversation_id: '',
  status: 'SUCCESS',
  num_turns: 0,
  usage: { total_tokens: 0 },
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
              remaining_fraction: 0.8400205969810486,
              reset_time: '2026-12-05T02:40:03Z'
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 0.38697579503059387,
              reset_time: '2026-11-28T07:40:03Z'
            }
          ]
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            {
              id: '3p-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 1,
              reset_time: '1970-01-01T00:00:00Z'
            },
            {
              id: '3p-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 1,
              reset_time: '1970-01-01T00:00:00Z'
            }
          ]
        }
      ]
    }
  }
})

const FIXTURE_SESSIONS: AgentSessionRecord[] = [
  {
    sessionId: 's1',
    agent: 'antigravity',
    title: 'Build quota plugin',
    workspaceId: 'w1',
    hostId: 'runtime:Ubuntu-Orca-1',
    branch: 'feat/quota',
    createdAt: NOW - 2 * HOUR,
    updatedAt: NOW - 10 * 60 * 1000,
    messageCount: 12,
    totalTokens: 0,
    running: true
  },
  {
    sessionId: 's2',
    agent: 'codex',
    title: 'Fix CI',
    workspaceId: 'w2',
    hostId: 'local',
    branch: 'main',
    createdAt: NOW - 3 * HOUR,
    updatedAt: NOW - 30 * 60 * 1000,
    messageCount: 20,
    totalTokens: 1_820_000,
    running: false
  }
]

describe('agy /usage parsing and quota status bar', () => {
  test('parses official agy -p /usage --output-format json output accurately', () => {
    const parsed = parseAgyUsageOutput(SAMPLE_AGY_JSON, NOW, 'wsl')
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return

    assert.equal(parsed.data.groups.length, 2)
    const gemini = parsed.data.groups[0]
    assert.equal(gemini.name, 'Gemini Models')
    assert.equal(gemini.fiveHour?.remainingPct, 38.7)
    assert.equal(gemini.fiveHour?.usedPct, 61.3)
    assert.equal(gemini.weekly?.remainingPct, 84)
    assert.equal(formatCountdown(gemini.fiveHour?.resetAt ?? null, NOW), '2h 16m')
    assert.equal(formatCountdown(gemini.weekly?.resetAt ?? null, NOW), '6d 21h')

    // 1970-01-01T00:00:00Z must be normalized to null (full untouched bucket)
    const thirdParty = parsed.data.groups[1]
    assert.equal(thirdParty.fiveHour?.remainingPct, 100)
    assert.equal(thirdParty.fiveHour?.resetAt, null)
  })

  test('formats compact status bar with 5h and weekly limits + countdowns', () => {
    const parsed = parseAgyUsageOutput(SAMPLE_AGY_JSON, NOW, 'wsl')
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return

    const dashboard = buildDashboard({
      nowMs: NOW,
      sessions: FIXTURE_SESSIONS,
      sessionsTruncated: false,
      sessionsError: null,
      activeAgents: [],
      settings: normalizeSettings({}),
      liveCli: parsed.data,
      cliError: null,
      externalFile: null,
      fileError: null,
      manualSnapshot: null
    })

    const bar = buildStatusBarPayload(dashboard)
    assert.equal(bar.text, 'AGY 39% 2h 16m · 84% 6d 21h')
    assert.equal(bar.tone, 'success')
  })

  test('stays honest (N/A) when agy CLI is off and no fallback is set', () => {
    const state = resolveAntigravityQuota({
      nowMs: NOW,
      settings: normalizeSettings({ agyCommandMode: 'off' }),
      liveCli: null,
      cliError: null,
      externalFile: null,
      fileError: null,
      manualSnapshot: null
    })
    assert.equal(state.source, 'unavailable')
    assert.equal(state.remainingPct, null)
    assert.equal(state.tone, 'neutral')
  })

  test('aggregates sessions and parses external JSON', () => {
    const w5h = aggregateWindow(FIXTURE_SESSIONS, '5h', NOW)
    assert.equal(w5h.sessionCount, 2)
    assert.equal(w5h.totalTokens, 1_820_000)
    assert.equal(w5h.antigravityMessages, 12)
    assert.equal(formatTokens(1_820_000), '1.82M')

    const ext = parseExternalQuotaJson(JSON.stringify({ remainingPct: 55 }), NOW)
    assert.equal(ext.ok, true)
  })
})
