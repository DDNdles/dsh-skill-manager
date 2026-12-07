<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero.svg" />
  <img alt="dsh-skill-manager" src=".github/assets/hero.svg" width="100%" />
</picture>
<p>
  <a href="LICENSE"><img alt="License Apache-2.0" src="https://img.shields.io/badge/license-Apache_2.0-3A7BE0?style=flat-square&labelColor=24292F" /></a>
  <a href="package.json"><img alt="Node >=24" src="https://img.shields.io/badge/node-%E2%89%A524-3A7BE0?style=flat-square&labelColor=24292F&logo=node.js&logoColor=white" /></a>
  <a href="package.json"><img alt="DSH 0.2.x" src="https://img.shields.io/badge/dsh-0.2.x-3A7BE0?style=flat-square&labelColor=24292F" /></a>
  <a href="src/host/skill-manager.ts"><img alt="TypeScript 5.9" src="https://img.shields.io/badge/typescript-5.9-3A7BE0?style=flat-square&labelColor=24292F&logo=typescript&logoColor=white" /></a>
  <a href="src/core/policy.ts"><img alt="Per-Workspace Skills" src="https://img.shields.io/badge/skills-per--workspace-3A7BE0?style=flat-square&labelColor=24292F" /></a>
</p>
<p>
  <img alt="DeepSeek Harness" src=".github/assets/logo-dsh.png" width="22" height="22" align="absmiddle" />
  &nbsp;<strong>DeepSeek Harness</strong>
</p>
<p>
  <strong>简体中文</strong> ·
  <a href=".github/i18n/README.en.md">English</a> ·
  <a href=".github/i18n/README.ja.md">日本語</a> ·
  <a href=".github/i18n/README.de.md">Deutsch</a> ·
  <a href=".github/i18n/README.es.md">Español</a> ·
  <a href=".github/i18n/README.fr.md">Français</a> ·
  <a href=".github/i18n/README.pt.md">Português</a> ·
  <a href=".github/i18n/README.ru.md">Русский</a>
</p>
<p>
  <a href="#核心架构">01 核心架构</a> &nbsp;&nbsp;
  <a href="#安装与使用">02 安装与使用</a> &nbsp;&nbsp;
  <a href="#能力与界面">03 能力与界面</a> &nbsp;&nbsp;
  <a href="#生态联动">04 生态联动</a> &nbsp;&nbsp;
  <a href="#仓库结构">05 仓库结构</a>
</p>
</div>

面向 **DeepSeek Harness (DSH)** 的**技能（Skills）与 MCP 服务器管理插件**。在 DSH 设置页中原生提供两个独立页面——**设置 → 技能**与**设置 → MCP 服务器**，支持按工作区独立启用/禁用技能、软链安全的二次确认卸载、畸形 `SKILL.md` 诊断、以及针对 Streamable HTTP（JSON / SSE）与 Stdio 的 MCP 实时连通性探活与统一纳管。

<p align="center">
  <img alt="技能与 MCP 设置双页预览" src="docs/preview.zh.svg" width="100%" />
</p>

> **设计边界与致谢**：插件坚持零宿主补丁与安全第一原则——前端全部采用 DSH 原生 `--dsw-alias-*` 语义色板与明暗主题，卸载软链接或 Windows NTFS Junction 技能时仅解除链接而绝不触碰源目录，编辑 `cordis.patch.yml` 时通过 YAML AST 完整保留注释与 `!!js` 标签，卸载插件即恢复 `ctx.skills` 原生方法描述符。分工作区覆盖语义、来源分组、畸形技能诊断与 MCP 故障分类提示部分参照 `zai-org/ZCode` 适配，完整归属见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [LICENSE](LICENSE)。

<img alt="01" src=".github/assets/route-01.svg" width="100%" />

## 核心架构

