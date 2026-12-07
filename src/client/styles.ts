export const SKILL_MANAGER_CSS = `
.dsm{color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:1.45}
:where(.dsm button){font:inherit;color:inherit;cursor:pointer}
:where(.dsm button:disabled){opacity:.5;cursor:not-allowed}
.dsm-page{display:flex;flex-direction:column;gap:14px;max-width:780px;padding:0 0 28px}

/* Header & banners */
.dsm-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dsm-header-text{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}
.dsm-title{margin:0;font-size:17px;font-weight:600;line-height:24px;color:var(--dsw-alias-label-primary)}
.dsm-subtitle{margin:0;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsm-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}

.dsm-banner{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:var(--dsw-radius-md,8px);font-size:12.5px;line-height:18px}
.dsm-banner-error{border:.5px solid color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 8%,transparent);color:var(--dsw-alias-state-danger-primary,#dc2626)}
.dsm-banner-success{border:.5px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 38%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 8%,transparent);color:var(--dsw-alias-state-success-primary,#16a34a)}
.dsm-banner-info{border:.5px solid color-mix(in srgb,var(--dsw-alias-state-business-primary,#3a7be0) 32%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3a7be0) 7%,transparent);color:var(--dsw-alias-label-primary)}
.dsm-banner-warn{border:.5px solid color-mix(in srgb,var(--dsw-alias-state-warning-primary,#d97706) 38%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#d97706) 8%,transparent);color:var(--dsw-alias-state-warning-primary,#d97706)}

/* Cards & rows */
.dsm-card{border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));overflow:visible}
.dsm-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 15px;border-bottom:.5px solid var(--dsw-alias-border-l2);flex-wrap:wrap}
.dsm-card-title{margin:0;font-size:13.5px;font-weight:600;color:var(--dsw-alias-label-primary);display:inline-flex;align-items:center;gap:7px}
.dsm-card-body{padding:12px 15px;display:flex;flex-direction:column;gap:10px}

/* Stat grid */
.dsm-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.dsm-stat{padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));display:flex;flex-direction:column;gap:2px}
.dsm-stat-val{font-size:18px;font-weight:600;line-height:22px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
.dsm-stat-val.is-ok{color:var(--dsw-alias-state-success-primary,#16a34a)}
.dsm-stat-val.is-accent{color:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-stat-val.is-warn{color:var(--dsw-alias-state-warning-primary,#d97706)}
.dsm-stat-val.is-danger{color:var(--dsw-alias-state-danger-primary,#dc2626)}
.dsm-stat-label{font-size:11.5px;color:var(--dsw-alias-label-tertiary)}

/* Scope / Workspace selector */
.dsm-scope-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 15px;flex-wrap:wrap}
.dsm-scope-left{display:flex;align-items:center;gap:10px;min-width:0;flex:1}
.dsm-scope-label{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap}
.dsm-select-rich{position:relative;flex:1;min-width:200px;max-width:420px}
.dsm-select-trigger{width:100%;min-height:36px;padding:6px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;transition:border-color .15s,background .15s}
.dsm-select-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-select-trigger[aria-expanded=true]{border-color:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-select-trigger-main{display:inline-flex;align-items:center;gap:8px;min-width:0;flex:1}
.dsm-select-trigger-icon{flex:none;display:inline-flex;color:var(--dsw-alias-label-secondary)}
.dsm-select-trigger-text{min-width:0;flex:1;display:flex;flex-direction:column}
.dsm-select-trigger-title{font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsm-select-trigger-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.dsm-select-chevron{flex:none;color:var(--dsw-alias-label-secondary);transition:transform .15s}
.dsm-select-trigger[aria-expanded=true] .dsm-select-chevron{transform:rotate(180deg)}
.dsm-select-popover{position:absolute;top:calc(100% + 4px);left:0;width:100%;min-width:280px;max-width:min(460px,calc(100vw - 48px));max-height:320px;overflow-y:auto;z-index:40;padding:4px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,10px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));box-shadow:var(--dsw-elevation-prominent,0 10px 28px rgba(0,0,0,.24));display:flex;flex-direction:column;gap:2px}
.dsm-select-popover[hidden]{display:none}
.dsm-select-group-label{padding:6px 9px 3px;font-size:10.5px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary)}
.dsm-select-option{width:100%;border:0;border-radius:var(--dsw-radius-md,7px);background:transparent;padding:7px 9px;display:flex;align-items:flex-start;gap:8px;text-align:left;transition:background .12s}
.dsm-select-option:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-select-option.is-active{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3a7be0) 10%,transparent)}
.dsm-select-option-icon{flex:none;margin-top:2px;display:inline-flex;color:var(--dsw-alias-label-secondary)}
.dsm-select-option.is-active .dsm-select-option-icon{color:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-select-option-body{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.dsm-select-option-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsm-select-option-title{font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary)}
.dsm-select-option-path{font-size:11px;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;word-break:break-all}
.dsm-select-option-check{flex:none;margin-top:2px;color:var(--dsw-alias-state-business-primary,#3a7be0);display:inline-flex}
.dsm-scope-meta{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 15px;border-top:.5px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3a7be0) 4%,transparent);font-size:12px;color:var(--dsw-alias-label-secondary);flex-wrap:wrap}
.dsm-scope-path{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-tertiary);word-break:break-all}

/* Inputs, buttons, tabs */
.dsm-toolbar{display:flex;flex-direction:column;gap:8px}
.dsm-search-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsm-input-wrap{position:relative;flex:1;min-width:180px;display:flex;align-items:center}
.dsm-input-icon{position:absolute;left:10px;color:var(--dsw-alias-label-tertiary);pointer-events:none;display:inline-flex}
.dsm-input{width:100%;height:34px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;box-sizing:border-box}
.dsm-input.has-icon{padding-left:30px}
.dsm-input:focus,.dsm-textarea:focus{outline:none;border-color:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-textarea{width:100%;min-height:110px;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;line-height:1.5;resize:vertical;box-sizing:border-box}
.dsm-textarea.is-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}

.dsm-btn{height:32px;padding:0 11px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;transition:background .12s,border-color .12s}
.dsm-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-btn-sm{height:28px;padding:0 9px;font-size:12px;border-radius:7px}
.dsm-btn-xs{height:24px;padding:0 7px;font-size:11.5px;border-radius:6px}
.dsm-btn-icon{width:28px;height:28px;padding:0}
.dsm-btn-primary{border-color:var(--dsw-alias-state-business-primary,#3a7be0);background:var(--dsw-alias-state-business-primary,#3a7be0);color:#fff}
.dsm-btn-primary:hover:not(:disabled){filter:brightness(1.06);background:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-btn-danger{border-color:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 45%,transparent);color:var(--dsw-alias-state-danger-primary,#dc2626);background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 6%,transparent)}
.dsm-btn-danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 14%,transparent)}
.dsm-btn-danger-solid{border-color:var(--dsw-alias-state-danger-primary,#dc2626);background:var(--dsw-alias-state-danger-primary,#dc2626);color:#fff}
.dsm-btn-danger-solid:hover:not(:disabled){filter:brightness(1.06)}
.dsm-btn-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}
.dsm-btn-ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}

.dsm-tabs{display:flex;gap:6px;flex-wrap:wrap}
.dsm-tab{height:27px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:transparent;font-size:12px;color:var(--dsw-alias-label-secondary);display:inline-flex;align-items:center;gap:5px;transition:all .12s}
.dsm-tab:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dsm-tab.is-active{border-color:var(--dsw-alias-state-business-primary,#3a7be0);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3a7be0) 12%,transparent);color:var(--dsw-alias-state-business-primary,#3a7be0);font-weight:500}
.dsm-tab-count{font-size:10.5px;opacity:.8;font-variant-numeric:tabular-nums}

/* Toggle switch (DSH style) */
.dsm-toggle{position:relative;flex:none;width:38px;height:21px;border-radius:999px;border:0;padding:0;background:var(--dsw-alias-fill-tsp-secondary,rgba(128,128,128,.28));transition:background .15s}
.dsm-toggle[aria-checked=true]{background:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-toggle-knob{position:absolute;top:2px;left:2px;width:17px;height:17px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.22);transition:transform .15s}
.dsm-toggle[aria-checked=true] .dsm-toggle-knob{transform:translateX(17px)}

/* Badges & pills */
.dsm-badge{display:inline-flex;align-items:center;gap:4px;height:19px;padding:0 6px;border-radius:5px;font-size:10.5px;font-weight:500;white-space:nowrap}
.dsm-badge-neutral{background:var(--dsw-alias-fill-tsp-secondary,rgba(128,128,128,.14));color:var(--dsw-alias-label-secondary)}
.dsm-badge-blue{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3a7be0) 12%,transparent);color:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-badge-green{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 13%,transparent);color:var(--dsw-alias-state-success-primary,#16a34a)}
.dsm-badge-amber{background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#d97706) 14%,transparent);color:var(--dsw-alias-state-warning-primary,#d97706)}
.dsm-badge-red{background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 12%,transparent);color:var(--dsw-alias-state-danger-primary,#dc2626)}
.dsm-dot{width:7px;height:7px;border-radius:50%;flex:none;display:inline-block}
.dsm-dot-green{background:var(--dsw-alias-state-success-primary,#16a34a)}
.dsm-dot-blue{background:var(--dsw-alias-state-business-primary,#3a7be0)}
.dsm-dot-amber{background:var(--dsw-alias-state-warning-primary,#d97706)}
.dsm-dot-red{background:var(--dsw-alias-state-danger-primary,#dc2626)}
.dsm-dot-gray{background:var(--dsw-alias-label-tertiary,#9ca3af)}

/* Resource groups & list items */
.dsm-group{display:flex;flex-direction:column;gap:6px}
.dsm-group-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 2px 0}
.dsm-group-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);display:inline-flex;align-items:center;gap:6px}
.dsm-list{display:flex;flex-direction:column;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));overflow:hidden}
.dsm-item{display:flex;flex-direction:column;border-top:.5px solid var(--dsw-alias-border-l2)}
.dsm-item:first-child{border-top:0}
.dsm-item.is-disabled .dsm-item-name{color:var(--dsw-alias-label-secondary)}
.dsm-item-main{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:11px 14px}
.dsm-item-info{min-width:0;flex:1;display:flex;flex-direction:column;gap:4px}
.dsm-item-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsm-item-name{font-size:13.5px;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--dsw-alias-label-primary)}
.dsm-item-desc{font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dsm-item-endpoint{font-size:11.5px;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsm-item-controls{display:flex;align-items:center;gap:6px;flex:none;padding-top:1px}
.dsm-confirm-bar{display:inline-flex;align-items:center;gap:4px}

/* Expandable detail / probe panels */
.dsm-detail{padding:10px 14px 13px;border-top:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);display:flex;flex-direction:column;gap:9px}
.dsm-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 14px}
.dsm-detail-field{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsm-detail-field.is-wide{grid-column:1 / -1}
.dsm-detail-k{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary)}
.dsm-detail-v{font-size:12px;color:var(--dsw-alias-label-primary);word-break:break-all}
.dsm-detail-v.is-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px}
.dsm-code{margin:0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.5;max-height:240px;overflow:auto;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary)}
.dsm-chip-list{display:flex;flex-wrap:wrap;gap:5px}
.dsm-chip{padding:2px 7px;border-radius:5px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-secondary)}

/* Segmented override bar */
.dsm-seg{display:inline-flex;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;overflow:hidden;background:var(--dsw-alias-bg-base)}
.dsm-seg-btn{border:0;background:transparent;padding:4px 9px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.dsm-seg-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-seg-btn.is-active{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3a7be0) 14%,transparent);color:var(--dsw-alias-state-business-primary,#3a7be0);font-weight:600}

/* Probe banner inside MCP item */
.dsm-probe-box{margin:0 14px 11px;padding:9px 11px;border-radius:8px;display:flex;flex-direction:column;gap:6px;font-size:12px}
.dsm-probe-box.is-ok{border:.5px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 36%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 7%,transparent)}
.dsm-probe-box.is-fail{border:.5px solid color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 36%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#dc2626) 7%,transparent)}
.dsm-probe-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.dsm-probe-title{display:inline-flex;align-items:center;gap:6px;font-weight:600}
.dsm-probe-box.is-ok .dsm-probe-title{color:var(--dsw-alias-state-success-primary,#16a34a)}
.dsm-probe-box.is-fail .dsm-probe-title{color:var(--dsw-alias-state-danger-primary,#dc2626)}
.dsm-probe-msg{color:var(--dsw-alias-label-primary);word-break:break-word}
.dsm-probe-hint{font-size:11.5px;color:var(--dsw-alias-label-secondary)}

/* Form layout */
.dsm-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dsm-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.dsm-field.is-wide{grid-column:1 / -1}
.dsm-field-label{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.dsm-kv-list{display:flex;flex-direction:column;gap:6px}
.dsm-kv-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) auto;gap:6px;align-items:center}
.dsm-check-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.dsm-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--dsw-alias-label-primary);cursor:pointer}
.dsm-form-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:6px;border-top:.5px solid var(--dsw-alias-border-l2);flex-wrap:wrap}

.dsm-empty{margin:0;padding:24px 12px;text-align:center;font-size:12.5px;color:var(--dsw-alias-label-tertiary);border:.5px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px)}
.dsm-spin{animation:dsm-rotate 1s linear infinite}
@keyframes dsm-rotate{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}

@media(max-width:640px){
  .dsm-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dsm-form-grid,.dsm-detail-grid{grid-template-columns:1fr}
  .dsm-item-main{flex-direction:column}
  .dsm-item-controls{width:100%;justify-content:flex-end}
  .dsm-select-rich{max-width:none}
}
`;
