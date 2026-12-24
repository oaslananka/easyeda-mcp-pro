/** Owner-only Admin view. Rendered and loaded only for a session that passes the admin check. */
export const ADMIN_MARKUP = `<section class="panel admin-panel" data-workspace-view="admin-title" aria-labelledby="admin-title">
<div class="section-heading"><div><p class="section-kicker">SERVICE OWNER</p><h2 id="admin-title" tabindex="-1">All accounts</h2></div><button class="btn subtle small" id="admin-refresh" type="button">↻ Refresh</button></div>
<p class="section-description">Only the service owner sees this. Design content, tool names and credentials are never shown.</p>
<div id="admin-totals" class="usage-grid" aria-live="polite"></div>
<label for="admin-search">Search by email, name or ID</label>
<input id="admin-search" type="search" autocomplete="off" spellcheck="false" maxlength="200">
<p id="admin-status" class="muted" role="status" aria-live="polite"></p>
<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Account</th><th>Status</th><th>Editors</th><th>AI apps</th><th>Calls this month</th><th>Last sign-in</th><th>Joined</th></tr></thead><tbody id="admin-accounts"></tbody></table></div>
<div class="admin-pager"><button class="btn subtle small" id="admin-prev" type="button" disabled>Previous</button><span id="admin-page"></span><button class="btn subtle small" id="admin-next" type="button" disabled>Next</button></div>
<div id="admin-detail" class="admin-detail" hidden></div>
<h3>Recent admin actions</h3>
<ul id="admin-log" class="admin-log"></ul>
</section>`;