| 层级 | 核心组件 | 职责说明 |
| --- | --- | --- |
| **策略与解析引擎** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | 跨平台规范路径与 `fs:<baseDir>:<name>` 技能键、工作区精确/祖先前缀覆盖解析、`SKILL.md` 前置 YAML 校验与诊断、MCP 命名/敏感头脱敏（保留 `${credential:...}`）、故障分类与 `mcpServers` JSON 导入 |
| **技能宿主治理** | `src/host/skill-manager.ts` + `store.ts` | 通过 `ctx.effect` 无损包覆 `ctx.skills.snapshot`/`list`/`get` 并注册空同步 Provider 触发 `control.invalidate()`；扫描全局与项目 `.dsh/skills` / `.agents/skills` 及内置预设技能；内置 `lstat` 软链/Junction 保护卸载与原子状态落盘 |
| **MCP 桥接与探活** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | 统一纳管 `mcp-manager` 托管服务器与 `cordis.patch.yml` 独立 `@deepseek-ai/dsh-mcp-client` 条目（如 Magpie）；三级探活链（`mcpManager.probe` → `dsh-mcp-client` → 原生 JSON-RPC 2.0 HTTP JSON/SSE + Stdio 分页 `tools/list`） |
| **原生双设置页与命令** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | 在原生设置左侧导航注册「技能（order 24）」与「MCP 服务器（order 25）」两页，经 `dshSkillManager` Typert RPC 通讯并校验会话 Owner 权限，辅以 `/skill-manager` 快捷命令 |

<img alt="02" src=".github/assets/route-02.svg" width="100%" />

## 安装与使用

### 运行要求

| 依赖 | 要求 | 说明 |
| --- | --- | --- |
| <img alt="DSH" src=".github/assets/logo-dsh.png" width="16" height="16" align="absmiddle" /> DeepSeek Harness | `>= 0.2.2-rc.1 < 0.3.0` | 同时兼容 CLI、Web 与 Desktop 客户端 |
| Node.js | `>= 24.0.0` | 原生 ESM 运行时与构建打包 |
| [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch)（推荐搭配） | — | 管理 MCP 与按需延迟加载 MCP 工具完美互补 |

### 安装插件

