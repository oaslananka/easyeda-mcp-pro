import { createHash } from 'node:crypto';
import type { Express, Request, Response, RequestHandler } from 'express';
import { DELETE_SESSION_MAX_AGE_MS, sessionHeaders, type HostedAuth } from './hosted-auth.js';
import { isAdminSession, type HostedAdminConfig } from './admin-access.js';
import { mountHostedAdmin } from './admin-routes.js';
import { ADMIN_JS, ADMIN_MARKUP } from './portal-admin.js';
import type { HostedProjectAllowance } from './project-usage.js';
import type { HostedUsageStore } from './usage.js';
import { CLOUD_CSS, CLOUD_JS } from './portal-assets.js';
import { BRAND_MARK_HTML, ICON_LINK_HTML } from './portal-icon.js';
import { mountHostedAgentDiscovery, requestsPublicMarkdown } from './agent-discovery.js';
import type { RemoteGateway } from '../remote/gateway.js';
import { SERVER_VERSION } from '../config/version.js';
import { SAMPLE_REPORT_HTML } from './sample-report.js';

// Each browser gets the current assets even when its previous Cloud version
// is cached. Derive the URL from content, not the package version.
const cssVersion = createHash('sha256').update(CLOUD_CSS).digest('hex').slice(0, 12);
const jsVersion = createHash('sha256').update(CLOUD_JS).digest('hex').slice(0, 12);
const adminJsVersion = createHash('sha256').update(ADMIN_JS).digest('hex').slice(0, 12);

const PORTAL_CSP = [
  "default-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
].join('; ');

const HTML_ENTITIES = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;'],
]);

function escaped(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ENTITIES.get(char) ?? char);
}

function asyncRoute(handler: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    void handler(req, res).catch(next);
  };
}

const adminNavigation = `<p class="workspace-nav-label">Service owner</p>
<a id="nav-admin" href="#admin-title"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-9a3 3 0 0 0 0-6m4 15v-1a6 6 0 0 0-3-5.2"/></svg>Admin</a>
`;

const workspaceNavigation = (
  isAdmin: boolean,
): string => `<nav class="workspace-nav" aria-label="Workspace navigation">
<p class="workspace-nav-label">Workspace</p>
<a href="#extensions-title" aria-current="location"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg>Editors</a>
<a id="nav-ai-connections" href="#guided-choice"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/></svg>AI setup</a>
<a href="#clients-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.5 7.5 8 9 4.5-1.5 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>Connected AI apps</a>
<a href="#usage-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V9m7 10V4m7 15v-7"/></svg>Usage</a>
${isAdmin ? adminNavigation : ''}<div class="workspace-nav-footer"><div class="nav-usage"><div class="nav-usage-heading"><strong id="monthly-title">Monthly tool calls</strong><span id="monthly-percent">—</span></div><progress id="monthly-meter" max="10000" value="0" aria-label="Monthly reference usage"></progress><p id="monthly-count">Checking usage…</p><small id="monthly-reset">Preview · No enforced limit</small><a href="#usage-title" class="nav-usage-link">View usage →</a></div><a class="nav-account" href="#account-title"><span class="identity-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg></span><span class="nav-account-text"><strong id="account-name">Your account</strong><small>Account &amp; privacy</small></span></a>
<div class="nav-account-actions"><button id="sign-out" class="btn subtle small" type="button">Sign out</button><a href="https://oaslananka.github.io/easyeda-mcp-pro/guide/privacy-and-support.html" target="_blank" rel="noopener noreferrer">Privacy</a><a href="https://oaslananka.github.io/easyeda-mcp-pro/guide/getting-started.html" target="_blank" rel="noopener noreferrer">Help</a></div>
<div class="nav-security"><span aria-hidden="true">●</span> Scoped access · No automatic design upload</div></div>
</nav>`;

