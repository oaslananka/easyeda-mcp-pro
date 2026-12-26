/** Hosted-only, dependency-free assets. These remain embedded in the Node package build. */
export const CLOUD_CSS = String.raw`
:root{
  font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  color-scheme:dark;
  --canvas:#0d1117;--surface:#161c26;--surface-muted:#111720;--ink:#f0f4fa;
  --muted:#b1bed0;--accent:#79b8ff;--accent-rgb:121 184 255;
  --primary:#225cb3;--primary-hover:#1c4d98;--on-primary:#ffffff;
  --edge-rgb:225 234 249;--edge:rgb(var(--edge-rgb)/.15);--success:#8bdbb4;
  --success-rgb:139 219 180;--danger:#ffb2ba;--danger-rgb:255 178 186;
  background:var(--canvas);color:var(--ink);line-height:1.55;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale
}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;min-height:100vh;background:var(--canvas);color:var(--ink)}
a{color:var(--accent);text-decoration:none;transition:color .15s}a:hover{color:var(--accent)}a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:3px}button{font:inherit}
.wrap{width:min(100% - 48px,1180px);margin:0 auto}
.nav{min-height:80px;display:flex;align-items:center;justify-content:space-between;gap:18px;border-bottom:1px solid rgb(var(--edge-rgb)/0.06)}
.brand{display:inline-flex;align-items:center;gap:12px;font-size:16px;font-weight:700;color:var(--ink);letter-spacing:-.02em}.brand:hover{color:var(--ink)}.brand-name span{color:var(--muted);font-weight:500}
.mark{width:42px;height:42px;display:grid;place-items:center}.mark img{display:block}
.nav-right{display:flex;align-items:center;gap:18px}.tag,.step-indicator{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.tag{display:inline-flex;gap:8px;align-items:center;border:1px solid rgb(var(--edge-rgb)/0.08);border-radius:99px;padding:6px 12px;background:rgb(var(--edge-rgb)/0.03)}
.tag-dot{width:6px;height:6px;background:var(--muted);border-radius:50%;box-shadow:none}
.nav-link{font-size:13px;min-height:24px;color:var(--muted);font-weight:600;display:inline-flex;align-items:center;gap:4px}.nav-link:hover{color:var(--ink)}.nav-arrow{font-size:12px}
main{padding:54px 0 68px}
.eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:.15em;color:var(--accent);font-weight:750;margin:0 0 16px}
.hero{font-size:clamp(32px,4vw,56px);font-weight:720;letter-spacing:-.045em;line-height:1.12;margin:0 0 20px;max-width:720px;color:var(--ink)}
.subtitle{color:var(--muted);font-size:16px;max-width:600px;margin:0 0 32px;line-height:1.65}
.landing-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(330px,.8fr);gap:clamp(36px,5vw,72px);align-items:center;min-height:450px}
.landing-intro{min-width:0}.journey{display:grid;gap:0;max-width:540px}
.journey-step{display:flex;align-items:center;gap:16px;padding:14px 0;border-top:1px solid rgb(var(--edge-rgb)/0.06)}
.journey-step:last-child{border-bottom:1px solid rgb(var(--edge-rgb)/0.06)}
.step-num{font-size:12px;font-weight:800;color:var(--accent);background:rgb(var(--accent-rgb)/0.1);width:36px;height:36px;display:grid;place-items:center;border:1px solid rgb(var(--accent-rgb)/0.25);border-radius:10px;flex-shrink:0}
.journey-step strong,.journey-step small{display:block}
.journey-step strong{font-size:14px;font-weight:700;color:var(--ink)}
.journey-step small{font-size:12px;color:var(--muted);margin-top:2px}
.auth-card,.panel{border:1px solid rgb(var(--edge-rgb)/0.08);background:var(--surface);box-shadow:0 2px 8px rgb(15 23 42/.04);border-radius:14px}
.auth-card{padding:clamp(24px,3vw,36px);position:relative;overflow:hidden}
.auth-card-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:28px}
.auth-icon{background:rgb(var(--accent-rgb)/0.1);border:1px solid rgb(var(--accent-rgb)/0.25);color:var(--accent);width:48px;height:48px;border-radius:14px;display:grid;place-items:center}
.auth-card h2{margin:0;font-size:26px;letter-spacing:-.025em;color:var(--ink)}
.auth-description{color:var(--muted);font-size:14px;margin:6px 0 24px}
.auth-buttons{display:grid;gap:12px}
.btn{min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:10px;cursor:pointer;border:1px solid transparent;border-radius:11px;padding:10px 18px;background:var(--primary);color:var(--on-primary);font-weight:650;font-size:14px;text-decoration:none;transition:background .15s,border-color .15s;box-shadow:none}
.btn:hover{background:var(--primary-hover);box-shadow:none}
.btn:active{transform:translateY(0);box-shadow:none}
.btn.secondary{background:rgb(var(--edge-rgb)/0.04);color:var(--ink);border-color:rgb(var(--edge-rgb)/0.1);box-shadow:none}
.btn.secondary:hover{background:rgb(var(--edge-rgb)/0.08);border-color:rgb(var(--edge-rgb)/0.18);transform:translateY(-1px)}
.btn.subtle{background:rgb(var(--edge-rgb)/0.03);color:var(--muted);border-color:rgb(var(--edge-rgb)/0.08);box-shadow:none}
.btn.subtle:hover{background:rgb(var(--edge-rgb)/0.06);border-color:rgb(var(--edge-rgb)/0.14);color:var(--ink)}
.btn.small{min-height:36px;padding:6px 14px;font-size:12px;border-radius:8px}
.btn.danger{background:rgb(var(--danger-rgb)/0.12);color:var(--danger);border-color:rgb(var(--danger-rgb)/0.3);box-shadow:none}
.btn.danger:hover{background:rgb(var(--danger-rgb)/0.16);border-color:rgb(var(--danger-rgb)/0.45);color:var(--danger)}
.btn:disabled{opacity:.45;cursor:not-allowed;transform:none!important;box-shadow:none!important}
.provider-button{min-height:54px;display:grid;grid-template-columns:32px 1fr 18px;text-align:left;align-items:center;width:100%;padding:8px 16px}
.provider-button .provider-mark{display:grid;place-items:center;width:30px;height:30px;border-radius:8px;background:transparent;color:var(--ink)}
.provider-button.secondary .provider-mark{background:transparent}
.provider-button .button-arrow{justify-self:end;display:grid;place-items:center;color:var(--muted)}
.auth-card-foot{display:flex;gap:12px;align-items:flex-start;border-top:1px solid rgb(var(--edge-rgb)/0.06);margin-top:24px;padding-top:20px;color:var(--muted);font-size:12px;line-height:1.6}
.privacy-icon{flex-shrink:0;display:grid;place-items:center;width:20px;height:20px;background:rgb(var(--success-rgb)/0.15);color:var(--success);border-radius:50%;margin-top:1px}
.trust-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:54px;gap:18px}
.trust-strip>div{display:flex;gap:14px;align-items:center;border:1px solid rgb(var(--edge-rgb)/0.06);background:var(--surface-muted);border-radius:14px;padding:16px 18px}
.trust-mark{display:grid;place-items:center;border:1px solid rgb(var(--accent-rgb)/0.2);background:rgb(var(--accent-rgb)/0.08);color:var(--accent);border-radius:10px;min-width:38px;height:38px}
.trust-strip strong,.trust-strip small{display:block}
.trust-strip strong{font-size:13px;color:var(--ink);font-weight:700}
.trust-strip small{font-size:12px;color:var(--muted);line-height:1.45;margin-top:2px}
footer{padding:28px 0 36px;display:flex;align-items:center;justify-content:space-between;gap:15px;border-top:1px solid rgb(var(--edge-rgb)/0.06);font-size:12px;color:var(--muted)}
footer a{color:var(--muted)}footer a:hover{color:var(--ink)}
.workspace-head{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-bottom:28px}
.workspace-title{font-size:clamp(30px,3.5vw,42px);line-height:1.15;letter-spacing:-.03em;margin:0 0 8px;color:var(--ink)}
.workspace-desc{color:var(--muted);font-size:15px;max-width:640px;margin:0;line-height:1.6}
.identity-avatar{color:var(--accent);background:rgb(var(--accent-rgb)/0.1);display:grid;place-items:center;width:34px;height:34px;border-radius:9px;border:1px solid rgb(var(--accent-rgb)/0.2)}
.workspace-grid{display:grid;grid-template-columns:minmax(0,1.22fr) minmax(320px,.78fr);align-items:start;gap:20px}
.panel{padding:24px;max-width:none}
.panel h2{font-size:18px;letter-spacing:-.02em;margin:0;line-height:1.3;color:var(--ink);font-weight:700}
.section-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}
.section-kicker{margin:0 0 4px;color:var(--accent);letter-spacing:.12em;font-size:12px;font-weight:750;text-transform:uppercase}
.section-description{color:var(--muted);font-size:13px;line-height:1.6;margin:10px 0 20px}
.count{display:inline-flex;vertical-align:middle;margin-left:8px;padding:2px 8px;border:1px solid rgb(var(--edge-rgb)/0.1);border-radius:6px;color:var(--muted);font-size:12px;font-weight:650;background:rgb(var(--edge-rgb)/0.03)}
.device-history{border:1px solid rgb(var(--edge-rgb)/0.07);border-radius:12px;padding:8px 12px;background:var(--surface-muted)}
.device-history>summary{cursor:pointer;color:var(--muted);font-weight:650;font-size:13px;padding:8px 4px;min-height:38px;display:flex;align-items:center}
.device-history>summary:hover{color:var(--ink)}
.device-history>summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.device-history[open]{display:grid;gap:10px}
.device-history .session{margin-top:4px}
.device-history-note{color:var(--muted);font-size:12px;line-height:1.5;margin:2px 4px 6px}
.device-list{display:grid;gap:12px}
.empty{padding:24px 20px;background:var(--surface-muted);border:1px dashed rgb(var(--edge-rgb)/0.12);border-radius:14px;color:var(--muted);font-size:13px;line-height:1.6}
.device-list .empty{min-height:120px;display:flex;align-items:center;justify-content:center;text-align:center}
.session{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;background:var(--surface-muted);border:1px solid rgb(var(--edge-rgb)/0.07);border-radius:14px;padding:16px}
.session strong{font-size:14px;color:var(--ink);word-break:break-word}
.session p{color:var(--muted);font-size:12px;margin:4px 0}
.session p.connection-reference{color:var(--ink);font-weight:650;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.session>div{min-width:0}
.session-revoke-confirm{flex:1 0 100%;border-top:1px solid rgb(var(--edge-rgb)/0.06);padding-top:12px;margin-top:6px}
.session-revoke-confirm p{margin:0 0 10px;color:var(--danger);font-size:12px;line-height:1.55}
.client-permission{display:inline-flex;align-items:center;border:1px solid rgb(var(--success-rgb)/0.3);background:rgb(var(--success-rgb)/0.1);color:var(--success);border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;margin:8px 0 2px}
.client-permission.limited{border-color:rgb(var(--accent-rgb)/0.25);background:rgb(var(--accent-rgb)/0.08);color:var(--accent)}
.session p.client-permission-help{line-height:1.55;max-width:560px;color:var(--muted);margin-top:8px}
.session-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.session .btn{min-height:36px;font-size:12px;padding:6px 12px}
.status{display:inline-flex;gap:6px;align-items:center;font-size:12px;font-weight:700;padding:3px 9px;border:1px solid rgb(var(--success-rgb)/0.3);border-radius:999px;background:rgb(var(--success-rgb)/0.1);color:var(--success)}
.status:before{content:"";width:6px;height:6px;border-radius:50%;background:var(--success);box-shadow:none}
.status.off{border-color:rgb(var(--edge-rgb)/0.1);background:rgb(var(--edge-rgb)/0.04);color:var(--muted)}
.status.off:before{background:var(--muted);box-shadow:none}
.setup-steps{display:grid;gap:0;margin:16px 0}
.setup-steps p{display:grid;grid-template-columns:26px minmax(0,1fr);align-items:start;gap:12px;border-bottom:1px solid rgb(var(--edge-rgb)/0.05);margin:0;padding:12px 0;font-size:13px;color:var(--muted)}
.setup-steps strong{color:var(--ink);font-weight:650}
.setup-steps p>span:first-child{border:1px solid rgb(var(--accent-rgb)/0.25);background:rgb(var(--accent-rgb)/0.1);color:var(--accent);width:24px;height:24px;border-radius:7px;display:grid;place-items:center;font-weight:800;font-size:12px}
.setup-steps .step-copy{min-width:0;line-height:1.6;overflow-wrap:break-word}
.setup-steps .step-copy a{font-weight:650;text-underline-offset:3px}
.pair-button{width:100%;justify-content:space-between;padding:12px 16px;margin:6px 0 14px}
.pairing-actions{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.code{display:inline-flex;align-items:center;justify-content:center;max-width:100%;letter-spacing:.12em;font-size:22px;font-weight:800;color:var(--accent);background:var(--surface-muted);border:1px solid rgb(var(--accent-rgb)/0.25);border-radius:10px;min-height:50px;padding:6px 16px;margin:0;user-select:all;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.muted,.meta{color:var(--muted);font-size:12px}
.pairing-panel .muted{line-height:1.6}
.usage-panel{margin-top:20px}
.usage-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.usage-stat{padding:16px;background:var(--surface-muted);border:1px solid rgb(var(--edge-rgb)/0.07);border-radius:12px}
.usage-stat strong{display:block;font-size:28px;line-height:1.1;letter-spacing:-.04em;color:var(--ink);font-variant-numeric:tabular-nums;font-weight:800}
.usage-stat span{display:block;color:var(--muted);font-size:12px;margin-top:6px}
.usage-panel .muted{margin:12px 0 0}
.plan-box{padding:18px;margin-bottom:24px;background:var(--surface-muted);border:1px solid var(--edge);border-radius:12px}
.plan-actions{display:flex;flex-wrap:wrap;gap:8px}
.plan-used{margin:12px 0 0}
.plan-used strong{font-size:28px;font-weight:760;color:var(--ink);font-variant-numeric:tabular-nums}
.plan-box progress{display:block;width:100%;height:8px;accent-color:#0084ff;margin:10px 0}
.plan-confirming{margin:12px 0 0;font-size:14px}
.clients-panel{margin-top:20px}
.clients-panel .empty{padding:16px}
.account-actions{display:flex;justify-content:flex-end;margin-top:24px}
.account-panel .section-description{max-width:760px}
.account-danger{margin-top:22px;border:1px solid rgb(var(--danger-rgb)/.25);background:var(--surface-muted);padding:16px 18px;border-radius:12px;max-width:760px}
.account-danger h3{color:var(--ink);font-size:14px;font-weight:700;margin:0 0 8px}
.account-danger label{display:block;margin:16px 0 8px;font-size:13px;color:var(--ink)}
.account-danger input{display:block;min-height:44px;width:100%;max-width:380px;color:var(--ink);background:var(--canvas);border:1px solid var(--edge);border-radius:9px;padding:10px 12px;font:inherit}
.account-danger input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.account-danger .btn{margin-top:12px}
.account-danger .muted,.account-danger [role="status"]{font-size:12px;line-height:1.6}

.notice{background:var(--surface-muted);border:1px solid rgb(var(--accent-rgb)/0.25);color:var(--muted);border-radius:11px;padding:12px 16px;font-size:13px}
.notice.error{background:rgb(var(--danger-rgb)/0.1);border-color:rgb(var(--danger-rgb)/0.3);color:var(--danger)}
#notice{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:1000;background:var(--surface);border:1px solid rgb(var(--accent-rgb)/0.35);color:var(--ink);padding:10px 22px;border-radius:9999px;box-shadow:0 6px 24px rgb(15 23 42/.14);font-size:13px;font-weight:550;max-width:90vw;text-align:center;pointer-events:none}
#notice:empty{display:none!important}
#notice.error{border-color:rgb(var(--danger-rgb)/0.45);background:var(--surface);color:var(--danger);box-shadow:0 6px 24px rgb(15 23 42/.14)}
.scopes{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;list-style:none;padding:0;margin:18px 0}
.scopes li{border:1px solid rgb(var(--edge-rgb)/0.08);border-radius:12px;padding:12px 14px;background:var(--surface-muted);font-size:13px;transition:border-color .15s}
.scopes li:hover{border-color:rgb(var(--accent-rgb)/0.3)}
.scopes li strong,.scopes li small,.scopes li code{display:block}
.scope-option{display:flex;gap:12px;align-items:flex-start;cursor:pointer;min-height:44px}
.scope-option input{width:18px;height:18px;accent-color:var(--primary);flex:0 0 18px;margin:3px 0 0}
.scope-option input:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.scope-option span{min-width:0}
.scopes li strong{color:var(--ink);font-size:13px;font-weight:650}
.scopes li small{color:var(--muted);font-size:12px;line-height:1.5;margin-top:4px}
.scopes li code{color:var(--muted);font-size:12px;overflow-wrap:anywhere;margin-top:8px}
.consent-optional{font-size:15px;margin:18px 0 4px}
.segment{border-top:1px solid rgb(var(--edge-rgb)/0.06);margin-top:20px;padding-top:20px}
[hidden]{display:none!important}

.panel{position:relative;overflow:hidden}
.client-manage{width:100%;margin-top:8px;border-top:1px solid rgb(var(--edge-rgb)/0.06);padding-top:10px}
.client-manage summary{cursor:pointer;display:inline-flex;align-items:center;color:var(--accent);font-size:12px;font-weight:700;padding:8px 2px;min-height:38px}
.client-manage summary:hover{color:var(--accent)}
.client-manage summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.client-scope-grid{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
.client-scope{border:1px solid rgb(var(--edge-rgb)/0.08);color:var(--muted);padding:5px 10px;border-radius:7px;font-size:12px}
.client-scope.granted{border-color:rgb(var(--success-rgb)/0.3);background:rgb(var(--success-rgb)/0.08);color:var(--success)}
.client-manage .btn.danger{margin-top:10px}

.guided-panel{padding:clamp(20px,2.5vw,30px);margin-bottom:20px}
.guided-panel .section-heading{margin-bottom:6px}
.guided-panel .section-description{max-width:720px;margin:0 0 18px}
.guided-primary{margin:14px 0 20px}.guided-primary .btn{min-height:44px;max-width:100%;overflow-wrap:anywhere;text-align:center}
@media(max-width:640px){.guided-primary .btn{width:100%}}
#extensions-title:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
.guided-progress{padding:0;margin:0 0 22px;list-style:none;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.guided-progress li{display:flex;gap:9px;align-items:center;min-width:0;font-size:12px;color:var(--muted);padding:10px;border:1px solid rgb(var(--edge-rgb)/0.06);border-radius:10px;background:var(--surface-muted)}
.guided-progress .guided-number{flex-shrink:0;display:grid;place-items:center;width:24px;height:24px;border-radius:7px;background:rgb(var(--edge-rgb)/0.06);font-weight:800;font-size:12px}
.guided-progress li[data-state="done"]{border-color:rgb(var(--success-rgb)/0.3);background:rgb(var(--success-rgb)/0.08);color:var(--success)}
.guided-progress li[data-state="done"] .guided-number{background:rgb(var(--success-rgb)/0.2);color:var(--success)}
.guided-progress li[data-state="current"]{border-color:rgb(var(--accent-rgb)/0.4);background:rgb(var(--accent-rgb)/0.1);color:var(--ink)}
.guided-progress li[data-state="current"] .guided-number{background:var(--primary);color:#fff}
.guided-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);gap:20px}
.guided-choice,.guided-status{min-width:0}
.client-chooser{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.client-choice{border:1px solid rgb(var(--edge-rgb)/0.08);border-radius:9px;background:rgb(var(--edge-rgb)/0.03);color:var(--muted);padding:8px 13px;min-height:40px;cursor:pointer;font-size:13px;font-weight:650;transition:background .15s,border-color .15s}
.client-choice:hover{border-color:rgb(var(--edge-rgb)/0.16);color:var(--ink)}
.client-choice[aria-pressed="true"]{background:var(--primary);color:var(--on-primary);border-color:transparent;box-shadow:none}
.client-choice:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.guided-instructions{border:1px solid rgb(var(--edge-rgb)/0.07);background:var(--surface-muted);border-radius:12px;padding:16px;min-width:0}
.guided-instructions strong{font-size:14px;color:var(--ink)}
.guided-instructions p{line-height:1.55;margin:6px 0 12px;color:var(--muted)}
.guided-config{display:block;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--surface-muted);color:var(--accent);border:1px solid rgb(var(--accent-rgb)/0.2);border-radius:9px;font-size:12px;max-height:160px;overflow:auto;padding:12px;user-select:all;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.guided-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.guided-actions .btn{min-height:38px}
.guided-status{border:1px solid rgb(var(--edge-rgb)/0.07);border-radius:12px;background:var(--surface-muted);padding:4px 16px}
.guided-status-line{padding:12px 0;border-bottom:1px solid rgb(var(--edge-rgb)/0.05);display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.guided-status-line:last-child{border-bottom:0}
.guided-status-line>span{font-size:12px;text-transform:uppercase;color:var(--muted);font-weight:750;letter-spacing:.08em}
.guided-status-line strong{font-size:13px;color:var(--ink)}
.guided-status-line a{font-size:12px;text-underline-offset:3px}
.guided-status-line p{margin:2px 0 6px;font-size:12px;color:var(--muted)}
.sample-board{display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0 0 20px;padding:14px 16px;border:1px solid rgb(var(--accent-rgb)/0.25);border-radius:11px;background:var(--surface-muted)}.sample-board[hidden]{display:none}
.sample-board div{flex:1 1 280px;min-width:0}.sample-board p{margin:4px 0 0;font-size:13px}.sample-board .btn{min-height:44px}
.start-choice{border:0;margin:0 0 22px;padding:0;display:grid;gap:12px}.start-choice legend{font-weight:600;padding:0;margin-bottom:12px}.start-choice .scope-option{padding:14px 16px;border:1px solid rgb(var(--edge-rgb)/0.06);border-radius:11px;background:var(--surface-muted)}.start-choice strong,.start-choice small{display:block;font-size:14px}.start-choice small{margin-top:4px;color:var(--muted);font-size:13px}
.guided-hint{margin:16px 0 0;border-top:1px solid rgb(var(--edge-rgb)/0.06);padding-top:12px;color:var(--accent);font-size:13px}

@media(max-width:960px){
  .guided-grid{grid-template-columns:1fr}
  .landing-grid{grid-template-columns:1fr;gap:32px;min-height:0}
  .landing-intro{max-width:690px}
  .auth-card{max-width:600px}
  .workspace-grid{grid-template-columns:1fr}
  .trust-strip{margin-top:36px}
}
@media(max-width:640px){
  .guided-progress{grid-template-columns:repeat(2,minmax(0,1fr))}
  .guided-progress li{padding:8px}
  .guided-panel{padding:18px}
  .guided-actions>.btn{flex:1 1 140px}
  .wrap{width:min(100% - 28px,1180px)}
  .nav{min-height:70px}
  .nav-right{gap:9px}
  .tag{display:none}
  .nav-link{font-size:12px}
  main{padding:32px 0 48px}
  .hero{font-size:clamp(30px,8vw,42px)}
  .subtitle{font-size:14px}
  .auth-card,.panel{padding:20px;border-radius:16px}
  .trust-strip{grid-template-columns:1fr;gap:10px}
  .workspace-head{flex-direction:column;align-items:stretch}
  .session{flex-direction:column;align-items:stretch}
  .session button{width:100%}
  .session-actions{width:100%;flex-direction:column;align-items:stretch}
  .code{font-size:18px}
  .usage-grid{grid-template-columns:1fr 1fr 1fr;gap:8px}
  .usage-stat{padding:12px}
  .usage-stat strong{font-size:22px}
  .usage-stat span{font-size:12px}
  footer{flex-direction:column;align-items:flex-start}
}
@media(max-width:400px){
  main{padding-top:20px}
  .hero{font-size:clamp(26px,8.5vw,32px)}
  .auth-card,.panel{padding:16px}
}

/* A professional engineering workspace: quiet surfaces, clear action hierarchy. */
.nav{min-height:72px;border-color:var(--edge)}
.hero{max-width:650px}
.landing-grid{grid-template-columns:minmax(0,1.3fr) minmax(320px,.7fr)}
.auth-card{border:1px solid var(--edge);padding:32px}
.auth-card-top{margin-bottom:16px}
.auth-card .provider-button{background:var(--surface);border-color:var(--edge);color:var(--ink)}
.auth-card .provider-button:hover{background:var(--surface-muted);border-color:var(--accent)}
.auth-card .provider-mark{background:transparent;color:var(--ink)}
.trust-strip{gap:22px;border-top:1px solid var(--edge);padding-top:20px}
.trust-strip>div{border:0;background:transparent;border-radius:0;padding:0}
.trust-mark{border:0;background:transparent;min-width:28px;height:32px}
.panel,.session,.guided-status,.guided-instructions,.usage-stat{border-color:var(--edge)}
.panel{box-shadow:none}
.panel h2{font-weight:660}
.section-kicker,.eyebrow{letter-spacing:.09em}
.pairing-setup>summary{cursor:pointer;min-height:44px;padding:11px 0;font-weight:650;font-size:14px;color:var(--ink)}
.pairing-setup>summary:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
.pairing-setup>summary{margin-top:6px}
.guided-panel .guided-status{background:var(--surface-muted)}
#cloud-root[data-ready="true"] .guided-progress,#cloud-root[data-ready="true"] #copy-first-question{display:none}
#cloud-root[data-ready="false"] .guided-last{display:none}
#cloud-root[data-ready="true"] .guided-grid{grid-template-columns:minmax(0,1fr)}
#cloud-root[data-ready="true"] .guided-status{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;padding:12px 16px}
#cloud-root[data-ready="true"] .guided-status-line{border-bottom:0}
#cloud-root[data-ready="true"] .guided-status-line+ .guided-status-line{border-left:1px solid var(--edge);padding-left:16px}
#notice{border-radius:10px;pointer-events:auto;overflow-wrap:anywhere;max-width:min(90vw,560px)}
@media(max-width:960px){.landing-grid{grid-template-columns:1fr}.auth-card{max-width:600px}}
@media(max-width:640px){
  .auth-card{padding:22px}
  #cloud-root[data-ready="true"] .guided-status,
  #cloud-root[data-ready="true"] .guided-status-line+ .guided-status-line{border-left:0;padding-left:0;border-top:1px solid var(--edge)}
}

/* Account-only workspace shell: a task rail, not a second routing system. */
.skip-link{position:fixed;z-index:1100;top:12px;left:12px;padding:12px 18px;border-radius:8px;background:var(--primary);color:var(--on-primary);font-weight:650;transform:translateY(-160%)}
.skip-link:focus{transform:none;color:var(--on-primary)}
.workspace-shell{width:min(100% - 48px,1456px);display:grid;grid-template-columns:208px minmax(0,1fr);column-gap:clamp(24px,4vw,64px);align-items:start}
.workspace-shell>.nav{grid-column:1/-1}
.workspace-shell>main{min-width:0;padding-top:32px}
.workspace-shell>footer{grid-column:2}
.workspace-nav{position:sticky;top:24px;align-self:start;margin-top:32px;padding:12px 0 20px;border-right:1px solid var(--edge);padding-right:16px;display:flex;flex-direction:column;gap:4px}
.workspace-nav-label{font-size:12px;letter-spacing:.1em;font-weight:700;text-transform:uppercase;color:var(--muted);margin:0 0 10px 12px}
.workspace-nav a{display:flex;align-items:center;gap:12px;min-height:44px;padding:9px 12px;border:1px solid transparent;border-radius:9px;color:var(--muted);font-size:14px;font-weight:600;line-height:1.35}
.workspace-nav a svg{width:19px;height:19px;flex-shrink:0;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.workspace-nav a:hover,.workspace-nav a:focus-visible{background:rgb(var(--accent-rgb)/.09);color:var(--ink);border-color:rgb(var(--accent-rgb)/.18)}
.workspace-nav a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.workspace-shell [id]{scroll-margin-top:24px}
.workspace-shell main:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
.workspace-shell .workspace-title{font-size:clamp(28px,3vw,36px);letter-spacing:-.035em}
.workspace-shell .workspace-desc{max-width:56ch}
@media(max-width:1050px){
  .workspace-shell{display:block;width:min(100% - 48px,1180px)}
  .workspace-shell>main{padding-top:24px}
}
@media(max-width:640px){
  .workspace-shell{width:calc(100% - 28px)}
}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;transition:none!important}}


/* Contemporary engineering-workspace finish: calm dark depth and clear active wayfinding. */
:root{
  --accent:#76d5c5;--accent-rgb:118 213 197;
  --primary:#176c74;--primary-hover:#12565f;
  --muted:#b7c6d7;--surface:#161f2b;--surface-muted:#111a25;
}
body{
  background:radial-gradient(ellipse 900px 450px at 75% -240px,rgb(var(--accent-rgb)/.105),transparent 80%),var(--canvas);
}
.workspace-shell>.nav{border-bottom-color:rgb(var(--edge-rgb)/.11)}
.nav{border-bottom-color:rgb(var(--edge-rgb)/.12)}
.brand-name{letter-spacing:-.035em}
.nav-link{transition:color .15s ease}
.nav-link:hover{color:var(--accent)}
.workspace-head{margin-bottom:30px}
.workspace-head .eyebrow{letter-spacing:.18em}
.workspace-title{font-weight:750}
.workspace-desc{line-height:1.65}
.panel,.auth-card{
  background:linear-gradient(155deg,rgb(27 39 53/.98),rgb(18 27 39/.99));
  border:1px solid rgb(var(--edge-rgb)/.125);
  box-shadow:0 10px 30px rgb(0 0 0/.10),inset 0 1px 0 rgb(255 255 255/.025);
}
.panel{border-radius:18px}
.panel:focus-within{border-color:rgb(var(--accent-rgb)/.32)}
.guided-panel{border-color:rgb(var(--accent-rgb)/.24);background:linear-gradient(125deg,rgb(25 47 55/.96),rgb(18 28 41/.99) 65%)}
.section-kicker{letter-spacing:.15em}
.section-heading{min-height:35px}
.section-description{color:var(--muted)}
.journey-heading,.trust-section>h2{font-size:15px;color:var(--ink);letter-spacing:-.015em;font-weight:710;margin:0 0 14px}
.journey{border-top:1px solid rgb(var(--edge-rgb)/.08)}
.journey-step{border-top:none;border-bottom:1px solid rgb(var(--edge-rgb)/.10)}
.trust-section{margin-top:40px}
.code:empty{display:none}.client-chooser{margin-top:16px}#connections-title:focus{outline:none}.pair-button{justify-content:center}.session .client-permission{margin-left:10px}
.client-steps{margin:14px 0 0;padding-left:20px;display:grid;gap:8px;font-size:14px;line-height:1.55;color:var(--ink)}
.consent-page{max-width:640px;margin:0 auto}.consent-heading{font-size:clamp(26px,4vw,36px);line-height:1.2;letter-spacing:-.03em;margin:0 0 22px;color:var(--ink);overflow-wrap:anywhere}
.consent-lead{margin:0 0 16px;font-size:14px}.consent-details{margin:18px 0}.consent-details summary{cursor:pointer;min-height:44px;display:flex;align-items:center;color:var(--accent);font-size:13px}
.start-choice .scope-option:has(input:checked){border-color:rgb(var(--accent-rgb)/.5)}
.ask-examples,.routes{margin-top:40px}.ask-examples h2,.routes h2{font-size:22px;letter-spacing:-.02em;margin:0 0 14px}
.ask-examples ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:10px}.ask-examples li{border:1px solid rgb(var(--edge-rgb)/.1);border-radius:12px;padding:11px 15px;background:var(--surface-muted);font-size:14px;color:var(--ink)}
.route-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}.route{border:1px solid rgb(var(--edge-rgb)/.1);border-radius:13px;padding:22px;background:var(--surface);display:flex;flex-direction:column}
.route h3{margin:0;font-size:17px;color:var(--ink)}.route-lead{margin:4px 0 12px;color:var(--accent);font-size:13px;font-weight:650}.route ul{margin:0 0 20px;padding-left:18px;display:grid;gap:8px;color:var(--muted);font-size:14px;line-height:1.55}.route .btn{margin-top:auto;align-self:flex-start}
.sample-report{margin-top:40px}.sample-report h2{font-size:22px;letter-spacing:-.02em;margin:0 0 8px}
.sample-report-intro,.sample-report-note{color:var(--muted);font-size:14px;line-height:1.65;max-width:760px;margin:0 0 18px}.sample-report-note{font-size:13px;margin:16px 0 0}
.sample-report-grid{display:grid;gap:18px}.sample-report img{display:block;width:100%;max-width:640px;height:auto;border-radius:12px;border:1px solid rgb(var(--edge-rgb)/.1)}
.sample-report ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:10px}
.sample-report li{border:1px solid rgb(var(--edge-rgb)/.08);border-radius:12px;padding:14px 16px;background:var(--surface-muted);font-size:13px}
.sample-report li strong{display:block;font-size:14px;color:var(--ink)}.sample-report li p{margin:6px 0 8px;color:var(--muted);line-height:1.55}
.sample-report-where{display:block;margin-top:3px;color:var(--accent);font-size:12px}
.trust-section .trust-strip{margin-top:12px}
.auth-card{border-radius:20px;box-shadow:0 18px 45px rgb(0 0 0/.18)}
.btn{transition:background .16s ease,border-color .16s ease,box-shadow .16s ease}
.btn:not(.subtle):not(.secondary):not(.danger){box-shadow:0 6px 18px rgb(13 102 102/.16)}
.btn:not(.subtle):not(.secondary):not(.danger):hover{box-shadow:0 7px 22px rgb(13 102 102/.24)}
.workspace-nav{border-right-color:rgb(var(--edge-rgb)/.13);gap:5px;padding-right:18px}
.workspace-nav-label{color:var(--muted);margin-bottom:12px}
.workspace-nav a{position:relative;border-radius:11px;transition:background .16s,border-color .16s,color .16s}
.workspace-nav a:hover{color:var(--ink);border-color:rgb(var(--accent-rgb)/.20)}
.workspace-nav a[aria-current="location"]{
  color:var(--ink);background:linear-gradient(92deg,rgb(var(--accent-rgb)/.16),rgb(var(--accent-rgb)/.045));
  border-color:rgb(var(--accent-rgb)/.27);
  box-shadow:inset 0 0 0 1px rgb(var(--accent-rgb)/.025)
}
.workspace-nav a[aria-current="location"] svg{color:var(--accent)}
.workspace-nav a[aria-current="location"]:before{
  content:"";position:absolute;left:0;top:11px;bottom:11px;width:3px;border-radius:0 3px 3px 0;background:var(--accent)
}
.workspace-nav-footer{font-size:12px;line-height:1.55;color:var(--muted);margin:22px 12px 0;padding-top:16px;border-top:1px solid rgb(var(--edge-rgb)/.1)}
.nav-usage-heading span,.nav-security span{color:var(--success);margin-right:5px}
.usage-stat,.guided-instructions,.guided-status,.empty,.session{
  background:rgb(9 16 26/.25);border-color:rgb(var(--edge-rgb)/.12)
}
.workspace-shell [id]{scroll-margin-top:32px}
@media(max-width:640px){
  .panel,.auth-card{border-radius:16px}
  .nav-right{gap:10px}
  .nav-link{font-size:12px}
}




/* Product-family workspace: quiet graphite surfaces, bright blue actions. */
:root{
  --canvas:#10131a;--surface:#1b202b;--surface-muted:#161a23;
  --ink:#f4f7fc;--muted:#a4b0c4;--accent:#72b6ff;--accent-rgb:114 182 255;
  --primary:#0a6cc4;--primary-hover:#085aa6;--edge-rgb:147 166 196;
  --edge:rgb(var(--edge-rgb)/.19);--success:#65d8a8;
}
body{background:var(--canvas)}
[hidden]{display:none!important}
.nav{border-bottom-color:var(--edge)}
.hero{font-weight:810;font-size:clamp(38px,5.3vw,70px);line-height:1.08}
.landing-grid{gap:clamp(30px,5vw,80px);min-height:500px}
.panel,.auth-card{background:var(--surface);border-color:var(--edge);border-radius:13px;box-shadow:none}
.guided-panel{background:var(--surface);border-color:var(--edge)}
.btn{border-radius:9px}
.btn:not(.subtle):not(.secondary):not(.danger){box-shadow:0 4px 14px rgb(0 132 255/.15)}
.workspace-shell{width:100%;max-width:none;grid-template-columns:240px minmax(0,1fr);column-gap:0;min-height:100vh;align-items:start}
.workspace-shell>.nav{grid-column:1;grid-row:1;min-height:94px;padding:20px 18px;background:#141822;border-right:1px solid var(--edge);border-bottom:0;justify-content:flex-start}
.workspace-shell>.nav .nav-right{display:none}
.workspace-shell>.nav .brand-name{font-size:15px;white-space:normal}
.workspace-shell>.workspace-nav{grid-column:1;grid-row:2/4;align-self:stretch;position:sticky;top:0;margin:0;min-height:calc(100vh - 94px);border-right:1px solid var(--edge);background:#141822;padding:16px 14px 22px;gap:4px}
.workspace-shell>main{grid-column:2;grid-row:1/3;padding:24px clamp(24px,4vw,56px) 45px;min-width:0;min-height:calc(100vh - 80px)}
.workspace-shell>footer{grid-column:2;grid-row:3;margin:0 clamp(24px,4vw,56px);padding:22px 0}
.workspace-breadcrumb{display:flex;justify-content:space-between;gap:12px;color:var(--muted);font-size:12px;padding-bottom:18px;border-bottom:1px solid var(--edge);margin-bottom:28px}
.workspace-breadcrumb strong{font-weight:600;color:var(--ink)}
.workspace-session{white-space:nowrap}.workspace-session span,.nav-security span{color:var(--success)}
.workspace-shell .workspace-title{font-size:30px;font-weight:760}
.workspace-head{margin-bottom:24px}
.workspace-nav a[aria-current="location"]{background:#1c2739;color:var(--ink);border-color:#254065;box-shadow:none}
.workspace-nav a[aria-current="location"] svg{color:#38a1ff}
.workspace-nav a[aria-current="location"]:before{display:none}
.workspace-nav a{border-radius:8px;min-height:46px}
.workspace-nav a+.workspace-nav-label{margin-top:14px}
.workspace-nav-footer{margin:auto 0 0;padding:18px 3px 0;border:0}
.nav-usage{padding:13px;background:var(--surface);border:1px solid var(--edge);border-radius:10px}
.nav-usage-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px}
.nav-usage-heading strong{color:var(--ink);font-weight:650}
.nav-usage progress{display:block;width:100%;height:8px;accent-color:#0084ff;margin:10px 0}
.nav-usage p,.nav-usage small{display:block;font-size:12px;color:var(--muted);margin:4px 0}
.nav-usage .nav-usage-link{font-size:12px;min-height:36px;padding:6px 0;color:var(--accent);background:transparent}
.nav-security{margin:18px 6px 0;font-size:12px}
.workspace-nav .nav-account{display:flex;align-items:center;gap:10px;margin-top:10px;padding:9px;border:1px solid transparent;border-radius:8px;color:var(--ink)}
.nav-account:hover,.nav-account:focus-visible{border-color:var(--edge);background:var(--surface)}
.nav-account[aria-current="location"]{background:#1c2739;border-color:#254065}
.nav-account-text{min-width:0}
.nav-account-text strong,.nav-account-text small{display:block;overflow-wrap:anywhere;font-size:12px}
.nav-account-text small{color:var(--muted);font-size:12px}
.nav-account-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:8px 6px 0;font-size:12px}
.workspace-nav .nav-account-actions a{display:inline-flex;align-items:center;gap:0;min-height:36px;padding:0;border:0;font-size:12px;color:var(--muted)}
.workspace-nav .nav-account-actions a:hover{color:var(--ink);background:transparent}
.heading-actions{display:flex;flex-wrap:wrap;gap:8px}
.workspace-shell .workspace-grid{display:flex;flex-direction:column;gap:20px;margin:0}
.workspace-grid[data-empty="true"] .pairing-panel{order:-1}
.workspace-shell .panel{margin-top:0;width:100%}
.workspace-shell .guided-grid{display:block}
.workspace-shell .guided-status{margin-top:18px}
.workspace-shell .usage-period{display:flex;justify-content:space-between;align-items:center;gap:18px;padding:18px;margin:18px 0;background:var(--surface-muted);border:1px solid var(--edge);border-radius:10px}
.usage-period strong{font-size:28px;font-weight:760;font-variant-numeric:tabular-nums}
.usage-period p{font-size:12px;color:var(--muted);margin:0}
.workspace-shell .account-actions{margin-top:22px}
.admin-panel .usage-grid{grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin:18px 0}
.admin-panel label{display:block;margin:14px 0 8px;font-size:13px;color:var(--ink)}
.admin-panel input{display:block;min-height:44px;width:100%;max-width:420px;color:var(--ink);background:var(--canvas);border:1px solid var(--edge);border-radius:9px;padding:10px 12px;font:inherit}
.admin-panel input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
#admin-status.error{color:var(--danger)}
.admin-table-wrap{overflow-x:auto;margin-top:12px;border:1px solid var(--edge);border-radius:10px}
.admin-table{width:100%;min-width:760px;border-collapse:collapse;font-size:13px;text-align:left}
.admin-table th,.admin-table td{padding:10px 12px;border-bottom:1px solid var(--edge);vertical-align:top;text-align:left}
.admin-table th{color:var(--muted);font-size:12px;letter-spacing:.05em;text-transform:uppercase}
.admin-table tr:last-child td{border-bottom:0}
.admin-table small{display:block;margin-top:4px;color:var(--muted);overflow-wrap:anywhere}
.admin-pager{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:12px 0;font-size:12px;color:var(--muted)}
.admin-detail{margin:18px 0;padding:16px 18px;border:1px solid var(--edge);border-radius:12px;background:var(--surface-muted);overflow-wrap:anywhere}
.admin-detail h3{margin:0 0 4px;font-size:16px}
.admin-detail h4{margin:18px 0 8px;font-size:13px}
.admin-detail dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:12px 0 0}
.admin-detail dt{color:var(--muted);font-size:12px}
.admin-detail dd{margin:2px 0 0;font-size:13px}
.admin-detail ul,.admin-log{list-style:none;margin:0;padding:0}
.admin-detail li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--edge);font-size:12px}
.admin-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:20px}
.admin-actions input{max-width:280px}
.admin-log li{padding:8px 0;border-top:1px solid var(--edge);color:var(--muted);font-size:12px}
@media(min-width:901px){
  .workspace-shell{display:grid;grid-template-rows:94px minmax(0,1fr) auto}
  .workspace-shell>.nav,.workspace-shell>.workspace-nav{position:sticky}
  .workspace-shell>.nav{top:0;z-index:2}
  .workspace-shell>.workspace-nav{top:94px;max-height:calc(100vh - 94px);overflow-y:auto}
}
@media(max-width:900px){
  .workspace-shell{display:block;width:calc(100% - 32px);min-height:0}
  .workspace-shell>.nav{min-height:72px;background:transparent;border:0;padding:14px 0}
  .workspace-shell>.nav .nav-right{display:flex;gap:8px}
  .workspace-shell>.workspace-nav{position:static;min-height:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-right:0;border-bottom:1px solid var(--edge);background:transparent;padding:10px 0 16px}
  .workspace-nav-label,.workspace-nav-footer{grid-column:1/-1}
  .nav-usage,.nav-security{display:none}
  .workspace-shell>.workspace-nav>a{min-width:0;gap:8px;padding:8px;font-size:13px}
  .workspace-shell>.workspace-nav>a svg{width:16px;height:16px}
  .workspace-shell>main{padding:20px 0 35px;min-height:0}
  .workspace-shell>footer{margin:0}
}
@media(max-width:540px){
  .workspace-shell>.workspace-nav{grid-template-columns:repeat(2,minmax(0,1fr))}
  .workspace-shell>.nav .nav-right .tag{display:none}
  .workspace-breadcrumb{margin-bottom:20px}
  .workspace-shell .usage-period{align-items:flex-start;flex-direction:column;gap:8px}
  .workspace-shell>.workspace-nav{grid-template-columns:repeat(3,minmax(0,1fr));margin-top:0;padding:4px 0 10px}
  .workspace-shell>.workspace-nav>.workspace-nav-label,.workspace-breadcrumb,.nav-account-text small{display:none}
  .workspace-shell>.workspace-nav>a{flex-direction:column;justify-content:center;gap:4px;min-height:52px;padding:6px 2px;text-align:center;font-size:12px}
  .workspace-shell>.workspace-nav>.workspace-nav-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 12px;margin:0;padding:0}
  .workspace-shell .workspace-nav-footer .nav-account,.workspace-shell .nav-account-actions{margin:0}
}
@media(max-width:640px){
  .admin-table-wrap{overflow:visible;border:0}
  .admin-table,.admin-table tbody,.admin-table tr,.admin-table td{display:block;min-width:0}
  .admin-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .admin-table tr{margin-bottom:10px;border:1px solid var(--edge);border-radius:10px}
  .admin-table td[data-label]{display:flex;justify-content:space-between;gap:12px;padding:6px 12px;border:0;text-align:right}
  .admin-table td[data-label]:before{content:attr(data-label);color:var(--muted);text-align:left}
  .admin-table td[data-label="Account"]{display:block;padding-top:10px;text-align:left;overflow-wrap:anywhere}
  .admin-table td[data-label="Account"]:before{content:none}
}

`;

