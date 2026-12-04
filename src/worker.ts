// Trusted worker for Antigravity & Agent Quotas.
// Safe, on-demand live 5h & weekly limits via official `agy -p /usage --output-format json`
// (never reads OAuth tokens, never polls in the background by default), plus Orca session stats.

import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  buildDashboard,
  buildStatusBarPayload,
  clampPct,
  FIVE_HOURS_MS,
  formatCountdown,
  formatPercent,
  formatTokens,
  normalizeSettings,
  parseAgyUsageOutput,
  parseExternalQuotaJson,
  sanitizeManualSnapshot,
  type ExternalQuotaData
} from './metrics'
import type {
  ActiveWorkspaceAgent,
  AgentSessionRecord,
  AgyLiveQuota,
  ManualQuotaSnapshot,
  QuotaDashboard,
  QuotaSettings,
  SaveManualSnapshotInput,
  UpdateSettingInput
} from './protocol'

const execFileAsync = promisify(execFile)

const STORAGE_DASHBOARD_KEY = 'quotas.lastDashboard'
const STORAGE_MANUAL_SNAPSHOT_KEY = 'quotas.manualSnapshot'
const STORAGE_LIVE_CLI_KEY = 'quotas.liveCliCache'
const STORAGE_ALERT_STATE_KEY = 'quotas.alertState'
const MAX_SESSIONS_LIMIT = 200
const MAX_QUOTA_FILE_BYTES = 64 * 1024
const AGY_EXEC_TIMEOUT_MS = 15_000
const EVENT_DEBOUNCE_MS = 2_500

const ALLOWED_PANEL_SETTINGS = new Set<keyof QuotaSettings>([
  'statusBarFormat',
  'statusBarShowEnv',
  'widgetDensity',
  'showSourceSwitcher',
  'showSecondaryGroups',
  'showSessionStats',
  'showRecentSessions',
  'showActiveAgents'
])

interface AlertState {
  windowBucket: number
  lastLevel: 'warning' | 'danger'
}

let refreshTimer: ReturnType<typeof setInterval> | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let disposables: Array<{ dispose(): void }> = []

function clearTimers(): void {
  if (refreshTimer !== null) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

async function runLocalAgyUsage(
  nowMs: number
): Promise<{ ok: true; data: AgyLiveQuota } | { ok: false; error: string }> {
  const cmd = process.platform === 'win32' ? 'agy.exe' : 'agy'
  try {
    const { stdout } = await execFileAsync(cmd, ['-p', '/usage', '--output-format', 'json'], {
      timeout: AGY_EXEC_TIMEOUT_MS,
      maxBuffer: 512 * 1024,
      windowsHide: true
    })
    return parseAgyUsageOutput(stdout, nowMs, 'local')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg }
  }
}

async function listWslDistros(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('wsl.exe', ['-l', '-q'], {
      timeout: 5_000,
      maxBuffer: 64 * 1024,
      windowsHide: true
    })
    // wsl.exe -l -q outputs UTF-16LE on Windows (contains NUL bytes when decoded as UTF-8).
    const cleaned = stdout.replace(/\u0000/g, '')
    return cleaned
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && /^[A-Za-z0-9._-]+$/.test(s) && !/^docker-desktop/i.test(s))
  } catch {
    return []
  }
}

async function runSingleWslDistro(
  distro: string,
  nowMs: number
): Promise<{ ok: true; data: AgyLiveQuota } | { ok: false; error: string }> {
  const args = distro
    ? [
        '-d',
        distro,
        '--',
        'sh',
        '-lc',
        'export PATH="$HOME/.local/bin:$PATH"; agy -p /usage --output-format json'
      ]
    : ['--', 'sh', '-lc', 'export PATH="$HOME/.local/bin:$PATH"; agy -p /usage --output-format json']

  try {
    const { stdout } = await execFileAsync('wsl.exe', args, {
      timeout: AGY_EXEC_TIMEOUT_MS,
      maxBuffer: 512 * 1024,
      windowsHide: true
    })
    const parsed = parseAgyUsageOutput(stdout, nowMs, 'wsl')
    if (parsed.ok) {
      return { ok: true, data: { ...parsed.data, distro: distro || null } }
    }
    return parsed
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg }
  }
}

