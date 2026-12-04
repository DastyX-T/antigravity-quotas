// Pure, deterministic aggregation, `agy /usage` JSON parsing, quota resolution, and formatting.
// No Node or Orca runtime imports so unit tests can exercise every branch directly.

import type {
  ActiveWorkspaceAgent,
  AgentSessionRecord,
  AgentUsageRow,
  AgyCommandMode,
  AgyLiveQuota,
  AgyQuotaBucket,
  AgyQuotaGroup,
  AgyRefreshTrigger,
  AntigravityQuotaState,
  HostUsageRow,
  ManualQuotaSnapshot,
  QuotaDashboard,
  QuotaSettings,
  QuotaTone,
  SessionSummary,
  StatusBarFormat,
  StatusBarWindowKey,
  TimeWindowKey,
  WidgetDensity,
  WindowStats
} from './protocol'

export const HOUR_MS = 60 * 60 * 1000
export const FIVE_HOURS_MS = 5 * HOUR_MS
export const DAY_MS = 24 * HOUR_MS
export const SEVEN_DAYS_MS = 7 * DAY_MS
export const SNAPSHOT_STALE_MS = 30 * 60 * 1000

export const DEFAULT_SETTINGS: QuotaSettings = {
  agyCommandMode: 'auto',
  agyRefreshTrigger: 'manual',
  agyWslDistro: '',
  agyPollIntervalSec: 600,
  statusBarFormat: 'full',
  statusBarShowEnv: false,
  widgetDensity: 'comfortable',
  showSourceSwitcher: true,
  showSecondaryGroups: true,
  showSessionStats: true,
  showRecentSessions: true,
  showActiveAgents: true,
  refreshIntervalSec: 60,
  statusBarWindow: '5h',
  warningThresholdPct: 75,
  dangerThresholdPct: 90,
  notifyOnThreshold: true,
  quotaSnapshotFile: ''
}

const AGENT_LABELS: Record<string, string> = {
  antigravity: 'Antigravity',
  agy: 'Antigravity',
  codex: 'Codex',
  claude: 'Claude Code',
  opencode: 'OpenCode',
  opencode2: 'OpenCode',
  cursor: 'Cursor',
  copilot: 'Copilot',
  kiro: 'Kiro',
  gemini: 'Gemini CLI',
  pi: 'Pi',
  devin: 'Devin',
  grok: 'Grok',
  kimi: 'Kimi',
  droid: 'Droid',
  hermes: 'Hermes',
  'qwen-code': 'Qwen Code'
}

export function normalizeAgentKey(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').trim().toLowerCase()
  if (!cleaned) return 'unknown'
  if (cleaned === 'agy' || cleaned === 'antigravity-cli') return 'antigravity'
  return cleaned
}

export function agentDisplayLabel(raw: string | null | undefined): string {
  const key = normalizeAgentKey(raw)
  if (AGENT_LABELS[key]) return AGENT_LABELS[key]
  if (key === 'unknown') return 'Unknown'
  return key
    .split(/[-_]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function hostDisplayLabel(hostId: string | null | undefined): string {
  const id = (hostId ?? '').trim()
  if (!id || id === 'local') return 'Local'
  if (id.startsWith('runtime:')) return `WSL · ${id.slice('runtime:'.length)}`
  if (id.startsWith('ssh:')) return `SSH · ${id.slice('ssh:'.length)}`
  return id
}

export function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10))
}

