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
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a> ·
  <strong>Deutsch</strong> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.pt.md">Português</a> ·
  <a href="README.ru.md">Русский</a>
</p>
<p>
  <a href="#kernarchitektur">01 Architektur</a> &nbsp;&nbsp;
  <a href="#installation--verwendung">02 Installation</a> &nbsp;&nbsp;
  <a href="#funktionen--oberfläche">03 Funktionen</a> &nbsp;&nbsp;
  <a href="#ökosystem">04 Ökosystem</a> &nbsp;&nbsp;
  <a href="#repository-struktur">05 Struktur</a>
</p>
</div>

Ein **Skills- und MCP-Server-Verwaltungsplugin** für **DeepSeek Harness (DSH)**. Es ergänzt die DSH-Einstellungen um zwei native Seiten — **Einstellungen → Skills** und **Einstellungen → MCP-Server** — mit arbeitsbereichsspezifischer Skill-Aktivierung/-Deaktivierung, symlink-sicherer Deinstallation, `SKILL.md`-Diagnose sowie Live-Konnektivitätsprüfungen für Streamable HTTP (JSON & SSE) und Stdio.

<p align="center">
  <img alt="Vorschau der Skills- und MCP-Einstellungsseiten" src="../../docs/preview.svg" width="100%" />
</p>

> **Designgrenzen & Danksagung**: Null Host-Patches und höchste Sicherheit — die Oberfläche nutzt ausschließlich native DSH `--dsw-alias-*`-Tokens (Hell-/Dunkelmodus); beim Deinstallieren von Symlinks oder Windows-NTFS-Junctions wird nur der Link entfernt, niemals das Zielverzeichnis; `cordis.patch.yml` wird per YAML-AST unter Erhalt von Kommentaren und `!!js`-Tags bearbeitet. Teile der Workspace-Override-Logik, Diagnose und MCP-Fehlerhinweise sind von `zai-org/ZCode` inspiriert (Details in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) und [LICENSE](../../LICENSE)).

<img alt="01" src="../assets/route-01.svg" width="100%" />

## Kernarchitektur

| Ebene | Kernmodule | Aufgaben |
| --- | --- | --- |
| **Policy & Parsing** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | Plattformübergreifende Pfadnormalisierung, `fs:<baseDir>:<name>`-Schlüssel, Workspace-Override-Auflösung, `SKILL.md`-Validierung, Secret-Maskierung (mit `${credential:...}`-Erhalt), Fehlerklassifizierung und JSON-Import |
| **Host-Skill-Steuerung** | `src/host/skill-manager.ts` + `store.ts` | Kapselt `ctx.skills.snapshot`/`list`/`get` über `ctx.effect`, invalidiert per Sync-Provider, scannt `.dsh/skills` / `.agents/skills` / Presets und schützt Symlinks/Junctions über `lstat` |
| **MCP-Bridge & Live-Probe** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | Vereint `mcp-manager`-Einträge und eigenständige `dsh-mcp-client`-Zeilen aus `cordis.patch.yml`; 3-stufige Prüfung (`mcpManager.probe` → `dsh-mcp-client` → natives JSON-RPC 2.0 HTTP JSON/SSE + Stdio) |
| **Zwei Einstellungsseiten & Befehl** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | Registriert **Skills** (`order: 24`) und **MCP-Server** (`order: 25`), abgesichert durch Owner-Prüfung im `dshSkillManager`-RPC, ergänzt um `/skill-manager` |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## Installation & Verwendung

Laden Sie `dsh-skill-manager-0.1.0.tgz` aus [Releases](https://github.com/DDNdles/dsh-skill-manager/releases) oder bauen Sie das Paket selbst:

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
```

In der Desktop-App wählen Sie die `.tgz`-Datei unter **Einstellungen → Plugins → Aus Datei installieren** oder nutzen die mitgelieferte CLI für `--profile desktop`.

<img alt="03" src="../assets/route-03.svg" width="100%" />

## Funktionen & Oberfläche

| Bereich | Ort | Merkmale |
| --- | --- | --- |
| **Workspace-Skill-Overrides** | Einstellungen → Skills | Unabhängiges `inherit / enabled / disabled` pro Repository, benutzerdefinierte Ordner und Ein-Klick-Reset |
| **Sicheres Deinstallieren & Erstellen** | Einstellungen → Skills | Zweistufige Bestätigung, Symlink-/Junction-Schutz und integrierter `SKILL.md`-Assistent |
| **Diagnose & Shadowing** | Einstellungen → Skills | Meldet fehlerhaftes Frontmatter, ungültige Namen und überlagerte Skills |
| **Einheitliche MCP-Verwaltung** | Einstellungen → MCP-Server | Verwaltet `mcp-manager`, Plugin-Server und eigenständige `cordis.patch.yml`-Einträge inkl. JSON-Import |
| **Live-Konnektivitätsprobe** | Einstellungen → MCP-Server | Einzel-, Entwurfs- und Sammeltest für HTTP (JSON/SSE) und Stdio mit Latenz, Tool-Liste und Fehlerhinweisen |

<img alt="04" src="../assets/route-04.svg" width="100%" />

## Ökosystem

Harmoniert ideal mit [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch), [`dsh-workflow`](https://github.com/DDNdles/dsh-workflow) und [`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact): Verwalten und testen Sie beliebig viele MCP-Server in `dsh-skill-manager`, während `dsh-toolsearch` deren Schemas erst bei Bedarf lädt.

<img alt="05" src="../assets/route-05.svg" width="100%" />

## Repository-Struktur

```text
dsh-skill-manager/
├── src/{core,host,client}/       # Domänenlogik, Cordis-Hostdienste, zwei native Einstellungsseiten
├── locale/                       # 8 DSH-Sprachpakete (zh / en / ja / de / es / fr / pt / ru)
├── docs/                         # Plugin-Detaildokumentation & SVG-Vorschauen
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 Test-Suites inkl. Symlink-Schutz, HTTP/SSE/Stdio-Probe & Tarball-Boot
```