function page(
  title: string,
  body: string,
  state: 'sign-in' | 'consent' | 'account',
  isAdmin = false,
): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
<title>${escaped(title)} · EasyEDA MCP Pro Cloud</title>
${ICON_LINK_HTML}
<meta name="description" content="Connect your EasyEDA Pro schematic or PCB to an MCP AI assistant with optional OAuth-protected Cloud, explicit editor pairing and scoped approvals. Local MCP stays account-free.">
<meta name="robots" content="${state === 'consent' || state === 'account' ? 'noindex,nofollow' : 'index,follow,max-snippet:-1,max-image-preview:large'}">
<meta property="og:type" content="website"><meta property="og:title" content="EasyEDA MCP Pro — Connect your editor to AI">
<meta property="og:description" content="Local-first EasyEDA Pro MCP tools. Optional Cloud with OAuth, explicit pairing and scoped approvals.">
<link rel="canonical" href="${state === 'consent' ? '/consent' : state === 'account' ? '/cloud' : '/'}">
<link rel="describedby" href="/llms.txt"><link rel="alternate" type="text/markdown" href="/index.md"><link rel="agent-permissions" href="/.well-known/agent-permissions.json">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"EasyEDA MCP Pro","headline":"Connect your EasyEDA Pro designs to MCP AI assistants","url":"https://easyeda-mcp-pro.oaslananka.dev/","description":"MCP tools for EasyEDA Pro with account-free local mode and optional OAuth-protected Cloud.","applicationCategory":"DeveloperApplication","operatingSystem":"Linux, Windows, macOS","dateModified":"2026-12-16","softwareHelp":"https://oaslananka.github.io/easyeda-mcp-pro/guide/getting-started.html"}</script>
<link rel="stylesheet" href="/assets/easyeda-cloud.css?v=${cssVersion}"></head>
<body><a class="skip-link" href="#cloud-root">Skip to main content</a><div class="wrap${state === 'account' ? ' workspace-shell' : ''}">
<header class="nav"><a class="brand" href="/" aria-label="EasyEDA MCP Pro Cloud">${BRAND_MARK_HTML}<span class="brand-name">EasyEDA <span>MCP Pro</span></span></a><div class="nav-right"><span class="tag"><span class="tag-dot" aria-hidden="true"></span>Cloud preview</span><a class="nav-link" href="https://oaslananka.github.io/easyeda-mcp-pro/guide/getting-started.html">Docs</a><a class="nav-link" href="https://github.com/oaslananka/easyeda-mcp-pro">GitHub <span class="nav-arrow" aria-hidden="true">↗</span></a></div></header>
${state === 'account' ? workspaceNavigation(isAdmin) : ''}
<main id="cloud-root" tabindex="-1" data-page="${state}">${body}<p class="muted" id="notice" role="status" aria-live="polite"></p></main>
<footer><span>EasyEDA MCP Pro Cloud · Preview</span><span>Your designs stay in your editor. <a href="https://github.com/oaslananka/easyeda-mcp-pro">Use Local MCP without an account ↗</a></span></footer></div>
<script data-cfasync="false" defer src="/assets/easyeda-cloud.js?v=${jsVersion}"></script>${isAdmin ? `<script data-cfasync="false" defer src="/assets/easyeda-cloud-admin.js?v=${adminJsVersion}"></script>` : ''}</body></html>`;
}

const signInError = (suspended: boolean): string =>
  page(
    'Sign-in problem',
    `<section class="panel" aria-labelledby="signin-error-title">
<h1 id="signin-error-title">${suspended ? 'This account is suspended.' : 'Sign-in could not be completed.'}</h1>
<p class="section-description">${suspended ? 'EasyEDA Cloud access for this account is turned off. Your local EasyEDA designs are unchanged.' : 'No account was changed. Please try again.'}</p>
<p><a class="btn secondary" href="/sign-in">Back to sign in</a></p></section>`,
    'sign-in',
  );

const signIn = (): string =>
  page(
    'Connect EasyEDA',
    `<div class="landing-grid">
<section class="landing-intro" aria-labelledby="landing-title">
<p class="eyebrow">EASYEDA MCP PRO / CLOUD</p>
<h1 id="landing-title" class="hero">Connect your EasyEDA workspace.</h1>
<p class="subtitle">Link your editor to the AI assistant you use. Choose which design it may access and what it may do.</p>
<h2 class="journey-heading">Three clear steps, full control</h2>
<div class="journey" aria-label="How it works">
<div class="journey-step"><span class="step-num">01</span><span><strong>Sign in</strong><small>Use your GitHub or Google account</small></span></div>
<div class="journey-step"><span class="step-num">02</span><span><strong>Pair EasyEDA</strong><small>Enter a one-time code in MCP Bridge</small></span></div>
<div class="journey-step"><span class="step-num">03</span><span><strong>Choose access</strong><small>Follow your active editor and approve your MCP client</small></span></div>
</div></section>
<section class="auth-card" aria-labelledby="signin-title">
<div class="auth-card-top"><div class="auth-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg></div><span class="step-indicator">CLOUD ACCOUNT</span></div>
<h2 id="signin-title">Sign in</h2>
<p class="auth-description">Choose the account you use for EasyEDA Cloud.</p>
<div class="auth-buttons">
<button class="btn provider-button secondary" type="button" data-provider="github"><span class="provider-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.8-.25.8-.56v-2.08c-3.24.7-3.92-1.38-3.92-1.38-.53-1.35-1.29-1.71-1.29-1.71-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.41-1.26.75-1.55-2.59-.29-5.32-1.3-5.32-5.8 0-1.29.46-2.35 1.2-3.18-.12-.3-.52-1.51.12-3.14 0 0 .98-.31 3.18 1.21a11.1 11.1 0 0 1 5.8 0C16.1 4.1 17.08 4.4 17.08 4.4c.64 1.63.24 2.84.12 3.14.75.83 1.19 1.89 1.19 3.18 0 4.51-2.73 5.51-5.33 5.8.42.36.8 1.06.8 2.13v3.7c0 .31.22.68.8.56A11.5 11.5 0 0 0 12 .5Z"/></svg></span><span>Continue with GitHub</span><span class="button-arrow" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 13 3M5 3h8v8"/></svg></span></button>
<button class="btn provider-button secondary" type="button" data-provider="google"><span class="provider-mark google-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3h3.86c2.26-2.09 3.685-5.17 3.685-9.09z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg></span><span>Continue with Google</span><span class="button-arrow" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 13 3M5 3h8v8"/></svg></span></button>
</div>
<div class="auth-card-foot"><span class="privacy-icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span>No new password. Your editor stays under your control. Authorized design data is shared with your connected assistant. By continuing you accept the <a href="https://oaslananka.github.io/easyeda-mcp-pro/guide/hosted-terms.html" target="_blank" rel="noopener noreferrer">terms</a> and the <a href="https://oaslananka.github.io/easyeda-mcp-pro/guide/privacy-and-support.html" target="_blank" rel="noopener noreferrer">privacy policy</a>.</span></div>
</section></div>
${SAMPLE_REPORT_HTML}
<section class="local-route" aria-labelledby="local-route-title">
<div><p class="section-kicker">LOCAL MCP · DEFAULT</p><h2 id="local-route-title">Prefer no account or cloud connection?</h2>
<p>Use Local MCP to inspect your EasyEDA Pro design on your own computer. No Cloud account, editor pairing or hosted subscription is needed. Your AI app connects directly to the local server; keep the Cloud option only when remote access fits your workflow. <a href="/glossary.md">Learn the terminology</a>.</p>
</div><a class="btn secondary" href="https://oaslananka.github.io/easyeda-mcp-pro/guide/getting-started.html">Start with Local MCP ↗</a>
</section>
<section class="trust-section" aria-labelledby="trust-heading"><h2 id="trust-heading">Built around your control</h2>
<div class="trust-strip" aria-label="Cloud safeguards">
<div><span class="trust-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span><span><strong>Local first</strong><small>No automatic design upload</small></span></div>
<div><span class="trust-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></span><span><strong>Explicit pairing</strong><small>Only devices you connect</small></span></div>
<div><span class="trust-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span><span><strong>In your control</strong><small>Revoke access whenever you need</small></span></div>
</div></section>`,
    'sign-in',
  );

const account = (isAdmin = false): string =>
  page(
    'Your workspace',
    `<div class="workspace-breadcrumb"><span>Workspace / <strong id="workspace-current">Editors</strong></span><span class="workspace-session"><span aria-hidden="true">●</span> Signed in</span></div><div class="workspace-head"><div>
