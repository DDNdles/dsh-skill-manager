/**
 * Ultra-minimalist stylesheet strictly aligned with DSH's official General Settings
 * (`GeneralSection`, `DesktopChannelRow`, `DeveloperToolsRow`, `AppearanceRow`).
 *
 * Every surface, label, and border resolves through `--dsw-alias-*` tokens so light
 * and dark themes match native DSH seamlessly. Interactive controls (Switch, Menu,
 * Button, Input, Modal, SegmentedControl, StateDot, Tag, Toast, Tooltip) come
 * directly from `@deepseek-ai/dsh-client-ui-primitives`.
 */
export const SKILL_MANAGER_CSS = `
.dsm {
  display: flex;
  flex-direction: column;
  width: 100%;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 22px;
  box-sizing: border-box;
}

.dsm *,
.dsm *::before,
.dsm *::after {
  box-sizing: border-box;
}

/* Official General Settings row rhythm */
.dsm-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 16px 0;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}

.dsm-row.is-last,
.dsm-list > .dsm-item:last-child > .dsm-row,
.dsm-list > .dsm-row:last-child {
  border-bottom: none;
}

.dsm-row-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 0;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}

.dsm-row-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dsm-row-trigger {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.dsm-row-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.dsm-row-title {
  font-size: 14px;
  font-weight: 400;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
  word-break: break-word;
}

.dsm-row-desc {
  font-size: 12px;
  font-weight: 400;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.dsm-row-meta {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}

.dsm-row-error {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
}

.dsm-row-ok {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-success-primary);
}

.dsm-row-controls {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

/* Official General Settings selector pill (matches DesktopChannelRow.module.css) */
.dsm-selector {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 36px;
  padding: 0 14px;
  border: none;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  max-width: 240px;
  transition: background-color 140ms ease;
}

.dsm-selector.is-compact {
  height: 32px;
  padding: 0 11px;
  gap: 8px;
  font-size: 13px;
  line-height: 20px;
}

.dsm-selector-inner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dsm-selector-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (hover: hover) {
  .dsm-selector:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}

.dsm-selector:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Soft borderless action pill — matches DSH General Settings right-hand controls */
.dsm-action-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  border: none;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms ease, color 140ms ease;
}

.dsm-action-pill.is-compact {
  height: 30px;
  padding: 0 10px;
  gap: 5px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}

@media (hover: hover) {
  .dsm-action-pill:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}

.dsm-action-pill:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* Quiet toolbar row for search + filter + refresh (no awkward gap) */
.dsm-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 0;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
  flex-wrap: nowrap;
}

.dsm-toolbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}

.dsm-toolbar-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.dsm-search {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
}

/* Section group label — calm, hairline-free, no boxes */
.dsm-group-heading {
  padding: 20px 0 4px;
  font-size: 12px;
  font-weight: 400;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}

.dsm-list {
  display: flex;
  flex-direction: column;
}

.dsm-item {
  display: flex;
  flex-direction: column;
}

.dsm-item.is-muted .dsm-row-title {
  color: var(--dsw-alias-label-secondary);
}

/* Inline disclosure drawer (minimal inset surface, no heavy border) */
.dsm-drawer {
  margin: 0 0 14px;
  padding: 12px 14px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}

.dsm-drawer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.dsm-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.dsm-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 240px;
  overflow: auto;
}

.dsm-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.dsm-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: var(--dsw-radius-xs, 6px);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  line-height: 16px;
}

.dsm-inline-alert {
  padding: 10px 12px;
  margin-top: 12px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsm-empty {
  padding: 36px 0;
  text-align: center;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
  line-height: 20px;
}

/* Modal form layouts */
.dsm-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.dsm-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsm-field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 0;
}

.dsm-label {
  font-size: 13px;
  font-weight: 400;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
}

.dsm-hint {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}

.dsm-textarea {
  width: 100%;
  min-height: 104px;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md);
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  resize: vertical;
  outline: none;
}

.dsm-textarea.is-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.dsm-textarea:focus {
  border-color: var(--dsw-alias-border-selected);
}

.dsm-kv-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsm-kv-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr) auto;
  gap: 8px;
  align-items: center;
}

.dsm-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

@media (max-width: 600px) {
  .dsm-grid-2 {
    grid-template-columns: 1fr;
  }
  .dsm-row {
    gap: 12px;
  }
}

.dsm-menu-item-col {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsm-menu-item-sub {
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 260px;
}

.dsm-spin {
  animation: dsm-spin 1s linear infinite;
}

.dsm-market-notice {
  padding: 10px 12px;
  margin-top: 12px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsm-market-notice-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.dsm-market-meta {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.dsm-market-link {
  max-width: 100%;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 16px;
  text-decoration: none;
  transition: color 140ms ease;
}

@media (hover: hover) {
  .dsm-market-link:hover {
    color: var(--dsw-alias-label-primary);
    text-decoration: underline;
  }
}

.dsm-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 14px 0 4px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}

.dsm-pagination-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.dsm-pagination-pages {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.dsm-page-btn {
  min-width: 28px;
  height: 28px;
  padding: 0 7px;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 20px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

@media (hover: hover) {
  .dsm-page-btn:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}

.dsm-page-btn.is-active {
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
  cursor: default;
}

.dsm-page-btn:disabled:not(.is-active) {
  opacity: 0.45;
  cursor: not-allowed;
}

.dsm-page-ellipsis {
  padding: 0 4px;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary);
}

.dsm-source-list {
  margin-top: 4px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}

.dsm-source-row {
  padding: 10px 0;
}

@keyframes dsm-spin {
  to {
    transform: rotate(360deg);
  }
}
`;