export function normalizeSettings(raw: Record<string, unknown> | null | undefined): QuotaSettings {
  const obj = raw ?? {}
  const toInt = (val: unknown, fallback: number, min: number, max: number): number => {
    const n = typeof val === 'number' ? val : Number(val)
    if (!Number.isFinite(n)) return fallback
    return Math.max(min, Math.min(max, Math.round(n)))
  }
  const toBool = (val: unknown, fallback: boolean): boolean =>
    typeof val === 'boolean' ? val : fallback

  const warningThresholdPct = toInt(
    obj.warningThresholdPct,
    DEFAULT_SETTINGS.warningThresholdPct,
    10,
    99
  )
  const rawDanger = toInt(obj.dangerThresholdPct, DEFAULT_SETTINGS.dangerThresholdPct, 20, 100)
  const dangerThresholdPct = Math.min(100, Math.max(warningThresholdPct + 1, rawDanger))

  const windowVal = obj.statusBarWindow
  const statusBarWindow: StatusBarWindowKey =
    windowVal === '5h' || windowVal === '24h' || windowVal === '7d'
      ? windowVal
      : DEFAULT_SETTINGS.statusBarWindow

  const modeVal = obj.agyCommandMode
  const agyCommandMode: AgyCommandMode =
    modeVal === 'auto' || modeVal === 'wsl' || modeVal === 'local' || modeVal === 'off'
      ? modeVal
      : DEFAULT_SETTINGS.agyCommandMode

  const triggerVal = obj.agyRefreshTrigger
  const agyRefreshTrigger: AgyRefreshTrigger =
    triggerVal === 'manual' || triggerVal === 'on-done'
      ? triggerVal
      : DEFAULT_SETTINGS.agyRefreshTrigger

  const barFmt = obj.statusBarFormat
  const statusBarFormat: StatusBarFormat =
    barFmt === 'full' || barFmt === '5h-only' || barFmt === 'compact' || barFmt === 'hidden'
      ? barFmt
      : DEFAULT_SETTINGS.statusBarFormat

  const densityVal = obj.widgetDensity
  const widgetDensity: WidgetDensity =
    densityVal === 'comfortable' || densityVal === 'compact'
      ? densityVal
      : DEFAULT_SETTINGS.widgetDensity

  const rawDistro = typeof obj.agyWslDistro === 'string' ? obj.agyWslDistro.trim() : ''
  const agyWslDistro = rawDistro && /^[A-Za-z0-9._-]+$/.test(rawDistro) ? rawDistro : ''

  return {
    agyCommandMode,
    agyRefreshTrigger,
    agyWslDistro,
    agyPollIntervalSec: toInt(obj.agyPollIntervalSec, DEFAULT_SETTINGS.agyPollIntervalSec, 120, 3600),
    statusBarFormat,
    statusBarShowEnv: toBool(obj.statusBarShowEnv, DEFAULT_SETTINGS.statusBarShowEnv),
    widgetDensity,
    showSourceSwitcher: toBool(obj.showSourceSwitcher, DEFAULT_SETTINGS.showSourceSwitcher),
    showSecondaryGroups: toBool(obj.showSecondaryGroups, DEFAULT_SETTINGS.showSecondaryGroups),
    showSessionStats: toBool(obj.showSessionStats, DEFAULT_SETTINGS.showSessionStats),
    showRecentSessions: toBool(obj.showRecentSessions, DEFAULT_SETTINGS.showRecentSessions),
    showActiveAgents: toBool(obj.showActiveAgents, DEFAULT_SETTINGS.showActiveAgents),
    refreshIntervalSec: toInt(obj.refreshIntervalSec, DEFAULT_SETTINGS.refreshIntervalSec, 15, 3600),
    statusBarWindow,
    warningThresholdPct,
    dangerThresholdPct,
    notifyOnThreshold: toBool(obj.notifyOnThreshold, DEFAULT_SETTINGS.notifyOnThreshold),
    quotaSnapshotFile:
      typeof obj.quotaSnapshotFile === 'string' ? obj.quotaSnapshotFile.trim() : ''
  }
}

export function formatTokens(tokens: number): string {
  const safe = Number.isFinite(tokens) && tokens > 0 ? Math.round(tokens) : 0
  if (safe < 1_000) return String(safe)
  if (safe < 10_000) return `${(safe / 1_000).toFixed(1)}k`
  if (safe < 1_000_000) return `${Math.round(safe / 1_000)}k`
  if (safe < 10_000_000) return `${(safe / 1_000_000).toFixed(2)}M`
  return `${(safe / 1_000_000).toFixed(1)}M`
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'N/A'
  const rounded = Math.round(value)
  return `${Math.max(0, Math.min(100, rounded))}%`
}