<p class="eyebrow">CLOUD WORKSPACE</p>
<h1 class="workspace-title" id="workspace-view-title" tabindex="-1">Your editors</h1>
<p class="workspace-desc" id="workspace-view-description">Connect EasyEDA to the AI assistant you already use. Your designs stay in your editor.</p>
</div></div>
<section class="panel guided-panel" data-workspace-view="extensions-title" aria-labelledby="guided-title" id="start">
<div class="section-heading"><div><p class="section-kicker" id="guided-kicker">FIRST CONNECTION</p><h2 id="guided-title">Start using EasyEDA MCP Pro</h2></div><span class="step-indicator" id="guided-phase">GUIDED SETUP</span></div>
<p class="section-description">Connect your editor and your AI assistant. The workspace shows what needs attention.</p>
<div class="guided-primary"><button class="btn" id="guided-primary-action" type="button" disabled>Checking connection…</button></div>
<div class="sample-board" id="sample-board" hidden><div><strong id="sample-board-title">Try it without installing anything</strong><p class="muted" id="sample-board-text"></p></div><button class="btn secondary small" id="sample-board-toggle" type="button">Use the sample board</button></div>
<ol class="guided-progress" aria-label="Connection progress">
<li id="progress-device" data-state="current" aria-current="step"><span class="guided-number">1</span><span>Connect EasyEDA</span></li>
<li id="progress-design" data-state="waiting"><span class="guided-number">2</span><span>Select a design</span></li>
<li id="progress-access" data-state="waiting"><span class="guided-number">3</span><span>Connect AI</span></li>
<li id="progress-ask" data-state="waiting"><span class="guided-number">4</span><span>Ask a question</span></li>
</ol>
<div class="guided-grid">

