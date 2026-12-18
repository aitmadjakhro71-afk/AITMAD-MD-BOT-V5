'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

function getDashboardHtml(ctx = {}) {
    const BOT_TITLE = ctx.BOT_TITLE || 'AITMAD MD BOT';
    const OWNER_NAME = ctx.OWNER_NAME || 'اعتماد';
    const BAILEYS_PKG = ctx.getBaileysPkg ? ctx.getBaileysPkg() : 'shadow-bailys';

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${BOT_TITLE} — Multi-Session Control &amp; Code Updater</title>
<style>
  :root {
    --bg: #030712; --glass: rgba(15, 23, 42, 0.88); --glass-2: rgba(30, 41, 59, 0.92);
    --ink: #f8fafc; --sub: #94a3b8; --line: rgba(56, 189, 248, 0.22);
    --sky: #38bdf8; --emerald: #34d399; --amber: #fbbf24; --rose: #fb7185; --violet: #a78bfa;
  }
  * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; min-height: 100vh; color: var(--ink); background: radial-gradient(circle at top, #0f172a 0%, #030712 65%); padding: 16px; }
  .wrap { max-width: 1120px; margin: 0 auto; }
  .hero, .box {
    background: var(--glass); border: 1px solid var(--line); border-radius: 18px;
    padding: 18px 22px; margin-bottom: 16px; backdrop-filter: blur(10px);
  }
  .hero { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; box-shadow: 0 10px 35px rgba(2, 132, 199, 0.12); }
  .btn { transition: transform 0.12s ease, opacity 0.15s ease, box-shadow 0.15s ease; }
  .btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 6px 18px rgba(2, 132, 199, 0.28); }
  .btn:disabled { opacity: 0.6; cursor: not-allowed; }
  .cmd-pill-grid { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; max-height: 240px; overflow-y: auto; }
  .cmd-chip { background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.25); color: var(--sky); padding: 4px 10px; border-radius: 8px; font-size: 12px; font-family: monospace; }
  .hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .pill { padding: 7px 14px; border-radius: 999px; font-size: 12px; font-weight: 800; background: var(--glass-2); border: 1px solid var(--line); color: var(--amber); }
  .pill-live { color: var(--emerald); border-color: rgba(52, 211, 153, 0.6); }
  .pill-closed { color: var(--rose); border-color: rgba(251, 113, 133, 0.6); }
  .section-title { margin: 0 0 12px 0; font-size: 15px; font-weight: 800; color: var(--sky); letter-spacing: 0.3px; }
  .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 16px; }
  .card { background: var(--glass); border: 1px solid var(--line); border-radius: 15px; padding: 14px 16px; }
  .num { font-size: 22px; font-weight: 900; margin-top: 6px; color: var(--sky); }
  .sub { color: var(--sub); font-size: 12.5px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
  input { flex: 1; min-width: 190px; background: var(--glass-2); color: var(--ink); border: 1px solid var(--line); padding: 12px 14px; border-radius: 12px; font-size: 14px; }
  .btn { background: #0284c7; color: #fff; border: none; font-weight: 800; padding: 12px 18px; border-radius: 12px; cursor: pointer; }
  .btn-sm { padding: 6px 11px; font-size: 11.5px; border-radius: 8px; }
  .btn-emerald { background: #059669; }
  .btn-amber { background: #d97706; }
  .btn-rose { background: rgba(225, 29, 72, 0.85); border: 1px solid rgba(251, 113, 133, 0.4); padding: 8px 14px; font-size: 12px; }
  .btn-rose:hover { background: #e11d48; }
  .pair-code { font-size: 26px; font-weight: 900; letter-spacing: 3px; color: var(--emerald); font-family: monospace; margin-top: 10px; }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid rgba(148, 163, 184, 0.14); white-space: nowrap; }
  th { color: var(--sub); font-weight: 700; font-size: 12px; text-transform: uppercase; }
  .tag { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .tag-ok { background: rgba(52, 211, 153, 0.15); color: var(--emerald); }
  .tag-warn { background: rgba(251, 191, 36, 0.16); color: var(--amber); }
  .tag-fail { background: rgba(251, 113, 133, 0.15); color: var(--rose); }
  .tag-type { background: rgba(56, 189, 248, 0.15); color: var(--sky); }
  .tag-in { background: rgba(52, 211, 153, 0.15); color: var(--emerald); }
  .tag-out { background: rgba(167, 139, 250, 0.15); color: var(--violet); }
  .vault-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
  .vault-tabs { display: flex; flex-wrap: wrap; gap: 8px; }
  .tab-btn {
    background: var(--glass-2); color: var(--sub); border: 1px solid var(--line);
    padding: 9px 16px; border-radius: 12px; font-size: 13px; font-weight: 800; cursor: pointer;
    transition: all 0.15s ease;
  }
  .tab-btn.active { background: rgba(2, 132, 199, 0.25); color: var(--sky); border-color: var(--sky); }
  .tab-btn.active-ad { background: rgba(251, 113, 133, 0.2); color: var(--rose); border-color: var(--rose); }
  .vault-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 12px; }
  .vault-card {
    background: var(--glass-2); border: 1px solid var(--line); border-radius: 14px;
    padding: 13px 15px; display: flex; flex-direction: column; gap: 9px;
  }
  .vault-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .vault-meta { font-size: 12px; color: var(--sub); line-height: 1.4; }
  .vault-media img { width: 100%; max-height: 240px; object-fit: contain; border-radius: 10px; background: #020617; border: 1px solid rgba(148, 163, 184, 0.15); }
  .vault-media video { width: 100%; max-height: 240px; border-radius: 10px; background: #020617; }
  .vault-media audio { width: 100%; height: 38px; }
  .vault-text {
    background: rgba(2, 6, 23, 0.65); border: 1px solid rgba(148, 163, 184, 0.16);
    border-radius: 10px; padding: 10px 12px; font-size: 13px; color: var(--ink);
    white-space: pre-wrap; word-break: break-word; max-height: 160px; overflow-y: auto;
  }
  .vault-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: auto; }
  .btn-dl {
    display: inline-flex; align-items: center; gap: 5px; text-decoration: none;
    background: rgba(56, 189, 248, 0.16); color: var(--sky); border: 1px solid rgba(56, 189, 248, 0.35);
    padding: 6px 12px; border-radius: 9px; font-size: 12px; font-weight: 700;
  }
  .btn-dl:hover { background: rgba(56, 189, 248, 0.28); }
  .hidden { display: none !important; }
  .cmd-fab-box { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; border-color: rgba(52, 211, 153, 0.35); }
  .modal-backdrop { position: fixed; inset: 0; background: rgba(2, 6, 23, 0.82); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 9999; }
  .modal-card { width: 100%; max-width: 820px; background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 18px; padding: 22px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65); max-height: 92vh; overflow-y: auto; }
  .modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  .field-label { display: block; font-size: 12.5px; font-weight: 700; color: var(--sky); margin: 12px 0 6px; }
  select, textarea { width: 100%; background: var(--glass-2); color: var(--ink); border: 1px solid var(--line); padding: 12px 14px; border-radius: 12px; font-size: 13.5px; }
  textarea.code-area { min-height: 300px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; line-height: 1.5; resize: vertical; }
  .custom-cmd-item { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--glass-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin-top: 8px; }
  .session-filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .session-filter-bar select { width: auto; min-width: 240px; padding: 8px 12px; font-size: 13px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div>
      <h2 style="margin:0;color:#38bdf8;">⚡ ${BOT_TITLE} — Multi-Session Web System</h2>
      <div class="sub" style="margin-top:4px;">
        Owner: <b>${OWNER_NAME}</b> • Mode: <b id="sSection">MANUAL PAIR</b> • Baileys: <span id="bPkg">${BAILEYS_PKG}</span> • WA: <span id="waVer">-</span>
      </div>
    </div>
    <div class="hero-actions">
      <span id="apiHealthBadge" class="pill pill-live">API: READY</span>
      <span id="connBadge" class="pill">SESSIONS: 0 / 0 ONLINE</span>
      <button id="clearCacheBtn" class="btn btn-rose" onclick="clearAllCache()">🧹 Clear Cache</button>
    </div>
  </div>

  <div class="metrics">
    <div class="card"><div class="sub">⏱️ Bot Uptime</div><div id="sUptime" class="num" style="color:var(--emerald);">0d 0h 0m 0s</div></div>
    <div class="card"><div class="sub">🧠 Heap RAM</div><div id="sRam" class="num" style="color:var(--violet);">0.0 MB</div></div>
    <div class="card"><div class="sub">🌐 Active Sessions</div><div id="sSessions" class="num" style="color:var(--emerald);">0 / 0</div><div class="sub">Mode: <span id="sMode">Manual Pairing</span></div></div>
    <div class="card"><div class="sub">💾 Session Msg Cache</div><div id="sCache" class="num" style="color:var(--amber);">0 / 500</div></div>
    <div class="card"><div class="sub">💿 Disk Free</div><div id="sDiskFree" class="num" style="color:var(--sky);">-</div><div class="sub" id="sDiskSub">-</div></div>
  </div>

  <div class="box">
    <div class="section-title">🔐 Add / Pair New Auth Section (Isolated Per User)</div>
    <div class="sub">Enter Bot Name, Owner Name, and WhatsApp number with country code (e.g. 923XXXXXXXXX) — existing online users stay connected and completely unaffected:</div>
    <div class="row">
      <input id="pairBotName" value="" placeholder="Enter bot name (e.g. Noor MD Bot)" />
      <input id="pairOwnerName" value="" placeholder="Enter owner name (e.g. Noor)" />
      <input id="pairPhone" value="" placeholder="Enter phone number (e.g. 923XXXXXXXXX)" />
      <button class="btn btn-emerald" onclick="genPair()">💻 Generate Pairing Code</button>
    </div>
    <div id="pairCode" class="pair-code">--- ---</div>
    <div id="pairStatus" class="sub" style="margin-top:6px;">Ready for pairing.</div>
  </div>

  <div class="box">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;">
      <div class="section-title" style="margin:0;">📱 Isolated Auth Sections &amp; Chat Sessions (<span id="sessionTableCount">0</span>)</div>
      <div class="session-filter-bar">
        <span class="sub">View Data For:</span>
        <select id="sessionFilterSelect" onchange="onSessionFilterChange()">
          <option value="">Auto (Active Session)</option>
        </select>
        <button class="btn btn-sm" onclick="reconnectAllOldSessions()">🔄 Reconnect Old Sessions</button>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Session / Number</th>
            <th>Auth Section</th>
            <th>Status</th>
            <th>Registered</th>
            <th>Messages (In / Out)</th>
            <th>Pairing Code</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="sessionsBody">
          <tr><td colspan="7" class="sub">No active sessions yet. Enter a phone number above to pair.</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="box">
    <div class="section-title">💬 Messages Status — <span id="activeViewLabel">Selected Session</span></div>
    <div class="metrics" style="margin-bottom:0;">
      <div class="card"><div class="sub">📊 Total Messages</div><div id="mTotal" class="num">0</div></div>
      <div class="card"><div class="sub">📥 Messages Received</div><div id="mRecv" class="num" style="color:var(--emerald);">0</div></div>
      <div class="card"><div class="sub">📤 Messages Sent</div><div id="mSent" class="num" style="color:var(--violet);">0</div></div>
      <div class="card"><div class="sub">👤 Private Chats</div><div id="mChats" class="num" style="color:var(--amber);">0</div></div>
    </div>
  </div>

  <div class="box">
    <div class="section-title">👁️ View-Once (VV), 🗑️ Anti-Delete &amp; 📡 Status Vault Breakdown</div>
    <div class="metrics" style="margin-bottom:0;">
      <div class="card"><div class="sub">👁️ Total VV</div><div id="vvTotal" class="num">0</div></div>
      <div class="card"><div class="sub">✅ Saved</div><div id="vvSaved" class="num" style="color:var(--emerald);">0</div></div>
      <div class="card"><div class="sub">❌ Failed</div><div id="vvFailed" class="num" style="color:var(--rose);">0</div></div>
      <div class="card"><div class="sub">🗑️ Total Deleted</div><div id="adTotal" class="num" style="color:var(--rose);">0</div></div>
      <div class="card"><div class="sub">📡 Status Viewed / Liked</div><div id="stStats" class="num" style="color:var(--emerald);">0 / 0</div></div>
    </div>
  </div>

  <div class="box">
    <div class="vault-header">
      <div class="section-title" style="margin:0;">🔐 Separate Session Vault (VV &amp; Anti-Delete)</div>
      <div class="vault-tabs">
        <button id="tabVvBtn" class="tab-btn active" onclick="switchVaultTab('vv')">👁️ View-Once (<span id="tabVvCount">0</span>)</button>
        <button id="tabAdBtn" class="tab-btn" onclick="switchVaultTab('ad')">🗑️ Anti-Delete (<span id="tabAdCount">0</span>)</button>
      </div>
    </div>
    <div id="vvVaultPane"><div id="vvVaultGrid" class="vault-grid"><div class="sub">No View-Once items for this session yet.</div></div></div>
    <div id="adVaultPane" class="hidden"><div id="adVaultGrid" class="vault-grid"><div class="sub">No Anti-Delete items for this session yet.</div></div></div>
  </div>

  <div class="box cmd-fab-box">
    <div>
      <div class="section-title" style="margin:0;">🧩 Code Updater &amp; Command Manager</div>
      <div class="sub">Edit &amp; update everything from <b>index.js</b>, <b>web/index.js</b>, <b>commands.js</b>, <b>commands/*</b>, <b>lib/*</b>, <b>handlers/*</b> to <b>package.json</b> directly from this website.</div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;">
      <button class="btn btn-sm" onclick="toggleCmdBrowser()">📋 View Commands</button>
      <button class="btn btn-sm" onclick="reloadAllCommands()">🔄 Reload Commands</button>
      <button class="btn btn-amber" onclick="openEditFileModal()">📝 Edit Any File (index.js → package.json)</button>
      <button class="btn btn-emerald" onclick="openAddCmdModal()">➕ Add Command</button>
    </div>
    <div id="cmdBrowserWrap" class="hidden" style="width:100%;margin-top:12px;">
      <input id="cmdSearchInput" placeholder="Search commands (e.g. ping, menu, ytmp3)..." oninput="filterCmdBrowser()" />
      <div id="cmdPillGrid" class="cmd-pill-grid"></div>
    </div>
    <div id="customCmdList" style="width:100%;margin-top:10px;"></div>
  </div>
</div>

<!-- ADD CUSTOM COMMAND MODAL -->
<div id="addCmdModal" class="modal-backdrop hidden">
  <div class="modal-card">
    <div class="modal-head">
      <div class="section-title" style="margin:0;">➕ Add / Edit Custom Command</div>
      <button class="btn btn-sm btn-rose" onclick="closeAddCmdModal()">✖ Close</button>
    </div>
    <label class="field-label">Command Name (without prefix)</label>
    <input id="newCmdName" placeholder="e.g. salam" />
    <label class="field-label">Aliases (comma separated)</label>
    <input id="newCmdAliases" placeholder="e.g. hi, hello" />
    <label class="field-label">Category</label>
    <input id="newCmdCategory" value="custom" />
    <label class="field-label">Description</label>
    <input id="newCmdDesc" placeholder="Short description" />
    <label class="field-label">JS Handler Code</label>
    <textarea id="newCmdCode" class="code-area" placeholder="await reply('Wa Alaikum Assalam!');"></textarea>
    <div id="addCmdStatus" class="sub" style="margin-top:8px;"></div>
    <div class="row" style="margin-top:12px;">
      <button class="btn btn-emerald" onclick="saveNewCommand()">💾 Save Command</button>
    </div>
  </div>
</div>

<!-- EDIT ANY FILE MODAL (index.js -> package.json) -->
<div id="editFileModal" class="modal-backdrop hidden">
  <div class="modal-card">
    <div class="modal-head">
      <div class="section-title" style="margin:0;">📝 Full Code Updater (index.js → package.json)</div>
      <button class="btn btn-sm btn-rose" onclick="closeEditFileModal()">✖ Close</button>
    </div>
    <label class="field-label">Select File</label>
    <select id="editFileSelect" onchange="loadSelectedFile()"></select>
    <label class="field-label">File Content</label>
    <textarea id="editFileContent" class="code-area"></textarea>
    <div id="editFileStatus" class="sub" style="margin-top:8px;"></div>
    <div class="row" style="margin-top:12px;">
      <button class="btn btn-emerald" onclick="saveEditedFile()">💾 Save &amp; Update File</button>
      <button id="restartAfterSaveBtn" class="btn btn-amber hidden" onclick="restartBotServer()">🔁 Restart Bot Now</button>
    </div>
  </div>
</div>

<script>
var selectedSessionId = '';
var currentVaultTab = 'vv';
var allKnownCommands = [];
var customCommandsCache = [];

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function onSessionFilterChange() {
  var sel = document.getElementById('sessionFilterSelect');
  selectedSessionId = sel ? sel.value : '';
  refresh();
}

function selectSessionView(sid) {
  selectedSessionId = sid || '';
  var sel = document.getElementById('sessionFilterSelect');
  if (sel) sel.value = selectedSessionId;
  refresh();
}

function isMediaPlaying(containerId) {
  var el = document.getElementById(containerId);
  if (!el) return false;
  var medias = el.querySelectorAll('video, audio');
  for (var i = 0; i < medias.length; i++) {
    if (!medias[i].paused && !medias[i].ended) return true;
  }
  return false;
}

function switchVaultTab(tab) {
  currentVaultTab = tab;
  document.getElementById('vvVaultPane').classList.toggle('hidden', tab !== 'vv');
  document.getElementById('adVaultPane').classList.toggle('hidden', tab !== 'ad');
  document.getElementById('tabVvBtn').className = 'tab-btn' + (tab === 'vv' ? ' active' : '');
  document.getElementById('tabAdBtn').className = 'tab-btn' + (tab === 'ad' ? ' active-ad' : '');
}

function syncSessionDropdown(list) {
  var sel = document.getElementById('sessionFilterSelect');
  if (!sel) return;
  var prev = sel.value;
  var html = '<option value="">Auto (Active Session)</option>';
  (list || []).forEach(function(s) {
    var label = (s.connectedNumber || s.phone || s.sessionId) + ' (' + (s.status || 'idle') + ')';
    html += '<option value="' + esc(s.sessionId) + '">' + esc(label) + '</option>';
  });
  if (sel.innerHTML !== html) {
    sel.innerHTML = html;
    sel.value = prev;
  }
}

function renderSessionsTable(list) {
  var body = document.getElementById('sessionsBody');
  document.getElementById('sessionTableCount').textContent = (list || []).length;
  if (!list || !list.length) {
    body.innerHTML = '<tr><td colspan="7" class="sub">No active sessions yet. Enter a phone number above to pair.</td></tr>';
    return;
  }
  body.innerHTML = list.map(function(s) {
    var isSelected = selectedSessionId && selectedSessionId === s.sessionId;
    var badge = s.status === 'open' ? 'tag-ok' : (s.status === 'connecting' ? 'tag-warn' : 'tag-fail');
    var msgText = (s.messages ? s.messages.received : 0) + ' / ' + (s.messages ? s.messages.sent : 0);
    return '<tr style="' + (isSelected ? 'background:rgba(56,189,248,0.08);' : '') + '">'
      + '<td><b>' + esc(s.connectedNumber || s.phone || s.sessionId) + '</b><br><span class="sub">' + esc(s.botName || '') + '</span></td>'
      + '<td><span class="tag tag-type">' + esc(s.section || '-') + '</span></td>'
      + '<td><span class="tag ' + badge + '">' + esc(s.status || 'idle') + '</span></td>'
      + '<td>' + (s.registered ? '✅ Yes' : '⏳ No') + '</td>'
      + '<td>' + esc(msgText) + '</td>'
      + '<td><code>' + esc(s.pairingCode || '-') + '</code></td>'
      + '<td>'
      + '<button class="btn btn-sm" onclick="selectSessionView(\\'' + esc(s.sessionId) + '\\')">👁 View</button> '
      + '<button class="btn btn-sm btn-emerald" onclick="reconnectSession(\\'' + esc(s.sessionId) + '\\')">🔄</button> '
      + '<button class="btn btn-sm btn-rose" onclick="logoutSession(\\'' + esc(s.sessionId) + '\\')">🗑️</button>'
      + '</td>'
      + '</tr>';
  }).join('');
}

function renderMediaBlock(item) {
  if (!item || !item.mediaUrl) return '';
  var t = String(item.mediaType || '').toLowerCase();
  if (t.indexOf('photo') !== -1 || t.indexOf('image') !== -1) {
    return '<div class="vault-media"><img src="' + esc(item.mediaUrl) + '" loading="lazy" /></div>';
  }
  if (t.indexOf('video') !== -1 || t.indexOf('ptv') !== -1) {
    return '<div class="vault-media"><video src="' + esc(item.mediaUrl) + '" controls preload="none"></video></div>';
  }
  if (t.indexOf('voice') !== -1 || t.indexOf('audio') !== -1) {
    return '<div class="vault-media"><audio src="' + esc(item.mediaUrl) + '" controls preload="none"></audio></div>';
  }
  return '';
}

function renderVvVault(items) {
  document.getElementById('tabVvCount').textContent = (items || []).length;
  if (isMediaPlaying('vvVaultGrid')) return;
  var grid = document.getElementById('vvVaultGrid');
  if (!items || !items.length) {
    grid.innerHTML = '<div class="sub">No View-Once items for this session yet.</div>';
    return;
  }
  grid.innerHTML = items.slice(0, 60).map(function(item) {
    var dl = item.downloadUrl ? '<a class="btn-dl" href="' + esc(item.downloadUrl) + '">⬇ Download</a>' : '';
    var cap = item.caption ? '<div class="vault-text">' + esc(item.caption) + '</div>' : '';
    return '<div class="vault-card">'
      + '<div class="vault-top"><b>' + esc(item.sender || 'Unknown') + '</b><span class="tag tag-type">' + esc(item.mediaType || 'media') + '</span></div>'
      + '<div class="vault-meta">' + esc(item.chatType || 'Private') + ' • ' + esc(item.time ? new Date(item.time).toLocaleString() : '') + '</div>'
      + renderMediaBlock(item) + cap
      + '<div class="vault-foot"><span class="sub">' + esc(item.status || 'Saved') + '</span>' + dl + '</div>'
      + '</div>';
  }).join('');
}

function renderAdVault(items) {
  document.getElementById('tabAdCount').textContent = (items || []).length;
  if (isMediaPlaying('adVaultGrid')) return;
  var grid = document.getElementById('adVaultGrid');
  if (!items || !items.length) {
    grid.innerHTML = '<div class="sub">No Anti-Delete items for this session yet.</div>';
    return;
  }
  grid.innerHTML = items.slice(0, 60).map(function(item) {
    var text = item.text || (item.message && (item.message.conversation || (item.message.extendedTextMessage && item.message.extendedTextMessage.text))) || '';
    var body = text ? '<div class="vault-text">' + esc(text) + '</div>' : '';
    var idForDl = item.cacheKey || item.id || '';
    var dlHref = item.downloadUrl || ('/api/vault/ad-text/' + encodeURIComponent(idForDl) + '?download=1');
    return '<div class="vault-card">'
      + '<div class="vault-top"><b>' + esc(item.sender || 'Unknown') + '</b><span class="tag tag-fail">Deleted</span></div>'
      + '<div class="vault-meta">' + esc(item.chat || '') + ' • ' + esc(item.ts ? new Date(item.ts).toLocaleString() : '') + '</div>'
      + renderMediaBlock(item) + body
      + '<div class="vault-foot"><span class="sub">Session: ' + esc(item.sessionId || '-') + '</span><a class="btn-dl" href="' + esc(dlHref) + '">⬇ Download</a></div>'
      + '</div>';
  }).join('');
}

function refresh() {
  var q = selectedSessionId ? ('&session=' + encodeURIComponent(selectedSessionId)) : '';
  fetch('/api/status?_=' + Date.now() + q).then(function(r) { return r.json(); }).then(function(d) {
    document.getElementById('sUptime').textContent = d.uptime || '-';
    document.getElementById('sRam').textContent = (d.ramMB || 0) + ' MB';
    document.getElementById('sSessions').textContent = (d.activeSessions || 0) + ' / ' + (d.totalSessions || 0);
    document.getElementById('sCache').textContent = (d.cacheCount || 0) + ' / ' + (d.cacheLimit || 500);
    document.getElementById('sSection').textContent = d.sessionSection || 'IDLE';
    document.getElementById('waVer').textContent = d.waVersion || '-';
    document.getElementById('connBadge').textContent = 'SESSIONS: ' + (d.activeSessions || 0) + ' / ' + (d.totalSessions || 0) + ' ONLINE';
    document.getElementById('connBadge').className = 'pill ' + ((d.activeSessions || 0) > 0 ? 'pill-live' : 'pill-closed');
    if (d.disk && d.disk.freeFormatted) {
      document.getElementById('sDiskFree').textContent = d.disk.freeFormatted;
      document.getElementById('sDiskSub').textContent = (d.disk.usedFormatted || '-') + ' used / ' + (d.disk.totalFormatted || '-');
    }
    var viewLabel = d.primarySessionId ? ('Session: ' + d.primarySessionId) : 'No Session Selected';
    document.getElementById('activeViewLabel').textContent = viewLabel;
    document.getElementById('mTotal').textContent = (d.messages && d.messages.total) || 0;
    document.getElementById('mRecv').textContent = (d.messages && d.messages.received) || 0;
    document.getElementById('mSent').textContent = (d.messages && d.messages.sent) || 0;
    document.getElementById('mChats').textContent = d.privateChatsCount || 0;
    document.getElementById('vvTotal').textContent = (d.viewOnce && d.viewOnce.total) || 0;
    document.getElementById('vvSaved').textContent = (d.viewOnce && d.viewOnce.saved) || 0;
    document.getElementById('vvFailed').textContent = (d.viewOnce && d.viewOnce.failed) || 0;
    document.getElementById('adTotal').textContent = (d.antiDeleteVault || []).length;
    document.getElementById('stStats').textContent = ((d.statusVault && d.statusVault.viewed) || 0) + ' / ' + ((d.statusVault && d.statusVault.liked) || 0);
    syncSessionDropdown(d.sessions || []);
    renderSessionsTable(d.sessions || []);
    renderVvVault(d.viewOnceVault || []);
    renderAdVault(d.antiDeleteVault || []);
  }).catch(function() {});
}

function genPair() {
  var phone = document.getElementById('pairPhone').value.trim();
  var botName = document.getElementById('pairBotName').value.trim();
  var ownerName = document.getElementById('pairOwnerName').value.trim();
  var statusEl = document.getElementById('pairStatus');
  if (!phone) { statusEl.textContent = 'Please enter a valid phone number.'; return; }
  statusEl.textContent = 'Generating pairing code...';
  fetch('/api/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: phone, botName: botName, ownerName: ownerName })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { statusEl.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    document.getElementById('pairCode').textContent = d.code || '--- ---';
    statusEl.textContent = 'Pairing code ready for ' + d.phone + ' (expires in ~120s).';
    selectedSessionId = d.sessionId || '';
    refresh();
  }).catch(function(e) { statusEl.textContent = 'Error: ' + e.message; });
}

function reconnectAllOldSessions() {
  fetch('/api/sessions/reconnect-all', { method: 'POST' }).then(function() { refresh(); });
}

function reconnectSession(sid) {
  fetch('/api/sessions/reconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid }) }).then(function() { refresh(); });
}

function logoutSession(sid) {
  if (!confirm('Logout and remove session ' + sid + '?')) return;
  fetch('/api/sessions/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid }) }).then(function() {
    if (selectedSessionId === sid) selectedSessionId = '';
    refresh();
  });
}

function clearAllCache() {
  var q = selectedSessionId ? ('?session=' + encodeURIComponent(selectedSessionId)) : '';
  fetch('/api/cache/clear' + q, { method: 'POST' }).then(function(r) { return r.json(); }).then(function() { refresh(); });
}

function reloadAllCommands() {
  fetch('/api/commands/reload', { method: 'POST' }).then(function(r) { return r.json(); }).then(function(d) {
    alert(d.ok ? ('Reloaded ' + (d.totalCommands || 0) + ' commands!') : ('Reload failed: ' + (d.error || '')));
    loadCustomCommandsList();
  });
}

function toggleCmdBrowser() {
  document.getElementById('cmdBrowserWrap').classList.toggle('hidden');
  loadCustomCommandsList();
}

function filterCmdBrowser() {
  var q = (document.getElementById('cmdSearchInput').value || '').toLowerCase();
  var grid = document.getElementById('cmdPillGrid');
  var filtered = allKnownCommands.filter(function(n) { return n.toLowerCase().indexOf(q) !== -1; });
  grid.innerHTML = filtered.map(function(n) { return '<span class="cmd-chip">.' + esc(n) + '</span>'; }).join('');
}

function loadCustomCommandsList() {
  fetch('/api/commands/list?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) return;
    allKnownCommands = d.allCommandNames || [];
    customCommandsCache = d.customCommands || [];
    filterCmdBrowser();
    var box = document.getElementById('customCmdList');
    if (!customCommandsCache.length) { box.innerHTML = ''; return; }
    box.innerHTML = customCommandsCache.map(function(c) {
      return '<div class="custom-cmd-item"><div><b>.' + esc(c.name) + '</b> <span class="sub">' + esc(c.description || '') + '</span></div>'
        + '<div><button class="btn btn-sm" onclick="editCustomCmd(\\'' + esc(c.name) + '\\')">✏ Edit</button> '
        + '<button class="btn btn-sm btn-rose" onclick="deleteCustomCmd(\\'' + esc(c.name) + '\\')">🗑 Delete</button></div></div>';
    }).join('');
  }).catch(function() {});
}

function openAddCmdModal() { document.getElementById('addCmdModal').classList.remove('hidden'); }
function closeAddCmdModal() { document.getElementById('addCmdModal').classList.add('hidden'); }

function editCustomCmd(name) {
  var item = customCommandsCache.find(function(x) { return x.name === name; });
  if (!item) return;
  document.getElementById('newCmdName').value = item.name || '';
  document.getElementById('newCmdAliases').value = (item.aliases || []).join(', ');
  document.getElementById('newCmdCategory').value = item.category || 'custom';
  document.getElementById('newCmdDesc').value = item.description || '';
  document.getElementById('newCmdCode').value = item.code || '';
  openAddCmdModal();
}

function deleteCustomCmd(name) {
  fetch('/api/commands/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name }) }).then(function() { loadCustomCommandsList(); });
}

function saveNewCommand() {
  var st = document.getElementById('addCmdStatus');
  st.textContent = 'Saving...';
  fetch('/api/commands/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: document.getElementById('newCmdName').value.trim(),
      aliases: document.getElementById('newCmdAliases').value.split(',').map(function(s) { return s.trim(); }).filter(Boolean),
      category: document.getElementById('newCmdCategory').value.trim() || 'custom',
      description: document.getElementById('newCmdDesc').value.trim(),
      code: document.getElementById('newCmdCode').value
    })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    st.textContent = 'Saved successfully!';
    loadCustomCommandsList();
  });
}

function openEditFileModal() {
  document.getElementById('editFileModal').classList.remove('hidden');
  document.getElementById('restartAfterSaveBtn').classList.add('hidden');
  fetch('/api/files/list?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    var sel = document.getElementById('editFileSelect');
    sel.innerHTML = (d.files || []).map(function(f) { return '<option value="' + esc(f) + '">' + esc(f) + '</option>'; }).join('');
    if ((d.files || []).length) loadSelectedFile();
  });
}

function closeEditFileModal() {
  document.getElementById('editFileModal').classList.add('hidden');
}

function loadSelectedFile() {
  var file = document.getElementById('editFileSelect').value;
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Loading ' + file + '...';
  document.getElementById('restartAfterSaveBtn').classList.add('hidden');
  fetch('/api/files/read?file=' + encodeURIComponent(file) + '&_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    document.getElementById('editFileContent').value = d.content || '';
    st.textContent = 'Loaded ' + file;
  });
}

function saveEditedFile() {
  var file = document.getElementById('editFileSelect').value;
  var content = document.getElementById('editFileContent').value;
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Saving & validating ' + file + '...';
  fetch('/api/files/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: file, content: content })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Save failed'); return; }
    if (d.restartRequired) {
      st.textContent = 'Saved ' + d.file + ' successfully! Click Restart Bot to apply core changes.';
      document.getElementById('restartAfterSaveBtn').classList.remove('hidden');
    } else {
      st.textContent = 'Saved & live-reloaded ' + d.file + ' (' + (d.totalCommands || 0) + ' commands)!';
      document.getElementById('restartAfterSaveBtn').classList.add('hidden');
    }
    loadCustomCommandsList();
  });
}

function restartBotServer() {
  if (!confirm('Restart bot now to apply updated core files?')) return;
  document.getElementById('editFileStatus').textContent = 'Restarting bot process...';
  fetch('/api/system/restart', { method: 'POST' }).then(function() {
    setTimeout(function() { location.reload(); }, 4000);
  });
}

refresh();
loadCustomCommandsList();
setInterval(refresh, 3000);
</script>
</body>
</html>`;
}

function startWebServer(ctx) {
    const {
        WEB_PORT,
        BOT_START_TIME,
        VV_MEDIA_DIR,
        ANTIDELETE_MEDIA_DIR,
        STATUS_MEDIA_DIR,
        SessionManager,
        getSessionBrandSafe,
        getCombinedStatsPayload,
        clearGlobalSessionCaches,
        clearViewOnceCache,
        clearAntiDeleteCache,
        logErr
    } = ctx;

    const getRegistry = () => require(path.join(__dirname, '..', 'lib', 'registry'));

    const server = http.createServer((req, res) => {
        const [rawUrlPath, queryStr] = (req.url || '/').split('?');
        const urlPath = (rawUrlPath || '/').replace(/\/+$/, '') || '/';
        const searchParams = new URLSearchParams(queryStr || '');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            return res.end();
        }
        if (req.method === 'GET' && (urlPath === '/health' || urlPath === '/healthz')) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify({ ok: true, status: 'up', uptimeSec: Math.floor((Date.now() - BOT_START_TIME) / 1000) }));
        }
        if (req.method === 'GET' && urlPath === '/') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(getDashboardHtml(ctx));
        }
        if (req.method === 'GET' && urlPath === '/api/status') {
            const reqSession = searchParams.get('session') || '';
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify(getCombinedStatsPayload(reqSession)));
        }
        if (req.method === 'POST' && urlPath === '/api/cache/clear') {
            try {
                const reqSession = searchParams.get('session') || '';
                clearGlobalSessionCaches(reqSession);
                if (!reqSession) clearViewOnceCache();
                clearAntiDeleteCache(reqSession);

                if (typeof global.gc === 'function') {
                    try { global.gc(); } catch (_) {}
                }

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({
                    ok: true,
                    ramMB: Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1))
                }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Cache clear failed' }));
            }
        }
        if (req.method === 'GET' && (urlPath.startsWith('/api/media/vv/') || urlPath.startsWith('/api/media/ad/') || urlPath.startsWith('/api/media/status/'))) {
            const isVv = urlPath.startsWith('/api/media/vv/');
            const isAd = urlPath.startsWith('/api/media/ad/');
            const prefixLen = isVv ? '/api/media/vv/'.length : (isAd ? '/api/media/ad/'.length : '/api/media/status/'.length);
            let rawName = '';
            try { rawName = decodeURIComponent(urlPath.slice(prefixLen)); } catch (_) { rawName = ''; }
            const safeName = path.basename(rawName);
            const baseDir = isVv ? VV_MEDIA_DIR : (isAd ? ANTIDELETE_MEDIA_DIR : STATUS_MEDIA_DIR);
            const filePath = path.join(baseDir, safeName);
            if (!safeName || safeName.endsWith('.meta.json') || !fs.existsSync(filePath)) {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                return res.end('Media not found');
            }
            const ext = path.extname(safeName).toLowerCase();
            const mimeMap = {
                '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
                '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4',
                '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.mp3': 'audio/mpeg',
                '.pdf': 'application/pdf', '.bin': 'application/octet-stream'
            };
            const mime = mimeMap[ext] || 'application/octet-stream';
            const stat = fs.statSync(filePath);
            const isDownload = String(req.url || '').includes('download=1');
            const headers = {
                'Content-Type': mime,
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'no-store'
            };
            if (isDownload) {
                headers['Content-Disposition'] = `attachment; filename="${safeName}"`;
            }
            const range = req.headers.range;
            if (range && !isDownload) {
                const m = /^bytes=(\d*)-(\d*)$/.exec(range);
                const start = m && m[1] ? Number(m[1]) : 0;
                const end = m && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
                if (start <= end && start < stat.size) {
                    res.writeHead(206, {
                        ...headers,
                        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
                        'Content-Length': (end - start) + 1
                    });
                    return fs.createReadStream(filePath, { start, end }).pipe(res);
                }
            }
            res.writeHead(200, { ...headers, 'Content-Length': stat.size });
            return fs.createReadStream(filePath).pipe(res);
        }
        if (req.method === 'GET' && urlPath.startsWith('/api/vault/ad-text/')) {
            let id = '';
            try { id = decodeURIComponent(urlPath.slice('/api/vault/ad-text/'.length)); } catch (_) { id = ''; }
            const item = global.antiDeleteVault instanceof Map ? global.antiDeleteVault.get(id) : null;
            if (!item) {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                return res.end('Not found');
            }
            const text = item.text || (item.message && (item.message.conversation || item.message.extendedTextMessage?.text)) || '';
            const content = `Session: ${item.sessionId || ''}\nSender: ${item.sender || item.senderNumber || 'Unknown'}\nChat: ${item.chat || ''}\nTime: ${new Date(item.ts || item.time || Date.now()).toISOString()}\n\n${text}\n`;
            res.writeHead(200, {
                'Content-Type': 'text/plain; charset=utf-8',
                'Content-Disposition': `attachment; filename="deleted-${id.replace(/[^A-Za-z0-9._-]/g, '_')}.txt"`
            });
            return res.end(content);
        }
        if (req.method === 'GET' && (urlPath === '/api/pair' || urlPath === '/pair')) {
            (async () => {
                try {
                    const rawPhone = String(searchParams.get('phone') || searchParams.get('number') || '').trim();
                    const botName = String(searchParams.get('botName') || '').trim().slice(0, 60);
                    const ownerName = String(searchParams.get('ownerName') || '').trim().slice(0, 60);
                    if (!rawPhone) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'Phone number is required (?phone=923...)' }));
                    }
                    const pairInfo = await SessionManager.requestOnDemandPairingCode(rawPhone, { botName, ownerName });
                    const savedBrand = getSessionBrandSafe(pairInfo.sessionId || pairInfo.phone);
                    if (!res.writableEnded) {
                        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({
                            ok: true,
                            sessionId: pairInfo.sessionId,
                            phone: pairInfo.phone,
                            botName: savedBrand.name,
                            ownerName: savedBrand.ownerName,
                            code: pairInfo.code,
                            expiresInSec: 120
                        }));
                    }
                } catch (err) {
                    if (!res.writableEnded) {
                        res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({ ok: false, error: err.message || 'Pairing failed' }));
                    }
                }
            })();
            return;
        }
        if (req.method === 'POST' && (urlPath === '/api/pair' || urlPath === '/pair')) {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const rawPhone = String(body.phone || body.number || body.mobile || '').trim();
                    const botName = String(body.botName || '').trim().slice(0, 60);
                    const ownerName = String(body.ownerName || '').trim().slice(0, 60);
                    if (!rawPhone) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'Phone number is required.' }));
                    }
                    const pairInfo = await SessionManager.requestOnDemandPairingCode(rawPhone, { botName, ownerName });
                    const savedBrand = getSessionBrandSafe(pairInfo.sessionId || pairInfo.phone);
                    if (!res.writableEnded) {
                        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({
                            ok: true,
                            sessionId: pairInfo.sessionId,
                            phone: pairInfo.phone,
                            botName: savedBrand.name,
                            ownerName: savedBrand.ownerName,
                            code: pairInfo.code,
                            expiresInSec: 120
                        }));
                    }
                } catch (err) {
                    if (!res.writableEnded) {
                        res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({ ok: false, error: err.message || 'Pairing failed' }));
                    }
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/sessions/reconnect-all') {
            (async () => {
                try {
                    const storedIds = SessionManager.discoverStoredSessionIds();
                    let count = 0;
                    for (const sid of storedIds) {
                        const sess = SessionManager.createSessionInstance(sid);
                        if (sess && sess.connectionStatus !== 'open' && !sess.isStarting) {
                            SessionManager.startSession(sess);
                            count++;
                        }
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, count, totalStored: storedIds.length }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Reconnect all failed' }));
                }
            })();
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/commands/reload') {
            try {
                const reg = getRegistry();
                const info = reg.reloadAllCommandModules();
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, ...info }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Reload failed' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/list') {
            try {
                const reg = getRegistry();
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, files: reg.listEditableFiles() }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to list files' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/read') {
            try {
                const reg = getRegistry();
                const data = reg.readEditableFile(searchParams.get('file') || '');
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, ...data }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to read file' }));
            }
        }
        if (req.method === 'POST' && urlPath === '/api/files/save') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 2097152) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const reg = getRegistry();
                    const result = reg.saveEditableFile(body.file, body.content);
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to save file' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/system/restart') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, message: 'Restarting bot process...' }));
            setTimeout(() => {
                process.exit(1);
            }, 600);
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/sessions/reconnect') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const sessionId = await SessionManager.reconnectSession(body.sessionId || body.phone || '');
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true, sessionId }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Reconnect failed' }));
                }
            });
            return;
        }
        if (req.method === 'GET' && (urlPath === '/api/commands/list' || urlPath === '/api/commands')) {
            try {
                const reg = getRegistry();
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({
                    ok: true,
                    totalEntries: reg.getAllCommands().length,
                    totalCommands: reg.getTotalCommandNamesCount(),
                    allCommandNames: Array.from(reg.COMMANDS.keys()),
                    customCommands: reg.listCustomCommands(),
                    categories: reg.getCategories()
                }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to list commands' }));
            }
        }
        if (req.method === 'POST' && urlPath === '/api/commands/add') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 262144) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const reg = getRegistry();
                    const entry = reg.addCustomCommand({
                        name: body.name,
                        aliases: body.aliases || [],
                        category: body.category || 'custom',
                        description: body.description || '',
                        code: body.code
                    });
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({
                        ok: true,
                        command: { name: entry.name, category: entry.category, description: entry.description },
                        totalEntries: reg.getAllCommands().length,
                        totalCommands: reg.getTotalCommandNamesCount()
                    }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to add command' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/commands/delete') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const reg = getRegistry();
                    const deleted = reg.deleteCustomCommand(body.name);
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, deleted }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to delete command' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/sessions/logout') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    await SessionManager.logoutAndRemoveSession(body.sessionId || body.phone || '');
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Logout failed' }));
                }
            });
            return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
    });

    server.on('error', (err) => {
        if (typeof logErr === 'function') logErr('WEB-SERVER', err);
    });

    server.listen(WEB_PORT, '0.0.0.0', () => {
        console.log(`[WEB-SYSTEM] Web Control Panel listening on http://0.0.0.0:${WEB_PORT}`);
    });
    return server;
}

module.exports = {
    getDashboardHtml,
    startWebServer
};