export function formatCountdown(resetAtMs: number | null, nowMs: number): string | null {
  if (resetAtMs === null || !Number.isFinite(resetAtMs) || resetAtMs <= 0) return null
  const diffMs = resetAtMs - nowMs
  if (diffMs <= 0) return null

  const totalMinutes = Math.floor(diffMs / 60_000)
  if (totalMinutes < 1) return '<1m'

  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60

  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  return `${minutes}m`
}

export function toneForUsedPct(
  usedPct: number | null,
  settings: Pick<QuotaSettings, 'warningThresholdPct' | 'dangerThresholdPct'>
): QuotaTone {
  if (usedPct === null || !Number.isFinite(usedPct)) return 'neutral'
  if (usedPct >= settings.dangerThresholdPct) return 'danger'
  if (usedPct >= settings.warningThresholdPct) return 'warning'
  return 'success'
}

export function parseAgyUsageOutput(
  stdout: string,
  nowMs: number,
  via: 'local' | 'wsl'
): { ok: true; data: AgyLiveQuota } | { ok: false; error: string } {
  const trimmed = stdout.trim()
  if (!trimmed) {
    return { ok: false, error: 'agy /usage returned empty output.' }
  }

  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return { ok: false, error: `Unexpected agy output: ${trimmed.slice(0, 120)}` }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1))
  } catch {
    return { ok: false, error: 'Failed to parse JSON from agy /usage.' }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'agy /usage payload is not a JSON object.' }
  }

  const root = parsed as Record<string, unknown>
  if (typeof root.status === 'string' && root.status !== 'SUCCESS') {
    return { ok: false, error: `agy /usage status: ${root.status}` }
  }

  const command = root.command as Record<string, unknown> | undefined
  const data = command?.data as Record<string, unknown> | undefined
  const rawGroups = data?.groups
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) {
    return { ok: false, error: 'agy /usage returned no quota groups.' }
  }

  const groups: AgyQuotaGroup[] = []

  for (const g of rawGroups) {
    if (!g || typeof g !== 'object') continue
    const gObj = g as Record<string, unknown>
    const groupName = typeof gObj.name === 'string' && gObj.name.trim() ? gObj.name.trim() : 'Models'
    const groupDesc =
      typeof gObj.description === 'string' && gObj.description.trim() ? gObj.description.trim() : null

    const rawBuckets = Array.isArray(gObj.buckets) ? gObj.buckets : []
    let fiveHour: AgyQuotaBucket | null = null
    let weekly: AgyQuotaBucket | null = null
    const otherBuckets: AgyQuotaBucket[] = []

    for (const b of rawBuckets) {
      if (!b || typeof b !== 'object') continue
      const bObj = b as Record<string, unknown>
      const frac = typeof bObj.remaining_fraction === 'number' ? bObj.remaining_fraction : NaN
      if (!Number.isFinite(frac)) continue

      const remainingPct = clampPct(frac * 100)
      const usedPct = clampPct(100 - remainingPct)

      let resetAt: number | null = null
      if (typeof bObj.reset_time === 'string' && bObj.reset_time.trim()) {
        const ms = Date.parse(bObj.reset_time)
        if (Number.isFinite(ms) && ms > 86_400_000) {
          resetAt = ms
        }
      }

      const windowStr = typeof bObj.window === 'string' ? bObj.window.trim().toLowerCase() : ''
      const bucket: AgyQuotaBucket = {
        id: typeof bObj.id === 'string' ? bObj.id : `${groupName}-${windowStr || 'bucket'}`,
        name: typeof bObj.name === 'string' ? bObj.name : windowStr || 'Limit',
        window: windowStr || 'other',
        remainingPct,
        usedPct,
        resetAt,
        description:
          typeof bObj.description === 'string' && bObj.description.trim()
            ? bObj.description.trim()
            : null
      }

      if (windowStr === '5h' || bucket.id.endsWith('-5h')) {
        fiveHour = bucket
      } else if (windowStr === 'weekly' || windowStr === '7d' || bucket.id.endsWith('-weekly')) {
        weekly = bucket
      } else {
        otherBuckets.push(bucket)
      }
    }

    if (fiveHour || weekly || otherBuckets.length > 0) {
      groups.push({
        name: groupName,
        description: groupDesc,
        fiveHour,
        weekly,
        otherBuckets
      })
    }
  }

  if (groups.length === 0) {
    return { ok: false, error: 'agy /usage contained no valid quota buckets.' }
  }

  return {
    ok: true,
    data: {
      fetchedAt: nowMs,
      via,
      description:
        typeof data?.description === 'string' && data.description.trim()
          ? data.description.trim()
          : null,
      groups
    }
  }
}

