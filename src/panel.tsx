// Sidebar panel for Antigravity & Agent Quotas (Orca native components UI).
// Adapts automatically to all Orca light, dark, and custom themes via semantic tokens.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  Grid,
  Heading,
  IconButton,
  Input,
  List,
  ListItem,
  plugin,
  Progress,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  Skeleton,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text,
  type PanelContext
} from 'orca'
import { formatCountdown, formatPercent, formatTokens, toneForUsedPct } from './metrics'
import type {
  AgyQuotaBucket,
  AgyQuotaGroup,
  QuotaDashboard,
  QuotaSettings,
  TimeWindowKey,
  WindowStats
} from './protocol'

const EN = {
  panelTitle: 'Quotas & Usage',
  updatedPrefix: 'Updated',
  refreshLabel: 'Refresh quotas',
  refreshTooltip: 'Fetch fresh agy /usage limits and session stats',
  refreshFailed: 'Refresh failed',
  loadingQuotas: 'Loading Antigravity limits',
  loadingStats: 'Loading agent usage stats',
  historyUnavailable: 'Session history unavailable',
  quotaCardTitle: 'Antigravity Limits',
  wslBtn: 'WSL',
  localBtn: 'Local',
  manualBtn: 'Manual',
  manualTooltip: 'Zero background calls — refresh only on click',
  onDoneBtn: 'After task',
  onDoneTooltip: 'Refresh after an agent finishes a task (with cooldown)',
  fiveHourLimit: '5-hour limit',
  weeklyLimit: 'Weekly limit',
  fullLimit: 'full',
  activeWindow: 'active',
  remainingPrefix: 'Remaining',
  staleSuffix: '(stale)',
  resetPrefix: 'Reset:',
  soon: 'soon',
  cliErrorTitle: 'Could not read limits from agy /usage',
  manualModeTitle: 'Manual mode (0 background calls)',
  waitingDoneTitle: 'Waiting for an agent task to finish',
  manualModeDesc:
    'Background polling is disabled to keep your account safe. Click below or press the status bar item to run /usage on demand.',
  checkNowBtn: 'Check limits now',
  staleTitle: 'Quota data may be outdated',
  staleDesc: 'Press Refresh at the top of the panel to fetch fresh limits.',
  fileErrorTitle: 'External quota JSON error',
  snapshotUpdated: 'Updated:',
  tab5h: '5h',
  tab24h: '24h',
  tab7d: '7d',
  tabAll: 'All',
  periodLabel: 'Usage period',
  allAgentsTokens: 'All Agents (tokens)',
  agyCli: 'Antigravity CLI',
  sessionsWord: 'sessions',
  msgsWord: 'msgs',
  tokensNa: 'tokens: N/A',
  noSessionsTitle: 'No sessions in this window',
  noSessionsDesc:
    'CLI agent sessions on this machine and running WSL distributions appear here automatically.',
  activityByAgent: 'Usage by Agent',
  activeBadge: 'active',
  byEnvironment: 'By Environment',
  recentSessions: 'Recent Sessions',
  recentSessionsDesc: 'Newest CLI sessions in this window',
  activeAgents: 'Active Agents',
  activeAgentsDesc: 'Currently focused workspace',
  customizeTitle: 'Customize Widgets',
  customizeDesc: 'Status bar format and visible panel sections',
  statusBarStyleLabel: 'Status bar style',
  densityLabel: 'Layout density',
  optFull: 'Full (5h + 7d + countdowns)',
  opt5hOnly: '5-hour limit only',
  optCompact: 'Compact (percentages only)',
  optHidden: 'Hide status bar item',
  optComfortable: 'Comfortable',
  optCompactDensity: 'Compact',
  swEnvTag: 'Show [WSL]/[WIN] tag in status bar',
  swSecondaryGroups: 'Secondary model groups (Claude/GPT)',
  swSessionStats: 'Cross-agent session & token stats',
  swRecentSessions: 'Recent sessions list',
  swActiveAgents: 'Active workspace agents',
  manualSnapshotTitle: 'Manual /usage Snapshot',
  manualSnapshotDesc: 'Fallback when agy CLI is unavailable',
  input5h: '5h remaining (%)',
  inputWeekly: 'Weekly remaining (% optional)',
  inputResetMin: 'Reset in minutes (optional)',
  inputPlan: 'Plan label',
  saveBtn: 'Save',
  clearBtn: 'Clear',
  err5hRange: 'Enter a valid 5h remaining percentage (0 to 100).',
  errWeeklyRange: 'Weekly remaining percentage must be between 0 and 100.',
  errResetRange: 'Reset timer must be a positive number of minutes.'
} as const

