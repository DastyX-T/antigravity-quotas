<p align="center">
  <img src="assets/icon.png" alt="Antigravity & Agent Quotas icon" width="96" />
</p>

<h1 align="center">Antigravity &amp; Agent Quotas</h1>

<p align="center">
  Live <strong>Antigravity 5-hour &amp; weekly quota limits</strong> and cross-agent session analytics for <a href="https://orca.dev">Orca</a> — safe, on-demand, theme-adaptive, and fully customizable.
</p>

<p align="center">
  <a href="https://orca.dev/plugins/dastyx-t/antigravity-quotas"><img src="https://img.shields.io/badge/Orca_Plugins-Catalog-7C3AED?style=flat-square" alt="Orca Plugins Catalog" /></a>
  <a href="https://github.com/DastyX-T/antigravity-quotas/releases"><img src="https://img.shields.io/github/v/release/DastyX-T/antigravity-quotas?style=flat-square&color=38BDF8" alt="Latest Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4ADE80?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Orca-%3E%3D1.4.274-A855F7?style=flat-square" alt="Orca >= 1.4.274" />
</p>

<p align="center">
  <img src="assets/cover.png" alt="Antigravity & Agent Quotas cover showing live 5-hour and weekly quota limits and status bar indicator in Orca" width="100%" />
</p>

---

## Overview

**Antigravity & Agent Quotas** brings accurate, real-time **Antigravity 5-hour and weekly remaining limits** (with exact reset countdowns) directly into Orca's sidebar and status bar, alongside cross-agent session, message, and token statistics across **5h**, **24h**, **7d**, and **All** windows.

Built strictly around the official `agy -p /usage --output-format json` command (`0` tokens, `0` LLM turns) with **zero background polling by default**, it keeps your account safe while giving you full visibility and control over your workflow.

---

## Screenshots

<p align="center">
  <img src="assets/screenshot-dashboard.png" alt="Live Quotas & Cross-Agent Usage panel alongside In-Panel Widget Customization and Status Bar Indicator" width="100%" />
</p>

<p align="center">
  <img src="assets/screenshot-customize.png" alt="Customize Widgets controls for status bar styles, layout density, and modular panel sections" width="100%" />
</p>

<p align="center">
  <em>Shown with a custom purple Orca theme — automatically adapts to your active dark, light, or custom Orca theme via native semantic UI tokens.</em>
</p>

---

## Key Features

- **100% Accurate Antigravity Quotas**
  - Displays live **5-hour** and **Weekly** remaining percentages and reset countdowns for both **Gemini Models** and secondary model groups (**Claude and GPT models**).
  - Powered exclusively by official `agy -p /usage --output-format json` (`0` tokens, `0` LLM calls).
- **Safe & On-Demand by Design**
  - **Manual mode (default):** zero background calls — refreshes only when you click the refresh button or status bar indicator.
  - **After-task mode (`on-done`):** optionally refreshes once an agent finishes a task, guarded by a configurable cooldown (`120s–3600s`).
  - Never reads OAuth tokens, never scrapes web sessions, and never contacts private HTTP/gRPC endpoints.
- **Live Status Bar Indicator**
  - Glanceable indicator in Orca's bottom status bar (e.g., `AGY 100% 4h 28m · 67% 4d 13h`) with automatic `success` / `warning` / `danger` tones based on your thresholds.
  - Click the status bar item anytime to refresh on demand.
- **In-Panel Widget Customization (Instant, 0 CLI Calls)**
  - Click the gear icon right inside the **Quotas & Usage** panel (or open **Settings → Plugins**) to tailor:
    - **Status bar style:** `Full (5h + 7d + countdowns)`, `5-hour limit only`, `Compact (percentages only)`, or `Hidden`
    - **Environment badge:** optional `[WSL]` / `[WIN]` tag in the status bar
    - **Layout density:** `Comfortable` or `Compact` (ideal for narrow sidebars)
    - **Modular visibility toggles:** secondary model groups (`Claude/GPT`), cross-agent session & token stats, recent sessions list, and active workspace agents
