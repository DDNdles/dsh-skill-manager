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
  <strong>日本語</strong> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.pt.md">Português</a> ·
  <a href="README.ru.md">Русский</a>
</p>
<p>
  <a href="#コアアーキテクチャ">01 アーキテクチャ</a> &nbsp;&nbsp;
  <a href="#インストールと使い方">02 インストール</a> &nbsp;&nbsp;
  <a href="#機能と画面">03 機能と画面</a> &nbsp;&nbsp;
  <a href="#エコシステム連携">04 エコシステム</a> &nbsp;&nbsp;
  <a href="#リポジトリ構成">05 構成</a>
</p>
</div>

**DeepSeek Harness (DSH)** 向けの**スキル（Skills）＆ MCP サーバー管理プラグイン**です。DSH の設定画面に 2 つのネイティブ専用ページ（**設定 → スキル** / **設定 → MCP サーバー**）を追加し、ワークスペース単位でのスキル有効/無効の上書き、シンボリックリンク安全な 2 段階アンインストール、不正な `SKILL.md` の診断、および Streamable HTTP（JSON / SSE）と Stdio の MCP ライブ疎通確認を一元的に提供します。

<p align="center">
  <img alt="スキルと MCP 設定画面プレビュー" src="../../docs/preview.svg" width="100%" />
</p>

> **設計境界と謝辞**：ホスト改変ゼロと安全性最優先で設計されています。UI は DSH ネイティブの `--dsw-alias-*` トークンに完全準拠し、シンボリックリンク／Windows NTFS Junction スキルのアンインストール時はリンクのみを削除して実体ディレクトリを一切触れません。`cordis.patch.yml` 編集時も YAML AST によりコメントと `!!js` タグを保持します。ワークスペース別上書きや診断・障害ヒントの一部設計は `zai-org/ZCode` を参考にしています（詳細は [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) および [LICENSE](../../LICENSE)）。

<img alt="01" src="../assets/route-01.svg" width="100%" />

## コアアーキテクチャ

| レイヤー | コアモジュール | 役割 |
| --- | --- | --- |
| **ポリシー＆解析エンジン** | `src/core/policy.ts` + `frontmatter.ts` + `mcp-validate.ts` | クロスプラットフォーム正規化パス、`fs:<baseDir>:<name>` スキルキー、最長祖先一致ワークスペース上書き、`SKILL.md` 検証、秘匿ヘッダーのマスク（`${credential:...}` 保持）、障害分類、JSON インポート |
| **ホスト側スキル制御** | `src/host/skill-manager.ts` + `store.ts` | `ctx.effect` 経由で `ctx.skills.snapshot`/`list`/`get` を安全にラップし、空の同期プロバイダで `control.invalidate()` を発火。`.dsh/skills` / `.agents/skills` / プリセットを走査し、`lstat` によるリンク安全削除とアトミック保存を実行 |
| **MCP ブリッジ＆ライブ疎通** | `src/host/mcp-manager.ts` + `mcp-probe.ts` | `mcp-manager` 管理対象と `cordis.patch.yml` の独立 `dsh-mcp-client` を統合管理。3 段階プローブ（`mcpManager.probe` → `dsh-mcp-client` → ネイティブ JSON-RPC 2.0 HTTP JSON/SSE & Stdio） |
| **ネイティブ 2 設定ページ＆コマンド** | `src/client/SkillsSettingsPage.tsx` + `McpSettingsPage.tsx` + `src/host/rpc.ts` | 設定ナビゲーションに「スキル（order 24）」と「MCP サーバー（order 25）」を登録。Owner 権限検証付き `dshSkillManager` RPC と `/skill-manager` コマンドを提供 |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## インストールと使い方

### 動作要件

