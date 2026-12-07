<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/hero-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/hero-en.svg" />
  <img alt="dsh-skill-manager" src="../assets/hero-en.svg" width="100%" />
</picture>
<p>
  <a href="../../LICENSE"><img alt="License Apache-2.0" src="https://img.shields.io/badge/license-Apache_2.0-3A7BE0?style=flat-square&labelColor=24292F" /></a>
  <a href="../../package.json"><img alt="Node >=24" src="https://img.shields.io/badge/node-%E2%89%A524-3A7BE0?style=flat-square&labelColor=24292F&logo=node.js&logoColor=white" /></a>
  <a href="../../package.json"><img alt="DSH 0.2.x" src="https://img.shields.io/badge/dsh-0.2.x-3A7BE0?style=flat-square&labelColor=24292F" /></a>
  <a href="../../src/host/skill-manager.ts"><img alt="TypeScript 5.9" src="https://img.shields.io/badge/typescript-5.9-3A7BE0?style=flat-square&labelColor=24292F&logo=typescript&logoColor=white" /></a>
  <a href="../../src/core/policy.ts"><img alt="Per-Workspace Skills" src="https://img.shields.io/badge/skills-per--workspace-3A7BE0?style=flat-square&labelColor=24292F" /></a>
</p>
<p>
  <img alt="DeepSeek Harness" src="../assets/logo-dsh.png" width="22" height="22" align="absmiddle" />
  &nbsp;<strong>DeepSeek Harness</strong>
</p>
<p>
  <a href="../../README.md">简体中文</a> ·
  <strong>English</strong> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.pt.md">Português</a> ·
  <a href="README.ru.md">Русский</a>
</p>
<p>
  <a href="#core-architecture">01 Architecture</a> &nbsp;&nbsp;
  <a href="#installation--usage">02 Installation</a> &nbsp;&nbsp;
  <a href="#capabilities--ui">03 Capabilities</a> &nbsp;&nbsp;
  <a href="#ecosystem">04 Ecosystem</a> &nbsp;&nbsp;
  <a href="#repository-layout">05 Layout</a>
</p>
</div>

A **Skills and MCP server management plugin** for **DeepSeek Harness (DSH)**. It adds two dedicated native pages inside DSH Settings — **Settings → Skills** and **Settings → MCP Servers** — bringing per-workspace skill enable/disable overrides, symlink-safe two-step uninstallation, malformed `SKILL.md` diagnostics, unified managed + standalone MCP management, and live connectivity probing across Streamable HTTP (JSON & SSE) and Stdio transports.

<p align="center">
  <img alt="Skills and MCP Settings Preview" src="../../docs/preview.svg" width="100%" />
</p>

> **Design Boundaries & Attribution**: Built with zero host patches and strict safety guarantees — all UI surfaces follow native DSH `--dsw-alias-*` semantic tokens in light and dark themes; uninstalling symlinked or Windows NTFS Junction skills removes only the link without touching target files; editing `cordis.patch.yml` preserves user comments and `!!js` tags via YAML AST; unloading the plugin cleanly restores original `ctx.skills` method descriptors. Per-workspace override UX, source grouping, malformed skill diagnostics, and MCP failure remediation hints draw partial inspiration from `zai-org/ZCode`. See [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) and [LICENSE](../../LICENSE).

<img alt="01" src="../assets/route-01.svg" width="100%" />

## Core Architecture

| Layer | Core Modules | Responsibilities |
| --- | --- | --- |
| **Policy & Parsing Core** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | Cross-platform canonical paths & `fs:<baseDir>:<name>` skill keys, exact & longest-ancestor workspace override resolution, DSH `SKILL.md` YAML frontmatter validation/diagnostics, MCP validation, secret redaction (preserving `${credential:...}`), failure classification, and `mcpServers` JSON import |
| **Host Skill Governance** | `src/host/skill-manager.ts` + `store.ts` | Wraps `ctx.skills.snapshot`/`list`/`get` via `ctx.effect` and triggers `control.invalidate()` via an empty sync provider; discovers project/user `.dsh/skills`, `.agents/skills`, and bundled preset skills; enforces `lstat`-verified symlink/junction-safe uninstall and atomic JSON persistence |
| **MCP Bridge & Live Probe** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | Unifies `mcp-manager` managed servers and standalone `@deepseek-ai/dsh-mcp-client` rows in `cordis.patch.yml`; runs a 3-tier probe (`mcpManager.probe` → `dsh-mcp-client` → native JSON-RPC 2.0 HTTP JSON/SSE + Stdio with paginated `tools/list`) |
| **Dual Settings Pages & Command** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | Mounts **Skills** (`order: 24`) and **MCP Servers** (`order: 25`) in Settings navigation over owner-guarded `dshSkillManager` Typert RPC, paired with `/skill-manager` quick diagnostics |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## Installation & Usage

### Requirements

| Dependency | Requirement | Notes |
| --- | --- | --- |
| <img alt="DSH" src="../assets/logo-dsh.png" width="16" height="16" align="absmiddle" /> DeepSeek Harness | `>= 0.2.2-rc.1 < 0.3.0` | Compatible with CLI, Web, and Desktop clients |
| Node.js | `>= 24.0.0` | Native ESM runtime and bundling |
| [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch) (Recommended) | — | Pairs cleanly with deferred on-demand MCP tool loading |

