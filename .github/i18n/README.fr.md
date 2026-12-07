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
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.es.md">Español</a> ·
  <strong>Français</strong> ·
  <a href="README.pt.md">Português</a> ·
  <a href="README.ru.md">Русский</a>
</p>
<p>
  <a href="#architecture-principale">01 Architecture</a> &nbsp;&nbsp;
  <a href="#installation-et-utilisation">02 Installation</a> &nbsp;&nbsp;
  <a href="#capacités-et-interface">03 Capacités</a> &nbsp;&nbsp;
  <a href="#écosystème">04 Écosystème</a> &nbsp;&nbsp;
  <a href="#structure-du-dépôt">05 Structure</a>
</p>
</div>

Un **plugin de gestion des Skills et serveurs MCP** pour **DeepSeek Harness (DSH)**. Il ajoute deux pages natives dans les Paramètres — **Paramètres → Skills** et **Paramètres → Serveurs MCP** — offrant l'activation/désactivation indépendante par espace de travail, la désinstallation sécurisée pour les liens symboliques, le diagnostic des `SKILL.md` invalides et le test de connectivité MCP en direct (Streamable HTTP JSON/SSE et Stdio).

<p align="center">
  <img alt="Aperçu des paramètres Skills et MCP" src="../../docs/preview.svg" width="100%" />
</p>

> **Limites de conception et crédits** : Zéro patch hôte et sécurité prioritaire — l'interface reprend les jetons natifs `--dsw-alias-*` de DSH en thèmes clair et sombre ; la désinstallation d'un lien symbolique ou d'une jonction NTFS Windows supprime uniquement le lien sans toucher au dossier cible ; l'édition de `cordis.patch.yml` préserve les commentaires et balises `!!js` via l'AST YAML. Une partie des surcharges par espace de travail, des diagnostics et des conseils d'erreur MCP s'inspire de `zai-org/ZCode` (voir [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) et [LICENSE](../../LICENSE)).

<img alt="01" src="../assets/route-01.svg" width="100%" />

## Architecture principale

| Couche | Modules clés | Responsabilités |
| --- | --- | --- |
| **Politiques & analyse** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | Normalisation de chemins, clés `fs:<baseDir>:<name>`, résolution des surcharges par workspace, validation YAML de `SKILL.md`, masquage des secrets (`${credential:...}` préservé), classification des erreurs et import JSON |
| **Gouvernance des Skills** | `src/host/skill-manager.ts` + `store.ts` | Enveloppe `ctx.skills.snapshot`/`list`/`get` via `ctx.effect`, invalide le registre à chaud, explore `.dsh/skills` / `.agents/skills` / presets et protège les symlinks via `lstat` |
| **Pont MCP & sonde en direct** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | Unifie `mcp-manager` et les entrées autonomes `dsh-mcp-client` de `cordis.patch.yml` ; sonde en 3 niveaux jusqu'au JSON-RPC 2.0 direct (HTTP JSON/SSE et Stdio) |
| **Pages natives & commande** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | Enregistre **Skills** (`order: 24`) et **Serveurs MCP** (`order: 25`), RPC `dshSkillManager` protégé propriétaire et commande `/skill-manager` |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## Installation et utilisation

Téléchargez `dsh-skill-manager-0.1.0.tgz` depuis [Releases](https://github.com/DDNdles/dsh-skill-manager/releases) ou compilez depuis les sources :

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
```

Sur Desktop, choisissez le fichier `.tgz` dans **Paramètres → Plugins → Installer depuis un fichier** ou utilisez le CLI intégré avec `--profile desktop`.

<img alt="03" src="../assets/route-03.svg" width="100%" />

## Capacités et interface

| Capacité | Emplacement | Points clés |
| --- | --- | --- |
| **Surcharges par workspace** | Paramètres → Skills | États `inherit / enabled / disabled` indépendants par dépôt, dossiers personnalisés et réinitialisation en un clic |
| **Désinstallation sûre & création** | Paramètres → Skills | Confirmation en deux étapes, protection symlink/junction et formulaire de création `SKILL.md` |
| **Diagnostics & masquage** | Paramètres → Skills | Signale les frontmatters cassés, noms invalides et skills masqués par priorité |
| **Gestion MCP unifiée** | Paramètres → Serveurs MCP | Gère `mcp-manager`, plugins et `cordis.patch.yml` avec import JSON `{ "mcpServers": { ... } }` |
| **Sonde de connectivité** | Paramètres → Serveurs MCP | Test unitaire, brouillon ou global (HTTP JSON/SSE et Stdio) avec latence, outils découverts et conseils de dépannage |

<img alt="04" src="../assets/route-04.svg" width="100%" />

## Écosystème

Fonctionne en synergie avec [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch), [`dsh-workflow`](https://github.com/DDNdles/dsh-workflow) et [`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact) : gérez et testez vos serveurs MCP ici pendant que `dsh-toolsearch` charge leurs schémas à la demande.

<img alt="05" src="../assets/route-05.svg" width="100%" />

## Structure du dépôt

```text
dsh-skill-manager/
├── src/{core,host,client}/       # Domaine pur, services Cordis hôte et deux pages natives de Paramètres
├── locale/                       # 8 langues d'interface DSH (zh / en / ja / de / es / fr / pt / ru)
├── docs/                         # Documentation détaillée et aperçus vectoriels
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 suites (politiques, validation, symlinks, sondes HTTP/SSE/Stdio, démarrage tarball)
```