type Strings = typeof EN

const dashboardAtom = atom<QuotaDashboard | null>(null)
const loadingAtom = atom<boolean>(false)
const errorAtom = atom<string | null>(null)
const settingsOpenAtom = atom<boolean>('quotas.settingsOpen', false)

const selectedWindowAtom = atom<TimeWindowKey>('quotas.window', '5h', { persist: 'plugin' })
const snapshotRemainingAtom = atom<string>('quotas.draft.remaining', '')
const snapshotWeeklyAtom = atom<string>('quotas.draft.weekly', '')
const snapshotResetMinAtom = atom<string>('quotas.draft.resetMin', '')
const snapshotPlanAtom = atom<string>('quotas.draft.plan', 'Google AI Pro')
const snapshotErrorAtom = atom<string | null>(null)
const savingSnapshotAtom = atom<boolean>(false)

async function loadDashboard(force: boolean): Promise<void> {
  set(loadingAtom, true)
  set(errorAtom, null)
  try {
    const data = await plugin.request('quotas.get', { force })
    set(dashboardAtom, data)
  } catch (err) {
    set(errorAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(loadingAtom, false)
  }
}

async function switchSource(mode: 'wsl' | 'local'): Promise<void> {
  set(loadingAtom, true)
  set(errorAtom, null)
  try {
    const data = await plugin.request('quotas.setSource', { mode })
    set(dashboardAtom, data)
  } catch (err) {
    set(errorAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(loadingAtom, false)
  }
}

async function switchTrigger(trigger: 'manual' | 'on-done'): Promise<void> {
  set(loadingAtom, true)
  set(errorAtom, null)
  try {
    const data = await plugin.request('quotas.setTrigger', { trigger })
    set(dashboardAtom, data)
  } catch (err) {
    set(errorAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(loadingAtom, false)
  }
}

async function updateWidgetSetting(
  key: keyof QuotaSettings,
  value: string | number | boolean
): Promise<void> {
  try {
    const data = await plugin.request('quotas.updateSetting', { key, value })
    set(dashboardAtom, data)
  } catch (err) {
    set(errorAtom, err instanceof Error ? err.message : String(err))
  }
}

async function saveManualSnapshot(t: Strings): Promise<void> {
  const remText = read(snapshotRemainingAtom).trim()
  const remVal = Number(remText)
  if (!remText || !Number.isFinite(remVal) || remVal < 0 || remVal > 100) {
    set(snapshotErrorAtom, t.err5hRange)
    return
  }

  const weeklyText = read(snapshotWeeklyAtom).trim()
  let weeklyVal: number | null = null
  if (weeklyText) {
    const parsed = Number(weeklyText)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      set(snapshotErrorAtom, t.errWeeklyRange)
      return
    }
    weeklyVal = parsed
  }

  const resetText = read(snapshotResetMinAtom).trim()
  let resetMin: number | null = null
  if (resetText) {
    const parsed = Number(resetText)
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 7 * 24 * 60) {
      set(snapshotErrorAtom, t.errResetRange)
      return
    }
    resetMin = Math.round(parsed)
  }

  set(snapshotErrorAtom, null)
  set(savingSnapshotAtom, true)
  try {
    const updated = await plugin.request('quotas.saveManualSnapshot', {
      remainingPct: remVal,
      weeklyRemainingPct: weeklyVal,
      resetInMinutes: resetMin,
      planLabel: read(snapshotPlanAtom).trim() || 'Antigravity'
    })
    set(dashboardAtom, updated)
    set(snapshotRemainingAtom, '')
    set(snapshotWeeklyAtom, '')
    set(snapshotResetMinAtom, '')
  } catch (err) {
    set(snapshotErrorAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(savingSnapshotAtom, false)
  }
}

async function clearManualSnapshot(): Promise<void> {
  set(snapshotErrorAtom, null)
  set(savingSnapshotAtom, true)
  try {
    const updated = await plugin.request('quotas.clearManualSnapshot')
    set(dashboardAtom, updated)
  } catch (err) {
    set(snapshotErrorAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(savingSnapshotAtom, false)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('quotas.updated', (payload) => {
      set(dashboardAtom, payload)
      set(errorAtom, null)
    })
  )
  void loadDashboard(false)
}

function MetricTile(props: {
  label: string
  value: string
  hint?: string
  compact?: boolean
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
}) {
  return (
    <Box
      direction="column"
      gap="xs"
      padding={props.compact ? 'xs' : 'sm'}
      border
      radius="md"
      background="card"
    >
      <Text muted size="xs" truncate>
        {props.label}
      </Text>
      <Text weight="semibold" size={props.compact ? 'sm' : 'md'} tone={props.tone ?? 'neutral'}>
        {props.value}
      </Text>
      {props.hint ? (
        <Text muted size="xs" truncate>
          {props.hint}
        </Text>
      ) : null}
    </Box>
  )
}

function BucketRow(props: {
  label: string
  bucket: AgyQuotaBucket
  nowMs: number
  settings: QuotaSettings
  t: Strings
}) {
  const { label, bucket, nowMs, settings, t } = props
  const tone = toneForUsedPct(bucket.usedPct, settings)
  const countdown = formatCountdown(bucket.resetAt, nowMs)
  const resetHint = countdown
    ? `↻ ${countdown}`
    : bucket.remainingPct >= 99.5
      ? t.fullLimit
      : t.activeWindow

  return (
    <Stack gap="xs">
      <Row justify="between" align="center" gap="xs">
        <Text size="xs" weight="medium" truncate>
          {label}
        </Text>
        <Row gap="xs" align="center">
          <Text muted size="xs">
            {resetHint}
          </Text>
          <Badge tone={tone}>{`${Math.round(bucket.remainingPct)}%`}</Badge>
        </Row>
      </Row>
      <Progress label={`${label} remaining`} labelHidden value={Math.round(bucket.remainingPct)} />
    </Stack>
  )
}

function QuotaGroupBlock(props: {
  group: AgyQuotaGroup
  nowMs: number
  settings: QuotaSettings
  compact: boolean
  t: Strings
}) {
  const { group, nowMs, settings, compact, t } = props
  return (
    <Box
      direction="column"
      gap={compact ? 'xs' : 'sm'}
      padding={compact ? 'xs' : 'sm'}
      border
      radius="md"
      background="muted"
    >
      <Text weight="semibold" size="sm" truncate>
        {group.name}
      </Text>
      {group.fiveHour ? (
        <BucketRow
          label={t.fiveHourLimit}
          bucket={group.fiveHour}
          nowMs={nowMs}
          settings={settings}
          t={t}
        />
      ) : null}
      {group.weekly ? (
        <BucketRow
          label={t.weeklyLimit}
          bucket={group.weekly}
          nowMs={nowMs}
          settings={settings}
          t={t}
        />
      ) : null}
    </Box>
  )
}

function AntigravityQuotaCard(props: {
  dashboard: QuotaDashboard
  loading: boolean
  compact: boolean
  t: Strings
}) {
  const { dashboard, loading, compact, t } = props
  const agy = dashboard.antigravity
  const nowMs = dashboard.generatedAt
  const { settings } = dashboard
  const mode = settings.agyCommandMode
  const trigger = settings.agyRefreshTrigger
  const isWindows = dashboard.platform === 'win32'
  const visibleGroups = settings.showSecondaryGroups ? agy.groups : agy.groups.slice(0, 1)

  return (
    <Card title={t.quotaCardTitle} description={agy.sourceLabel}>
      <Stack gap={compact ? 'xs' : 'sm'}>
        {settings.showSourceSwitcher ? (
          <Row justify="between" align="center" gap="xs" wrap>
            {isWindows ? (
              <Row gap="xs" align="center">
                <Button
                  size="xs"
                  variant={mode === 'wsl' || mode === 'auto' ? 'solid' : 'outline'}
                  disabled={loading}
                  onPress={() => void switchSource('wsl')}
                >
                  {t.wslBtn}
                </Button>
                <Button
                  size="xs"
                  variant={mode === 'local' ? 'solid' : 'outline'}
                  disabled={loading}
                  onPress={() => void switchSource('local')}
                >
                  {t.localBtn}
                </Button>
              </Row>
            ) : null}
            <Row gap="xs" align="center">
              <Button
                size="xs"
                variant={trigger === 'manual' ? 'solid' : 'ghost'}
                tooltip={t.manualTooltip}
                disabled={loading}
                onPress={() => void switchTrigger('manual')}
              >
                {t.manualBtn}
              </Button>
              <Button
                size="xs"
                variant={trigger === 'on-done' ? 'solid' : 'ghost'}
                tooltip={t.onDoneTooltip}
                disabled={loading}
                onPress={() => void switchTrigger('on-done')}
              >
                {t.onDoneBtn}
              </Button>
            </Row>
          </Row>
        ) : null}

        {visibleGroups.length > 0 ? (
          <Stack gap={compact ? 'xs' : 'sm'}>
            {visibleGroups.map((group) => (
              <QuotaGroupBlock
                key={group.name}
                group={group}
                nowMs={nowMs}
                settings={settings}
                compact={compact}
                t={t}
              />
            ))}
          </Stack>
        ) : agy.remainingPct !== null ? (
          <Stack gap="sm">
            <Row justify="between" align="center" wrap>
              <Badge tone={agy.tone}>
                {`${t.remainingPrefix} ${formatPercent(agy.remainingPct)}${agy.stale ? ` ${t.staleSuffix}` : ''}`}
              </Badge>
              {agy.resetAt ? (
                <Text muted size="xs">
                  {`${t.resetPrefix} ${formatCountdown(agy.resetAt, nowMs) ?? t.soon}`}
                </Text>
              ) : null}
            </Row>
            <Progress
              label={t.fiveHourLimit}
              labelHidden
              value={Math.round(agy.remainingPct)}
            />
            {agy.weeklyRemainingPct !== null ? (
              <Stack gap="xs">
                <Row justify="between" align="center">
                  <Text size="xs" weight="medium">
                    {t.weeklyLimit}
                  </Text>
                  <Badge tone="neutral">{`${Math.round(agy.weeklyRemainingPct)}%`}</Badge>
                </Row>
                <Progress
                  label={t.weeklyLimit}
                  labelHidden
                  value={Math.round(agy.weeklyRemainingPct)}
                />
              </Stack>
            ) : null}
          </Stack>
        ) : (
          <Stack gap="xs">
            <Callout
              tone={agy.cliError ? 'warning' : 'neutral'}
              title={
                agy.cliError
                  ? t.cliErrorTitle
                  : trigger === 'manual'
                    ? t.manualModeTitle
                    : t.waitingDoneTitle
              }
              icon={agy.cliError ? 'warning' : 'info'}
            >
              <Text size="xs">{agy.cliError ? agy.cliError : t.manualModeDesc}</Text>
            </Callout>
            <Button
              icon="refresh"
              size="sm"
              disabled={loading}
              onPress={() => void loadDashboard(true)}
            >
              {t.checkNowBtn}
            </Button>
          </Stack>
        )}

        {agy.stale ? (
          <Callout tone="warning" title={t.staleTitle} icon="warning">
            <Text size="xs">{t.staleDesc}</Text>
          </Callout>
        ) : null}

        {agy.fileError ? (
          <Callout tone="danger" title={t.fileErrorTitle} icon="error">
            <Text size="xs">{agy.fileError}</Text>
          </Callout>
        ) : null}

        {agy.updatedAt ? (
          <Text muted size="xs">
            {t.snapshotUpdated} <RelativeTime at={agy.updatedAt} muted />
          </Text>
        ) : null}
      </Stack>
    </Card>
  )
}

function WindowSection(props: {
  win: WindowStats
  showRecent: boolean
  compact: boolean
  t: Strings
}) {
  const { win, showRecent, compact, t } = props

  return (
    <Stack gap={compact ? 'xs' : 'sm'}>
      <Grid columns={2} gap="xs">
        <MetricTile
          label={t.allAgentsTokens}
          value={formatTokens(win.totalTokens)}
          hint={`${win.sessionCount} ${t.sessionsWord} · ${win.totalMessages} ${t.msgsWord}`}
          compact={compact}
          tone="accent"
        />
        <MetricTile
          label={t.agyCli}
          value={
            win.antigravityTokens > 0
              ? formatTokens(win.antigravityTokens)
              : `${win.antigravityMessages} ${t.msgsWord}`
          }
          hint={
            win.antigravityTokens > 0
              ? `${win.antigravitySessions} ${t.sessionsWord}`
              : `${win.antigravitySessions} ${t.sessionsWord} · ${t.tokensNa}`
          }
          compact={compact}
        />
      </Grid>

      {win.byAgent.length === 0 ? (
        <EmptyState title={t.noSessionsTitle} description={t.noSessionsDesc} icon="bar-chart-3" />
      ) : (
        <Card title={t.activityByAgent} description={win.label}>
          <Stack gap={compact ? 'xs' : 'sm'}>
            {win.byAgent.map((row) => {
              const hasTokens = row.tokens > 0
              return (
                <Stack key={row.agent} gap="xs">
                  <Row justify="between" align="center" gap="xs">
                    <Row gap="xs" align="center">
                      <Text weight="medium" size="sm">
                        {row.label}
                      </Text>
                      {row.running > 0 ? (
                        <Badge tone="success">{`${row.running} ${t.activeBadge}`}</Badge>
                      ) : null}
                    </Row>
                    <Text size="sm" weight="semibold">
                      {hasTokens ? formatTokens(row.tokens) : `${row.messages} ${t.msgsWord}`}
                    </Text>
                  </Row>
                  {hasTokens ? (
                    <Progress
                      label={`${row.label} share`}
                      labelHidden
                      value={Math.round(row.sharePct)}
                    />
                  ) : null}
                  <Row justify="between" align="center">
                    <Text muted size="xs">
                      {hasTokens
                        ? `${row.sessions} ${t.sessionsWord} · ${row.messages} ${t.msgsWord} · ${Math.round(row.sharePct)}%`
                        : `${row.sessions} ${t.sessionsWord} · ${row.messages} ${t.msgsWord} · ${t.tokensNa}`}
                    </Text>
                    {row.lastActivityAt ? <RelativeTime at={row.lastActivityAt} muted /> : null}
                  </Row>
                </Stack>
              )
            })}
          </Stack>
        </Card>
      )}

      {win.byHost.length > 1 ? (
        <Card title={t.byEnvironment}>
          <List label={t.byEnvironment}>
            {win.byHost.map((host) => (
              <ListItem
                key={host.hostId}
                title={host.label}
                description={`${host.sessions} ${t.sessionsWord}`}
                icon="terminal"
              >
                <Badge tone="neutral">{formatTokens(host.tokens)}</Badge>
              </ListItem>
            ))}
          </List>
        </Card>
      ) : null}

      {showRecent && win.recentSessions.length > 0 ? (
        <Collapsible
          title={`${t.recentSessions} (${win.recentSessions.length})`}
          description={t.recentSessionsDesc}
        >
          <List label={t.recentSessions}>
            {win.recentSessions.map((session) => (
              <ListItem
                key={session.sessionId}
                title={session.title}
                description={
                  session.totalTokens > 0
                    ? `${session.agentLabel} · ${formatTokens(session.totalTokens)} tok · ${session.messageCount} ${t.msgsWord}`
                    : `${session.agentLabel} · ${session.messageCount} ${t.msgsWord}`
                }
                icon={session.running ? 'zap' : 'bot'}
                current={session.running}
              >
                <RelativeTime at={session.updatedAt} muted />
              </ListItem>
            ))}
          </List>
        </Collapsible>
      ) : null}
    </Stack>
  )
}

export default function Panel() {
  const dashboard = read(dashboardAtom)
  const loading = read(loadingAtom)
  const error = read(errorAtom)
  const settingsOpen = read(settingsOpenAtom)
  const activeWindow = read(selectedWindowAtom)
  const snapRemaining = read(snapshotRemainingAtom)
  const snapWeekly = read(snapshotWeeklyAtom)
  const snapResetMin = read(snapshotResetMinAtom)
  const snapPlan = read(snapshotPlanAtom)
  const snapError = read(snapshotErrorAtom)
  const savingSnapshot = read(savingSnapshotAtom)

  const t = EN
  const compact = dashboard?.settings.widgetDensity === 'compact'

  return (
    <Stack gap={compact ? 'sm' : 'md'}>
      <Row justify="between" align="center" gap="xs">
        <Stack gap="none">
          <Heading level={2}>{t.panelTitle}</Heading>
          {dashboard ? (
            <Text muted size="xs">
              {t.updatedPrefix} <RelativeTime at={dashboard.generatedAt} muted />
            </Text>
          ) : null}
        </Stack>
        <Row gap="xs" align="center">
          <IconButton
            icon="settings"
            label={t.customizeTitle}
            tooltip={t.customizeTitle}
            variant={settingsOpen ? 'solid' : 'ghost'}
            onPress={() => set(settingsOpenAtom, !settingsOpen)}
          />
          <IconButton
            icon="refresh"
            label={t.refreshLabel}
            tooltip={t.refreshTooltip}
            variant="ghost"
            disabled={loading}
            onPress={() => void loadDashboard(true)}
          />
        </Row>
      </Row>

      {error ? (
        <Callout tone="danger" title={t.refreshFailed} icon="error">
          <Text size="xs">{error}</Text>
        </Callout>
      ) : null}

      {dashboard && settingsOpen ? (
        <Card title={t.customizeTitle} description={t.customizeDesc}>
          <Stack gap="sm">
            <Select
              label={t.statusBarStyleLabel}
              value={dashboard.settings.statusBarFormat}
              options={[
                { value: 'full', label: t.optFull },
                { value: '5h-only', label: t.opt5hOnly },
                { value: 'compact', label: t.optCompact },
                { value: 'hidden', label: t.optHidden }
              ]}
              onChange={(v) => void updateWidgetSetting('statusBarFormat', v)}
            />
            <Select
              label={t.densityLabel}
              value={dashboard.settings.widgetDensity}
              options={[
                { value: 'comfortable', label: t.optComfortable },
                { value: 'compact', label: t.optCompactDensity }
              ]}
              onChange={(v) => void updateWidgetSetting('widgetDensity', v)}
            />
            <Switch
              label={t.swEnvTag}
              checked={dashboard.settings.statusBarShowEnv}
              onChange={(checked) => void updateWidgetSetting('statusBarShowEnv', checked)}
            />
            <Switch
              label={t.swSecondaryGroups}
              checked={dashboard.settings.showSecondaryGroups}
              onChange={(checked) => void updateWidgetSetting('showSecondaryGroups', checked)}
            />
            <Switch
              label={t.swSessionStats}
              checked={dashboard.settings.showSessionStats}
              onChange={(checked) => void updateWidgetSetting('showSessionStats', checked)}
            />
            <Switch
              label={t.swRecentSessions}
              checked={dashboard.settings.showRecentSessions}
              onChange={(checked) => void updateWidgetSetting('showRecentSessions', checked)}
            />
            <Switch
              label={t.swActiveAgents}
              checked={dashboard.settings.showActiveAgents}
              onChange={(checked) => void updateWidgetSetting('showActiveAgents', checked)}
            />
          </Stack>
        </Card>
      ) : null}

      {!dashboard ? (
        <Stack gap="sm">
          <Skeleton shape="block" label={t.loadingQuotas} />
          <Skeleton shape="text" lines={3} label={t.loadingStats} />
        </Stack>
      ) : (
        <Stack gap={compact ? 'sm' : 'md'}>
          {dashboard.sessionsError ? (
            <Callout tone="warning" title={t.historyUnavailable} icon="warning">
              <Text size="xs">{dashboard.sessionsError}</Text>
            </Callout>
          ) : null}

          <AntigravityQuotaCard dashboard={dashboard} loading={loading} compact={compact} t={t} />

          {dashboard.settings.showSessionStats ? (
            <Stack gap={compact ? 'xs' : 'sm'}>
              <Separator />
              <Tabs
                label={t.periodLabel}
                value={activeWindow}
                onChange={(value) => set(selectedWindowAtom, value as TimeWindowKey)}
              >
                <Tab value="5h" label={t.tab5h}>
                  <WindowSection
                    win={dashboard.windows['5h']}
                    showRecent={dashboard.settings.showRecentSessions}
                    compact={compact}
                    t={t}
                  />
                </Tab>
                <Tab value="24h" label={t.tab24h}>
                  <WindowSection
                    win={dashboard.windows['24h']}
                    showRecent={dashboard.settings.showRecentSessions}
                    compact={compact}
                    t={t}
                  />
                </Tab>
                <Tab value="7d" label={t.tab7d}>
                  <WindowSection
                    win={dashboard.windows['7d']}
                    showRecent={dashboard.settings.showRecentSessions}
                    compact={compact}
                    t={t}
                  />
                </Tab>
                <Tab value="all" label={t.tabAll}>
                  <WindowSection
                    win={dashboard.windows.all}
                    showRecent={dashboard.settings.showRecentSessions}
                    compact={compact}
                    t={t}
                  />
                </Tab>
              </Tabs>
            </Stack>
          ) : null}

          {dashboard.settings.showActiveAgents && dashboard.activeAgents.length > 0 ? (
            <Collapsible
              title={`${t.activeAgents} (${dashboard.activeAgents.length})`}
              description={t.activeAgentsDesc}
            >
              <List label={t.activeAgents}>
                {dashboard.activeAgents.map((item, idx) => (
                  <ListItem
                    key={item.terminalId ?? `agent-${idx}`}
                    title={item.title || item.agent || 'Agent'}
                    description={item.agent ?? 'agent'}
                    icon="activity"
                    current={item.state === 'working'}
                  >
                    <Badge
                      tone={
                        item.state === 'working'
                          ? 'accent'
                          : item.state === 'blocked'
                            ? 'danger'
                            : item.state === 'waiting'
                              ? 'warning'
                              : 'success'
                      }
                    >
                      {item.state}
                    </Badge>
                  </ListItem>
                ))}
              </List>
            </Collapsible>
          ) : null}

          {dashboard.antigravity.source !== 'agy-cli' ? (
            <Collapsible title={t.manualSnapshotTitle} description={t.manualSnapshotDesc}>
              <Stack gap="sm">
                <Input
                  label={t.input5h}
                  placeholder="74"
                  value={snapRemaining}
                  onChange={(v) => set(snapshotRemainingAtom, v)}
                  disabled={savingSnapshot}
                />
                <Input
                  label={t.inputWeekly}
                  placeholder="84"
                  value={snapWeekly}
                  onChange={(v) => set(snapshotWeeklyAtom, v)}
                  disabled={savingSnapshot}
                />
                <Input
                  label={t.inputResetMin}
                  placeholder="136"
                  value={snapResetMin}
                  onChange={(v) => set(snapshotResetMinAtom, v)}
                  disabled={savingSnapshot}
                />
                <Input
                  label={t.inputPlan}
                  placeholder="Google AI Pro"
                  value={snapPlan}
                  onChange={(v) => set(snapshotPlanAtom, v)}
                  disabled={savingSnapshot}
                />
                {snapError ? (
                  <Text tone="danger" size="xs">
                    {snapError}
                  </Text>
                ) : null}
                <Row gap="xs">
                  <Button
                    icon="check"
                    disabled={savingSnapshot}
                    onPress={() => void saveManualSnapshot(t)}
                  >
                    {t.saveBtn}
                  </Button>
                  {dashboard.hasManualSnapshot ? (
                    <Button
                      variant="ghost"
                      tone="danger"
                      icon="delete"
                      disabled={savingSnapshot}
                      onPress={() => void clearManualSnapshot()}
                    >
                      {t.clearBtn}
                    </Button>
                  ) : null}
                </Row>
              </Stack>
            </Collapsible>
          ) : null}
        </Stack>
      )}
    </Stack>
  )
}