### Install the Plugin

Download the latest `dsh-skill-manager-0.1.0.tgz` from [Releases](https://github.com/DDNdles/dsh-skill-manager/releases), or build and pack from source:

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
```

**Option 1: CLI / Web profile**

```bash
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
node scripts/verify-profile.mjs --profile web
```

**Option 2: Desktop client**

Choose the `.tgz` package in **Settings → Plugins → Install from file**, or install via the bundled CLI while Desktop is closed and restart:

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "$env:USERPROFILE\.dsh\plugin-cache\dsh-skill-manager-0.1.0.tgz"
node scripts/verify-profile.mjs --profile desktop
```

After restarting DSH:
1. Open **Settings → Skills**: switch between **Global Defaults** and any workspace, toggle skills per repository, reset workspace overrides, create a new `SKILL.md`, inspect skill contents/files, or uninstall safely.
2. Open **Settings → MCP Servers**: inspect live connection status and tool counts across managed and standalone MCP servers, click **Test All** or probe individual/draft configs, add/edit/toggle/restart/uninstall servers, or import `{ "mcpServers": { ... } }` JSON snippets.
3. Run `/skill-manager status`, `/skill-manager skills`, `/skill-manager mcp`, or `/skill-manager probe [name]` in any session for quick inspection.

<img alt="03" src="../assets/route-03.svg" width="100%" />

## Capabilities & UI

| Surface / Capability | Location | Highlights |
| --- | --- | --- |
| **Per-Workspace Skill Overrides** | Settings → Skills | Syncs DSH workspaces and supports custom directories; maintains independent `inherit / enabled / disabled` overrides per workspace with longest-ancestor matching and one-click reset |
| **Symlink-Safe Uninstall & Creation** | Settings → Skills | Inline two-step uninstall for user/project skills; detects symlinks and Windows NTFS Junctions and unlinks only the pointer without deleting target folders; built-in `SKILL.md` authoring form |
| **Diagnostics & Shadow Detection** | Settings → Skills | Flags missing frontmatter, invalid kebab-case names, legacy keys, and YAML errors, plus highlights lower-precedence skills shadowed by same-name entries |
| **Unified MCP Control Plane** | Settings → MCP Servers | Manages `mcp-manager`, plugin-registered, and standalone `cordis.patch.yml` (`dsh-mcp-client`) entries in one place; masks sensitive headers/env while keeping `${credential:...}` readable |
| **Multi-Transport Live Probe** | Settings → MCP Servers | One-click single, draft, or bulk connectivity testing over Streamable HTTP (JSON & SSE) and Stdio; displays latency, discovered tools, and categorized troubleshooting hints (auth 401/403, timeout, refused, ENOENT, protocol) |
| **JSON Snippet Batch Import** | Settings → MCP Servers | Paste standard `{ "mcpServers": { ... } }` JSON blocks to import multiple HTTP or Stdio servers with pre-save connectivity verification |

<img alt="04" src="../assets/route-04.svg" width="100%" />

## Ecosystem

`dsh-skill-manager` works seamlessly alongside native DSH features and community plugins such as [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch), [`dsh-workflow`](https://github.com/DDNdles/dsh-workflow), and [`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact):

- **With `dsh-toolsearch`**: Manage, toggle, and probe any number of MCP servers in `dsh-skill-manager` while letting `dsh-toolsearch` defer `mcp__*` schemas on demand to keep initial prompt tokens minimal. Settings pages align consecutively at `order: 24 / 25 / 26`.
- **With symlinked / multi-repo skill libraries**: Keep shared skills linked into `~/.dsh/skills` while toggling them independently per workspace and safely unlinking without risking source directories.

<img alt="05" src="../assets/route-05.svg" width="100%" />

## Repository Layout

```text
dsh-skill-manager/
├── src/
│   ├── core/                     # Pure domain logic: types, workspace policy, SKILL.md frontmatter parser, MCP validation
│   ├── host/                     # Cordis entry, atomic store, ctx.skills governance, MCP bridge, 3-tier probe, RPC & command
│   └── client/                   # Dual native Settings pages (SkillsSettingsPage / McpSettingsPage), DSH styles & i18n
├── locale/                       # 8 DSH UI locales (zh / en / ja / de / es / fr / pt / ru)
├── docs/                         # DSH plugin detail docs & vector previews (DETAIL.zh.md / DETAIL.md / preview*.svg)
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 test suites (policy, validation, symlink/workspace skills, live HTTP/SSE/Stdio probe, tarball boot)
```

<details>
<summary>Expand to view /skill-manager commands and dshSkillManager RPC endpoints</summary>

| Entry | Kind | Purpose |
| --- | --- | --- |
| `/skill-manager status` | Slash command | Summarize active workspace enabled/disabled skills, override counts, and MCP health |
| `/skill-manager skills` | Slash command | List effective enabled and disabled skills in the current working directory |
| `/skill-manager mcp` | Slash command | List all managed and standalone MCP servers with live tool counts |
| `/skill-manager probe [name]` | Slash command | Run live connectivity probes against one or all MCP servers |
| `dshSkillManager/*` | Typert RPC | Exposes `listSkills`, `skillDetail`, `toggleSkill`, `uninstallSkill`, `listMcp`, `probeMcp`, `probeAllMcp`, and unified `call` (owner-only auth on all mutations) |

</details>
