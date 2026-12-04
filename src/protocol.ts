// Shared panel <-> worker protocol and data types for antigravity-quotas.

export type TimeWindowKey = '5h' | '24h' | '7d' | 'all'
export type StatusBarWindowKey = '5h' | '24h' | '7d'
export type AgyCommandMode = 'auto' | 'wsl' | 'local' | 'off'
export type AgyRefreshTrigger = 'manual' | 'on-done'
export type StatusBarFormat = 'full' | '5h-only' | 'compact' | 'hidden'
export type WidgetDensity = 'comfortable' | 'compact'
export type QuotaTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
export type QuotaSourceKind = 'agy-cli' | 'file' | 'manual' | 'unavailable'

export interface AgentSessionRecord {
  sessionId: string
  agent: string
  title: string
  workspaceId: string | null
  hostId: string
  branch: string | null
  createdAt: number | null
  updatedAt: number
  messageCount: number
  totalTokens: number
  running: boolean
}

export interface AgentUsageRow {
  agent: string
  label: string
  sessions: number
  running: number
  messages: number
  tokens: number
  sharePct: number
  lastActivityAt: number | null
}

export interface HostUsageRow {
  hostId: string
  label: string
  sessions: number
  tokens: number
}

export interface SessionSummary {
  sessionId: string
  agent: string
  agentLabel: string
  title: string
  hostId: string
  branch: string | null
  updatedAt: number
  messageCount: number
  totalTokens: number
  running: boolean
}

export interface WindowStats {
  key: TimeWindowKey
  label: string
  totalTokens: number
  totalMessages: number
  sessionCount: number
  runningCount: number
  antigravityTokens: number
  antigravityMessages: number
  antigravitySessions: number
  byAgent: AgentUsageRow[]
  byHost: HostUsageRow[]
  recentSessions: SessionSummary[]
}

export interface AgyQuotaBucket {
  id: string
  name: string
  window: '5h' | 'weekly' | string
  remainingPct: number
  usedPct: number
  resetAt: number | null
  description: string | null
}

export interface AgyQuotaGroup {
  name: string
  description: string | null
  fiveHour: AgyQuotaBucket | null
  weekly: AgyQuotaBucket | null
  otherBuckets: AgyQuotaBucket[]
}

export interface AgyLiveQuota {
  fetchedAt: number
  via: 'local' | 'wsl'
  distro?: string | null
  description: string | null
  groups: AgyQuotaGroup[]
}

export interface ManualQuotaSnapshot {
  remainingPct: number
  weeklyRemainingPct: number | null
  resetAt: number | null
  planLabel: string
  note: string
  recordedAt: number
}

export interface AntigravityQuotaState {
  source: QuotaSourceKind
  sourceLabel: string
  via: 'local' | 'wsl' | null
  remainingPct: number | null
  usedPct: number | null
  resetAt: number | null
  weeklyRemainingPct: number | null
  weeklyUsedPct: number | null
  weeklyResetAt: number | null
  updatedAt: number | null
  stale: boolean
  planLabel: string | null
  note: string | null
  tone: QuotaTone
  groups: AgyQuotaGroup[]
  cliError: string | null
  fileError: string | null
}

export interface ActiveWorkspaceAgent {
  terminalId: string | null
  title: string | null
  agent: string | null
  state: 'working' | 'blocked' | 'waiting' | 'done'
  stateStartedAt: number
}

export interface QuotaSettings {
  agyCommandMode: AgyCommandMode
  agyRefreshTrigger: AgyRefreshTrigger
  agyWslDistro: string
  agyPollIntervalSec: number
  statusBarFormat: StatusBarFormat
  statusBarShowEnv: boolean
  widgetDensity: WidgetDensity
  showSourceSwitcher: boolean
  showSecondaryGroups: boolean
  showSessionStats: boolean
  showRecentSessions: boolean
  showActiveAgents: boolean
  refreshIntervalSec: number
  statusBarWindow: StatusBarWindowKey
  warningThresholdPct: number
  dangerThresholdPct: number
  notifyOnThreshold: boolean
  quotaSnapshotFile: string
}

export interface QuotaDashboard {
  generatedAt: number
  platform: string
  antigravity: AntigravityQuotaState
  windows: Record<TimeWindowKey, WindowStats>
  activeAgents: ActiveWorkspaceAgent[]
  sessionsTruncated: boolean
  sessionsLoadedCount: number
  sessionsError: string | null
  hasManualSnapshot: boolean
  settings: QuotaSettings
}

export interface SaveManualSnapshotInput {
  remainingPct: number
  weeklyRemainingPct?: number | null
  resetInMinutes?: number | null
  planLabel?: string
  note?: string
}

export interface UpdateSettingInput {
  key: keyof QuotaSettings
  value: string | number | boolean
}

declare module 'orca' {
  interface PluginRequests {
    /** Returns the latest quota and cross-agent usage snapshot; `force: true` refreshes immediately. */
    'quotas.get': { input: { force?: boolean }; output: QuotaDashboard }
    /** Switches the active `agy /usage` source (`wsl` or `local`) and refreshes immediately. */
    'quotas.setSource': { input: { mode: AgyCommandMode }; output: QuotaDashboard }
    /** Switches when `agy /usage` is queried (`manual` or `on-done`). */
    'quotas.setTrigger': { input: { trigger: AgyRefreshTrigger }; output: QuotaDashboard }
    /** Updates a single widget/display setting and returns the refreshed dashboard (zero `agy` calls). */
    'quotas.updateSetting': { input: UpdateSettingInput; output: QuotaDashboard }
    /** Saves a manual Antigravity /usage quota snapshot into plugin storage and returns updated dashboard. */
    'quotas.saveManualSnapshot': { input: SaveManualSnapshotInput; output: QuotaDashboard }
    /** Clears any saved manual Antigravity quota snapshot and returns updated dashboard. */
    'quotas.clearManualSnapshot': { output: QuotaDashboard }
  }
  interface PluginPanelEvents {
    /** Broadcast to all open panels whenever the dashboard is refreshed. */
    'quotas.updated': QuotaDashboard
  }
}
