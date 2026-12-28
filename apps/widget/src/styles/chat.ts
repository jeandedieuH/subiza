/** Core panel CSS for chat.js (voice, markdown, and extras CSS live in their lazy chunks). */
export const CHAT_CSS = `
[hidden]{display:none!important}
@keyframes sbz-pop{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes sbz-bounce{0%,80%,100%{transform:translateY(0)}40%{transform:translateY(-4px)}}
@keyframes sbz-badgepop{0%{transform:scale(.4)}55%{transform:scale(1.3)}100%{transform:scale(1)}}
.sbz-badge-pop{animation:sbz-badgepop .32s var(--sbz-ease-out)}
.sbz-ic-close{display:none;font-size:24px;line-height:1}
.sbz-open{gap:0;padding-inline:15px}
.sbz-open .sbz-label{max-width:0;opacity:0;margin:0}
.sbz-open .sbz-ic-chat{display:none}
.sbz-open .sbz-ic-close{display:inline}
.sbz-badge{position:absolute;top:-3px;inset-inline-end:-3px;min-width:18px;height:18px;padding:0 4px;background:var(--sbz-danger);color:#fff;font-size:10.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;border:2px solid var(--sbz-canvas)}
.sbz-wrap{--sbz-brand-subtle:color-mix(in srgb,var(--sbz-brand) 10%,#fff)}
.sbz-wrap.sbz-left{inset-inline-end:auto;inset-inline-start:20px;align-items:flex-start}
.sbz-wrap.sbz-dark{--sbz-canvas:#141417;--sbz-body:#0B0B0D;--sbz-surface:#1E1E22;--sbz-text:#F4F4F5;--sbz-text-muted:#A1A1AA;--sbz-text-faint:#8E8E96;--sbz-icon:#A1A1AA;--sbz-border:#27272A;--sbz-input-border:#3F3F46;--sbz-muted-wash:rgb(255 255 255/8%);--sbz-overlay-shadow:0 24px 60px rgb(0 0 0/55%);--sbz-brand-subtle:color-mix(in srgb,var(--sbz-brand) 18%,#0000);color:var(--sbz-text)}
.sbz-wrap.sbz-dark .sbz-head{border-bottom:1px solid rgb(255 255 255/10%)}
.sbz-panel{position:relative;width:392px;max-width:calc(100vw - 24px);height:min(600px,calc(var(--sbz-vh,100dvh) - 96px));background:var(--sbz-canvas);color:var(--sbz-text);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-2xl);box-shadow:var(--sbz-overlay-shadow);display:flex;flex-direction:column;overflow:hidden;font-size:14px;line-height:1.45;animation:sbz-pop .18s var(--sbz-ease-out);transition:width .2s var(--sbz-ease-out),height .2s var(--sbz-ease-out)}
.sbz-panel.sbz-expanded{width:min(480px,calc(100vw - 24px));height:min(700px,calc(var(--sbz-vh,100dvh) - 96px))}
.sbz-panel.sbz-drag{outline:2px dashed var(--sbz-brand-text);outline-offset:-4px}
.sbz-head,.sbz-head-left,.sbz-head-actions,.sbz-form{display:flex;align-items:center}
.sbz-head-title,.sbz-head-sub,.sbz-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sbz-avatar,.sbz-dot,.sbz-prompt-chip,.sbz-jump,.sbz-chip,.sbz-badge{border-radius:var(--sbz-radius-pill)}
.sbz-head{background:linear-gradient(135deg,var(--sbz-brand),color-mix(in srgb,var(--sbz-brand) 86%,#000));color:var(--sbz-brand-fg);padding:12px 14px;justify-content:space-between;gap:8px;flex-shrink:0}
.sbz-head-left{gap:10px;min-width:0}
.sbz-avatar{position:relative;width:34px;height:34px;background:color-mix(in srgb,var(--sbz-brand-fg) 18%,#0000);display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0}
.sbz-dot{position:absolute;bottom:0;inset-inline-end:0;width:9px;height:9px;border:2px solid var(--sbz-brand)}
.sbz-dot-on{background:#10b981}.sbz-dot-off{background:#94a3b8}.sbz-dot-connecting{background:#f59e0b}
.sbz-head-meta{min-width:0}
.sbz-head-title{font-weight:600;font-size:14.5px;margin:0}
.sbz-head-sub{font-size:11.5px;opacity:.88;margin:1px 0 0}
.sbz-head-actions{gap:4px;flex-shrink:0}
.sbz-hbtn,.sbz-close{background:color-mix(in srgb,var(--sbz-brand-fg) 14%,#0000);border:none;color:var(--sbz-brand-fg);width:28px;height:28px;border-radius:var(--sbz-radius-lg);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-size:13px}
.sbz-close{font-size:17px;line-height:1}
.sbz-hbtn:hover,.sbz-close:hover{background:color-mix(in srgb,var(--sbz-brand-fg) 26%,#0000)}
.sbz-body{position:relative;flex:1;overflow-y:auto;padding:14px;background:var(--sbz-body);display:flex;flex-direction:column;gap:8px;scroll-behavior:smooth}
.sbz-foot-compact .sbz-brand-foot{margin-top:0}
.sbz-day{display:flex;align-items:center;gap:8px;margin:6px 0 2px;font-size:11px;color:var(--sbz-text-faint)}
.sbz-day::before,.sbz-day::after{content:"";flex:1;height:1px;background:var(--sbz-border)}
.sbz-welcome{background:var(--sbz-canvas);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-xl);padding:14px;display:flex;flex-direction:column;gap:8px}
.sbz-welcome-title{margin:0;font-weight:600;font-size:14.5px}
.sbz-welcome-sub{margin:0;font-size:12.5px;color:var(--sbz-text-muted)}
.sbz-prompts,.sbz-chips{display:flex;flex-wrap:wrap;gap:6px}
.sbz-prompts{margin-top:4px}
.sbz-chips{margin-bottom:6px}
.sbz-prompt-chip{border:1px solid var(--sbz-border);background:var(--sbz-surface);color:var(--sbz-text);padding:5px 10px;font-size:12px;cursor:pointer}
.sbz-prompt-chip:hover{border-color:var(--sbz-brand-text);background:var(--sbz-brand-subtle)}
.sbz-md{white-space:normal}
.sbz-typing-bubble{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border-radius:var(--sbz-radius-xl);background:var(--sbz-canvas);border:1px solid var(--sbz-border);font-size:12px;color:var(--sbz-text-muted)}
.sbz-dots{display:inline-flex;gap:3px}
.sbz-dots span{width:5px;height:5px;border-radius:50%;background:var(--sbz-text-muted);animation:sbz-bounce 1.2s infinite}
.sbz-dots span:nth-child(2){animation-delay:.15s}.sbz-dots span:nth-child(3){animation-delay:.3s}
.sbz-jump{position:sticky;bottom:4px;align-self:center;border:1px solid var(--sbz-border);background:var(--sbz-canvas);color:var(--sbz-text);padding:4px 12px;font-size:11.5px;font-weight:600;cursor:pointer;box-shadow:0 4px 12px rgb(0 0 0 / .14)}
.sbz-foot{border-top:1px solid var(--sbz-border);background:var(--sbz-canvas);padding:8px 10px;flex-shrink:0}
.sbz-err{font-size:11.5px;color:var(--sbz-danger);margin-bottom:6px}
.sbz-composer{position:relative}
.sbz-chip{font-size:11px;background:var(--sbz-brand-subtle);color:var(--sbz-brand-text);padding:3px 8px;display:inline-flex;align-items:center;gap:5px;max-width:100%}
.sbz-chip-name{max-width:160px}
.sbz-chip button{border:none;background:none;color:inherit;cursor:pointer;padding:0;font-size:13px;line-height:1}
.sbz-form{align-items:flex-end;gap:5px}
.sbz-input{flex:1;min-width:0;resize:none;border:1px solid var(--sbz-input-border);border-radius:var(--sbz-radius-xl);padding:8px 10px;font:inherit;font-size:13.5px;max-height:110px;min-height:38px;color:var(--sbz-text);background:var(--sbz-surface)}
.sbz-input:focus{outline:2px solid var(--sbz-brand-text);outline-offset:-1px;border-color:transparent}
.sbz-btn{border:none;border-radius:var(--sbz-radius-xl);height:38px;padding-inline:12px;cursor:pointer;font-weight:600;font-size:13px;background:var(--sbz-brand);color:var(--sbz-brand-fg);flex-shrink:0}
.sbz-btn:disabled{background:var(--sbz-muted-wash);color:var(--sbz-text-faint);cursor:not-allowed}
.sbz-icon-btn{border:1px solid var(--sbz-input-border);background:var(--sbz-surface);color:var(--sbz-icon);border-radius:var(--sbz-radius-xl);width:32px;height:38px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:13px;font-weight:600}
.sbz-icon-on{border-color:var(--sbz-brand-text);color:var(--sbz-brand-text);background:var(--sbz-brand-subtle)}
.sbz-icon-btn:disabled{opacity:.45;cursor:not-allowed}
.sbz-brand-foot{text-align:center;font-size:10.5px;color:var(--sbz-text-faint);margin-top:5px}
@media (max-width:440px){.sbz-hide-sm{display:none}}

.sbz-quote{border:1px solid color-mix(in srgb,var(--sbz-brand-text) 28%,var(--sbz-border));background:var(--sbz-muted-wash);border-radius:8px;padding:6px 8px;margin-bottom:6px;display:grid;gap:2px;font-size:11px;min-width:0}.sbz-quote strong{font-size:10px;color:var(--sbz-brand-text)}.sbz-msg-contact .sbz-quote{border-color:color-mix(in srgb,var(--sbz-brand-fg) 26%,#0000);background:color-mix(in srgb,var(--sbz-brand-fg) 14%,#0000)}.sbz-msg-contact .sbz-quote strong{color:inherit}.sbz-quote span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sbz-quote-bar{display:flex;align-items:center;gap:8px;border:1px solid var(--sbz-border);background:var(--sbz-surface);padding:6px 8px;border-radius:8px;margin-bottom:6px;font-size:11px}.sbz-quote-bar-copy{display:grid;min-width:0;flex:1}.sbz-quote-bar-copy strong{color:var(--sbz-brand-text);font-size:10px}.sbz-quote-bar-copy span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sbz-quote-clear{border:0;background:transparent;color:inherit;cursor:pointer;font-size:16px}.sbz-status{font-size:10px;opacity:.72}.sbz-status-read{color:inherit;font-weight:600;opacity:1}.sbz-status-failed{color:#dc2626;opacity:1}

`