<div class="guided-status">
<div class="guided-status-line"><span>EasyEDA & selected design</span><strong id="guided-device-status">Checking connection…</strong><a href="#pair-title" id="guided-connect-link">Set up EasyEDA ↓</a></div>
<div class="guided-status-line"><span>MCP client permission</span><strong id="guided-access-status">Checking authorization…</strong><a href="#clients-title">Manage permissions ↓</a></div>
<div class="guided-status-line guided-last"><span>First question</span><p class="muted" id="guided-first-question-text">Inspect the selected EasyEDA design and summarize what can be verified. Do not change anything.</p><button class="btn subtle small" id="copy-first-question" type="button" disabled>Copy first question</button></div>
</div>
</div>
<p id="guided-hint" class="guided-hint" role="status" aria-live="polite">Connect your editor first, then select the design you want to use.</p>
</section>
<div class="workspace-grid" id="workspace-grid">
<section class="panel device-panel" data-workspace-view="extensions-title" aria-labelledby="extensions-title">
<div class="section-heading"><div><p class="section-kicker">CONNECTED WORKSPACE</p><h2 id="extensions-title" tabindex="-1">Connected editors <span class="count" id="device-count" aria-live="polite">—</span></h2></div>
<div class="heading-actions"><a class="btn secondary small" id="nav-connect-device" href="#pair-title">Connect editor</a><button class="btn subtle small" id="refresh-extensions" type="button">↻ Refresh</button></div></div>
<p class="section-description">Each connection represents an EasyEDA editor. Follow its active design automatically, or pin one schematic or PCB.</p>
<div id="extensions" class="device-list" aria-live="polite"><div class="empty">Checking editor connections…</div></div>
</section>
<section class="panel pairing-panel" data-workspace-view="extensions-title" aria-labelledby="pair-title">
<div class="section-heading"><div><p class="section-kicker">CONNECT AN EDITOR</p><h2 id="pair-title">Connect EasyEDA</h2></div><span class="step-indicator">SETUP</span></div>
<details id="pairing-setup" class="pairing-setup"><summary id="pairing-setup-summary">Install the bridge or connect another editor</summary>
<p class="section-description">Connect the MCP Bridge in your desktop editor or in the <a href="https://pro.easyeda.com/editor" target="_blank" rel="noopener noreferrer">EasyEDA Pro web editor</a> where extensions and External Interactions are supported. If the browser connection is unavailable, use the desktop editor.</p><div class="setup-steps"><p><span>1</span><span class="step-copy">Download <a href="https://github.com/oaslananka/easyeda-mcp-pro/releases/download/easyeda-mcp-pro-v${escaped(SERVER_VERSION)}/easyeda-bridge-extension.eext">MCP Pro Bridge ${escaped(SERVER_VERSION)} (.eext)</a> and import it in EasyEDA's Extension Manager. Enable <strong>Allow interactive with external</strong>, then save your work. Reload the web editor tab or restart the desktop editor.</span></p>
<p><span>2</span><span class="step-copy">Open a PCB or schematic and choose <strong>MCP Bridge → Connect EasyEDA MCP Pro Cloud</strong>.</span></p>
<p><span>3</span><span class="step-copy">Enter the code shown below. No WSS address is required.</span></p></div>
<p class="section-description">Your first editor will follow its active design when it is the only linked editor. If you connect more editors, choose which one to use.</p><button class="btn pair-button" id="generate-pairing" type="button">Generate pairing code <span aria-hidden="true">↗</span></button>
<div class="pairing-actions"><p id="pairing-code" class="code" aria-live="polite" aria-label="One-time pairing code">—</p>
<button class="btn subtle small" id="copy-pairing" type="button" aria-describedby="pairing-hint" disabled hidden>Copy code</button></div>
<p class="muted" id="pairing-hint">The code expires after 10 minutes. Pairing does not grant an MCP client access.</p>
</details>
</section></div>
<section class="panel connections-panel" data-workspace-view="guided-choice" aria-labelledby="connections-title"><div class="section-heading"><div><p class="section-kicker">ONE SECURE CONNECTION</p><h2 id="connections-title">Connect your AI assistant</h2></div></div><p class="section-description">Choose an assistant and authorize only the access needed for the selected design.</p><details id="guided-choice" class="guided-choice">
<summary id="guided-choice-summary">AI assistant setup</summary>
<h3>Which AI assistant do you use?</h3>
<div class="client-chooser" role="group" aria-label="Choose your AI assistant">
<button type="button" id="client-chatgpt" class="client-choice" aria-pressed="true">ChatGPT</button>
<button type="button" id="client-claude" class="client-choice" aria-pressed="false">Claude</button>
<button type="button" id="client-antigravity" class="client-choice" aria-pressed="false">Antigravity (Gemini)</button>
<button type="button" id="client-cursor" class="client-choice" aria-pressed="false">Cursor</button>
<button type="button" id="client-codex" class="client-choice" aria-pressed="false">Codex</button>
<button type="button" id="client-other" class="client-choice" aria-pressed="false">Other MCP app</button>
</div>
<div class="guided-instructions">
<strong id="client-instructions-title">Connect ChatGPT</strong>
<p id="client-instructions" class="muted">In ChatGPT Plugins, add a custom MCP server using this address, then approve Read access.</p>
<code class="guided-config" id="client-config">https://easyeda-mcp-pro.oaslananka.dev/mcp</code>
<div class="guided-actions">
<button type="button" id="copy-client-config" class="btn small">Copy server URL</button>
<a id="open-client" class="btn secondary small" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer">Open ChatGPT Plugins ↗</a>
</div>
</div>
</details></section>
<section class="panel usage-panel" data-workspace-view="usage-title" aria-labelledby="usage-title">
<div class="plan-box" id="plan-box" hidden>
<div class="section-heading"><div><p class="section-kicker">YOUR PLAN</p><h2 id="plan-name">—</h2></div>
<div class="plan-actions"><button class="btn small" id="plan-upgrade" type="button" hidden>Upgrade</button>
<button class="btn secondary small" id="plan-manage" type="button" hidden>Manage billing</button></div></div>
<p class="plan-used"><strong id="plan-used">—</strong> projects used this month</p>
<progress id="plan-meter" max="1" value="0" aria-label="Projects used this month"></progress>
<p class="muted" id="plan-detail"></p>
<p class="plan-confirming" id="plan-confirming" role="status" hidden>If you just paid or changed your plan, it can take a few seconds to appear here.</p>
</div>
<div class="section-heading"><div><p class="section-kicker">YOUR ACTIVITY</p><h2 id="usage-title">MCP tool calls</h2></div>
<button class="btn subtle small" id="refresh-usage" type="button">↻ Refresh</button></div>
<div class="usage-period"><div><p class="section-kicker">CURRENT UTC MONTH</p><strong id="usage-monthly-total">—</strong><span id="usage-monthly-reference"> / 10,000 reference calls</span></div><p id="usage-monthly-status">Hosted MCP calls only. No billing or enforced limit. Monthly tracking starts with this release.</p></div><p class="section-description">Lifetime editor activity: completed native relay operations, including errors. Monthly usage counts one completed MCP tool invocation, even when it performs several editor operations. Local and self-hosted usage is excluded. Refreshes every 30 seconds while this page is active. Requests rejected before reaching an MCP tool handler are not counted.</p>
<div class="usage-grid">
<div class="usage-stat"><strong id="usage-total" aria-live="polite">—</strong><span>Lifetime editor operations</span></div>
<div class="usage-stat"><strong id="usage-success" aria-live="polite">—</strong><span>Successful</span></div>
<div class="usage-stat"><strong id="usage-failed" aria-live="polite">—</strong><span>Tool errors</span></div>
</div><p class="muted" id="usage-hint" role="status" aria-live="polite">Checking your call history…</p>
</section>
<section class="panel clients-panel" data-workspace-view="clients-title" aria-labelledby="clients-title">
<div class="section-heading"><div><p class="section-kicker">PERMISSIONS</p><h2 id="clients-title">Connected AI apps</h2></div>
<button class="btn subtle small" id="refresh-clients" type="button">↻ Refresh</button></div>
<p class="section-description">Review each client's permissions. Each MCP client has its own Read, Write, Export and Admin permissions. Manage access here. The permissions you select work without another prompt in EasyEDA; deletions and other sensitive actions still ask there. Revoke client access here to stop its future calls.</p>
<div id="clients" aria-live="polite"><div class="empty">Checking authorizations…</div></div></section>
<section class="panel account-panel" data-workspace-view="account-title" aria-labelledby="account-title">
<div class="section-heading"><div><p class="section-kicker">ACCOUNT CONTROLS</p><h2 id="account-title" tabindex="-1">Account &amp; privacy</h2></div></div>
<p class="section-description">Review what Cloud processes and revoke client or editor access independently. Your local EasyEDA projects are not deleted by Cloud account actions.</p>
<p class="section-description"><a href="https://oaslananka.github.io/easyeda-mcp-pro/guide/privacy-and-support.html" target="_blank" rel="noopener noreferrer">Privacy, data handling and support</a> — deletion does not immediately remove retained backups or copies held by external AI services.</p>
<section class="account-danger" id="account-delete-details" aria-labelledby="account-delete-title">
<h3 id="account-delete-title">Delete Cloud account</h3>
<p class="section-description">This permanently removes your Cloud account and active OAuth, editor and permission records from the live service. It does not delete your local EasyEDA designs, backups retained for recovery or data held by third-party AI clients. Deletion cannot be undone.</p>
<p class="section-description">For security, you must have signed in within the past 10 minutes.</p>
<p class="section-description" id="account-delete-plan" hidden><strong>You have an active plan.</strong> Deleting this account does not cancel it. Cancel it first under Usage → Manage billing, or you will still be charged.</p>
<div id="account-reauth-panel" hidden>
<p class="muted">This sign-in is older than 10 minutes. Sign in again, then return to Account.</p>
<button id="account-reauth" class="btn secondary" type="button">Sign in again</button>
</div>
<div id="account-delete-form">
<label for="account-delete-confirm">Type <strong>DELETE MY CLOUD ACCOUNT</strong> to confirm</label>
<input id="account-delete-confirm" name="account-delete-confirm" type="text" spellcheck="false" autocomplete="off" aria-describedby="account-delete-description">
<p id="account-delete-description" class="muted">The delete button is disabled until the phrase matches. No design files are removed from your computer.</p>
<button id="account-delete-submit" class="btn danger" type="button" disabled>Delete my Cloud account</button>
</div>
<p id="account-delete-status" role="status" aria-live="polite"></p>
</section></section>${isAdmin ? ADMIN_MARKUP : ''}`,
    'account',
    isAdmin,
  );

const PERMISSION_DETAILS = new Map<string, readonly [title: string, detail: string]>([
  ['easyeda.read', ['Read your selected design', 'No editing is permitted by this scope.']],
  [
    'easyeda.write',
    [
      'Request design changes',
      'Place, connect, route and update the PCB from your schematic. EasyEDA asks again only before deletions and other sensitive actions.',
    ],
  ],
  [
    'easyeda.export',
    ['Export design files', 'Create export files such as Gerber, BOM and PDF from your design.'],
  ],
  [
    'easyeda.project_admin',
    [
      'Request high-risk project actions',
      'High-risk work such as autorouting, vias and copper. Deletions, project closing, library changes and raw API code still ask in EasyEDA.',
    ],
  ],
  ['openid', ['Verify your identity', 'Let this client identify your signed-in account.']],
  ['profile', ['Basic profile information', 'Share basic information about your account.']],
  ['email', ['Email address', 'Share your account email address with this client.']],
  ['offline_access', ['Stay connected', 'Allow the client to renew access until you revoke it.']],
]);

const startChoice = `<fieldset class="start-choice"><legend>What should this app read first?</legend>
<label class="scope-option"><input type="radio" id="start-with-sample" name="start-with" value="sample" checked><span><strong>The sample board</strong><small>Nothing to install. A recorded demo board with faults planted on purpose, read-only. It ends when you link your own editor.</small></span></label>
<label class="scope-option"><input type="radio" name="start-with" value="own"><span><strong>My own EasyEDA design</strong><small>Needs the bridge extension in EasyEDA. You link it in your Cloud workspace after this step.</small></span></label>
</fieldset>`;

function consent(
  clientName: string,
  redirectHost: string,
  scopeList: string[],
  offerSampleBoard: boolean,
): string {
  const defaultScopes = new Set(['openid', 'profile', 'email', 'easyeda.read']);
  const scopeOption = (scope: string): string => {
    const [title, detail] = PERMISSION_DETAILS.get(scope) ?? [
      'Other requested permission',
      'Review this permission code before approving.',
    ];
    const selected = defaultScopes.has(scope) ? ' checked' : '';
    return `<li><label class="scope-option"><input type="checkbox" name="cloud-scope" value="${escaped(scope)}"${selected}><span><strong>${escaped(title)}</strong><small>${escaped(detail)}</small><code>${escaped(scope)}</code></span></label></li>`;
  };
  const basicPermissions = new Set([...defaultScopes, 'offline_access']);
  const permissions = scopeList
    .filter((scope) => basicPermissions.has(scope))
    .map(scopeOption)
    .join('');
  const additionalPermissions = scopeList
    .filter((scope) => !basicPermissions.has(scope))
    .map(scopeOption)
    .join('');
  return page(
    'Approve client',
    `<p class="eyebrow">MCP client authorization</p><h1 class="hero">Choose this client's permissions.</h1>