| 依存関係 | 要件 | 備考 |
| --- | --- | --- |
| <img alt="DSH" src="../assets/logo-dsh.png" width="16" height="16" align="absmiddle" /> DeepSeek Harness | `>= 0.2.2-rc.1 < 0.3.0` | CLI / Web / Desktop に対応 |
| Node.js | `>= 24.0.0` | ESM 実行・ビルド用 |
| [`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch)（推奨） | — | MCP ツールのオンデマンド遅延読み込みと好相性 |

### プラグインの導入

[Releases](https://github.com/DDNdles/dsh-skill-manager/releases) から最新の `dsh-skill-manager-0.1.0.tgz` を取得するか、ソースからビルドします：

```bash
git clone https://github.com/DDNdles/dsh-skill-manager.git
cd dsh-skill-manager
npm install
node scripts/verify.mjs
npm pack --pack-destination ~/.dsh/plugin-cache
```

**CLI / Web プロファイルへのインストール**

```bash
dsh plugin --profile web add ~/.dsh/plugin-cache/dsh-skill-manager-0.1.0.tgz
node scripts/verify-profile.mjs --profile web
```

**Desktop クライアントへのインストール**

**設定 → プラグイン → ファイルからインストール** で `.tgz` を選択するか、アプリ終了後に内蔵 CLI から追加して再起動します：

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "$env:USERPROFILE\.dsh\plugin-cache\dsh-skill-manager-0.1.0.tgz"
node scripts/verify-profile.mjs --profile desktop
```

<img alt="03" src="../assets/route-03.svg" width="100%" />

## 機能と画面

| 画面 / 機能 | 配置 | 特長 |
| --- | --- | --- |
| **ワークスペース別スキル制御** | 設定 → スキル | DSH ワークスペース一覧を自動同期しカスタムディレクトリも追加可能。「継承 / 強制有効 / 強制無効」をリポジトリ単位で個別管理し、ワンクリックでリセット可能 |
| **リンク安全な削除＆新規作成** | 設定 → スキル | 2 段階確認付きアンインストール。シンボリックリンクや Junction はリンク本体のみ解除し、参照先を保護。`SKILL.md` 作成フォームも内蔵 |
| **不正スキル＆シャドウ診断** | 設定 → スキル | frontmatter 欠落・不正な kebab-case 名・廃止キー・YAML 構文エラーを検出し、同名スキルによる上書き遮蔽も可視化 |
| **統合 MCP 管理** | 設定 → MCP サーバー | `mcp-manager`・プラグイン登録・独立 `cordis.patch.yml` 条目を一画面で管理。機密値は自動マスクしつつ `${credential:...}` を維持 |
| **マルチトランスポート疎通確認** | 設定 → MCP サーバー | 単体・保存前ドラフト・一括探活に対応。HTTP（JSON / SSE）および Stdio でレイテンシと取得ツール一覧を表示し、障害原因別に復旧ヒントを提示 |
| **JSON スニペット一括インポート** | 設定 → MCP サーバー | `{ "mcpServers": { ... } }` 形式の JSON を貼り付けて複数サーバーを一括登録可能 |

<img alt="04" src="../assets/route-04.svg" width="100%" />

## エコシステム連携

[`dsh-toolsearch`](https://github.com/DDNdles/dsh-toolsearch)、[`dsh-workflow`](https://github.com/DDNdles/dsh-workflow)、[`dsh-autocompact`](https://github.com/DDNdles/dsh-autocompact) などのプラグインとシームレスに連携します。多数の MCP サーバーを `dsh-skill-manager` で監視・切替しつつ、`dsh-toolsearch` 側でツールスキーマを遅延ロードすることでコンテキスト消費を最小限に抑えられます。

<img alt="05" src="../assets/route-05.svg" width="100%" />

## リポジトリ構成

```text
dsh-skill-manager/
├── src/
│   ├── core/                     # ポリシー・SKILL.md 解析・MCP 検証と障害分類
│   ├── host/                     # Cordis エントリ・永続ストア・スキル制御・MCP ブリッジ・3段階プローブ・RPC
│   └── client/                   # 2 つのネイティブ設定ページ（Skills / MCP）・DSH スタイル・i18n
├── locale/                       # 8 言語 UI ロケール（zh / en / ja / de / es / fr / pt / ru）
├── docs/                         # DSH プラグイン詳細ドキュメント＆プレビュー SVG
├── scripts/                      # build / verify / verify-profile
└── tests/                        # 5 つの検証スイート（ポリシー・検証・リンク安全削除・ライブ HTTP/SSE/Stdio・tarball 起動）
```
