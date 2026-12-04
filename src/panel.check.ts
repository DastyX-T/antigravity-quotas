// Visual and structural check scenarios for `orca plugin check` and `orca plugin shot --scenario`.
import { defineCheck } from 'orca/testing'

const NOW = Date.now()
const MIN = 60 * 1000
const HOUR = 60 * MIN

const SAMPLE_SESSIONS = [
  {
    sessionId: 'agy-1',
    agent: 'antigravity',
    title: 'Design Antigravity quota dashboard plugin',
    workspaceId: 'ws-1',
    hostId: 'runtime:Ubuntu-Orca-1',
    branch: 'feat/quota-plugin',
    createdAt: NOW - 90 * MIN,
    updatedAt: NOW - 5 * MIN,
    messageCount: 18,
    totalTokens: 0,
    running: true
  },
  {
    sessionId: 'codex-1',
    agent: 'codex',
    title: 'Refactor worker tests',
    workspaceId: 'ws-2',
    hostId: 'local',
    branch: 'main',
    createdAt: NOW - 3 * HOUR,
    updatedAt: NOW - 40 * MIN,
    messageCount: 24,
    totalTokens: 1_820_000,
    running: false
  }
]

const LIVE_CLI_CACHE = {
  fetchedAt: NOW - 20_000,
  via: 'wsl',
  description: null,
  groups: [
    {
      name: 'Gemini Models',
      description: 'Gemini 4 Neon, Carbon, Argon, Hydrogen',
      fiveHour: {
        id: 'gemini-5h',
        name: 'Five Hour Limit Remaining',
        window: '5h',
        remainingPct: 78,
        usedPct: 22,
        resetAt: NOW + 101 * MIN,
        description: null
      },
      weekly: {
        id: 'gemini-weekly',
        name: 'Weekly Limit Remaining',
        window: 'weekly',
        remainingPct: 77,
        usedPct: 23,
        resetAt: NOW + (4 * 24 + 15) * HOUR,
        description: null
      },
      otherBuckets: []
    },
    {
      name: 'Claude and GPT models',
      description: 'Claude Opus 5.5, Sonnet 5.5, GPT-OSS 120B',
      fiveHour: {
        id: '3p-5h',
        name: 'Five Hour Limit Remaining',
        window: '5h',
        remainingPct: 100,
        usedPct: 0,
        resetAt: null,
        description: null
      },
      weekly: {
        id: '3p-weekly',
        name: 'Weekly Limit Remaining',
        window: 'weekly',
        remainingPct: 50,
        usedPct: 50,
        resetAt: NOW + 22 * HOUR,
        description: null
      },
      otherBuckets: []
    }
  ]
}

export default defineCheck({
  darkLive: {
    theme: 'dark',
    settings: { agyCommandMode: 'off' },
    storage: { 'quotas.liveCliCache': LIVE_CLI_CACHE },
    results: {
      'agent.listSessions': { sessions: SAMPLE_SESSIONS, truncated: false },
      'agents.list': { agents: [] }
    }
  },
  lightLive: {
    theme: 'light',
    settings: { agyCommandMode: 'off' },
    storage: { 'quotas.liveCliCache': LIVE_CLI_CACHE },
    results: {
      'agent.listSessions': { sessions: SAMPLE_SESSIONS, truncated: false },
      'agents.list': { agents: [] }
    }
  },
  compactMinimal: {
    theme: 'dark',
    settings: {
      agyCommandMode: 'off',
      widgetDensity: 'compact',
      showSecondaryGroups: false,
      showSessionStats: false
    },
    storage: { 'quotas.liveCliCache': LIVE_CLI_CACHE },
    results: {
      'agent.listSessions': { sessions: SAMPLE_SESSIONS, truncated: false },
      'agents.list': { agents: [] }
    }
  },
  manualEmpty: {
    theme: 'dark',
    settings: { agyCommandMode: 'auto', agyRefreshTrigger: 'manual' },
    results: {
      'agent.listSessions': { sessions: [], truncated: false },
      'agents.list': { agents: [] }
    }
  }
})