可直接从 [Releases](https://github.com/DDNdles/dsh-skill-manager/releases) 下载最新 `dsh-skill-manager-0.1.0.tgz`，或从源码自行构建打包：

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
```

**方式一：CLI / Web profile 安装**

```bash
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
node scripts/verify-profile.mjs --profile web
```

**方式二：Desktop 客户端安装**

在客户端 **设置 → 插件 → 从文件安装** 中选择 `.tgz` 包，或在客户端退出后使用内置 CLI 安装并重启：

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "$env:USERPROFILE\.dsh\plugin-cache\dsh-skill-manager-0.1.0.tgz"
node scripts/verify-profile.mjs --profile desktop
```

安装重启后即刻自动生效：
1. 打开 **设置 → 技能**：顶部切换「全局默认」或任意工作区，单独开启/关闭技能、重置工作区覆盖、新建 `SKILL.md`、展开查看详情与目录文件、或安全卸载技能。
2. 打开 **设置 → MCP 服务器**：查看全部托管与独立 MCP 实时连接状态与工具数，一键「检测全部连通」或逐台探活、保存前草稿测连、增改删/启停/重启服务器、或通过 JSON 片段批量导入。
3. 在对话中输入 `/skill-manager status`、`/skill-manager skills`、`/skill-manager mcp` 或 `/skill-manager probe [name]` 随时快捷排查。

<img alt="03" src=".github/assets/route-03.svg" width="100%" />

## 能力与界面

| 界面 / 能力 | 位置 | 特性说明 |
| --- | --- | --- |
| **分工作区技能控制** | 设置 → 技能 | 自动同步 DSH 工作区列表并支持添加自定义目录；每个工作区独立维护「继承全局 / 强制启用 / 强制禁用」三态覆盖，支持按祖先目录匹配与一键重置 |
| **软链安全卸载与新建** | 设置 → 技能 | 针对全局/项目技能提供行内二次确认卸载；遇到符号链接或 Windows Junction 时明确标注并仅移除链接本身，绝不删除源目录；内置 `SKILL.md` 创建表单 |
| **畸形技能与遮蔽诊断** | 设置 → 技能 | 实时检测缺失 frontmatter、非法 kebab-case 名称、废弃字段与 YAML 语法错误，并提示同名高优先级技能遮蔽（Shadowed）来源 |
| **统一 MCP 视图与编辑** | 设置 → MCP 服务器 | 同屏纳管 `mcp-manager` 托管条目、插件注册条目与 `cordis.patch.yml` 独立 `dsh-mcp-client` 条目；敏感 Header/Env 自动脱敏并完整保留 `${credential:...}` |
| **多传输实时连通探针** | 设置 → MCP 服务器 | 一键单台或全量探活，兼容 Streamable HTTP（JSON 与 `text/event-stream` SSE）及 Stdio 子进程，展示握手耗时、发现工具列表与分类排障建议（401 鉴权 / 超时 / 拒连 / ENOENT / 协议错误） |
| **JSON 片段批量导入** | 设置 → MCP 服务器 | 直接粘贴标准 `{ "mcpServers": { ... } }` 配置片段批量导入 HTTP 或 Stdio 服务器，并支持在写入前点击「测连草稿」验证可用性 |

<img alt="04" src=".github/assets/route-04.svg" width="100%" />

## 生态联动

`dsh-skill-manager` 与 DSH 原生能力及其他社区插件（如 [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch)、[`dsh-workflow`](https://github.com/DDNdles/dsh-workflow)、[`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact)）**天然互补**：

- **搭配 `dsh-toolsearch` 使用**：在 `dsh-skill-manager` 中自由接入、探活与启停多台 MCP 服务器，同时由 `dsh-toolsearch` 将所有 `mcp__*` 工具按需延迟加载，兼得丰富能力与低 Token 开销；两插件在设置页依次排布于 `order: 24 / 25 / 26`，视觉风格完全统一。
- **搭配多仓库 / Magpie 软链技能生态使用**：将通用技能集中维护并通过软链/Junction 挂入 `~/.dsh/skills` 时，可为不同项目工作区独立开启或屏蔽特定技能，需要移除链接时也完全不用担心误删源仓库。

<img alt="05" src=".github/assets/route-05.svg" width="100%" />

## 仓库结构

```text
dsh-skill-manager/
├── src/
│   ├── core/                     # 纯领域模块：类型定义、工作区覆盖策略、SKILL.md 前置解析、MCP 校验与故障分类
│   ├── host/                     # Cordis 宿主入口、状态原子存储、ctx.skills 治理、MCP 桥接、三级连通探针、RPC 与命令
│   └── client/                   # 双原生设置页（SkillsSettingsPage / McpSettingsPage）、DSH 样式表与 RPC/多语言封装
├── locale/                       # 8 门 DSH 界面语言包（zh / en / ja / de / es / fr / pt / ru）
├── docs/                         # DSH 插件详情页文档与矢量预览图（DETAIL.zh.md / DETAIL.md / preview*.svg）
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 个测试套件（策略、校验、真实目录与软链卸载、真实 HTTP/SSE/Stdio 探活、打包激活校验）
```

<details>
<summary>展开查看 /skill-manager 命令与 dshSkillManager RPC 端点一览</summary>

| 入口 | 类型 | 作用 |
| --- | --- | --- |
| `/skill-manager status` | Slash 命令 | 汇总当前工作区已启用/禁用技能数、覆盖数与 MCP 连接状态 |
| `/skill-manager skills` | Slash 命令 | 列出当前目录生效与被屏蔽的技能明细 |
| `/skill-manager mcp` | Slash 命令 | 列出全部托管与独立 MCP 服务器及其在线工具数 |
| `/skill-manager probe [name]` | Slash 命令 | 实时检测指定或全部 MCP 服务器的连通性与延迟 |
| `dshSkillManager/*` | Typert RPC | 提供 `listSkills`、`skillDetail`、`toggleSkill`、`uninstallSkill`、`listMcp`、`probeMcp`、`probeAllMcp` 及统一 `call` 分发（全部变更端点强制 Owner 鉴权） |

</details>
