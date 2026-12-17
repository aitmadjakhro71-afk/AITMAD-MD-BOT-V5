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
    
