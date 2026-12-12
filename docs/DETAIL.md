![Dual Settings pages for per-workspace Skills management and live MCP connectivity probing](preview.svg)

## Highlights

- **Two Native Settings Pages**: Adds dedicated **Skills** and **MCP Servers** sections directly inside DeepSeek Harness Settings using native host theme tokens for seamless light and dark appearance.
- **Per-Workspace Skill Control**: Toggle skills globally or override enablement independently per workspace (`Inherit` / `Force ON` / `Force OFF`). Enforced cleanly across model catalogs, the `skill` tool, `/skill` invocations, and slash autocomplete.
- **Safe Uninstall & Skill Authoring**: Inspect full `SKILL.md` instructions and bundle files, spot malformed skill diagnostics, create new skills in user or workspace roots, and uninstall safely (unlinking symlinks/junctions without touching targets).
- **Skill Market**: Integrated directly inside the **Skills** settings page (`Installed` / `Skill Market` switch). Powered by the daily-updated `awesome-dsh-skills` catalog for DSH, with source filtering and custom public GitHub repository support.
- **Unified MCP Governance & Live Probing**: Manage both `mcp-manager` servers and standalone `dsh-mcp-client` profile entries with add/edit forms, `mcpServers` JSON import, enable/disable/uninstall, and real MCP handshake + `tools/list` latency probes.
