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
  <a href="README.pt.md">Português</a> ·
  <strong>Русский</strong>
</p>
<p>
  <a href="#основная-архитектура">01 Архитектура</a> &nbsp;&nbsp;
  <a href="#установка-и-использование">02 Установка</a> &nbsp;&nbsp;
  <a href="#возможности-и-интерфейс">03 Возможности</a> &nbsp;&nbsp;
  <a href="#экосистема">04 Экосистема</a> &nbsp;&nbsp;
  <a href="#структура-репозитория">05 Структура</a>
</p>
</div>

**Плагин управления Skills и MCP-серверами** для **DeepSeek Harness (DSH)**. Добавляет две нативные страницы в Настройках — **Настройки → Навыки** и **Настройки → Серверы MCP** — с независимым включением/отключением навыков по рабочим пространствам, безопасным удалением символических ссылок, диагностикой повреждённых `SKILL.md` и проверкой доступности MCP в реальном времени по Streamable HTTP (JSON/SSE) и Stdio.

<p align="center">
  <img alt="Превью страниц настроек Skills и MCP" src="../../docs/preview.svg" width="100%" />
</p>

> **Границы проектирования и благодарности**: Ноль патчей хоста и приоритет безопасности — интерфейс построен на нативных токенах DSH `--dsw-alias-*` (светлая и тёмная темы); при удалении симлинков и Windows NTFS Junction удаляется только сама ссылка, целевой каталог остаётся нетронутым; редактирование `cordis.patch.yml` сохраняет комментарии и теги `!!js` через YAML AST. Часть логики переопределений по рабочим пространствам, диагностики и подсказок об ошибках MCP вдохновлена `zai-org/ZCode` (см. [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) и [LICENSE](../../LICENSE)).

<img alt="01" src="../assets/route-01.svg" width="100%" />

## Основная архитектура

| Уровень | Ключевые модули | Назначение |
| --- | --- | --- |
| **Политики и парсинг** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | Кроссплатформенная нормализация путей, ключи `fs:<baseDir>:<name>`, разрешение переопределений по workspace, проверка `SKILL.md`, маскирование секретов (с сохранением `${credential:...}`), классификация ошибок и импорт JSON |
| **Управление навыками** | `src/host/skill-manager.ts` + `store.ts` | Безопасно оборачивает `ctx.skills.snapshot`/`list`/`get` через `ctx.effect`, сбрасывает кеш реестра, сканирует `.dsh/skills` / `.agents/skills` / пресеты и защищает симлинки через `lstat` |
| **Мост MCP и живая проверка** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | Объединяет серверы `mcp-manager` и автономные записи `dsh-mcp-client` в `cordis.patch.yml`; 3-уровневая проверка вплоть до прямого JSON-RPC 2.0 (HTTP JSON/SSE и Stdio) |
| **Две страницы настроек и команда** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | Регистрирует **Навыки** (`order: 24`) и **Серверы MCP** (`order: 25`), RPC `dshSkillManager` с проверкой прав владельца и команду `/skill-manager` |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## Установка и использование

Скачайте `dsh-skill-manager-0.1.0.tgz` из [Releases](https://github.com/DDNdles/dsh-skill-manager/releases) или соберите из исходников:

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
```

В Desktop-клиенте выберите `.tgz` в **Настройки → Плагины → Установить из файла** или используйте встроенный CLI с `--profile desktop`.

<img alt="03" src="../assets/route-03.svg" width="100%" />

## Возможности и интерфейс

| Возможность | Раздел | Особенности |
| --- | --- | --- |
| **Настройки по рабочим пространствам** | Настройки → Навыки | Независимые переопределения `inherit / enabled / disabled` для каждого репозитория, пользовательские каталоги и сброс в один клик |
| **Безопасное удаление и создание** | Настройки → Навыки | Двухшаговое подтверждение, защита целей симлинков/junction и встроенная форма создания `SKILL.md` |
| **Диагностика и перекрытие** | Настройки → Навыки | Показывает ошибки frontmatter, неверные имена и перекрытые навыки с более низким приоритетом |
| **Единое управление MCP** | Настройки → Серверы MCP | Управляет `mcp-manager`, плагин-серверами и `cordis.patch.yml`, поддерживает импорт JSON `{ "mcpServers": { ... } }` |
| **Проверка доступности MCP** | Настройки → Серверы MCP | Одиночная, черновая и массовая проверка (HTTP JSON/SSE и Stdio) с задержкой, списком инструментов и советами по устранению сбоев |

<img alt="04" src="../assets/route-04.svg" width="100%" />

## Экосистема

Органично дополняет [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch), [`dsh-workflow`](https://github.com/DDNdles/dsh-workflow) и [`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact): управляйте и тестируйте MCP-серверы здесь, а `dsh-toolsearch` будет подгружать их схемы по запросу.

<img alt="05" src="../assets/route-05.svg" width="100%" />

## Структура репозитория

```text
dsh-skill-manager/
├── src/{core,host,client}/       # Доменная логика, хост-сервисы Cordis и две нативные страницы Настроек
├── locale/                       # 8 языков интерфейса DSH (zh / en / ja / de / es / fr / pt / ru)
├── docs/                         # Документация карточки плагина и векторные превью
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 наборов тестов (политики, валидация, симлинки, HTTP/SSE/Stdio, запуск tarball)
```
