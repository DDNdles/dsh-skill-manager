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
  <a href="README.fr.md">Français</a> ·
  <strong>Português</strong> ·
  <a href="README.ru.md">Русский</a>
</p>
<p>
  <a href="#arquitetura-principal">01 Arquitetura</a> &nbsp;&nbsp;
  <a href="#instalação-e-uso">02 Instalação</a> &nbsp;&nbsp;
  <a href="#recursos-e-interface">03 Recursos</a> &nbsp;&nbsp;
  <a href="#ecossistema">04 Ecossistema</a> &nbsp;&nbsp;
  <a href="#estrutura-do-repositório">05 Estrutura</a>
</p>
</div>

Um **plugin de gerenciamento de Skills e servidores MCP** para o **DeepSeek Harness (DSH)**. Adiciona duas páginas nativas em Configurações — **Configurações → Skills** e **Configurações → Servidores MCP** — com ativação/desativação independente por workspace, desinstalação segura para links simbólicos, diagnóstico de `SKILL.md` inválidos e teste de conectividade MCP em tempo real para Streamable HTTP (JSON/SSE) e Stdio.

<p align="center">
  <img alt="Prévia das páginas de Configurações de Skills e MCP" src="../../docs/preview.svg" width="100%" />
</p>

> **Limites de design e créditos**: Zero patches no host e foco em segurança — a UI utiliza tokens nativos `--dsw-alias-*` do DSH nos temas claro e escuro; desinstalar links simbólicos ou Windows NTFS Junctions remove apenas o ponteiro sem tocar nos arquivos de destino; edições em `cordis.patch.yml` preservam comentários e tags `!!js` via YAML AST. Parte da UX de overrides por workspace, diagnósticos e dicas de erro MCP foi inspirada no `zai-org/ZCode` (veja [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) e [LICENSE](../../LICENSE)).

<img alt="01" src="../assets/route-01.svg" width="100%" />

## Arquitetura principal

| Camada | Módulos principais | Responsabilidades |
| --- | --- | --- |
| **Política e parsing** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | Normalização multiplataforma de caminhos, chaves `fs:<baseDir>:<name>`, resolução de overrides por workspace, validação de `SKILL.md`, mascaramento de segredos (`${credential:...}` preservado), classificação de falhas e importação JSON |
| **Governança de Skills** | `src/host/skill-manager.ts` + `store.ts` | Envolve `ctx.skills.snapshot`/`list`/`get` via `ctx.effect`, invalida em tempo real, descobre `.dsh/skills` / `.agents/skills` / presets e protege symlinks com `lstat` |
| **Ponte MCP e sonda ao vivo** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | Unifica `mcp-manager` e entradas standalone `dsh-mcp-client` em `cordis.patch.yml`; sonda em 3 camadas até JSON-RPC 2.0 direto (HTTP JSON/SSE e Stdio) |
| **Duas páginas nativas e comando** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | Registra **Skills** (`order: 24`) e **Servidores MCP** (`order: 25`), RPC `dshSkillManager` restrito ao owner e comando `/skill-manager` |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## Instalação e uso

Baixe `dsh-skill-manager-0.1.0.tgz` em [Releases](https://github.com/DDNdles/dsh-skill-manager/releases) ou compile a partir do código-fonte:

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
```

No Desktop, selecione o `.tgz` em **Configurações → Plugins → Instalar de arquivo** ou use o CLI embutido com `--profile desktop`.

<img alt="03" src="../assets/route-03.svg" width="100%" />

## Recursos e interface

| Recurso | Local | Destaques |
| --- | --- | --- |
| **Controle por workspace** | Configurações → Skills | Overrides `inherit / enabled / disabled` independentes por repositório, diretórios personalizados e reset em um clique |
| **Desinstalação segura e criação** | Configurações → Skills | Confirmação em duas etapas, proteção contra exclusão de destino de symlink/junction e formulário `SKILL.md` |
| **Diagnóstico e sombreamento** | Configurações → Skills | Destaca frontmatter inválido, nomes incorretos e skills sombreados por precedência |
| **Gestão MCP unificada** | Configurações → Servidores MCP | Gerencia `mcp-manager`, plugins e `cordis.patch.yml` com importação JSON `{ "mcpServers": { ... } }` |
| **Sonda de conectividade ao vivo** | Configurações → Servidores MCP | Teste unitário, rascunho ou em lote (HTTP JSON/SSE e Stdio) com latência, ferramentas e orientações de correção |

<img alt="04" src="../assets/route-04.svg" width="100%" />

## Ecossistema

Trabalha em conjunto com [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch), [`dsh-workflow`](https://github.com/DDNdles/dsh-workflow) e [`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact): gerencie e teste seus servidores MCP aqui enquanto o `dsh-toolsearch` carrega seus schemas sob demanda.

<img alt="05" src="../assets/route-05.svg" width="100%" />

## Estrutura do repositório

```text
dsh-skill-manager/
├── src/{core,host,client}/       # Domínio puro, serviços Cordis no host e duas páginas nativas de Configurações
├── locale/                       # 8 idiomas de interface DSH (zh / en / ja / de / es / fr / pt / ru)
├── docs/                         # Documentação detalhada e prévias vetoriais
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 suítes (políticas, validação, symlinks, sondas HTTP/SSE/Stdio e boot do tarball)
```