/** Account data reaches the page only through textContent. */
export const ADMIN_JS = String.raw`
(() => {
  "use strict";
  const get = (id) => document.getElementById(id);
  if (!get('admin-accounts')) return;
  const el = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = String(value);
    if (className) node.className = className;
    return node;
  };
  const append = (parent, ...children) => {
    children.forEach((child) => parent.appendChild(child));
    return parent;
  };
  const request = async (path, body) => {
    const init = body === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};
    let response;
    try {
      response = await fetch('/cloud/api/admin' + path, {credentials: 'same-origin', ...init});
    } catch {
      throw new Error('Cannot reach EasyEDA Cloud. Check your connection and retry.');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(typeof result?.message === 'string' ? result.message
        : 'Request failed (' + response.status + '). Sign in again if your session ended.');
    }
    return result;
  };
  const status = (message, isError) => {
    const node = get('admin-status');
    node.textContent = message;
    node.className = isError ? 'error' : 'muted';
  };
  const fail = (error) => status(error instanceof Error ? error.message : 'The request failed. Please retry.', true);
  const when = (value) => value === null ? 'Not recorded' : new Date(value).toLocaleString();

  let search = '';
  let page = 1;
  let openId = '';
  let listRequest = 0;
  let detailRequest = 0;
  let searchTimer;
  let busy = false;

  const button = (label, style, run) => {
    const node = el('button', label, 'btn small ' + style);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  };
  // Disruptive actions need a second, separate click; a double click does not count.
  const confirmed = (label, run) => {
    let armed = false;
    const disarm = () => { armed = false; node.textContent = label; };
    const node = button(label, 'secondary', (event) => {
      if (event && event.detail > 1) return undefined;
      if (!armed) { armed = true; node.textContent = 'Confirm: ' + label; return undefined; }
      disarm();
      return run();
    });
    node.addEventListener('blur', disarm);
    return node;
  };

  const loadOverview = async () => {
    const data = await request('/overview');
    const totals = [['Accounts', data.totals.accounts], ['Linked editors', data.totals.editors],
      ['Tool calls this month', data.totals.callsThisMonth], ['Suspended', data.totals.suspended]];
    get('admin-totals').replaceChildren(...totals.map(([label, value]) =>
      append(el('div', undefined, 'usage-stat'), el('strong', value), el('span', label))));
    const entries = data.actions.map((entry) => el('li', when(entry.at) + ' · ' + entry.action +
      ' · account ' + entry.target + (entry.reason ? ' · ' + entry.reason : '')));
    get('admin-log').replaceChildren(...(entries.length ? entries : [el('li', 'No admin actions yet.')]));
  };

  const accountRow = (account) => {
    const first = append(el('td'),
      button(account.email, 'subtle', () => { status(''); return openAccount(account.id, true); }),
      el('small', account.name));
    const cells = [account.suspended ? 'Suspended' : 'Active', account.editors, account.apps,
      account.calls, when(account.lastSignInAt), when(account.createdAt)];
    const labels = ['Status', 'Editors', 'AI apps', 'Calls this month', 'Last sign-in', 'Joined'];
    first.setAttribute('data-label', 'Account');
    return append(el('tr'), first, ...cells.map((value, index) => {
      const cell = el('td', value);
      cell.setAttribute('data-label', labels[index]);
      return cell;
    }));
  };

  const loadAccounts = async () => {
    const current = ++listRequest;
    const data = await request('/accounts?search=' + encodeURIComponent(search) + '&page=' + page);
    if (current !== listRequest) return;
    // Deleting the last account of a page must not leave an empty page behind.
    if (!data.accounts.length && data.page > 1) {
      page = data.page - 1;
      await loadAccounts();
      return;
    }
    const rows = data.accounts.map(accountRow);
    if (!rows.length) {
      const empty = el('td', 'No matching accounts.');
      empty.setAttribute('colspan', '7');
      rows.push(append(el('tr'), empty));
    }
    get('admin-accounts').replaceChildren(...rows);
    get('admin-page').textContent = 'Page ' + data.page + ' · ' + data.total + ' accounts';
    get('admin-prev').disabled = data.page <= 1;
    get('admin-next').disabled = data.page * data.pageSize >= data.total;
  };

  const closeDetail = () => {
    openId = '';
    detailRequest += 1;
    const panel = get('admin-detail');
    panel.hidden = true;
    panel.replaceChildren();
  };

  // Every load settles before the caller writes the status line.
  const refresh = async () => {
    const results = await Promise.allSettled([loadOverview(), loadAccounts(), openId ? openAccount(openId) : undefined]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  };

  const act = async (id, action, body, done) => {
    if (busy) return;
    busy = true;
    status('Working…');
    try {
      try {
        await request('/accounts/' + encodeURIComponent(id) + '/' + action, body);
      } catch (error) {
        // Show the current state, so that a retry targets what is really there.
        await refresh().catch(() => {});
        fail(error);
        return;
      }
      if (action === 'delete') closeDetail();
      try {
        await refresh();
        status(done);
      } catch {
        status(done + ' Reload the page to see the current state.', true);
      }
    } finally {
      busy = false;
    }
  };

  const group = (title, items, empty) => {
    const box = append(el('div'), el('h4', title));
    box.appendChild(items.length ? append(el('ul'), ...items) : el('p', empty, 'muted'));
    return box;
  };
  const line = (value, control) => {
    const item = append(el('li'), el('span', value));
    if (control) item.appendChild(control);
    return item;
  };

  const facts = (account) => {
    const values = [
      ['Account ID', account.id],
      ['Status', account.suspended ? 'Suspended' + (account.suspendedReason ? ': ' + account.suspendedReason : '') : 'Active'],
      ['Email', account.emailVerified ? 'Verified' : 'Not verified'],
      ['Sign-in providers', account.providers.join(', ') || 'None'],
      ['Joined', when(account.createdAt)],
      ['Last sign-in', when(account.lastSignInAt)],
      ['Tool calls this month', account.usage.monthly.total],
      ['Lifetime editor operations', account.usage.lifetime.total],
    ];
    return append(el('dl'), ...values.map(([label, value]) =>
      append(el('div'), el('dt', label), el('dd', value))));
  };

  const deletion = (account) => {
    const label = el('label', 'Type ' + account.email + ' to delete this account');
    label.setAttribute('for', 'admin-delete-email');
    const input = el('input');
    input.id = 'admin-delete-email';
    input.type = 'text';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('spellcheck', 'false');
    const submit = button('Delete permanently', 'danger', () => {
      if (input.value !== account.email) return undefined;
      return act(account.id, 'delete', {email: input.value}, 'Account deleted.');
    });
    submit.id = 'admin-delete-submit';
    submit.disabled = true;
    input.addEventListener('input', () => { submit.disabled = input.value !== account.email; });
    return append(el('div', undefined, 'account-danger'),
      el('h3', 'Delete permanently'),
      el('p', 'Removes the account, its editors, AI app access and usage records. This cannot be undone.', 'muted'),
      label, input, submit);
  };

  const controls = (account) => {
    const box = el('div', undefined, 'admin-actions');
    if (account.suspended) {
      box.appendChild(button('Restore', 'secondary', () => act(account.id, 'restore', {}, 'Account restored.')));
    } else {
      const reason = el('input');
      reason.id = 'admin-suspend-reason';
      reason.type = 'text';
      reason.setAttribute('maxlength', '200');
      reason.setAttribute('placeholder', 'Reason (optional)');
      reason.setAttribute('aria-label', 'Suspension reason');
      append(box, reason, confirmed('Suspend', () =>
        act(account.id, 'suspend', {reason: reason.value.trim()}, 'Account suspended.')));
    }
    box.appendChild(confirmed('Sign out everywhere', () => act(account.id, 'sign-out', {}, 'Signed out everywhere.')));
    return box;
  };

  const renderDetail = (account, reveal) => {
    const changeable = !account.protected;
    const apps = account.clients.map((client) => line(client.name + ' · ' + client.scopes.join(', '),
      changeable ? confirmed('Remove access', () =>
        act(account.id, 'revoke-app', {clientId: client.clientId}, 'App access removed.')) : null));
    const editors = account.editors.map((editor) => line(
      'Bridge ' + editor.extensionVersion + ' · ' + (editor.connected ? 'connected' : 'last seen ' + when(editor.lastSeenAt)),
      changeable ? confirmed('Remove editor', () =>
        act(account.id, 'remove-editor', editor.deviceId ? {deviceId: editor.deviceId} : {sessionId: editor.sessionId}, 'Editor removed.')) : null));
    const sessions = account.sessions.map((session) => line(when(session.createdAt) + ' · ' +
      (session.provider || 'unknown provider') + ' · ' + (session.userAgent || 'unknown browser') +
      (session.ipAddress ? ' · ' + session.ipAddress : '')));
    const panel = get('admin-detail');
    const heading = el('h3', account.email);
    heading.setAttribute('tabindex', '-1');
    panel.replaceChildren(
      heading,
      el('p', account.name, 'muted'),
      facts(account),
      group('Active sessions', sessions, 'No active sessions.'),
      group('AI apps', apps, 'No AI app has access.'),
      group('Editors', editors, 'No linked editors.'),
      ...(changeable ? [controls(account), deletion(account)]
        : [el('p', 'This is an admin account. It cannot be changed here.', 'muted')]),
    );
    panel.hidden = false;
    // The detail sits below the table; without this a click looks like it did nothing.
    if (reveal) {
      heading.focus({preventScroll: true});
      panel.scrollIntoView({block: 'start'});
    }
  };

  const openAccount = async (id, reveal) => {
    openId = id;
    const current = ++detailRequest;
    try {
      const account = await request('/accounts/' + encodeURIComponent(id));
      if (current === detailRequest) renderDetail(account, reveal);
    } catch (error) {
      if (current === detailRequest) fail(error);
    }
  };

  const load = () => refresh().then(undefined, fail);
  get('admin-search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      search = get('admin-search').value.trim();
      page = 1;
      loadAccounts().catch(fail);
    }, 250);
  });
  get('admin-prev').addEventListener('click', () => { page -= 1; return loadAccounts().catch(fail); });
  get('admin-next').addEventListener('click', () => { page += 1; return loadAccounts().catch(fail); });
  get('admin-refresh').addEventListener('click', load);
  const shown = () => window.location.hash === '#admin-title';
  get('nav-admin').addEventListener('click', load);
  window.addEventListener('hashchange', () => { if (shown()) load(); });
  window.addEventListener('popstate', () => { if (shown()) load(); });
  if (shown()) load();
})();
`;