export interface ExternalQuotaData {
  remainingPct: number
  weeklyRemainingPct: number | null
  resetAt: number | null
  updatedAt: number | null
  planLabel: string | null
  note: string | null
}

export function parseExternalQuotaJson(
  text: string,
  fallbackUpdatedAt: number
): { ok: true; data: ExternalQuotaData } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'Quota file is not valid JSON.' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Quota JSON must be an object.' }
  }
  const obj = parsed as Record<string, unknown>

  let remainingPct: number | null = null
  if (typeof obj.remainingPct === 'number' && Number.isFinite(obj.remainingPct)) {
    remainingPct = clampPct(obj.remainingPct)
  } else if (typeof obj.usedPct === 'number' && Number.isFinite(obj.usedPct)) {
    remainingPct = clampPct(100 - obj.usedPct)
  }

  if (remainingPct === null) {
    return {
      ok: false,
      error: 'Quota JSON must include numeric "remainingPct" (0-100) or "usedPct" (0-100).'
    }
  }

  let weeklyRemainingPct: number | null = null
  if (typeof obj.weeklyRemainingPct === 'number' && Number.isFinite(obj.weeklyRemainingPct)) {
    weeklyRemainingPct = clampPct(obj.weeklyRemainingPct)
  } else if (typeof obj.weeklyUsedPct === 'number' && Number.isFinite(obj.weeklyUsedPct)) {
    weeklyRemainingPct = clampPct(100 - obj.weeklyUsedPct)
  }

  let resetAt: number | null = null
  if (typeof obj.resetAt === 'number' && Number.isFinite(obj.resetAt) && obj.resetAt > 0) {
    resetAt = Math.round(obj.resetAt)
  } else if (typeof obj.resetAt === 'string' && obj.resetAt.trim()) {
    const ms = Date.parse(obj.resetAt)
    if (Number.isFinite(ms)) resetAt = ms
  }

  let updatedAt: number | null = fallbackUpdatedAt
  if (typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt > 0) {
    updatedAt = Math.round(obj.updatedAt)
  } else if (typeof obj.updatedAt === 'string' && obj.updatedAt.trim()) {
    const ms = Date.parse(obj.updatedAt)
    if (Number.isFinite(ms)) updatedAt = ms
  }

  const planLabel =
    typeof obj.planLabel === 'string' && obj.planLabel.trim()
      ? obj.planLabel.trim().slice(0, 64)
      : null
  const note =
    typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim().slice(0, 200) : null

  return {
    ok: true,
    data: { remainingPct, weeklyRemainingPct, resetAt, updatedAt, planLabel, note }
  }
}

