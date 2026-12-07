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
  <strong>Español</strong> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.pt.md">Português</a> ·
  <a href="README.ru.md">Русский</a>
</p>
<p>
  <a href="#arquitectura-principal">01 Arquitectura</a> &nbsp;&nbsp;
  <a href="#instalación-y-uso">02 Instalación</a> &nbsp;&nbsp;
  <a href="#capacidades-e-interfaz">03 Capacidades</a> &nbsp;&nbsp;
  <a href="#ecosistema">04 Ecosistema</a> &nbsp;&nbsp;
  <a href="#estructura-del-repositorio">05 Estructura</a>
</p>
</div>

Un **plugin de gestión de Skills y servidores MCP** para **DeepSeek Harness (DSH)**. Añade dos páginas nativas dedicadas dentro de Configuración — **Configuración → Skills** y **Configuración → Servidores MCP** — con activación/desactivación independiente por espacio de trabajo, desinstalación segura para enlaces simbólicos, diagnóstico de `SKILL.md` malformados y pruebas de conectividad MCP en vivo sobre Streamable HTTP (JSON/SSE) y Stdio.

<p align="center">
  <img alt="Vista previa de Configuración de Skills y MCP" src="../../docs/preview.svg" width="100%" />
</p>

> **Límites de diseño y atribución**: Cero parches al host y seguridad ante todo — la interfaz utiliza los tokens nativos `--dsw-alias-*` de DSH en modo claro y oscuro; desinstalar enlaces simbólicos o Windows NTFS Junctions elimina únicamente el enlace sin tocar el directorio destino; la edición de `cordis.patch.yml` preserva comentarios y etiquetas `!!js` mediante YAML AST. Parte de la gestión por espacio de trabajo, diagnósticos y guías de error MCP se inspira en `zai-org/ZCode` (véase [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) y [LICENSE](../../LICENSE)).

<img alt="01" src="../assets/route-01.svg" width="100%" />

## Arquitectura principal

| Capa | Módulos clave | Responsabilidades |
| --- | --- | --- |
| **Políticas y análisis** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | Normalización de rutas multiplataforma, claves `fs:<baseDir>:<name>`, precedencia por workspace, validación YAML de `SKILL.md`, enmascarado de secretos (preservando `${credential:...}`), clasificación de fallos e importación JSON |
| **Gobierno de Skills** | `src/host/skill-manager.ts` + `store.ts` | Envuelve `ctx.skills.snapshot`/`list`/`get` vía `ctx.effect`, invalida el registro en vivo, descubre `.dsh/skills` / `.agents/skills` / presets y protege symlinks con `lstat` |
| **Puente MCP y sonda en vivo** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | Unifica servidores gestionados (`mcp-manager`) y entradas independientes (`dsh-mcp-client`) en `cordis.patch.yml`; sonda de 3 niveles hasta JSON-RPC 2.0 directo (HTTP JSON/SSE y Stdio) |
| **Páginas nativas y comando** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | Monta **Skills** (`order: 24`) y **Servidores MCP** (`order: 25`), RPC `dshSkillManager` protegido para propietario y comando `/skill-manager` |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## Instalación y uso

Descarga `dsh-skill-manager-0.1.0.tgz` desde [Releases](https://github.com/DDNdles/dsh-skill-manager/releases) o compila desde el código fuente:

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
```

En la aplicación Desktop, selecciona el archivo `.tgz` desde **Configuración → Plugins → Instalar desde archivo** o usa el CLI integrado con `--profile desktop`.

<img alt="03" src="../assets/route-03.svg" width="100%" />

## Capacidades e interfaz

| Capacidad | Ubicación | Destacado |
| --- | --- | --- |
| **Control por espacio de trabajo** | Configuración → Skills | Sobrescrituras independientes `inherit / enabled / disabled` por repositorio, carpetas personalizadas y reinicio rápido |
| **Desinstalación segura y creación** | Configuración → Skills | Confirmación en dos pasos, protección de symlinks/junctions y formulario para crear `SKILL.md` |
| **Diagnóstico y sombreado** | Configuración → Skills | Detecta frontmatter inválido, nombres incorrectos y colisiones de precedencia |
| **Gestión MCP unificada** | Configuración → Servidores MCP | Gestiona entradas de `mcp-manager`, plugins y `cordis.patch.yml` e importa JSON `{ "mcpServers": { ... } }` |
| **Sonda de conectividad en vivo** | Configuración → Servidores MCP | Pruebas individuales, de borrador o en lote (HTTP JSON/SSE y Stdio) con latencia, herramientas y pistas de solución |

<img alt="04" src="../assets/route-04.svg" width="100%" />

## Ecosistema

Complementa a [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch), [`dsh-workflow`](https://github.com/DDNdles/dsh-workflow) y [`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact): administra y prueba tus servidores MCP aquí mientras `dsh-toolsearch` carga sus esquemas bajo demanda.

<img alt="05" src="../assets/route-05.svg" width="100%" />

## Estructura del repositorio

```text
dsh-skill-manager/
├── src/{core,host,client}/       # Dominio puro, servicios Cordis en host y dos páginas nativas de Configuración
├── locale/                       # 8 idiomas de interfaz DSH (zh / en / ja / de / es / fr / pt / ru)
├── docs/                         # Documentación de detalle y vistas previas vectoriales
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 suites (políticas, validación, symlinks, sondas HTTP/SSE/Stdio y arranque del tarball)
```
