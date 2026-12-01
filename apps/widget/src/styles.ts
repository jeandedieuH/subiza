import { MOTION_TOKENS, RADIUS_TOKENS } from '@subiza/shared/design-tokens/foundation'
import { WIDGET_TOKENS } from '@subiza/shared/design-tokens/widget'

const WIDGET_CSS_VARS = `--sbz-brand:${WIDGET_TOKENS.brand};--sbz-brand-fg:${WIDGET_TOKENS.brandForeground};--sbz-brand-text:${WIDGET_TOKENS.brandText};--sbz-brand-subtle:${WIDGET_TOKENS.brandSubtle};--sbz-canvas:${WIDGET_TOKENS.canvas};--sbz-body:${WIDGET_TOKENS.body};--sbz-text:${WIDGET_TOKENS.text};--sbz-text-muted:${WIDGET_TOKENS.textMuted};--sbz-text-faint:${WIDGET_TOKENS.textFaint};--sbz-icon:${WIDGET_TOKENS.icon};--sbz-border:${WIDGET_TOKENS.border};--sbz-input-border:${WIDGET_TOKENS.inputBorder};--sbz-danger:${WIDGET_TOKENS.danger};--sbz-muted-wash:${WIDGET_TOKENS.mutedWash};--sbz-overlay-shadow:${WIDGET_TOKENS.overlayShadow};--sbz-launcher-shadow:${WIDGET_TOKENS.launcherShadow};--sbz-launcher-shadow-hover:${WIDGET_TOKENS.launcherShadowHover};--sbz-radius-sm:${RADIUS_TOKENS.sm};--sbz-radius-md:${RADIUS_TOKENS.md};--sbz-radius-lg:${RADIUS_TOKENS.lg};--sbz-radius-xl:${RADIUS_TOKENS.xl};--sbz-radius-2xl:${RADIUS_TOKENS['2xl']};--sbz-radius-pill:${RADIUS_TOKENS.pill};--sbz-duration-base:${MOTION_TOKENS.durationBase};--sbz-ease-out:${MOTION_TOKENS.easeOut};`

export const LOADER_CSS = `
:host{all:initial;${WIDGET_CSS_VARS}font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--sbz-text)}
*,*::before,*::after{box-sizing:border-box}
.sbz-wrap{position:fixed;inset-block-end:20px;inset-inline-end:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:12px}
.sbz-launcher{width:54px;height:54px;border-radius:var(--sbz-radius-pill);border:none;cursor:pointer;background:var(--sbz-brand);color:var(--sbz-brand-fg);display:inline-flex;align-items:center;justify-content:center;box-shadow:var(--sbz-launcher-shadow);transition:transform var(--sbz-duration-base) var(--sbz-ease-out),box-shadow var(--sbz-duration-base) var(--sbz-ease-out)}
.sbz-launcher:hover{transform:translateY(-1px);box-shadow:var(--sbz-launcher-shadow-hover)}
.sbz-launcher:focus-visible{outline:2px solid var(--sbz-brand);outline-offset:3px}
@media (prefers-reduced-motion:reduce){.sbz-launcher,.sbz-panel{transition:none!important}}
`

export const CHAT_CSS = `
.sbz-panel{width:380px;max-width:calc(100vw - 24px);height:min(580px,calc(var(--sbz-vh,100dvh) - 96px));background:var(--sbz-canvas);color:var(--sbz-text);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-2xl);box-shadow:var(--sbz-overlay-shadow);display:flex;flex-direction:column;overflow:hidden;font-size:14px;line-height:1.45}
.sbz-head{background:var(--sbz-brand);color:var(--sbz-brand-fg);padding-block:14px;padding-inline:16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.sbz-head-title{font-weight:600;font-size:15px;margin:0}
.sbz-head-sub{font-size:12px;opacity:.88;margin:2px 0 0}
.sbz-close{background:rgba(255,255,255,.16);background:color-mix(in srgb,var(--sbz-brand-fg) 16%,transparent);border:none;color:var(--sbz-brand-fg);width:30px;height:30px;border-radius:var(--sbz-radius-lg);cursor:pointer;font-size:16px;line-height:1;display:inline-flex;align-items:center;justify-content:center}
.sbz-close:hover{background:rgba(255,255,255,.26);background:color-mix(in srgb,var(--sbz-brand-fg) 26%,transparent)}
.sbz-body{flex:1;overflow-y:auto;padding-block:14px;padding-inline:14px;background:var(--sbz-body);display:flex;flex-direction:column;gap:10px}
.sbz-msg{max-width:84%;padding-block:9px;padding-inline:12px;border-radius:var(--sbz-radius-xl);word-break:break-word;white-space:pre-wrap;font-size:13.5px}
.sbz-msg-contact{align-self:flex-end;background:var(--sbz-brand);color:var(--sbz-brand-fg);border-end-end-radius:var(--sbz-radius-sm)}
.sbz-msg-agent{align-self:flex-start;background:var(--sbz-canvas);color:var(--sbz-text);border:1px solid var(--sbz-border);border-end-start-radius:var(--sbz-radius-sm)}
.sbz-meta{font-size:11px;opacity:.7;margin-top:4px;display:block}
.sbz-att{display:inline-flex;align-items:center;gap:4px;margin-top:6px;padding:4px 8px;border-radius:var(--sbz-radius-md);font-size:12px;background:var(--sbz-muted-wash);color:inherit;text-decoration:none}
.sbz-msg-contact .sbz-att{background:rgba(255,255,255,.2);background:color-mix(in srgb,var(--sbz-brand-fg) 20%,transparent);color:inherit}
.sbz-typing{font-size:12px;color:var(--sbz-text-muted);padding-inline:4px}
.sbz-foot{border-top:1px solid var(--sbz-border);background:var(--sbz-canvas);padding-block:10px;padding-inline:12px}
.sbz-form{display:flex;align-items:flex-end;gap:8px}
.sbz-input{flex:1;resize:none;border:1px solid var(--sbz-input-border);border-radius:var(--sbz-radius-xl);padding-block:8px;padding-inline:10px;font:inherit;font-size:13.5px;max-height:96px;min-height:38px;color:var(--sbz-text);background:var(--sbz-canvas)}
.sbz-input:focus{outline:2px solid var(--sbz-brand);outline-offset:-1px;border-color:transparent}
.sbz-btn{border:none;border-radius:var(--sbz-radius-xl);height:38px;padding-inline:12px;cursor:pointer;font-weight:600;font-size:13px;background:var(--sbz-brand);color:var(--sbz-brand-fg)}
.sbz-btn:disabled{opacity:.5;cursor:not-allowed}
.sbz-icon-btn{border:1px solid var(--sbz-input-border);background:var(--sbz-canvas);color:var(--sbz-icon);border-radius:var(--sbz-radius-xl);width:36px;height:38px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.sbz-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}
.sbz-chip{font-size:11px;background:var(--sbz-brand-subtle);color:var(--sbz-brand-text);padding:2px 8px;border-radius:var(--sbz-radius-pill);display:inline-flex;align-items:center;gap:4px}
.sbz-chip button{border:none;background:none;color:inherit;cursor:pointer;padding:0;font-size:12px}
.sbz-brand-foot{text-align:center;font-size:11px;color:var(--sbz-text-faint);margin-top:6px}
.sbz-err{font-size:12px;color:var(--sbz-danger);margin-bottom:6px}
`