async function runWslAgyUsage(
  configuredDistro: string,
  sessionDistroHints: readonly string[],
  nowMs: number
): Promise<{ ok: true; data: AgyLiveQuota } | { ok: false; error: string }> {
  if (configuredDistro) {
    return runSingleWslDistro(configuredDistro, nowMs)
  }

  // Try distros observed in Orca's own session history first (e.g. `runtime:Ubuntu-Orca-1`),
  // then the default WSL distro, then any other installed WSL distro.
  const candidates: string[] = []
  const seen = new Set<string>()
  const addCandidate = (d: string) => {
    const key = d.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      candidates.push(d)
    }
  }

  for (const hint of sessionDistroHints) {
    if (/^[A-Za-z0-9._-]+$/.test(hint)) addCandidate(hint)
  }
  addCandidate('') // default WSL distro

  let lastError = 'No WSL distribution with agy found.'
  for (const distro of candidates) {
    const res = await runSingleWslDistro(distro, nowMs)
    if (res.ok) return res
    lastError = res.error
  }

  const installed = await listWslDistros()
  for (const distro of installed) {
    if (seen.has(distro.toLowerCase())) continue
    seen.add(distro.toLowerCase())
    const res = await runSingleWslDistro(distro, nowMs)
    if (res.ok) return res
    lastError = res.error
  }

  return { ok: false, error: lastError }
}

async function fetchLiveAgyCliQuota(
  orca: OrcaWorkerApi,
  settings: QuotaSettings,
  cached: AgyLiveQuota | null,
  sessionDistroHints: readonly string[],
  options: { forceCli: boolean; fromAgentDone: boolean },
  nowMs: number
): Promise<{ data: AgyLiveQuota | null; error: string | null }> {
  if (settings.agyCommandMode === 'off') {
    return { data: null, error: null }
  }

  const isWin = process.platform === 'win32'
  const expectedVia =
    settings.agyCommandMode === 'wsl' && isWin
      ? 'wsl'
      : settings.agyCommandMode === 'local'
        ? 'local'
        : null
  const usableCache = cached && (!expectedVia || cached.via === expectedVia) ? cached : null

  if (!options.forceCli) {
    if (settings.agyRefreshTrigger !== 'on-done' || !options.fromAgentDone) {
      return { data: usableCache, error: null }
    }
    const cooldownMs = Math.max(120, settings.agyPollIntervalSec) * 1000
    if (usableCache && nowMs - usableCache.fetchedAt < cooldownMs) {
      return { data: usableCache, error: null }
    }
  }

  let result: { ok: true; data: AgyLiveQuota } | { ok: false; error: string }

  if (settings.agyCommandMode === 'wsl') {
    result = isWin
      ? await runWslAgyUsage(settings.agyWslDistro, sessionDistroHints, nowMs)
      : await runLocalAgyUsage(nowMs)
  } else if (settings.agyCommandMode === 'local') {
    result = await runLocalAgyUsage(nowMs)
  } else if (isWin) {
    result = await runWslAgyUsage(settings.agyWslDistro, sessionDistroHints, nowMs)
    if (!result.ok) {
      const localResult = await runLocalAgyUsage(nowMs)
      result = localResult.ok
        ? localResult
        : { ok: false, error: `WSL failed; local agy failed: ${localResult.error}` }
    }
  } else {
    result = await runLocalAgyUsage(nowMs)
  }

  if (result.ok) {
    try {
      await orca.storage.set(STORAGE_LIVE_CLI_KEY, JSON.parse(JSON.stringify(result.data)))
    } catch {
      // Ignore cache write errors.
    }
    return { data: result.data, error: null }
  }

  orca.log(`agy /usage failed: ${result.error}`)
  return { data: usableCache, error: result.error }
}

async function readExternalQuotaFile(
  filePath: string
): Promise<{ data: ExternalQuotaData | null; error: string | null }> {
  const trimmed = filePath.trim()
  if (!trimmed) return { data: null, error: null }

  try {
    const info = await stat(trimmed)
    if (!info.isFile()) {
      return { data: null, error: 'Configured quota file path is not a regular file.' }
    }
    if (info.size > MAX_QUOTA_FILE_BYTES) {
      return { data: null, error: 'Configured quota JSON file exceeds 64 KiB limit.' }
    }
    const raw = await readFile(trimmed, 'utf8')
    const parsed = parseExternalQuotaJson(raw, Math.round(info.mtimeMs))
    return parsed.ok ? { data: parsed.data, error: null } : { data: null, error: parsed.error }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { data: null, error: `Could not read quota file: ${message}` }
  }
}