export function sanitizeManualSnapshot(raw: unknown): ManualQuotaSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.remainingPct !== 'number' || !Number.isFinite(obj.remainingPct)) return null
  if (typeof obj.recordedAt !== 'number' || !Number.isFinite(obj.recordedAt)) return null

  const weeklyRemainingPct =
    typeof obj.weeklyRemainingPct === 'number' && Number.isFinite(obj.weeklyRemainingPct)
      ? clampPct(obj.weeklyRemainingPct)
      : null
  const resetAt =
    typeof obj.resetAt === 'number' && Number.isFinite(obj.resetAt) && obj.resetAt > 0
      ? Math.round(obj.resetAt)
      : null

  return {
    remainingPct: clampPct(obj.remainingPct),
    weeklyRemainingPct,
    resetAt,
    planLabel:
      typeof obj.planLabel === 'string' && obj.planLabel.trim()
        ? obj.planLabel.trim().slice(0, 64)
        : 'Antigravity',
    note: typeof obj.note === 'string' ? obj.note.trim().slice(0, 200) : '',
    recordedAt: Math.round(obj.recordedAt)
  }
}

export function aggregateWindow(
  sessions: readonly AgentSessionRecord[],
  key: TimeWindowKey,
  nowMs: number,
  maxRecent = 12
): WindowStats {
  const cutoff =
    key === '5h'
      ? nowMs - FIVE_HOURS_MS
      : key === '24h'
        ? nowMs - DAY_MS
        : key === '7d'
          ? nowMs - SEVEN_DAYS_MS
          : 0

  const label =
    key === '5h'
      ? '5h'
      : key === '24h'
        ? '24h'
        : key === '7d'
          ? '7d'
          : 'All'

  const filtered = sessions
    .filter((s) => (key === 'all' ? true : s.updatedAt >= cutoff))
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)

  let totalTokens = 0
  let totalMessages = 0
  let runningCount = 0
  let antigravityTokens = 0
  let antigravityMessages = 0
  let antigravitySessions = 0

  const agentMap = new Map<
    string,
    {
      sessions: number
      running: number
      messages: number
      tokens: number
      lastActivityAt: number | null
    }
  >()
  const hostMap = new Map<string, { sessions: number; tokens: number }>()

  for (const s of filtered) {
    const tokens = Number.isFinite(s.totalTokens) && s.totalTokens > 0 ? Math.round(s.totalTokens) : 0
    const messages =
      Number.isFinite(s.messageCount) && s.messageCount > 0 ? Math.round(s.messageCount) : 0

    totalTokens += tokens
    totalMessages += messages
    if (s.running) runningCount += 1

    const agentKey = normalizeAgentKey(s.agent)
    if (agentKey === 'antigravity') {
      antigravityTokens += tokens
      antigravityMessages += messages
      antigravitySessions += 1
    }

    const existingAgent = agentMap.get(agentKey)
    if (existingAgent) {
      existingAgent.sessions += 1
      existingAgent.running += s.running ? 1 : 0
      existingAgent.messages += messages
      existingAgent.tokens += tokens
      existingAgent.lastActivityAt =
        existingAgent.lastActivityAt === null
          ? s.updatedAt
          : Math.max(existingAgent.lastActivityAt, s.updatedAt)
    } else {
      agentMap.set(agentKey, {
        sessions: 1,
        running: s.running ? 1 : 0,
        messages,
        tokens,
        lastActivityAt: s.updatedAt
      })
    }

    const hostKey = (s.hostId || 'local').trim() || 'local'
    const existingHost = hostMap.get(hostKey)
    if (existingHost) {
      existingHost.sessions += 1
      existingHost.tokens += tokens
    } else {
      hostMap.set(hostKey, { sessions: 1, tokens })
    }
  }

  const byAgent: AgentUsageRow[] = Array.from(agentMap.entries())
    .map(([agent, stats]) => ({
      agent,
      label: agentDisplayLabel(agent),
      sessions: stats.sessions,
      running: stats.running,
      messages: stats.messages,
      tokens: stats.tokens,
      sharePct: totalTokens > 0 ? Math.round((stats.tokens / totalTokens) * 1000) / 10 : 0,
      lastActivityAt: stats.lastActivityAt
    }))
    .sort(
      (a, b) =>
        b.tokens - a.tokens ||
        b.messages - a.messages ||
        b.sessions - a.sessions ||
        a.label.localeCompare(b.label)
    )

  const byHost: HostUsageRow[] = Array.from(hostMap.entries())
    .map(([hostId, stats]) => ({
      hostId,
      label: hostDisplayLabel(hostId),
      sessions: stats.sessions,
      tokens: stats.tokens
    }))
    .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions)

  const recentSessions: SessionSummary[] = filtered.slice(0, maxRecent).map((s) => ({
    sessionId: s.sessionId,
    agent: normalizeAgentKey(s.agent),
    agentLabel: agentDisplayLabel(s.agent),
    title: s.title?.trim() || '(untitled)',
    hostId: s.hostId || 'local',
    branch: s.branch ?? null,
    updatedAt: s.updatedAt,
    messageCount: Math.max(0, Math.round(s.messageCount || 0)),
    totalTokens: Math.max(0, Math.round(s.totalTokens || 0)),
    running: Boolean(s.running)
  }))

  return {
    key,
    label,
    totalTokens,
    totalMessages,
    sessionCount: filtered.length,
    runningCount,
    antigravityTokens,
    antigravityMessages,
    antigravitySessions,
    byAgent,
    byHost,
    recentSessions
  }
}

