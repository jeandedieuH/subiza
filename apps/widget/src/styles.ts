export const LOADER_CSS = `
:host{all:initial;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a}
*,*::before,*::after{box-sizing:border-box}
.sbz-wrap{position:fixed;inset-block-end:20px;inset-inline-end:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:12px}
.sbz-launcher{width:54px;height:54px;border-radius:9999px;border:none;cursor:pointer;background:var(--sbz-brand,#4f46e5);color:#fff;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 10px 25px rgba(15,23,42,.22);transition:transform 150ms ease-out,box-shadow 150ms ease-out}
.sbz-launcher:hover{transform:translateY(-1px);box-shadow:0 14px 30px rgba(15,23,42,.28)}
.sbz-launcher:focus-visible{outline:2px solid var(--sbz-brand,#4f46e5);outline-offset:3px}
@media (prefers-reduced-motion:reduce){.sbz-launcher,.sbz-panel{transition:none!important}}
`

export const CHAT_CSS = `
.sbz-panel{width:380px;max-width:calc(100vw - 24px);height:min(580px,calc(var(--sbz-vh,100dvh) - 96px));background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 20px 50px rgba(15,23,42,.22);display:flex;flex-direction:column;overflow:hidden;font-size:14px;line-height:1.45}
.sbz-head{background:var(--sbz-brand,#4f46e5);color:#fff;padding-block:14px;padding-inline:16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.sbz-head-title{font-weight:600;font-size:15px;margin:0}
.sbz-head-sub{font-size:12px;opacity:.88;margin:2px 0 0}
.sbz-close{background:rgba(255,255,255,.16);border:none;color:#fff;width:30px;height:30px;border-radius:8px;cursor:pointer;font-size:16px;line-height:1;display:inline-flex;align-items:center;justify-content:center}
.sbz-close:hover{background:rgba(255,255,255,.26)}
.sbz-body{flex:1;overflow-y:auto;padding-block:14px;padding-inline:14px;background:#f8fafc;display:flex;flex-direction:column;gap:10px}
.sbz-msg{max-width:84%;padding-block:9px;padding-inline:12px;border-radius:14px;word-break:break-word;white-space:pre-wrap;font-size:13.5px}
.sbz-msg-contact{align-self:flex-end;background:var(--sbz-brand,#4f46e5);color:#fff;border-end-end-radius:4px}
.sbz-msg-agent{align-self:flex-start;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-end-start-radius:4px}
.sbz-meta{font-size:11px;opacity:.7;margin-top:4px;display:block}
.sbz-att{display:inline-flex;align-items:center;gap:4px;margin-top:6px;padding:4px 8px;border-radius:6px;font-size:12px;background:rgba(15,23,42,.08);color:inherit;text-decoration:none}
.sbz-msg-contact .sbz-att{background:rgba(255,255,255,.2);color:#fff}
.sbz-typing{font-size:12px;color:#64748b;padding-inline:4px}
.sbz-foot{border-top:1px solid #e2e8f0;background:#fff;padding-block:10px;padding-inline:12px}
.sbz-form{display:flex;align-items:flex-end;gap:8px}
.sbz-input{flex:1;resize:none;border:1px solid #cbd5e1;border-radius:10px;padding-block:8px;padding-inline:10px;font:inherit;font-size:13.5px;max-height:96px;min-height:38px;color:#0f172a;background:#fff}
.sbz-input:focus{outline:2px solid var(--sbz-brand,#4f46e5);outline-offset:-1px;border-color:transparent}
.sbz-btn{border:none;border-radius:10px;height:38px;padding-inline:12px;cursor:pointer;font-weight:600;font-size:13px;background:var(--sbz-brand,#4f46e5);color:#fff}
.sbz-btn:disabled{opacity:.5;cursor:not-allowed}
.sbz-icon-btn{border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:10px;width:36px;height:38px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.sbz-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}
.sbz-chip{font-size:11px;background:#eef2ff;color:#3730a3;padding:2px 8px;border-radius:999px;display:inline-flex;align-items:center;gap:4px}
.sbz-chip button{border:none;background:none;color:inherit;cursor:pointer;padding:0;font-size:12px}
.sbz-brand-foot{text-align:center;font-size:11px;color:#94a3b8;margin-top:6px}
.sbz-err{font-size:12px;color:#dc2626;margin-bottom:6px}
`