- **Cross-Agent Analytics & Environment Switcher**
  - Aggregates real CLI agent session counts, message counts, and token totals via Orca's `history:read` API across `5h`, `24h`, `7d`, and `All` windows.
  - Built-in **WSL / Local** quick switcher on Windows (with optional custom WSL distro setting), plus native support for macOS and Linux.
- **Theme-Adaptive Orca Native UI**
  - Built 100% with Orca's native `components` UI and semantic design tokens — automatically adapts to dark, light, and custom Orca themes.
- **Manual Fallback & Threshold Alerts**
  - Optional manual `/usage` snapshot form and external JSON fallback file when `agy` CLI is unavailable.
  - Optional desktop notifications when usage crosses your configurable warning (`75%`) or danger (`90%`) thresholds.

---

## Installation

### Option 1: Orca Community Plugins Catalog

1. Open Orca → **Settings → Plugins → Add marketplace**.
2. Add the official community catalog:
   - **URL:** `https://github.com/stablyai/orca-community-plugins.git`
   - **Ref:** `main`
3. Search for **Antigravity & Agent Quotas** and click **Install**, or view it on [Orca Plugins](https://orca.dev/plugins/dastyx-t/antigravity-quotas).

### Option 2: Orca CLI

```bash
orca plugin install DastyX-T/antigravity-quotas
```

Approve the requested capabilities with the `--approve <fingerprint>` command printed by Orca, then open **Quotas & Usage** from the right sidebar (gauge icon).

---

## Configuration

All widget options can be changed directly inside the panel or under **Settings → Plugins → Antigravity & Agent Quotas**:

| Setting | Default | Description |
| --- | --- | --- |
| `agyCommandMode` | `auto` | CLI source: `auto` (WSL then local on Windows), `wsl`, `local`, or `off` |
| `agyWslDistro` | `""` | Optional Windows WSL distro name (empty uses your default distro) |
| `agyRefreshTrigger` | `manual` | `manual` (0 background calls) or `on-done` (after an agent finishes) |
| `agyPollIntervalSec` | `600` | Cooldown in seconds for `on-done` mode (`120–3600`) |
| `statusBarFormat` | `full` | `full`, `5h-only`, `compact`, or `hidden` |
| `statusBarShowEnv` | `false` | Show `[WSL]` / `[WIN]` tag next to `AGY` in the status bar |
| `widgetDensity` | `comfortable` | `comfortable` or `compact` card spacing |
| `warningThresholdPct` | `75` | Used `%` threshold for warning tone and optional alert |
| `dangerThresholdPct` | `90` | Used `%` threshold for danger tone and optional alert |
| `notifyOnThreshold` | `true` | Desktop notification once per 5-hour window when threshold is crossed |

---

## Security & Requested Capabilities

This plugin runs locally on your machine with **zero telemetry** and **zero external network calls** outside the official `agy` CLI.

| Capability | Purpose |
| --- | --- |
| `history:read` | Read CLI agent session counts, message counts, and token totals (`agent.listSessions`, never conversation text) |
| `agent:read` | Read active agents in the focused workspace (`agents.list`) and detect task completion (`agent.status.changed`) for `on-done` mode |
| `storage:own` | Cache the last quota snapshot, manual `/usage` entries, and notification dedupe state |
| `settings:own` | Persist your widget layout, status bar style, and trigger preferences |
| `notifications:show` | Optional desktop alerts when quota usage crosses your warning or danger threshold |

---

## Prerequisites & Troubleshooting

- **`agy` CLI required for live limits:** Verify `agy --version` works in your terminal (macOS/Linux, Windows, or WSL).
- **`agy: not found` on Windows / WSL:** Switch between **WSL** and **Local** right inside the **Antigravity Limits** card, or set your specific distribution name in **Settings → Plugins → WSL distribution name** (`agyWslDistro`).
- **No CLI access right now?** Expand **Manual /usage Snapshot** at the bottom of the panel (or point `quotaSnapshotFile` to a local JSON file) as an offline fallback.

---

## Development

```bash
# Validate manifest & capabilities
orca plugin validate .

# Run UI component & scenario checks (dark, light, compact, empty)
orca plugin check .

# Run unit & panel tests
orca plugin test .

# Load as a local development plugin in Orca
orca plugin dev load .
```

---

## License

[MIT](LICENSE) © [DastyX-T](https://github.com/DastyX-T)