function pickPrimaryGroup(groups: readonly AgyQuotaGroup[]): AgyQuotaGroup | null {
  if (groups.length === 0) return null
  const gemini = groups.find((g) => g.name.toLowerCase().includes('gemini'))
  return gemini ?? groups[0]
}

export function resolveAntigravityQuota(params: {
  nowMs: number
  settings: QuotaSettings
  liveCli: AgyLiveQuota | null
  cliError: string | null
  externalFile: ExternalQuotaData | null
  fileError: string | null
  manualSnapshot: ManualQuotaSnapshot | null
}): AntigravityQuotaState {
  const { nowMs, settings, liveCli, cliError, externalFile, fileError, manualSnapshot } = params

  if (liveCli && liveCli.groups.length > 0) {
    const primary = pickPrimaryGroup(liveCli.groups)
    const fiveHour = primary?.fiveHour ?? null
    const weekly = primary?.weekly ?? null
    const remainingPct = fiveHour ? fiveHour.remainingPct : weekly ? weekly.remainingPct : null
    const usedPct = fiveHour ? fiveHour.usedPct : weekly ? weekly.usedPct : null
    const worstUsed = Math.max(fiveHour?.usedPct ?? 0, weekly?.usedPct ?? 0)
    const fiveHourExpired = fiveHour?.resetAt != null && fiveHour.resetAt <= nowMs
    const stale = fiveHourExpired || nowMs - liveCli.fetchedAt > FIVE_HOURS_MS
    const detectedDistro = liveCli.distro || settings.agyWslDistro
    const distroLabel = detectedDistro ? `WSL · ${detectedDistro}` : 'WSL'

    return {
      source: 'agy-cli',
      sourceLabel: liveCli.via === 'wsl' ? `${distroLabel} (agy /usage)` : 'Local (agy /usage)',
      via: liveCli.via,
      remainingPct,
      usedPct,
      resetAt: fiveHour?.resetAt ?? null,
      weeklyRemainingPct: weekly?.remainingPct ?? null,
      weeklyUsedPct: weekly?.usedPct ?? null,
      weeklyResetAt: weekly?.resetAt ?? null,
      updatedAt: liveCli.fetchedAt,
      stale,
      planLabel: primary?.name ?? 'Antigravity',
      note: null,
      tone: stale ? 'neutral' : toneForUsedPct(worstUsed, settings),
      groups: liveCli.groups,
      cliError: null,
      fileError
    }
  }

  if (externalFile) {
    const usedPct = clampPct(100 - externalFile.remainingPct)
    const weeklyUsedPct =
      externalFile.weeklyRemainingPct !== null
        ? clampPct(100 - externalFile.weeklyRemainingPct)
        : null
    const expiredReset = externalFile.resetAt !== null && externalFile.resetAt <= nowMs
    const oldUpdate =
      externalFile.updatedAt !== null && nowMs - externalFile.updatedAt > SNAPSHOT_STALE_MS
    const stale = expiredReset || oldUpdate
    return {
      source: 'file',
      sourceLabel: 'External JSON file',
      via: null,
      remainingPct: externalFile.remainingPct,
      usedPct,
      resetAt: externalFile.resetAt,
      weeklyRemainingPct: externalFile.weeklyRemainingPct,
      weeklyUsedPct,
      weeklyResetAt: null,
      updatedAt: externalFile.updatedAt,
      stale,
      planLabel: externalFile.planLabel,
      note: externalFile.note,
      tone: stale ? 'neutral' : toneForUsedPct(Math.max(usedPct, weeklyUsedPct ?? 0), settings),
      groups: [],
      cliError,
      fileError: null
    }
  }

  if (manualSnapshot) {
    const usedPct = clampPct(100 - manualSnapshot.remainingPct)
    const weeklyUsedPct =
      manualSnapshot.weeklyRemainingPct !== null
        ? clampPct(100 - manualSnapshot.weeklyRemainingPct)
        : null
    const expiredReset = manualSnapshot.resetAt !== null && manualSnapshot.resetAt <= nowMs
    const oldRecord = nowMs - manualSnapshot.recordedAt > FIVE_HOURS_MS
    const stale = expiredReset || oldRecord
    return {
      source: 'manual',
      sourceLabel: 'Manual /usage snapshot',
      via: null,
      remainingPct: manualSnapshot.remainingPct,
      usedPct,
      resetAt: manualSnapshot.resetAt,
      weeklyRemainingPct: manualSnapshot.weeklyRemainingPct,
      weeklyUsedPct,
      weeklyResetAt: null,
      updatedAt: manualSnapshot.recordedAt,
      stale,
      planLabel: manualSnapshot.planLabel,
      note: manualSnapshot.note || null,
      tone: stale ? 'neutral' : toneForUsedPct(Math.max(usedPct, weeklyUsedPct ?? 0), settings),
      groups: [],
      cliError,
      fileError
    }
  }

  return {
    source: 'unavailable',
    sourceLabel: 'On-demand (agy /usage)',
    via: null,
    remainingPct: null,
    usedPct: null,
    resetAt: null,
    weeklyRemainingPct: null,
    weeklyUsedPct: null,
    weeklyResetAt: null,
    updatedAt: null,
    stale: false,
    planLabel: null,
    note: null,
    tone: 'neutral',
    groups: [],
    cliError,
    fileError
  }
}

