import { MOTION_TOKENS, RADIUS_TOKENS } from '@subiza/shared/design-tokens/foundation'
import { WIDGET_TOKENS } from '@subiza/shared/design-tokens/widget'

const BASE_VARS = `--sbz-brand:${WIDGET_TOKENS.brand};--sbz-brand-fg:${WIDGET_TOKENS.brandForeground};--sbz-brand-text:${WIDGET_TOKENS.brandText};--sbz-brand-subtle:${WIDGET_TOKENS.brandSubtle};--sbz-canvas:${WIDGET_TOKENS.canvas};--sbz-body:${WIDGET_TOKENS.body};--sbz-surface:${WIDGET_TOKENS.body};--sbz-text:${WIDGET_TOKENS.text};--sbz-text-muted:${WIDGET_TOKENS.textMuted};--sbz-text-faint:${WIDGET_TOKENS.textFaint};--sbz-icon:${WIDGET_TOKENS.icon};--sbz-border:${WIDGET_TOKENS.border};--sbz-input-border:${WIDGET_TOKENS.inputBorder};--sbz-danger:${WIDGET_TOKENS.danger};--sbz-muted-wash:${WIDGET_TOKENS.mutedWash};--sbz-overlay-shadow:${WIDGET_TOKENS.overlayShadow};--sbz-launcher-shadow:${WIDGET_TOKENS.launcherShadow};--sbz-launcher-shadow-hover:${WIDGET_TOKENS.launcherShadowHover};--sbz-radius-sm:${RADIUS_TOKENS.sm};--sbz-radius-md:${RADIUS_TOKENS.md};--sbz-radius-lg:${RADIUS_TOKENS.lg};--sbz-radius-xl:${RADIUS_TOKENS.xl};--sbz-radius-2xl:${RADIUS_TOKENS['2xl']};--sbz-radius-pill:${RADIUS_TOKENS.pill};--sbz-duration-base:${MOTION_TOKENS.durationBase};--sbz-ease-out:${MOTION_TOKENS.easeOut}`

/** Minimal CSS loaded upfront in loader.js to stay strictly under 3.5 KB gzipped. */
export const LOADER_CSS = `
:host{all:initial;${BASE_VARS};font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--sbz-text)}
*,*::before,*::after{box-sizing:border-box}
.sbz-wrap{position:fixed;inset-block-end:20px;inset-inline-end:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:12px}
.sbz-launcher{position:relative;min-width:54px;height:54px;padding-inline:15px;border-radius:var(--sbz-radius-pill);border:none;cursor:pointer;background:var(--sbz-brand);color:var(--sbz-brand-fg);display:inline-flex;align-items:center;justify-content:center;gap:0;box-shadow:var(--sbz-launcher-shadow);transition:transform var(--sbz-duration-base) var(--sbz-ease-out),box-shadow var(--sbz-duration-base) var(--sbz-ease-out),padding-inline var(--sbz-duration-base) var(--sbz-ease-out)}
.sbz-launcher:hover{transform:translateY(-1px);box-shadow:var(--sbz-launcher-shadow-hover)}
.sbz-launcher:focus-visible{outline:2px solid var(--sbz-brand);outline-offset:3px}
.sbz-label{font-size:14px;font-weight:600;letter-spacing:.01em;white-space:nowrap;overflow:hidden;max-width:0;opacity:0;transition:max-width .28s var(--sbz-ease-out),opacity .2s var(--sbz-ease-out)}
.sbz-labeled{gap:8px;padding-inline:16px}
.sbz-labeled .sbz-label{max-width:170px;opacity:1}
.sbz-open{gap:0;padding-inline:15px}
.sbz-open .sbz-label{max-width:0;opacity:0;margin:0}
@media (prefers-reduced-motion:reduce){.sbz-launcher,.sbz-label,.sbz-panel{transition:none!important;animation:none!important}}
`