export const CLOUD_JS = String.raw`
(() => {
  "use strict";
  const root = document.getElementById('cloud-root');
  if (!root) return;
  const page = root.dataset.page;
  const query = window.location.search.slice(1);
  const get = (id) => document.getElementById(id);
  const setText = (id, value) => { const el = get(id); if (el) { el.textContent = String(value); if (id === 'notice') el.classList.remove('error'); } };
  const fail = (error) => { setText('notice', error instanceof Error ? error.message : 'The request failed. Please retry.'); const n = get('notice'); if (n) n.classList.add('error'); };
  const request = async (url, options) => {
    let response;
    try {
      response = await fetch(url, { credentials: 'same-origin', ...options });
    } catch {
      const error = new Error('Cannot reach EasyEDA Cloud. Check your connection and any separate access sign-in, then refresh.');
      error.unreachable = true;
      throw error;
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(typeof result?.message === 'string' ? result.message : 'Request failed (' + response.status + ').');
      error.status = response.status;
      throw error;
    }
    return result;
  };
  const post = (url, body) => request(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const el = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = String(value);
    return node;
  };
  const showLocation = (data) => {
    if (data?.url && data?.redirect === false) throw new Error('Unable to open the authorization page.');
    if (typeof data?.url !== 'string') throw new Error('Authorization did not return a destination.');
    window.location.assign(data.url);
  };
  if (page === 'sign-in') {
    const providers = document.querySelectorAll('[data-provider]');
    let signingIn = false;
    const setSignInPending = (pending) => {
      signingIn = pending;
      providers.forEach((button) => { button.disabled = pending; });
    };
    // Returning via browser history must not leave the provider buttons locked.
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) {
        setSignInPending(false);
        setText('notice', '');
      }
    });
    providers.forEach((button) => {
      button.addEventListener('click', async () => {
        if (signingIn) return;
        // Disabling the focused provider button drops keyboard focus to the page.
        // Restore it after an error only if the owner has not focused another control.
        const restoreFocusOnError = document.activeElement === button;
        setSignInPending(true);
        setText('notice', 'Opening ' + button.dataset.provider + ' sign-in…');
        try {
          const body = { provider: button.dataset.provider };
          if (query) body.oauth_query = query;
          else body.callbackURL = '/cloud';
          const result = await post('/api/auth/sign-in/social', body);
          showLocation(result);
        } catch (error) {
          fail(error);
          setSignInPending(false);
          if (restoreFocusOnError && document.activeElement === document.body) {
            button.focus({ preventScroll: true });
          }
        }
      });
    });
  }
  if (page === 'consent') {
    // The checkboxes hold what is granted; the two choices only set them.
    const scopeInputs = Array.from(document.querySelectorAll('input[name="cloud-scope"]'));
    const modes = Array.from(document.querySelectorAll('input[name="access-mode"]'));
    const editing = scopeInputs.filter((input) => input.dataset?.edits === 'true');
    modes.forEach((mode) => mode.addEventListener('change', () => {
      editing.forEach((input) => { input.checked = mode.value === 'edit'; });
    }));
    const syncModes = () => {
      const granted = editing.filter((input) => input.checked).length;
      modes.forEach((mode) => {
        mode.checked = granted === (mode.value === 'edit' ? editing.length : 0);
      });
    };
    editing.forEach((input) => input.addEventListener('change', syncModes));
    if (modes.length) syncModes();
    document.querySelectorAll('[data-consent]').forEach((button) => {
      button.addEventListener('click', async () => {
        const restoreFocusOnError = document.activeElement === button;
        document.querySelectorAll('[data-consent]').forEach((b) => {b.disabled = true;});
        setText('notice', 'One moment…');
        try {
          const accepted = button.dataset.consent === 'allow';
          const selected = accepted
            ? Array.from(document.querySelectorAll('input[name="cloud-scope"]:checked'),
                (input) => input.value).filter((value) => typeof value === 'string')
            : [];
          if (accepted && selected.length === 0) {
            throw new Error('Select at least one permission, or choose Cancel.');
          }
          // Chosen before the grant, so the first question of the AI app already has a board.
          if (accepted && get('start-with-sample')?.checked) {
            await request('/cloud/api/sample-board', {
              method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({active:true}),
            });
          }
          const sendChoice = () => post('/api/auth/oauth2/consent', {
            accept: accepted,
            oauth_query: query,
            ...(accepted ? { scope: selected.join(' ') } : {}),
          });
          // A dropped connection must not strand the owner between two apps. Repeating
          // the same signed choice is safe: at worst an unused one-time code expires.
          const result = await sendChoice().catch((error) => {
            if (error?.unreachable !== true) throw error;
            return sendChoice();
          });
          showLocation(result);
        } catch (error) {
          fail(error);
          document.querySelectorAll('[data-consent]').forEach((b) => {b.disabled = false;});
          if (restoreFocusOnError && document.activeElement === document.body) {
            button.focus({ preventScroll: true });
          }
        }
      });
    });
  }
  if (page === 'account') {
    // Keep all semantic sections readable without JavaScript. With JavaScript,
    // render one real workspace destination and support browser history.
    const workspaceLinks = typeof document.querySelectorAll === 'function'
      ? Array.from(document.querySelectorAll('.workspace-nav > a[href^="#"], .workspace-nav .nav-account')) : [];
    const workspaceViews = typeof document.querySelectorAll === 'function'
      ? Array.from(document.querySelectorAll('[data-workspace-view]')) : [];
    const destinations = new Map([
      ['extensions-title', ['Home', 'Your workspace', 'Connect EasyEDA and your AI app, then ask about your design.']],
      ['guided-choice', ['Add to AI app', 'Add EasyEDA to your AI app', 'You do this once for each app.']],
      ['clients-title', ['Connected AI apps', 'Connected AI apps', 'See which apps can use your EasyEDA, and remove them.']],
      ['usage-title', ['Usage', 'Your usage', 'What your AI apps did in EasyEDA.']],
      ['account-title', ['Account', 'Account & privacy', 'Privacy, support and deleting your account.']],
    ]);
    // Present only in the owner's page; everyone else falls back to Home.
    if (workspaceViews.some((section) => section.getAttribute('data-workspace-view') === 'admin-title')) {
      destinations.set('admin-title', ['Admin', 'Accounts', 'See every account and suspend, sign out or delete it.']);
    }
    const setActiveWorkspaceSection = (destination, updateHistory = false) => {
      const requested = String(destination || '').replace(/^#/, '');
      // "start" and "pair-title" are parts of the Home page; old links keep working.
      const target = requested === 'pair-title' || destinations.has(requested)
        ? requested : 'extensions-title';
      const view = target === 'pair-title' ? 'extensions-title' : target;
      const labels = destinations.get(view);
      if (updateHistory && window.location.hash !== '#' + target)
        window.history?.pushState?.(null, '', '#' + target);
      workspaceLinks.forEach((link) => {
        if (link.getAttribute('href') === '#' + view) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
      workspaceViews.forEach((section) => {
        section.hidden = section.getAttribute('data-workspace-view') !== view;
      });
      const grid = get('workspace-grid');
      if (grid && workspaceViews.length) grid.hidden = view !== 'extensions-title';
      if (workspaceViews.length) {
        setText('workspace-current', labels[0]);
        setText('workspace-view-title', labels[1]);
        setText('workspace-view-description', labels[2]);
      }
      if (target === 'pair-title') {
        const disclosure = get('pairing-setup');
        if (disclosure) disclosure.open = true;
      }
    };
    setActiveWorkspaceSection(window.location.hash || '#start');
    const isDestination = (id) => id === 'pair-title' || destinations.has(id);
    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('a[href^="#"]').forEach((link) => {
        const href = link.getAttribute('href');
        if (!href || !isDestination(href.slice(1)) ||
          link.id === 'nav-connect-device' || link.id === 'nav-ai-connections') return;
        link.addEventListener('click', (event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          const currentHref = link.getAttribute('href');
          if (!currentHref || !isDestination(currentHref.slice(1))) return;
          event.preventDefault();
          setActiveWorkspaceSection(currentHref, true);
          get('workspace-view-title')?.focus({preventScroll:true});
          window.scrollTo?.({top:0,behavior:'instant'});
        });
      });
    }
    window.addEventListener('hashchange', () => {
      setActiveWorkspaceSection(window.location.hash || '#start');
    });
    window.addEventListener('popstate', () => {
      setActiveWorkspaceSection(window.location.hash || '#start');
    });
    // The URL is public configuration, never a bearer token or extension WSS link.
    const mcpUrl = (window.location.origin || 'https://easyeda-mcp-pro.oaslananka.dev') + '/mcp';
    const firstQuestionForSelectedDocument = () =>
      usesSample()
        ? 'Check this board before I order it. Run the electrical, design rule and BOM checks, then list each fault with its evidence. Do not change anything.'
        : selectedDocumentType === 'pcb'
        ? 'Check the PCB I have open in EasyEDA. Run the design rule check, look at the placement and routing, and list the problems in plain words. Do not change anything.'
        : selectedDocumentType === 'schematic'
          ? 'Check the schematic I have open in EasyEDA. Run the electrical checks, explain the power connections and list the problems in plain words. Do not change anything.'
          : 'Check the design I have open in EasyEDA and list the problems in plain words. Do not change anything.';
    const signInStep = 'Sign in here when asked, choose what the app may do, then press Allow.';
    const clientOptions = {
      chatgpt: {
        name: 'ChatGPT', steps: [
          'Copy the address above and open Plugins in ChatGPT, in a web browser.',
          'Press the plus button and choose Add custom MCP server.',
          'Enter EasyEDA as the name and paste the address. Confirm and create it.',
          signInStep,
          'Start a new chat, type @ and pick EasyEDA.',
        ],
        note: 'If there is no Add custom MCP server, your ChatGPT plan does not allow it yet.',
        link: 'https://chatgpt.com/plugins', linkText: 'Open ChatGPT Plugins', format: 'url',
      },
      claude: {
        name: 'Claude', steps: [
          'Press Add to Claude. The name and address are already filled in.',
          'Press Continue, then Add and Connect.',
          signInStep,
          'In a chat, press + and turn on EasyEDA under Plugins (or Connectors).',
        ],
        note: 'By hand: Plugins → Add → Add custom connector. In a team, an owner adds it first.',
        link: 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=EasyEDA&connectorUrl=' +
          encodeURIComponent(mcpUrl), linkText: 'Add to Claude', format: 'url',
      },
      gemini: {
        name: 'Gemini', steps: [
          'Press Add to Gemini, in a web browser. The address is already filled in.',
          'Press Next, read what Google asks, tick the box and press Connect.',
          signInStep,
          'Back in Gemini, keep or change the name and press Connect once more.',
          'Start a new chat, type @ and pick the name you saved.',
        ],
        note: 'Gemini can check your design here, but not change it. Google does not offer this in every country and account. In Connected AI apps it is listed as Google.',
        link: 'https://gemini.google.com/customize/connectors?mcp_url=' + encodeURIComponent(mcpUrl),
        linkText: 'Add to Gemini', format: 'url',
      },
      antigravity: {
        name: 'Antigravity', steps: [
          'Run the command above in a terminal, or add the address under MCP servers in the Antigravity app.',
          signInStep,
        ],
        note: 'For the Gemini chat app, choose Gemini instead.',
        link: 'https://antigravity.google/docs/mcp', linkText: 'Antigravity guide', format: 'command',
        command: 'agy mcp add --type http easyeda-mcp-pro ',
      },
      cursor: {
        name: 'Cursor', steps: ['Press Add to Cursor and confirm in Cursor.', signInStep],
        note: 'If the button does nothing, paste the text above into the MCP settings of Cursor.',
        link: 'https://cursor.com/docs/mcp', linkText: 'Cursor guide', format: 'cursor',
      },
      codex: {
        name: 'Codex', steps: ['Run the command above in a terminal.', signInStep],
        note: '',
        link: 'https://developers.openai.com/codex/mcp', linkText: 'Codex guide', format: 'command',
        command: 'codex mcp add easyeda-mcp-pro --url ',
      },
      other: {
        name: 'another app', steps: ['Find MCP servers or connectors in the settings of your app.', 'Add a remote (HTTP) server with the address above.', signInStep],
        note: 'The app must support remote MCP servers with sign-in (OAuth).',
        link: 'https://modelcontextprotocol.io/', linkText: 'What is MCP?', format: 'url',
      },
    };
    let selectedClient = 'chatgpt';
    let clientChosen = false;
    let deviceLoaded = false;
    let clientsLoaded = false;
    let deviceStatusUnavailable = false;
    let clientStatusUnavailable = false;
    let hasOnlineDevice = false;
    // Remembered editors return by themselves; the others may need a new code.
    let hasPreviousPairings = false;
    let needsNewCode = false;
    let hasSelectedDesign = false;
    let selectedDocumentType = null;
    let singleDesign = null;
    let selectionPending = false;
    // null: this Cloud has no sample board. The server never turns it on by itself.
    let sampleBoard = null;
    let samplePending = false;
    const usesSample = () => sampleBoard?.active === true;
    const designMatches = (selection, device) =>
      selection?.sessionId === device.sessionId &&
      selection.projectId === device.activeProject?.projectId &&
      selection.documentId === device.activeProject?.documentId;
    const singleNamedDesign = (online) => {
      if (online.length !== 1) return null;
      const device = online[0];
      const project = device.activeProject;
      return project?.projectId && project.documentId && project.projectName?.trim() &&
        ['pcb','schematic'].includes(project.documentType) ? device : null;
    };
    let readClientCount = 0;
    let readClientNames = [];
    // OAuth grants are authoritative; client display names are only a UI cue,
    // never a security boundary or proof that the selected app is connected.
    // The Gemini app signs in under the name of its publisher, "Google".
    const isClientName = (key, name) => name.toLowerCase().includes(key) ||
      (key === 'gemini' && name.toLowerCase() === 'google');
    const selectedClientHasReadAccess = () => clientsLoaded && readClientCount > 0 &&
      (selectedClient === 'other' || readClientNames.some((name) => isClientName(selectedClient, name)));
    // The connection guide is also shown to returning owners with a selected
    // design. Keep its next action aligned with the actual connection state.
    const guidedPresentation = (readyForQuestion) => {
      if (deviceStatusUnavailable) return {
        kicker: 'STATUS UNAVAILABLE', title: 'We could not check your EasyEDA', phase: 'TRY AGAIN',
      };
      if (!deviceLoaded) return {
        kicker: 'CHECKING CONNECTION', title: 'Checking your EasyEDA', phase: 'ONE MOMENT',
      };
      if (!clientStatusUnavailable && usesSample()) return readyForQuestion ? {
        kicker: 'SAMPLE BOARD', title: 'Ask about the sample board', phase: 'READY',
      } : {
        kicker: 'SAMPLE BOARD', title: 'Add your AI app', phase: 'STEP 3 OF 4',
      };
      if (clientStatusUnavailable && (hasSelectedDesign || usesSample())) return {
        kicker: 'STATUS UNAVAILABLE', title: 'We could not check your AI apps', phase: 'TRY AGAIN',
      };
      if (readyForQuestion) return {
        kicker: 'READY', title: 'Ask about your design', phase: 'READY',
      };
      if (hasSelectedDesign) return {
        kicker: 'ALMOST DONE', title: 'Add your AI app', phase: 'STEP 3 OF 4',
      };
      if (hasOnlineDevice) return {
        kicker: 'EASYEDA CONNECTED', title: 'Choose your design', phase: 'STEP 2 OF 4',
      };
      if (hasPreviousPairings) return {
        kicker: 'RECONNECT', title: 'Open EasyEDA', phase: 'OFFLINE',
      };
      if (needsNewCode) return {
        kicker: 'RECONNECT', title: 'Connect EasyEDA again', phase: 'STEP 1 OF 4',
      };
      return {
        kicker: 'WELCOME', title: 'Connect your EasyEDA', phase: 'STEP 1 OF 4',
      };
    };
    // The server follows the focused design for official Cloud connections only.
    const canFollow = (device) => device.mode === 'hosted';
    let primaryPending = false;
    const primaryAction = () => {
      if (deviceStatusUnavailable) return { label: 'Try again', kind: 'retry-device' };
      if (!deviceLoaded) return { label: 'Checking connection…', kind: 'wait' };
      if (!usesSample() && !hasOnlineDevice) return hasPreviousPairings
        ? { label: 'Show my editors', kind: 'devices' }
        : { label: 'Connect EasyEDA', kind: 'pair' };
      if (!usesSample() && !hasSelectedDesign) {
        if (singleDesign) {
          const project = singleDesign.activeProject;
          const focus = project.documentType === 'pcb' ? 'PCB' : 'schematic';
          const follow = canFollow(singleDesign);
          return { label: 'Use my ' + focus + ' · ' + project.projectName, kind: 'select', device: singleDesign, follow };
        }
        return { label: 'Choose your design', kind: 'devices' };
      }
      if (clientStatusUnavailable) return { label: 'Try again', kind: 'retry-access' };
      if (!clientsLoaded) return { label: 'Checking your AI apps…', kind: 'wait' };
      return selectedClientHasReadAccess()
        ? { label: 'Copy first question', kind: 'copy' }
        : { label: 'Add your AI app', kind: 'assistant' };
    };
    const focusStep = (targetId, disclosureId) => {
      const destination = disclosureId === 'pairing-setup' ? 'pair-title'
        : targetId === 'connections-title' ? 'guided-choice' : targetId;
      setActiveWorkspaceSection(destination, true);
      if (disclosureId) {
        const disclosure = get(disclosureId);
        if (disclosure) disclosure.open = true;
      }
      const target = get(targetId);
      if (target) {
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'start',behavior:'instant'});
      }
    };
    get('nav-connect-device')?.addEventListener('click', (event) => {
      event?.preventDefault();
      focusStep('pairing-setup-summary', 'pairing-setup');
    });
    get('nav-ai-connections')?.addEventListener('click', (event) => {
      event?.preventDefault();
      focusStep('connections-title');
    });
    const disclosureStates = new Map();
    const syncDisclosure = (id, shouldOpen) => {
      // Reconcile only state transitions, not every poll: keep the owner's
      // intentional expand/collapse choice while the connection is unchanged.
      if (disclosureStates.get(id) === shouldOpen) return;
      const section = get(id);
      if (section) section.open = shouldOpen;
      disclosureStates.set(id, shouldOpen);
    };
    const updateSampleBoard = () => {
      const box = get('sample-board');
      if (!box) return;
      const active = usesSample();
      // Offered to accounts without an editor; always shown while it is in use.
      box.hidden = !deviceLoaded || !sampleBoard || (!active && (hasOnlineDevice || hasPreviousPairings));
      box.dataset.active = String(active);
      setText('sample-board-title', active ? 'You are using the sample board' : 'Try it without installing anything');
      setText('sample-board-text', active
        ? 'Your AI app sees a demo board with mistakes made on purpose, not your own design. It ends when you choose a design of your own or connect a new editor.'
        : 'Let your AI app check a demo board with mistakes made on purpose. You do not need EasyEDA for this.');
      const toggle = get('sample-board-toggle');
      if (toggle) {
        toggle.textContent = active ? 'Stop using the sample board' : 'Use the sample board';
        toggle.disabled = samplePending;
      }
    };
    const updateGuided = () => {
      const chosenClientName = clientOptions[selectedClient].name;
      const chosenClientHasReadAccess = selectedClientHasReadAccess();
      const sample = usesSample();
      const hasDesign = sample || hasSelectedDesign;
      const ready = hasDesign && chosenClientHasReadAccess;
      const presentation = guidedPresentation(ready);
      if (deviceLoaded) syncDisclosure('pairing-setup', !sample && !hasOnlineDevice && !hasPreviousPairings && !deviceStatusUnavailable);
      root.dataset.ready = String(ready);
      const primary = get('guided-primary-action');
      const action = primaryAction();
      if (primary) {
        primary.textContent = action.label;
        primary.disabled = primaryPending || selectionPending || action.kind === 'wait';
      }
      setText('guided-kicker', presentation.kicker);
      setText('guided-title', presentation.title);
      setText('guided-phase', presentation.phase);
      const updateStage = (id, state) => {
        const stage = get(id);
        if (stage) {
          stage.dataset.state = state;
          stage.setAttribute('aria-current', state === 'current' ? 'step' : 'false');
        }
      };
      // The sample board skips the first two steps; it does not complete them.
      updateStage('progress-device', sample ? 'waiting' : hasOnlineDevice ? 'done' : 'current');
      updateStage('progress-design', sample ? 'waiting' : hasSelectedDesign ? 'done' : hasOnlineDevice ? 'current' : 'waiting');
      updateStage('progress-access', ready ? 'done' : hasDesign ? 'current' : 'waiting');
      // The sample question still needs to be asked inside the actual MCP client.
      updateStage('progress-ask', ready ? 'current' : 'waiting');
      setText('guided-device-status', deviceStatusUnavailable ? 'Could not check · try again' :
        !deviceLoaded ? 'Checking…' :
        sample ? 'Sample board · not your design' :
        hasSelectedDesign ? 'Connected · design chosen' : hasOnlineDevice ? 'Connected · choose a design' :
        hasPreviousPairings ? 'Not open right now' : 'Not connected');
      setText('guided-access-status', clientStatusUnavailable ? 'Could not check · try again' :
        !clientsLoaded ? 'Checking…' :
        readClientCount ? 'Connected: ' + readClientNames.slice(0, 2).join(' · ') +
          (readClientCount > 2 ? ' +' + (readClientCount - 2) : '') : 'None yet');
      setText('guided-first-question-text', firstQuestionForSelectedDocument());
      const prompt = get('copy-first-question');
      if (prompt) prompt.disabled = !ready;
      updateSampleBoard();
      const connect = get('guided-connect-link');
      if (connect) {
        connect.textContent = hasSelectedDesign ? 'Show my design ↓' :
          hasOnlineDevice ? 'Choose a design ↓' :
          hasPreviousPairings ? 'Show my editors ↓' : 'Connect EasyEDA ↓';
        connect.href = hasOnlineDevice || hasPreviousPairings ? '#extensions-title' : '#pair-title';
      }
      setText('guided-hint', deviceStatusUnavailable ?
        'The connection to your EasyEDA could not be checked. Press Try again.' :
        clientStatusUnavailable ?
          'Your AI apps could not be checked. Press Try again.' :
        !deviceLoaded || !clientsLoaded ? 'Checking your connections…' :
        sample ? (readClientCount
          ? 'Your AI app sees the sample board now, not your own design. Copy the first question and ask it there.'
          : 'Next: add EasyEDA to your AI app. It will see the sample board.') :
        !hasOnlineDevice && hasPreviousPairings ?
          'Your editor is connected to this account but not open right now. Open EasyEDA with your design; it reconnects by itself. You do not need a new code.' :
        !hasOnlineDevice && needsNewCode ?
          'EasyEDA was connected for one session only. Get a new code below and choose Remember device in EasyEDA; next time it reconnects by itself.' :
        !hasOnlineDevice ? 'Next: install the small EasyEDA extension once, then enter a code. It takes a few minutes.' :
        !hasSelectedDesign ? (singleDesign
          ? 'Press the button above to use the design you have open.'
          : 'Next: choose your schematic or PCB in the list of editors below.') :
        !readClientCount ? 'Next: add EasyEDA to ChatGPT, Claude, Gemini or another AI app.' :
        !chosenClientHasReadAccess ? chosenClientName + ' is not connected yet. Add it under Add to AI app, or choose Another app there if you gave it a different name.' :
        selectedClient === 'other' ?
          readClientNames[0] + ' is connected. If this is the app you use, copy the first question and ask it there.' :
          'An app named ' + readClientNames.find((name) => isClientName(selectedClient, name)) + ' is connected. Copy the first question and ask it there.');
    };
    const selectClient = (key) => {
      const choice = clientOptions[key];
      if (!choice) return;
      selectedClient = key;
      Object.keys(clientOptions).forEach((name) => {
        const button = get('client-' + name);
        if (button) button.setAttribute('aria-pressed', String(name === key));
      });
      const text = choice.format === 'command' ? choice.command + mcpUrl :
        choice.format === 'cursor' ? JSON.stringify({url:mcpUrl}, null, 2) : mcpUrl;
      setText('client-instructions-title', 'Add to ' + choice.name);
      get('client-steps')?.replaceChildren(...choice.steps.map((step) => el('li', '', step)));
      setText('client-note', choice.note);
      setText('client-config', text);
      setText('copy-client-config', choice.format === 'command' ? 'Copy command' : choice.format === 'cursor' ? 'Copy settings' : 'Copy address');
      const link = get('open-client');
      if (link) {
        link.href = choice.link;
        link.textContent = choice.linkText + ' ↗';
        if (key === 'cursor' && typeof window.btoa === 'function') {
          link.href = 'cursor://anysphere.cursor-deeplink/mcp/install?name=easyeda-mcp-pro&config=' +
            encodeURIComponent(window.btoa(JSON.stringify({url:mcpUrl})));
          link.textContent = 'Add to Cursor ↗';
        }
      }
      updateGuided();
    };
    Object.keys(clientOptions).forEach((key) => {
      const button = get('client-' + key);
      if (button) button.addEventListener('click', () => { clientChosen = true; selectClient(key); });
    });
    const copyGuided = async (value, message) => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard is unavailable');
        await navigator.clipboard.writeText(value);
        setText('notice', message);
      } catch {
        setText('notice', 'Copying is blocked here. Select the text and copy it yourself.');
      }
    };
    get('copy-client-config')?.addEventListener('click', () =>
      copyGuided(get('client-config')?.textContent || mcpUrl, 'Copied. Paste it into your AI app.'));
    get('copy-first-question')?.addEventListener('click', () => {
      if ((usesSample() || hasSelectedDesign) && selectedClientHasReadAccess())
        void copyGuided(firstQuestionForSelectedDocument(), 'Question copied. Paste it into your AI app.');
    });
    get('guided-primary-action')?.addEventListener('click', async () => {
      if (primaryPending || selectionPending) return;
      const action = primaryAction();
      if (action.kind.startsWith('retry-')) { primaryPending = true; updateGuided(); }
      try {
        switch (action.kind) {
          case 'pair': focusStep('pairing-setup-summary', 'pairing-setup'); break;
          case 'devices': focusStep('extensions-title'); break;
          case 'select': await selectDesign(action.device, action.follow); break;
          case 'assistant': focusStep('connections-title'); break;
          case 'retry-device':
            try { await refreshExtensions(); } catch(error) { fail(error); }
            break;
          case 'retry-access':
            try { await loadClients(); } catch(error) { fail(error); }
            break;
          case 'copy':
            await copyGuided(firstQuestionForSelectedDocument(), 'Question copied. Paste it into your AI app.');
            break;
        }
      } finally {
        if (primaryPending) { primaryPending = false; updateGuided(); }
      }
    });
    get('sample-board-toggle')?.addEventListener('click', async () => {
      if (samplePending) return;
      samplePending = true;
      const active = !usesSample();
      updateGuided();
      try {
        await request('/cloud/api/sample-board', {
          method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({active}),
        });
        await refreshExtensions();
        setText('notice', active ? 'The sample board is on. Ask your AI app about it.' : 'The sample board is off.');
      } catch(error) { fail(error); }
      finally { samplePending = false; updateGuided(); }
    });
    selectClient(selectedClient);
    updateGuided();
    const list = get('extensions');
    let selected = null;
    let previousConnectionsOpen = false;
    const selectDesign = async (device, followActive = false) => {
      if (selectionPending) return;
      selectionPending = true;
      updateGuided();
      try {
        await request('/cloud/api/selection', {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({sessionId:device.sessionId,projectId:device.activeProject.projectId,documentId:device.activeProject.documentId,...(followActive ? {followActive:true} : {})}),
        });
        await refreshExtensions();
        setText('notice', hasSelectedDesign && designMatches(selected, device)
          ? followActive ? 'Your AI app now works on the design you have open in EasyEDA.' : 'Your AI app now works on this design only.'
          : 'The design changed in the meantime. Check your editors below and choose again.');
      } catch(error) {
        if (error?.status === 404) {
          try { await refreshExtensions(); } catch { /* preserve the selection error */ }
        }
        fail(error);
      } finally {
        selectionPending = false;
        updateGuided();
      }
    };
    // A display-only reference shared with the native Cloud Connection Status.
    // Never use a shortened reference for authorization, selection or revocation.
    const connectionReference = (sessionId) => {
      const match = typeof sessionId === 'string' &&
        /^sess_([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}([0-9a-f]{8})$/i.exec(sessionId);
      return match ? (match[1] + '-' + match[2]).toUpperCase() : null;
    };
    const addSession = (s) => {
      const reference = s.mode === 'hosted' ? connectionReference(s.sessionId) : null;
      const referenceLabel = reference ? ' · Reference ' + reference : '';
      const card = el('div','session');
      const info = el('div');
      info.appendChild(el('strong','', s.activeProject?.projectName || 'EasyEDA editor'));
      info.appendChild(el('p','', 'Extension ' + s.extensionVersion));
      const isExpired = !s.rememberedDevice && !s.connected && typeof s.expiresAt === 'string' &&
        Date.parse(s.expiresAt) <= Date.now();
      const state = el('span','status' + (s.connected ? '' : ' off'),
        s.connected ? 'Connected' : isExpired ? 'Session expired' : 'Not open');
      info.appendChild(state);
      if (isExpired) info.appendChild(el('p','',
        'This editor was not remembered. Connect it again with a new code.'));
      if (reference) {
        info.appendChild(el('p','connection-reference','Reference ' + reference));
        info.appendChild(el('p','', s.connected
          ? 'EasyEDA shows the same reference under Cloud Connection Status.'
          : 'It gets a new reference when it connects again.'));
      }
      card.appendChild(info);
      if (s.connected && s.activeProject?.projectId && s.activeProject?.documentId) {
        const isSelected = selected?.sessionId === s.sessionId &&
          selected.projectId === s.activeProject.projectId &&
          selected.documentId === s.activeProject.documentId;
        const focus = s.activeProject.documentType === 'pcb' ? 'PCB' :
          s.activeProject.documentType === 'schematic' ? 'schematic' : 'document';
        const following = isSelected && selected.followActive === true;
        const choose = el('button','btn secondary', following ? 'Use only this ' + focus : isSelected ? 'Only this ' + focus + ' is used' : 'Use only this ' + focus);
        choose.type = 'button';
        choose.setAttribute('aria-label', choose.textContent + referenceLabel);
        choose.disabled = isSelected && !following;
        choose.addEventListener('click', async () => {
          if (choose.disabled || selectionPending) return;
          choose.disabled = true;
          await selectDesign(s);
          choose.disabled = hasSelectedDesign && designMatches(selected, s);
        });
        card.appendChild(choose);
      }
      if (s.connected && canFollow(s) && s.activeProject?.projectId && s.activeProject?.documentId) {
        const following = selected?.sessionId === s.sessionId && selected.followActive === true &&
          designMatches(selected, s);
        const follow = el('button','btn secondary', following ? 'Using the open design' : 'Use the open design');
        follow.type = 'button';
        follow.disabled = following;
        follow.setAttribute('aria-label', follow.textContent + referenceLabel);
        follow.addEventListener('click', async () => {
          if (follow.disabled || selectionPending) return;
          follow.disabled = true;
          await selectDesign(s, true);
          follow.disabled = hasSelectedDesign && selected?.followActive === true && designMatches(selected, s);
        });
        card.appendChild(follow);
      }
      const revoke = el('button','btn danger', 'Remove access');
      revoke.type = 'button';
      revoke.setAttribute('aria-label', 'Remove access' + referenceLabel);
      const confirmation = el('div','session-revoke-confirm');
      confirmation.hidden = true;
      confirmation.appendChild(el('p','',
        s.connected
          ? 'This disconnects EasyEDA from your account. You need a new code to connect it again. Your designs are not deleted.' + referenceLabel
          : 'This removes the saved connection. Your designs are not deleted.' + referenceLabel));
      const keep = el('button','btn secondary small','Keep access');
      keep.type = 'button';
      keep.setAttribute('aria-label', 'Keep access' + referenceLabel);
      keep.addEventListener('click', () => {
        confirmingRemoval = false;
        revoke.textContent = 'Remove access';
        revoke.setAttribute('aria-label', 'Remove access' + referenceLabel);
        confirmation.hidden = true;
      });
      confirmation.appendChild(keep);
      let confirmingRemoval = false;
      revoke.addEventListener('click', async () => {
        if (revoke.disabled) return;
        if (!confirmingRemoval) {
          confirmingRemoval = true;
          revoke.textContent = 'Confirm removal';
          revoke.setAttribute('aria-label', 'Confirm removal' + referenceLabel);
          confirmation.hidden = false;
          return;
        }
        revoke.disabled = true;
        keep.disabled = true;
        try {
          const target = s.deviceId
            ? '/cloud/api/devices/' + encodeURIComponent(s.deviceId)
            : '/cloud/api/extensions/' + encodeURIComponent(s.sessionId);
          await request(target, { method: 'DELETE' });
          await refreshExtensions();
          setText('notice','Editor removed.');
        } catch (error) { fail(error); revoke.disabled = false; keep.disabled = false; }
      });
      card.appendChild(revoke);
      card.appendChild(confirmation);
      return card;
    };
    // Multiple foreground events, polling and explicit selection can race.
    // Only the latest initiated device check may update visible trust state.
    let latestDeviceCheck = 0;
    const refreshExtensions = async (pairingRequestId) => {
      const check = ++latestDeviceCheck;
      let data;
      try {
        data = await request('/cloud/api/extensions' + (pairingRequestId ? '?pairingRequestId=' + pairingRequestId : ''));
      } catch (error) {
        if (check !== latestDeviceCheck) return;
        // An old success may no longer describe the connected device. Do not
        // imply the previous selection is still ready when Cloud is unreachable.
        deviceStatusUnavailable = true;
        deviceLoaded = false;
        hasOnlineDevice = false;
        hasPreviousPairings = false;
        needsNewCode = false;
        hasSelectedDesign = false;
        selectedDocumentType = null;
        singleDesign = null;
        selected = null;
        setText('device-count', 'Could not check');
        list.replaceChildren(el('div', 'empty', 'Your editors could not be checked. Press Refresh to try again.'));
        updateGuided();
        throw error;
      }
      if (check !== latestDeviceCheck) return;
      deviceStatusUnavailable = false;
      selected = data.selection;
      sampleBoard = data.sampleBoard ?? null;
      // A remembered pairing is not a live connection or an authorized document.
      const sessions = Array.isArray(data.sessions) ? data.sessions : [];
      const online = sessions.filter((session) => session.connected);
      const offline = sessions.filter((session) => !session.connected);
      singleDesign = singleNamedDesign(online);
      const selectedOnlineSession = online.find((session) =>
        selected?.sessionId === session.sessionId &&
        selected.projectId === session.activeProject?.projectId &&
        selected.documentId === session.activeProject?.documentId);
      const selectedOnline = Boolean(selectedOnlineSession);
      deviceLoaded = true;
      hasOnlineDevice = online.length > 0;
      hasPreviousPairings = offline.some((session) => session.rememberedDevice === true);
      needsNewCode = offline.length > 0 && !hasPreviousPairings;
      hasSelectedDesign = selectedOnline;
      selectedDocumentType = selectedOnlineSession?.activeProject?.documentType ?? null;
      updateGuided();
      const workspaceGrid = get('workspace-grid');
      if (workspaceGrid) workspaceGrid.dataset.empty = online.length ? 'false' : 'true';
      setText('device-count', online.length + ' connected');
      list.replaceChildren();
      if (!sessions.length) {
        list.appendChild(el('div', 'empty', 'No editor connected yet. Follow the steps under Connect EasyEDA.'));
        return data;
      }
      if (!online.length && offline.length > 1) {
        list.appendChild(el('div', 'empty', hasPreviousPairings
          ? 'EasyEDA is not open. Open it and it reconnects by itself.'
          : 'EasyEDA is not connected. Connect it again with a new code.'));
      }
      online.forEach((session) => list.appendChild(addSession(session)));
      if (offline.length && (online.length || offline.length > 1)) {
        const previous = el('details', 'device-history');
        previous.open = previousConnectionsOpen;
        previous.appendChild(el('summary', '', 'Earlier connections (' + offline.length + ')'));
        previous.appendChild(el('p', 'device-history-note', 'These are not open now. Remove the ones you no longer use.'));
        offline.forEach((session) => previous.appendChild(addSession(session)));
        previous.addEventListener('toggle', () => { previousConnectionsOpen = previous.open; });
        list.appendChild(previous);
      } else {
        offline.forEach((session) => list.appendChild(addSession(session)));
      }
      return data;
    };
    // Stays false without a billing service; the sidebar then shows tool calls.
    let hasPlan = false;
    let planTimer;
    const utcDay = (value) => {
      const day = new Date(value);
      return Number.isNaN(day.getTime()) ? '' : day.toLocaleDateString(undefined, { timeZone:'UTC' });
    };
    const isPlan = (plan) => Boolean(plan) && (plan.tier === 'free' || plan.tier === 'pro') &&
      Number.isSafeInteger(plan.used) && plan.used >= 0 && Number.isSafeInteger(plan.limit) && plan.limit > 0;
    const planDetail = (plan) => {
      const parts = ['A project counts once a month, when an AI app first works on it.'];
      if (plan.used >= plan.limit)
        parts.push('No room for another project; the ones already used keep working.');
      parts.push('The count starts again on ' + utcDay(plan.resetsAt) + ' (UTC).');
      if (Number.isSafeInteger(plan.upgradeLimit))
        parts.push('An upgrade raises the limit to ' + plan.upgradeLimit.toLocaleString() + ' projects a month.');
      if (plan.cancelled && plan.expiresAt)
        parts.push('Your plan is cancelled and stays active until ' + utcDay(plan.expiresAt) + '.');
      return parts.join(' ');
    };
    const setMeter = (id, value, max) => {
      const meter = get(id);
      if (!meter) return;
      meter.max = max;
      meter.value = Math.min(value, max);
    };
    const showPlan = (plan) => {
      const used = plan.used.toLocaleString() + ' of ' + plan.limit.toLocaleString();
      setText('plan-name', plan.tier === 'pro' ? 'Pro' : 'Free');
      setText('plan-used', used);
      setMeter('plan-meter', plan.used, plan.limit);
      setText('plan-detail', planDetail(plan));
      get('plan-upgrade').hidden = !Number.isSafeInteger(plan.upgradeLimit);
      get('plan-manage').hidden = plan.tier !== 'pro';
      get('plan-confirming').hidden = plan.confirming !== true;
      get('account-delete-plan').hidden = plan.tier !== 'pro' || plan.cancelled === true;
      setText('usage-monthly-status', 'For your information only. Your plan does not limit requests.');
      setText('usage-monthly-reference', ' requests');
      setText('monthly-title', 'Projects this month');
      setText('monthly-percent', plan.tier === 'pro' ? 'Pro' : 'Free');
      setText('monthly-count', used + ' projects');
      setText('monthly-reset', 'Resets ' + utcDay(plan.resetsAt) + ' UTC');
      setMeter('monthly-meter', plan.used, plan.limit);
      get('monthly-meter')?.setAttribute?.('aria-label', 'Projects used this month');
    };
    const loadPlan = async () => {
      if (planTimer) clearTimeout(planTimer);
      planTimer = undefined;
      try {
        const { plan } = await request('/cloud/api/plan');
        hasPlan = isPlan(plan);
        get('plan-box').hidden = !hasPlan;
        if (!hasPlan) return;
        showPlan(plan);
        // A payment is confirmed within seconds; ask again soon while this page is in view.
        if (plan.confirming === true && !document.hidden) planTimer = setTimeout(loadPlan, 5000);
      } catch {
        // Keep the last plan on screen; the next refresh asks again.
      }
    };
    const openPaymentPage = (id, page) => {
      const button = get(id);
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        setText('notice', 'Opening the payment page…');
        try {
          const { url } = await post('/cloud/api/billing/' + page, {});
          window.location.assign(url);
        } catch (error) {
          fail(error);
          button.disabled = false;
        }
      });
    };
    let usagePending = false;
    const loadUsage = async () => {
      // A manual refresh and scheduled refresh must not race or duplicate API calls.
      if (usagePending) return;
      usagePending = true;
      try {
        const data = await request('/cloud/api/usage');
        if (!['total', 'succeeded', 'failed'].every((key) =>
          Number.isSafeInteger(data?.[key]) && data[key] >= 0) ||
          data.total !== data.succeeded + data.failed) {
          throw new Error('Unexpected Cloud usage response.');
        }
        setText('usage-total', data.total.toLocaleString());
        setText('usage-success', data.succeeded.toLocaleString());
        setText('usage-failed', data.failed.toLocaleString());
        const month = data.monthly;
        if (month && Number.isSafeInteger(month.total) && month.total >= 0 &&
          Number.isSafeInteger(month.referenceAllowance) && month.referenceAllowance > 0 &&
          month.enforcement === false) {
          setText('usage-monthly-total', month.total.toLocaleString());
          if (!hasPlan) {
            setText('monthly-count', month.total.toLocaleString() + ' requests');
            setText('monthly-percent', '');
            setMeter('monthly-meter', month.total, month.referenceAllowance);
            const reset = utcDay(month.resetsAt);
            if (reset) setText('monthly-reset', 'No limit · counts again from ' + reset);
          }
        }

        const last = typeof data.lastCallAt === 'string' ? new Date(data.lastCallAt) : null;
        setText('usage-hint', last && !Number.isNaN(last.getTime())
          ? 'Last request: ' + last.toLocaleString()
          : 'No requests yet.');
      } catch {
        setText('usage-hint', 'Usage could not be loaded. Press Refresh to try again.');
      } finally {
        usagePending = false;
      }
    };
    let clientsPending = false;
    const loadClients = async () => {
      if (clientsPending) return;
      clientsPending = true;
      const dest = get('clients');
      try {
        const data = await request('/cloud/api/clients');
        const consents = Array.isArray(data?.clients) ? data.clients : [];
        clientsLoaded = true;
        clientStatusUnavailable = false;
        const readableClients = consents.filter((consent) => Array.isArray(consent?.scopes) &&
          (consent.scopes.includes('easyeda.read') || consent.scopes.includes('easyeda.project_admin')));
        readClientCount = readableClients.length;
        readClientNames = readableClients.map((consent) =>
          typeof consent.name === 'string' && consent.name.trim() ?
            consent.name.trim().slice(0, 64) : 'Unnamed app');
        // Until the owner picks an app here, show the one that is already connected.
        const connectedClient = clientChosen || selectedClientHasReadAccess() ? undefined :
          Object.keys(clientOptions).find((key) =>
            readClientNames.some((name) => isClientName(key, name)));
        if (connectedClient) selectClient(connectedClient);
        updateGuided();
        dest.replaceChildren();
        if (!consents.length) { dest.appendChild(el('div','empty','No AI app is connected yet. Open Add to AI app to add one.')); return; }
        consents.forEach((consent) => {
          const card = el('div','session');
          const info = el('div');
          info.appendChild(el('strong','',consent.name || 'Unnamed app'));
          const scopes = new Set(Array.isArray(consent.scopes) ? consent.scopes.filter((s) => typeof s === 'string') : []);
          const hasAdmin = scopes.has('easyeda.project_admin');
          const canRead = scopes.has('easyeda.read') || hasAdmin;
          const canWrite = scopes.has('easyeda.write') || hasAdmin;
          const canExport = scopes.has('easyeda.export') || hasAdmin;
          const access = [canRead && 'Read and check', canWrite && 'Edit', canExport && 'Export files', hasAdmin && 'Advanced edits'].filter(Boolean).join(' · ') || 'No access to EasyEDA';
          info.appendChild(el('span', 'client-permission' + (canWrite && canExport ? '' : ' limited'), access));
          const absent = [!canWrite && 'change your design', !canExport && 'export files'].filter(Boolean);
          info.appendChild(el('p', 'client-permission-help', absent.length
            ? 'This app cannot ' + absent.join(' or ') +
              '. To allow it, remove the app here, connect it again and choose “Check and edit”.'
            : 'EasyEDA asks you again only before deletions and a few other sensitive actions.'));
          card.appendChild(info);
          const manage = el('details', 'client-manage');
          manage.appendChild(el('summary', '', 'Manage access'));
          const permissions = el('div', 'client-scope-grid');
          [['Read and check', canRead], ['Edit', canWrite], ['Export files', canExport], ['Advanced edits', hasAdmin]].forEach(([name, enabled]) => {
            permissions.appendChild(el('span', 'client-scope' + (enabled ? ' granted' : ''), name + (enabled ? ' ✓' : ' —')));
          });
          manage.appendChild(permissions);
          manage.appendChild(el('p', 'client-permission-help',
            'To change what this app may do, remove it and connect it again.'));
          if (typeof consent.id === 'string') {
            const revoke = el('button', 'btn danger small', 'Remove app');
            revoke.type = 'button';
            let confirmRevoke = false;
            revoke.addEventListener('click', async () => {
              if (!confirmRevoke) {
                confirmRevoke = true;
                revoke.textContent = 'Confirm removal';
                return;
              }
              revoke.disabled = true;
              try {
                await post('/api/auth/oauth2/delete-consent', { id: consent.id });
                await loadClients();
                setText('notice', 'App removed. It can no longer use your EasyEDA.');
              } catch (error) { fail(error); revoke.disabled = false; }
            });
            manage.appendChild(revoke);
          }
          card.appendChild(manage);
          dest.appendChild(card);
        });
      } catch (error) {
        clientsLoaded = false;
        clientStatusUnavailable = true;
        readClientCount = 0;
        readClientNames = [];
        updateGuided();
        dest.replaceChildren(el('div','empty','Your AI apps could not be loaded. Press Refresh to try again.'));
        throw error;
      } finally {
        clientsPending = false;
      }
    };
    (async () => {
      let ownerSignedIn = false;
      try {
        const me = await request('/cloud/api/me');
        ownerSignedIn = true;
        setText('account-name',me.user.name || me.user.email || 'Your account');
        // The plan decides what the sidebar shows, so usage must not draw over it.
        const loadPlanAndUsage = async () => { await loadPlan(); await loadUsage(); };
        openPaymentPage('plan-upgrade', 'checkout');
        openPaymentPage('plan-manage', 'portal');
        const initialLoad = await Promise.allSettled([refreshExtensions(), loadClients(), loadPlanAndUsage()]);
        if (initialLoad[0].status === 'rejected') fail(initialLoad[0].reason);
        if (initialLoad[1].status === 'rejected') fail(initialLoad[1].reason);
        // The native editor can switch documents while this Cloud tab is
        // hidden. On return, independently recheck BOTH the selected device
        // and the chosen OAuth client's permissions; polling remains bounded
        // to foreground tabs and never substitutes for live authorization.
        const refreshVisibleWorkspace = (reverifyBeforeUse = false) => {
          if (document.hidden) return;
          if (reverifyBeforeUse) {
            // While checking after returning from another tab, the old
            // ready state is not sufficient evidence to offer a tool prompt.
            deviceLoaded = false;
            hasSelectedDesign = false;
            selectedDocumentType = null;
            singleDesign = null;
            updateGuided();
          }
          void loadClients().catch(() => {
            // The Permissions card keeps its manual Refresh fallback.
          });
          void refreshExtensions().catch(() => {
            // Fail-closed status and manual device Refresh remain available.
          });
        };
        const refreshOnReturn = () => {
          refreshVisibleWorkspace(true);
          if (!document.hidden) void loadPlan();
        };
        document.addEventListener('visibilitychange', refreshOnReturn);
        window.addEventListener('focus', refreshOnReturn);
        // No polling in background tabs or after leaving the workspace.
        const usageTimer = setInterval(() => {
          if (!document.hidden) {
            void loadPlanAndUsage();
            refreshVisibleWorkspace();
          }
        }, 30000);
        window.addEventListener('pagehide', () => {
          clearInterval(usageTimer);
          if (planTimer) clearTimeout(planTimer);
          document.removeEventListener('visibilitychange', refreshOnReturn);
          window.removeEventListener('focus', refreshOnReturn);
        }, { once: true });
        // A history-cache restore keeps the old JS heap, including stopped
        // timers and stale selections/permissions. Re-enter through the normal
        // authenticated page load instead of trusting the restored workspace.
        window.addEventListener('pageshow', (event) => {
          if (!event.persisted) return;
          deviceLoaded = false;
          hasSelectedDesign = false;
          selectedDocumentType = null;
          singleDesign = null;
          updateGuided();
          window.location.reload();
        });
        const pair = get('generate-pairing');
        const copy = get('copy-pairing');
        let currentCode = '';
        let codeExpiresAt = 0;
        let expiryTimer = null;
        let lastPairingRefreshAt = 0;
        let pairingRefreshPending = false;
        let currentRequestId = '';
        const finishCode = (label, hint) => {
          if (expiryTimer !== null) { clearInterval(expiryTimer); expiryTimer = null; }
          currentCode = '';
          currentRequestId = '';
          codeExpiresAt = 0;
          setText('pairing-code', label);
          setText('pairing-hint', hint);
          copy.disabled = true;
          copy.hidden = true;
        };
        const expireCode = () => finishCode('Expired', 'This code has expired. Press Show my code for a new one.');
        const markCodeUsed = () => {
          finishCode('Code used', 'If your editor does not appear above, look for a message in EasyEDA or try a new code.');
          setText('notice', 'EasyEDA used the code. Check your editor connection above.');
        };
        const updateExpiry = () => {
          const now = Date.now();
          const remaining = Math.max(0, Math.ceil((codeExpiresAt - now) / 1000));
          if (remaining === 0) { expireCode(); return; }
          const countdown = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0');
          setText('pairing-hint', 'Expires in ' + countdown + '. Type or paste the code into EasyEDA. This page changes by itself.');
          // Poll only while an owner-generated pairing code is live; no permanent background polling.
          if (now - lastPairingRefreshAt >= 5000 && !pairingRefreshPending) {
            lastPairingRefreshAt = now;
            pairingRefreshPending = true;
            const requestId = currentRequestId;
            void refreshExtensions(requestId).then((data) => {
              if (!currentCode || requestId !== currentRequestId || Date.now() >= codeExpiresAt) return;
              if (data?.pairingStatus === 'used') markCodeUsed();
              else if (data?.pairingStatus === 'unavailable') {
                finishCode('Unavailable', 'This code no longer works. Press Show my code for a new one.');
              }
            }).catch(() => {
              // Manual Refresh remains available if an intermittent network request fails.
            }).finally(() => {
              pairingRefreshPending = false;
            });
          }
        };
        copy.addEventListener('click', async () => {
          if (!currentCode || Date.now() >= codeExpiresAt) { expireCode(); return; }
          try {
            if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
            await navigator.clipboard.writeText(currentCode);
            setText('notice', 'Code copied. Paste it in EasyEDA under MCP Bridge → Connect EasyEDA MCP Pro Cloud.');
          } catch {
            setText('notice', 'Copying is blocked here. Select the code and copy it yourself.');
          }
        });
        pair.addEventListener('click',async () => {
          const restoreFocusOnCompletion = document.activeElement === pair;
          let codeGenerated = false;
          pair.disabled=true;
          try {
            const data=await post('/cloud/api/pairing-code',{followActive:true});
            if (typeof data?.code !== 'string' || !/^EDA-[A-F0-9]{8}$/.test(data.code) ||
                typeof data.requestId !== 'string' ||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.requestId) ||
                !Number.isFinite(data.expiresInSeconds) || data.expiresInSeconds <= 0) {
              throw new Error('We could not create a code. Try again.');
            }
            if (expiryTimer !== null) clearInterval(expiryTimer);
            currentRequestId = data.requestId;
            currentCode = data.code;
            codeExpiresAt = Date.now() + data.expiresInSeconds * 1000;
            lastPairingRefreshAt = Date.now();
            setText('pairing-code', currentCode);
            copy.disabled = false;
            copy.hidden = false;
            codeGenerated = true;
            updateExpiry();
            expiryTimer = setInterval(updateExpiry, 1000);
            setText('notice','Code ready. Enter it in EasyEDA.');
          } catch(error) { fail(error); }
          finally {
            pair.disabled=false;
            // A disabled focused button loses focus in browsers. On success
            // offer the next keyboard action; on failure allow an immediate retry.
            // Do not steal focus if the owner chose another control meanwhile.
            if (restoreFocusOnCompletion && document.activeElement === document.body) {
              (codeGenerated ? copy : pair).focus({ preventScroll: true });
            }
          }
        });
        get('refresh-clients').addEventListener('click', async () => {
          const button = get('refresh-clients');
          button.disabled = true;
          try {
            await loadClients();
            setText('notice', 'AI apps updated.');
          } catch (error) { fail(error); }
          finally { button.disabled = false; }
        });
        get('refresh-usage').addEventListener('click', async () => {
          const button = get('refresh-usage');
          button.disabled = true;
          try { await loadPlanAndUsage(); }
          finally { button.disabled = false; }
        });
        get('refresh-extensions').addEventListener('click', async () => {
          try { await refreshExtensions(); setText('notice', 'Editors updated.'); }
          catch(error) { fail(error); }
        });
        get('sign-out').addEventListener('click',async () => {
          try {await post('/api/auth/sign-out',{});window.location.assign('/sign-in');}
          catch(error){fail(error);}
        });
        // Deletion needs a recent sign-in: offer that first instead of a form that fails.
        const showReauth = (needed) => {
          const panel = get('account-reauth-panel');
          const form = get('account-delete-form');
          if (panel) panel.hidden = !needed;
          if (form) form.hidden = needed;
        };
        showReauth(me.canDeleteNow === false);
        get('account-reauth')?.addEventListener('click', async () => {
          try {
            await post('/api/auth/sign-out', {});
            window.location.assign('/sign-in');
          } catch (error) { fail(error); }
        });
        const deletePhrase = 'DELETE MY CLOUD ACCOUNT';
        const confirmation = get('account-delete-confirm');
        const deleteButton = get('account-delete-submit');
        if (confirmation && deleteButton) {
          let deleting = false;
          const syncDeleteButton = () => {
            deleteButton.disabled = deleting || confirmation.value.trim() !== deletePhrase;
          };
          confirmation.addEventListener('input', syncDeleteButton);
          deleteButton.addEventListener('click', async () => {
            if (deleting || confirmation.value.trim() !== deletePhrase) return;
            deleting = true;
            syncDeleteButton();
            setText('account-delete-status', 'Deleting your Cloud account…');
            try {
              const result = await request('/api/auth/delete-user', {
                method: 'POST',
                headers: {'Content-Type':'application/json', 'X-EasyEDA-Confirm-Delete':deletePhrase},
                body: '{}',
              });
              if (!result?.success) throw new Error('Deletion could not be verified.');
              setText('account-delete-status', 'Cloud account access removed. Your local designs are unchanged.');
              window.location.assign('/sign-in');
            } catch (error) {
              setText('account-delete-status', 'Unable to delete your account. Check the notice and retry only after confirming the account is still present.');
              fail(error);
              if (error?.status === 403) showReauth(true);
              deleting = false;
              syncDeleteButton();
            }
          });
        }
      } catch (error) {
        if (!ownerSignedIn && error?.status === 401) window.location.assign('/sign-in');
        else fail(error);
      }
    })();
  }
})();
`;