export function buildDashboard(params: {
  nowMs: number
  platform?: string
  sessions: readonly AgentSessionRecord[]
  sessionsTruncated: boolean
  sessionsError: string | null
  activeAgents: readonly ActiveWorkspaceAgent[]
  settings: QuotaSettings
  liveCli: AgyLiveQuota | null
  cliError: string | null
  externalFile: ExternalQuotaData | null
  fileError: string | null
  manualSnapshot: ManualQuotaSnapshot | null
}): QuotaDashboard {
  const w5h = aggregateWindow(params.sessions, '5h', params.nowMs)
  const w24h = aggregateWindow(params.sessions, '24h', params.nowMs)
  const w7d = aggregateWindow(params.sessions, '7d', params.nowMs)
  const wAll = aggregateWindow(params.sessions, 'all', params.nowMs)

  const antigravity = resolveAntigravityQuota({
    nowMs: params.nowMs,
    settings: params.settings,
    liveCli: params.liveCli,
    cliError: params.cliError,
    externalFile: params.externalFile,
    fileError: params.fileError,
    manualSnapshot: params.manualSnapshot
  })

  return {
    generatedAt: params.nowMs,
    platform: params.platform ?? 'linux',
    antigravity,
    windows: { '5h': w5h, '24h': w24h, '7d': w7d, all: wAll },
    activeAgents: params.activeAgents.slice(),
    sessionsTruncated: params.sessionsTruncated,
    sessionsLoadedCount: params.sessions.length,
    sessionsError: params.sessionsError,
    hasManualSnapshot: params.manualSnapshot !== null,
    settings: params.settings
  }
}