async function readSettings(orca: OrcaWorkerApi): Promise<QuotaSettings> {
  try {
    const raw = await orca.settings.get()
    return normalizeSettings(raw as Record<string, unknown>)
  } catch {
    return normalizeSettings(undefined)
  }
}

async function readManualSnapshot(orca: OrcaWorkerApi): Promise<ManualQuotaSnapshot | null> {
  try {
    const stored = await orca.storage.get(STORAGE_MANUAL_SNAPSHOT_KEY)
    return sanitizeManualSnapshot(stored)
  } catch {
    return null
  }
}

async function readCachedLiveCli(orca: OrcaWorkerApi): Promise<AgyLiveQuota | null> {
  try {
    const stored = await orca.storage.get(STORAGE_LIVE_CLI_KEY)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      const obj = stored as Record<string, unknown>
      if (typeof obj.fetchedAt === 'number' && Array.isArray(obj.groups) && obj.groups.length > 0) {
        return stored as unknown as AgyLiveQuota
      }
    }
  } catch {
    // Ignore storage read errors.
  }
  return null
}

async function maybeNotifyThreshold(orca: OrcaWorkerApi, dashboard: QuotaDashboard): Promise<void> {
  const { settings, antigravity } = dashboard
  if (!settings.notifyOnThreshold) return
  if (antigravity.stale || antigravity.usedPct === null) return

  const worstUsed = Math.max(antigravity.usedPct, antigravity.weeklyUsedPct ?? 0)
  const level: 'warning' | 'danger' | null =
    worstUsed >= settings.dangerThresholdPct
      ? 'danger'
      : worstUsed >= settings.warningThresholdPct
        ? 'warning'
        : null

  if (!level) return

  const windowBucket = Math.floor(dashboard.generatedAt / FIVE_HOURS_MS)
  let previous: AlertState | null = null
  try {
    const raw = await orca.storage.get(STORAGE_ALERT_STATE_KEY)
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>
      if (
        typeof obj.windowBucket === 'number' &&
        (obj.lastLevel === 'warning' || obj.lastLevel === 'danger')
      ) {
        previous = { windowBucket: obj.windowBucket, lastLevel: obj.lastLevel }
      }
    }
  } catch {
    // Ignore dedupe read errors.
  }

  if (
    previous &&
    previous.windowBucket === windowBucket &&
    (previous.lastLevel === 'danger' || previous.lastLevel === level)
  ) {
    return
  }

  const resetStr = formatCountdown(antigravity.resetAt, dashboard.generatedAt)
  const title =
    level === 'danger'
      ? `Antigravity quota critical (${formatPercent(antigravity.remainingPct)} left)`
      : `Antigravity quota warning (${formatPercent(antigravity.remainingPct)} left)`

  const body = `5h: ${formatPercent(antigravity.remainingPct)}${resetStr ? ` (resets in ${resetStr})` : ''} · Weekly: ${formatPercent(antigravity.weeklyRemainingPct)}.`

  try {
    await orca.host.call('notifications.show', { title, body })
    await orca.storage.set(STORAGE_ALERT_STATE_KEY, { windowBucket, lastLevel: level })
  } catch (err) {
    orca.log(`notifications.show skipped: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function fetchDashboard(
  orca: OrcaWorkerApi,
  options: { forceCli?: boolean; fromAgentDone?: boolean } = {}
): Promise<QuotaDashboard> {
  const forceCli = Boolean(options.forceCli)
  const fromAgentDone = Boolean(options.fromAgentDone)
  const nowMs = Date.now()
  const [settings, manualSnapshot, cachedLive] = await Promise.all([
    readSettings(orca),
    readManualSnapshot(orca),
    readCachedLiveCli(orca)
  ])

  let sessions: AgentSessionRecord[] = []
  let sessionsTruncated = false
  let sessionsError: string | null = null

  if (orca.host.has('agent.listSessions')) {
    try {
      const res = await orca.host.call('agent.listSessions', { limit: MAX_SESSIONS_LIMIT })
      sessions = Array.isArray(res?.sessions) ? res.sessions : []
      sessionsTruncated = Boolean(res?.truncated)
    } catch (err) {
      sessionsError = err instanceof Error ? err.message : String(err)
      orca.log(`agent.listSessions failed: ${sessionsError}`)
    }
  } else {
    sessionsError = 'Host API does not expose agent.listSessions (requires Orca >= 1.4.259).'
  }

  let activeAgents: ActiveWorkspaceAgent[] = []
  if (orca.host.has('agents.list')) {
    try {
      const res = await orca.host.call('agents.list')
      activeAgents = Array.isArray(res?.agents) ? res.agents : []
    } catch {
      activeAgents = []
    }
  }

  const sessionDistroHints: string[] = []
  for (const s of sessions) {
    if (typeof s.hostId === 'string' && s.hostId.startsWith('runtime:')) {
      const d = s.hostId.slice('runtime:'.length).trim()
      if (d && !sessionDistroHints.includes(d)) {
        if (s.agent?.toLowerCase().includes('antigravity') || s.agent?.toLowerCase() === 'agy') {
          sessionDistroHints.unshift(d)
        } else {
          sessionDistroHints.push(d)
        }
      }
    }
  }

  const [cliResult, fileResult] = await Promise.all([
    fetchLiveAgyCliQuota(
      orca,
      settings,
      cachedLive,
      sessionDistroHints,
      { forceCli, fromAgentDone },
      nowMs
    ),
    readExternalQuotaFile(settings.quotaSnapshotFile)
  ])

  const dashboard = buildDashboard({
    nowMs,
    platform: process.platform,
    sessions,
    sessionsTruncated,
    sessionsError,
    activeAgents,
    settings,
    liveCli: cliResult.data,
    cliError: cliResult.error,
    externalFile: fileResult.data,
    fileError: fileResult.error,
    manualSnapshot
  })

  try {
    await orca.storage.set(STORAGE_DASHBOARD_KEY, JSON.parse(JSON.stringify(dashboard)))
  } catch (err) {
    orca.log(`storage.set dashboard failed: ${err instanceof Error ? err.message : String(err)}`)
  }

  if (orca.host.has('statusBar.update')) {
    try {
      const payload = buildStatusBarPayload(dashboard)
      await orca.host.call('statusBar.update', payload)
    } catch (err) {
      orca.log(`statusBar.update failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  await maybeNotifyThreshold(orca, dashboard)
  orca.panels.post('quotas.updated', dashboard)
  return dashboard
}

export default function activate(orca: OrcaWorkerApi): void {
  clearTimers()
  disposables = []

  let cachedDashboard: QuotaDashboard | null = null
  let inFlight: Promise<QuotaDashboard> | null = null

  const refresh = async (
    options: { forceCli?: boolean; fromAgentDone?: boolean } = {}
  ): Promise<QuotaDashboard> => {
    const forceCli = Boolean(options.forceCli)
    const fromAgentDone = Boolean(options.fromAgentDone)
    if (inFlight && !forceCli && !fromAgentDone) return inFlight
    const run = fetchDashboard(orca, { forceCli, fromAgentDone })
      .then((d) => {
        cachedDashboard = d
        return d
      })
      .finally(() => {
        if (inFlight === run) inFlight = null
      })
    inFlight = run
    return run
  }

  const scheduleRefreshTimer = async (): Promise<void> => {
    if (refreshTimer !== null) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
    const settings = await readSettings(orca)
    const intervalMs = Math.max(15, settings.refreshIntervalSec) * 1000
    refreshTimer = setInterval(() => {
      void refresh({ forceCli: false, fromAgentDone: false })
    }, intervalMs)
    if (typeof (refreshTimer as { unref?: () => void }).unref === 'function') {
      ;(refreshTimer as { unref: () => void }).unref()
    }
  }

  let pendingAgentDone = false
  const scheduleDebouncedRefresh = (agentFinished: boolean): void => {
    if (agentFinished) pendingAgentDone = true
    if (debounceTimer !== null) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      const fromAgentDone = pendingAgentDone
      pendingAgentDone = false
      void refresh({ forceCli: false, fromAgentDone })
    }, EVENT_DEBOUNCE_MS)
  }

  orca.panels.handle('quotas.get', async (input) => {
    const force = Boolean(input && typeof input === 'object' && input.force)
    if (!force && cachedDashboard && Date.now() - cachedDashboard.generatedAt < 5_000) {
      return cachedDashboard
    }
    return refresh({ forceCli: force })
  })

  orca.panels.handle('quotas.setSource', async (input) => {
    const mode = input?.mode
    if (mode === 'wsl' || mode === 'local' || mode === 'auto' || mode === 'off') {
      await orca.settings.set('agyCommandMode', mode)
      await orca.storage.delete(STORAGE_LIVE_CLI_KEY)
    }
    return refresh({ forceCli: true })
  })

  orca.panels.handle('quotas.setTrigger', async (input) => {
    const trigger = input?.trigger
    if (trigger === 'manual' || trigger === 'on-done') {
      await orca.settings.set('agyRefreshTrigger', trigger)
    }
    return refresh({ forceCli: false })
  })

  orca.panels.handle('quotas.updateSetting', async (input: UpdateSettingInput) => {
    if (input && ALLOWED_PANEL_SETTINGS.has(input.key)) {
      await orca.settings.set(input.key, input.value)
    }
    return refresh({ forceCli: false })
  })

  orca.panels.handle('quotas.saveManualSnapshot', async (input: SaveManualSnapshotInput) => {
    const nowMs = Date.now()
    const remainingPct = clampPct(Number(input?.remainingPct))
    const weeklyRemainingPct =
      typeof input?.weeklyRemainingPct === 'number' && Number.isFinite(input.weeklyRemainingPct)
        ? clampPct(input.weeklyRemainingPct)
        : null
    const resetInMinutes =
      typeof input?.resetInMinutes === 'number' &&
      Number.isFinite(input.resetInMinutes) &&
      input.resetInMinutes > 0
        ? Math.min(7 * 24 * 60, Math.round(input.resetInMinutes))
        : null

    const snapshot: ManualQuotaSnapshot = {
      remainingPct,
      weeklyRemainingPct,
      resetAt: resetInMinutes !== null ? nowMs + resetInMinutes * 60 * 1000 : null,
      planLabel:
        typeof input?.planLabel === 'string' && input.planLabel.trim()
          ? input.planLabel.trim().slice(0, 64)
          : 'Antigravity',
      note: typeof input?.note === 'string' ? input.note.trim().slice(0, 200) : '',
      recordedAt: nowMs
    }

    await orca.storage.set(STORAGE_MANUAL_SNAPSHOT_KEY, JSON.parse(JSON.stringify(snapshot)))
    return refresh({ forceCli: false })
  })

  orca.panels.handle('quotas.clearManualSnapshot', async () => {
    await orca.storage.delete(STORAGE_MANUAL_SNAPSHOT_KEY)
    return refresh({ forceCli: false })
  })

  orca.commands.register('quotas.refresh', async () => {
    const d = await refresh({ forceCli: true })
    const w5h = d.windows['5h']
    const agyText =
      d.antigravity.remainingPct !== null
        ? `5h: ${formatPercent(d.antigravity.remainingPct)}, 7d: ${formatPercent(d.antigravity.weeklyRemainingPct)}`
        : 'N/A'
    return `Quotas refreshed — AGY (${agyText}) | 5h tokens: ${formatTokens(w5h.totalTokens)} (${w5h.sessionCount} sessions)`
  })

  orca.commands.register('quotas.clearSnapshot', async () => {
    await orca.storage.delete(STORAGE_MANUAL_SNAPSHOT_KEY)
    await refresh({ forceCli: false })
    return 'Manual Antigravity quota snapshot cleared.'
  })

  disposables.push(
    orca.events.on('agent.status.changed', (payload) => {
      if (payload.state === 'done') {
        scheduleDebouncedRefresh(true)
      } else if (payload.state === 'waiting' || payload.state === 'working') {
        scheduleDebouncedRefresh(false)
      }
    })
  )

  disposables.push(
    orca.settings.onDidChange(() => {
      void scheduleRefreshTimer()
      void refresh({ forceCli: false })
    })
  )

  void scheduleRefreshTimer()
  void refresh({ forceCli: false })
}

export function deactivate(): void {
  clearTimers()
  for (const d of disposables) {
    try {
      d.dispose()
    } catch {
      // Ignore cleanup errors on shutdown.
    }
  }
  disposables = []
}