<p class="subtitle">Your Cloud sign-in does not authorize an MCP client automatically. Select only the access you want to grant.</p>
<section class="panel" aria-labelledby="consent-title"><h2 id="consent-title">${escaped(clientName)}</h2>
<p class="muted">After approval, the client returns to: <strong>${escaped(redirectHost)}</strong></p>
${offerSampleBoard ? startChoice : ''}
<p class="muted">Start with Read access. Add more permissions only if your AI client needs them.</p>
<ul class="scopes">${permissions}</ul>
${additionalPermissions ? '<h3 class="consent-optional">Optional: changes and exports</h3><p class="muted">Tick these if this app should edit your design or export files. You can leave them off.</p><ul class="scopes">' + additionalPermissions + '</ul>' : ''}
<p class="notice">Write, Export and Admin stay off unless you select them. What you select works without further prompts, except deletions and other sensitive actions, which still ask in EasyEDA. Only authorize clients you recognize.</p>
<div class="actions"><button class="btn" type="button" data-consent="allow">Allow selected permissions</button>
<button class="btn secondary" type="button" data-consent="deny">Deny access</button></div></section>`,
    'consent',
  );
}

function sendHtml(res: Response, html: string): void {
  res.setHeader('Content-Security-Policy', PORTAL_CSP);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.type('html').send(html);
}

function rejectUnauthorized(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.status(401).json({ code: 'NOT_SIGNED_IN', message: 'Sign in to your Cloud account.' });
}

function safeRedirectHost(uri: string | null): string {
  if (!uri) return 'the AI client';
  try {
    const url = new URL(uri);
    return url.host || url.protocol.replace(':', '') + ' application';
  } catch {
    return 'the AI client';
  }
}

async function signedQuery(req: Request, auth: HostedAuth): Promise<URLSearchParams | undefined> {
  const query = new URL(req.originalUrl, auth.origin).search.slice(1);
  if (!query || !(await auth.verifySignedQuery(query))) return undefined;
  return new URLSearchParams(query);
}

function sessionRequired(auth: HostedAuth) {
  return async (req: Request, res: Response): Promise<string | undefined> => {
    const user = await auth.getSessionUser(sessionHeaders(req));
    if (!user) {
      rejectUnauthorized(res);
      return undefined;
    }
    return user.id;
  };
}

function originRequired(req: Request, res: Response, expected: string): boolean {
  if (req.get('origin') === expected) return true;
  res
    .status(403)
    .json({ code: 'ORIGIN_MISMATCH', message: 'This action must originate from Cloud.' });
  return false;
}

/** What the owner has, and the payment provider's pages for changing it. */
function mountHostedPlan(app: Express, auth: HostedAuth, allowance?: HostedProjectAllowance): void {
  const requireSession = sessionRequired(auth);
  app.get(
    '/cloud/api/plan',
    asyncRoute(async (req, res) => {
      const userId = await requireSession(req, res);
      if (!userId) return;
      res.setHeader('Cache-Control', 'no-store');
      res.json({ plan: (await allowance?.status(userId)) ?? null });
    }),
  );
  const openPaymentPage = (kind: 'checkout' | 'portal') =>
    asyncRoute(async (req, res) => {
      if (!originRequired(req, res, auth.origin)) return;
      const userId = await requireSession(req, res);
      if (!userId) return;
      res.setHeader('Cache-Control', 'no-store');
      if (!allowance) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'This service has no paid plans.' });
        return;
      }
      try {
        res.json({ url: await allowance.plans.paymentPage(kind, userId) });
      } catch {
        res.status(503).json({
          code: 'BILLING_UNAVAILABLE',
          message: 'Billing is not available right now. Try again later.',
        });
      }
    });
  app.post('/cloud/api/billing/checkout', openPaymentPage('checkout'));
  app.post('/cloud/api/billing/portal', openPaymentPage('portal'));
}

/** Cookie-authenticated browser portal; never reuses session cookies as MCP bearer credentials. */
export function mountHostedPortal(
  app: Express,
  auth: HostedAuth,
  gateway: RemoteGateway,
  usage?: HostedUsageStore,
  admin?: HostedAdminConfig,
  allowance?: HostedProjectAllowance,
): void {
  if (admin) mountHostedAdmin(app, auth, gateway, admin);
  mountHostedPlan(app, auth, allowance);
  const requireSession = sessionRequired(auth);
  // The Admin section is rendered only for a session that passes the admin check.
  const workspace = async (req: Request): Promise<string> => {
    const session = admin ? await auth.getSessionInfo(sessionHeaders(req)) : undefined;
    return account(
      Boolean(admin && session && isAdminSession(session, admin.accounts, admin.adminEmails)),
    );
  };
  const sendPublicMarkdown = mountHostedAgentDiscovery(app, auth.origin);
  // Static browser assets stay accessible before the optional owner-only /cloud* preview gate.
  // Keep the legacy routes for compatibility with already-open Cloud pages.
  app.get(['/assets/easyeda-cloud.css', '/cloud/app.css'], (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('css').send(CLOUD_CSS);
  });
  app.get(['/assets/easyeda-cloud.js', '/cloud/app.js'], (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('application/javascript').send(CLOUD_JS);
  });
  app.get('/assets/easyeda-cloud-admin.js', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('application/javascript').send(ADMIN_JS);
  });
  // Browser root is a human entry point; MCP endpoints still require bearer authorization.
  app.get(
    '/',
    asyncRoute(async (req, res) => {
      res.vary('Accept');
      if (requestsPublicMarkdown(req)) {
        sendPublicMarkdown(req, res);
        return;
      }
      const user = await auth.getSessionUser(sessionHeaders(req));
      sendHtml(res, user ? await workspace(req) : signIn());
    }),
  );
  app.get(
    '/sign-in',
    asyncRoute(async (req, res) => {
      const hasQuery = new URL(req.originalUrl, auth.origin).search.length > 0;
      if (hasQuery && !(await signedQuery(req, auth))) {
        res
          .status(400)
          .type('text/plain')
          .send('This authorization request is invalid or expired.');
        return;
      }
      // Only the public, query-free landing is negotiable; OAuth requests
      // retain their original HTML and signature-validation behavior.
      res.vary('Accept');
      if (!hasQuery && requestsPublicMarkdown(req)) {
        sendPublicMarkdown(req, res);
        return;
      }
      sendHtml(res, signIn());
    }),
  );
  // Better Auth redirects failed sign-ins here. Only known codes change the text.
  app.get('/sign-in-error', (req, res) => {
    const code = new URL(req.originalUrl, auth.origin).searchParams.get('error');
    res.setHeader('X-Robots-Tag', 'noindex');
    sendHtml(res, signInError(code === 'ACCOUNT_SUSPENDED'));
  });
  app.get(
    '/consent',
    asyncRoute(async (req, res) => {
      const query = await signedQuery(req, auth);
      const clientId = query?.get('client_id');
      if (!query || !clientId) {
        res
          .status(400)
          .type('text/plain')
          .send('This authorization request is invalid or expired.');
        return;
      }
      const user = await requireSession(req, res);
      if (!user) return;
      const client = await auth.getClient(clientId, sessionHeaders(req));
      if (!client) {
        res.status(404).type('text/plain').send('This client is unavailable.');
        return;
      }
      const scopes = (query.get('scope') ?? '').split(/\s+/).filter(Boolean);
      const identity = { userId: user, scopes: ['easyeda.read'] as const };
      // Accounts that already linked an editor keep their usual flow.
      const offerSampleBoard =
        gateway.sampleBoardAvailable() &&
        !gateway.usesSampleBoard(identity) &&
        gateway.listPairedExtensions(identity).length === 0;
      const redirectHost = safeRedirectHost(query.get('redirect_uri'));
      sendHtml(res, consent(client.name, redirectHost, scopes, offerSampleBoard));
    }),
  );

  app.get(
    '/cloud',
    asyncRoute(async (req, res) => {
      // The payment provider adds a token to its return address. Keep it out of the history.
      if (req.query.customer_session_token !== undefined) {
        res.redirect(303, '/cloud#usage-title');
        return;
      }
      const user = await auth.getSessionUser(sessionHeaders(req));
      if (!user) {
        res.redirect(303, '/sign-in');
        return;
      }
      sendHtml(res, await workspace(req));
    }),
  );

  app.get(
    '/cloud/api/me',
    asyncRoute(async (req, res) => {
      const user = await auth.getSessionUser(sessionHeaders(req));
      if (!user) {
        rejectUnauthorized(res);
        return;
      }
      const session = await auth.getSessionInfo(sessionHeaders(req));
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        user,
        canDeleteNow: Boolean(
          session && Date.now() - session.createdAt <= DELETE_SESSION_MAX_AGE_MS,
        ),
      });
    }),
  );
  app.get(
    '/cloud/api/usage',
    asyncRoute(async (req, res) => {
      const userId = await requireSession(req, res);
      if (!userId) return;
      res.setHeader('Cache-Control', 'no-store');
      if (!usage) {
        res.status(503).json({ code: 'USAGE_UNAVAILABLE', message: 'Usage is unavailable.' });
        return;
      }
      res.json({ ...usage.totals(userId), monthly: usage.monthly(userId) });
    }),
  );
  app.get(
    '/cloud/api/clients',
    asyncRoute(async (req, res) => {
      const userId = await requireSession(req, res);
      if (!userId) return;
      const clients = await auth.listClientConsents(sessionHeaders(req));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ clients });
    }),
  );
  app.get(
    '/cloud/api/extensions',
    asyncRoute(async (req, res) => {
      const userId = await requireSession(req, res);
      if (!userId) return;
      res.setHeader('Cache-Control', 'no-store');
      const identity = { userId, scopes: ['easyeda.read'] as const };
      const requestId = req.query.pairingRequestId;
      const sampleBoard = gateway.usesSampleBoard(identity);
      res.json({
        sessions: gateway.listPairedExtensions(identity),
        // While the sample board is in use, no own design receives tool calls.
        selection: (sampleBoard ? undefined : gateway.getSelectedProject(identity)) ?? null,
        sampleBoard: gateway.sampleBoardAvailable() ? { active: sampleBoard } : null,
        ...(requestId === undefined
          ? {}
          : {
              pairingStatus:
                typeof requestId === 'string' &&
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
                  requestId,
                )
                  ? gateway.getPairingRequestStatus(identity, requestId)
                  : 'unavailable',
            }),
      });
    }),
  );
  app.put(
    '/cloud/api/selection',
    asyncRoute(async (req, res) => {
      if (!originRequired(req, res, auth.origin)) return;
      const userId = await requireSession(req, res);
      if (!userId) return;
      const sessionId: unknown = req.body?.sessionId;
      if (typeof sessionId !== 'string' || !/^sess_[a-zA-Z0-9_-]{1,100}$/.test(sessionId)) {
        res.status(400).json({ code: 'INVALID_SESSION', message: 'Choose a linked extension.' });
        return;
      }
      const { projectId, documentId, followActive } = req.body ?? {};
      if (
        typeof projectId !== 'string' ||
        !projectId ||
        typeof documentId !== 'string' ||
        !documentId
      ) {
        res.status(400).json({
          code: 'DOCUMENT_REQUIRED',
          message: 'Refresh this Cloud page and select the intended schematic or PCB.',
        });
        return;
      }
      const identity = { userId, scopes: ['easyeda.read'] as const };
      if (
        !gateway.selectPairedProject(identity, sessionId, {
          projectId,
          documentId,
          ...(followActive === true ? { followActive: true } : {}),
        })
      ) {
        res.status(404).json({
          code: 'PROJECT_NOT_AVAILABLE',
          message:
            'The selected design is no longer available. Focus the intended schematic or PCB in EasyEDA, refresh Cloud, and select it again.',
        });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ selection: gateway.getSelectedProject(identity) });
    }),
  );
  app.put(
    '/cloud/api/sample-board',
    asyncRoute(async (req, res) => {
      if (!originRequired(req, res, auth.origin)) return;
      const userId = await requireSession(req, res);
      if (!userId) return;
      const active: unknown = req.body?.active;
      if (typeof active !== 'boolean') {
        res
          .status(400)
          .json({ code: 'INVALID_CHOICE', message: 'Turn the sample board on or off.' });
        return;
      }
      if (!gateway.chooseSampleBoard({ userId, scopes: ['easyeda.read'] }, active)) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'The sample board is unavailable.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ sampleBoard: { active } });
    }),
  );
  app.post(
    '/cloud/api/pairing-code',
    asyncRoute(async (req, res) => {
      if (!originRequired(req, res, auth.origin)) return;
      const userId = await requireSession(req, res);
      if (!userId) return;
      const pairing = gateway.createPairingRequest(
        { userId, scopes: ['easyeda.read'] },
        req.body?.followActive === true,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ...pairing, expiresInSeconds: 600 });
    }),
  );
  app.delete(
    '/cloud/api/devices/:deviceId',
    asyncRoute(async (req, res) => {
      if (!originRequired(req, res, auth.origin)) return;
      const userId = await requireSession(req, res);
      if (!userId) return;
      const deviceId = req.params.deviceId;
      if (
        typeof deviceId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(deviceId) ||
        !gateway.revokeHostedDevice({ userId, scopes: ['easyeda.read'] }, deviceId)
      ) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'This extension was not found.' });
        return;
      }
      res.status(204).end();
    }),
  );
  app.delete(
    '/cloud/api/extensions/:sessionId',
    asyncRoute(async (req, res) => {
      if (!originRequired(req, res, auth.origin)) return;
      const userId = await requireSession(req, res);
      if (!userId) return;
      const sessionId = req.params.sessionId;
      if (
        typeof sessionId !== 'string' ||
        !/^sess_[a-zA-Z0-9_-]{1,100}$/.test(sessionId) ||
        !gateway.revokePairedExtension({ userId, scopes: ['easyeda.read'] }, sessionId)
      ) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'This extension was not found.' });
        return;
      }
      res.status(204).end();
    }),
  );
}