export interface StatusBarPayload {
  id: string
  text?: string
  icon?: 'gauge'
  tone?: QuotaTone
  tooltip?: string
  visible?: boolean
}

export function buildStatusBarPayload(dashboard: QuotaDashboard): StatusBarPayload {
  const { settings } = dashboard
  if (settings.statusBarFormat === 'hidden') {
    return { id: 'quota-summary', visible: false }
  }

  const nowMs = dashboard.generatedAt
  const winKey = settings.statusBarWindow
  const win = dashboard.windows[winKey]
  const agy = dashboard.antigravity

  const envTag =
    settings.statusBarShowEnv && agy.via
      ? agy.via === 'wsl'
        ? '[WSL]'
        : dashboard.platform === 'win32'
          ? '[WIN]'
          : '[LOC]'
      : ''
  const prefix = `AGY${envTag}`

  let text: string
  if (agy.remainingPct !== null) {
    const fivePct = `${Math.round(agy.remainingPct)}%`
    const fiveCd = formatCountdown(agy.resetAt, nowMs)
    const fivePart = fiveCd ? `${fivePct} ${fiveCd}` : fivePct

    if (settings.statusBarFormat === '5h-only') {
      text = `${prefix} ${fivePart}`
    } else if (settings.statusBarFormat === 'compact') {
      text =
        agy.weeklyRemainingPct !== null
          ? `${prefix} ${fivePct} / ${Math.round(agy.weeklyRemainingPct)}%`
          : `${prefix} ${fivePct}`
    } else if (agy.weeklyRemainingPct !== null) {
      const weekPct = `${Math.round(agy.weeklyRemainingPct)}%`
      const weekCd = formatCountdown(agy.weeklyResetAt, nowMs)
      const weekPart = weekCd ? `${weekPct} ${weekCd}` : `${weekPct} 7d`
      text = `${prefix} ${fivePart} · ${weekPart}`
    } else {
      text = `${prefix} ${fivePart} · All ${formatTokens(win.totalTokens)}`
    }
  } else if (win.antigravityMessages > 0) {
    text = `${prefix} · ${win.antigravityMessages}m · All ${formatTokens(win.totalTokens)}`
  } else {
    text = `${prefix} · All ${formatTokens(win.totalTokens)} (${winKey})`
  }

  const lines: string[] = ['Antigravity & Agent Quotas']
  if (agy.groups.length > 0) {
    for (const g of agy.groups) {
      const f = g.fiveHour
        ? `5h: ${formatPercent(g.fiveHour.remainingPct)}${formatCountdown(g.fiveHour.resetAt, nowMs) ? ` (${formatCountdown(g.fiveHour.resetAt, nowMs)})` : ''}`
        : '5h: N/A'
      const w = g.weekly
        ? `7d: ${formatPercent(g.weekly.remainingPct)}${formatCountdown(g.weekly.resetAt, nowMs) ? ` (${formatCountdown(g.weekly.resetAt, nowMs)})` : ''}`
        : '7d: N/A'
      lines.push(`${g.name} — ${f} · ${w}`)
    }
  } else if (agy.remainingPct !== null) {
    lines.push(`Antigravity: ${formatPercent(agy.remainingPct)} (${agy.sourceLabel})`)
  } else {
    lines.push('Antigravity: click to run agy /usage')
  }

  lines.push(
    `Sessions (${winKey}): ${formatTokens(win.totalTokens)} tok · ${win.sessionCount} sessions · ${win.totalMessages} msgs`
  )
  lines.push('Click to refresh')

  return {
    id: 'quota-summary',
    text,
    icon: 'gauge',
    tone: agy.tone,
    tooltip: lines.join('\n'),
    visible: true
  }
}
