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
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>
  :root {
    --bg: #050816;
    --bg-2: #0a1026;
    --glass: rgba(13, 19, 38, 0.72);
    --glass-2: rgba(20, 29, 56, 0.78);
    --glass-hover: rgba(28, 41, 78, 0.85);
    --ink: #f8fafc;
    --sub: #94a3b8;
    --line: rgba(148, 163, 184, 0.14);
    --line-glow: rgba(99, 102, 241, 0.38);
    --primary: #6366f1;
    --primary-2: #8b5cf6;
    --sky: #22d3ee;
    --emerald: #10b981;
    --amber: #f59e0b;
    --rose: #f43f5e;
    --violet: #a78bfa;
    --radius: 20px;
    --shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
  }
  * { box-sizing: border-box; font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif; }
  code, .pair-code, .cmd-chip, textarea.code-area { font-family: 'JetBrains Mono', ui-monospace, monospace; }

  body {
    margin: 0;
    min-height: 100vh;
    color: var(--ink);
    background:
      radial-gradient(circle at 12% 10%, rgba(99, 102, 241, 0.24), transparent 38%),
      radial-gradient(circle at 88% 12%, rgba(34, 211, 238, 0.18), transparent 36%),
      radial-gradient(circle at 50% 95%, rgba(139, 92, 246, 0.14), transparent 45%),
      linear-gradient(180deg, var(--bg) 0%, #03050e 100%);
    padding: 18px 16px 40px;
  }

  /* Custom Scrollbar */
  ::-webkit-scrollbar { width: 7px; height: 7px; }
  ::-webkit-scrollbar-track { background: rgba(15, 23, 42, 0.4); border-radius: 99px; }
  ::-webkit-scrollbar-thumb { background: rgba(99, 102, 241, 0.45); border-radius: 99px; }
  ::-webkit-scrollbar-thumb:hover { background: rgba(34, 211, 238, 0.6); }

  .wrap { max-width: 1180px; margin: 0 auto; }

  .hero, .box {
    background: var(--glass);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: 20px 24px;
    margin-bottom: 18px;
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    box-shadow: var(--shadow);
    position: relative;
    overflow: hidden;
  }
  .hero::before {
    content: '';
    position: absolute;
    inset: 0 0 auto 0;
    height: 2px;
    background: linear-gradient(90deg, transparent, var(--primary), var(--sky), var(--emerald), transparent);
  }
  .hero {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
  }
  .hero-title {
    margin: 0;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.3px;
    background: linear-gradient(90deg, #fff 0%, #a5b4fc 50%, #67e8f9 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 8px 14px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 0.4px;
    background: var(--glass-2);
    border: 1px solid var(--line);
    color: var(--amber);
  }
  .pill::before {
    content: '';
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 0 0 10px currentColor;
  }
  .pill-live { color: var(--emerald); border-color: rgba(16, 185, 129, 0.45); background: rgba(16, 185, 129, 0.08); }
  .pill-closed { color: var(--rose); border-color: rgba(244, 63, 94, 0.45); background: rgba(244, 63, 94, 0.08); }

  .section-title {
    margin: 0 0 12px 0;
    font-size: 15px;
    font-weight: 800;
    color: #e2e8f0;
    letter-spacing: 0.2px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 14px;
    margin-bottom: 18px;
  }
  .card {
    background: var(--glass);
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 16px 18px;
    backdrop-filter: blur(12px);
    transition: transform 0.2s ease, border-color 0.2s ease, background 0.2s ease;
  }
  .card:hover {
    transform: translateY(-2px);
    border-color: var(--line-glow);
    background: var(--glass-hover);
  }
  .num { font-size: 23px; font-weight: 800; margin-top: 6px; color: var(--sky); letter-spacing: -0.4px; }
  .sub { color: var(--sub); font-size: 12.5px; line-height: 1.45; }

  .row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
  input, select, textarea {
    flex: 1;
    min-width: 190px;
    background: rgba(8, 13, 28, 0.78);
    color: var(--ink);
    border: 1px solid var(--line);
    padding: 12px 15px;
    border-radius: 13px;
    font-size: 13.5px;
    outline: none;
    transition: border-color 0.18s ease, box-shadow 0.18s ease;
  }
  input:focus, select:focus, textarea:focus {
    border-color: var(--primary);
    box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.22);
  }
  select, textarea { width: 100%; flex: unset; }

  .btn {
    background: linear-gradient(135deg, var(--primary) 0%, var(--primary-2) 100%);
    color: #fff;
    border: none;
    font-weight: 700;
    font-size: 13px;
    padding: 12px 18px;
    border-radius: 13px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: transform 0.14s ease, box-shadow 0.18s ease, opacity 0.15s ease;
    box-shadow: 0 6px 20px rgba(99, 102, 241, 0.28);
  }
  .btn:hover:not(:disabled) {
    transform: translateY(-1.5px);
    box-shadow: 0 10px 26px rgba(99, 102, 241, 0.42);
  }
  .btn:active:not(:disabled) { transform: translateY(0); }
  .btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .btn-sm { padding: 7px 12px; font-size: 11.5px; border-radius: 10px; }
  .btn-emerald {
    background: linear-gradient(135deg, #059669 0%, #10b981 100%);
    box-shadow: 0 6px 18px rgba(16, 185, 129, 0.25);
  }
  .btn-emerald:hover:not(:disabled) { box-shadow: 0 10px 24px rgba(16, 185, 129, 0.4); }
  .btn-sky {
    background: linear-gradient(135deg, #0284c7 0%, #06b6d4 100%);
    box-shadow: 0 6px 18px rgba(6, 182, 212, 0.24);
  }
  .btn-amber {
    background: linear-gradient(135deg, #d97706 0%, #f59e0b 100%);
    box-shadow: 0 6px 18px rgba(245, 158, 11, 0.24);
  }
  .btn-rose {
    background: rgba(244, 63, 94, 0.16);
    color: #fda4af;
    border: 1px solid rgba(244, 63, 94, 0.42);
    box-shadow: none;
    padding: 8px 14px;
    font-size: 12px;
  }
  .btn-rose:hover:not(:disabled) {
    background: #e11d48;
    color: #fff;
    box-shadow: 0 8px 20px rgba(244, 63, 94, 0.35);
  }

  .pair-code {
    display: inline-block;
    font-size: 28px;
    font-weight: 800;
    letter-spacing: 4px;
    color: var(--emerald);
    background: rgba(16, 185, 129, 0.08);
    border: 1px dashed rgba(16, 185, 129, 0.45);
    padding: 10px 22px;
    border-radius: 14px;
    margin-top: 14px;
  }

  .table-wrap { overflow-x: auto; border-radius: 14px; border: 1px solid var(--line); background: rgba(6, 10, 24, 0.55); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 12px 14px; border-bottom: 1px solid rgba(148, 163, 184, 0.09); white-space: nowrap; }
  th { color: var(--sub); font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px; background: rgba(15, 23, 42, 0.65); }
  tbody tr { transition: background 0.15s ease; }
  tbody tr:hover { background: rgba(99, 102, 241, 0.08); }
  tbody tr:last-child td { border-bottom: none; }

  .tag { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .tag-ok { background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); }
  .tag-warn { background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.3); }
  .tag-fail { background: rgba(244, 63, 94, 0.15); color: #fb7185; border: 1px solid rgba(244, 63, 94, 0.3); }
  .tag-type { background: rgba(34, 211, 238, 0.14); color: #67e8f9; border: 1px solid rgba(34, 211, 238, 0.25); }

  .cmd-pill-grid { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 12px; max-height: 240px; overflow-y: auto; }
  .cmd-chip {
    background: rgba(99, 102, 241, 0.12);
    border: 1px solid rgba(99, 102, 241, 0.32);
    color: #c7d2fe;
    padding: 5px 11px;
    border-radius: 9px;
    font-size: 12px;
  }

  .vault-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
  .vault-tabs { display: flex; flex-wrap: wrap; gap: 8px; }
  .tab-btn {
    background: var(--glass-2);
    color: var(--sub);
    border: 1px solid var(--line);
    padding: 9px 16px;
    border-radius: 12px;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.18s ease;
  }
  .tab-btn.active { background: rgba(99, 102, 241, 0.24); color: #fff; border-color: var(--primary); box-shadow: 0 0 18px rgba(99, 102, 241, 0.25); }
  .tab-btn.active-ad { background: rgba(244, 63, 94, 0.2); color: #fda4af; border-color: var(--rose); }

  .vault-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
  .vault-card {
    background: rgba(15, 23, 42, 0.68);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    transition: border-color 0.2s ease, transform 0.2s ease;
  }
  .vault-card:hover { border-color: var(--line-glow); transform: translateY(-2px); }
  .vault-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .vault-meta { font-size: 11.5px; color: var(--sub); }
  .vault-media img, .vault-media video { width: 100%; max-height: 240px; object-fit: contain; border-radius: 12px; background: #020617; border: 1px solid var(--line); }
  .vault-media audio { width: 100%; height: 38px; }
  .vault-text {
    background: rgba(3, 7, 18, 0.72);
    border: 1px solid var(--line);
    border-radius: 11px;
    padding: 10px 12px;
    font-size: 13px;
    color: var(--ink);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 160px;
    overflow-y: auto;
  }
  .vault-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: auto; }
  .btn-dl {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    text-decoration: none;
    background: rgba(34, 211, 238, 0.14);
    color: var(--sky);
    border: 1px solid rgba(34, 211, 238, 0.32);
    padding: 6px 12px;
    border-radius: 9px;
    font-size: 11.5px;
    font-weight: 700;
  }
  .btn-dl:hover { background: rgba(34, 211, 238, 0.25); }

  .hidden { display: none !important; }
  .cmd-fab-box { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; border-color: rgba(16, 185, 129, 0.32); }

  /* Modals */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(3, 6, 18, 0.84);
    backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    z-index: 9999;
  }
  .modal-card {
    width: 100%;
    max-width: 840px;
    background: #0b1124;
    border: 1px solid rgba(99, 102, 241, 0.38);
    border-radius: 22px;
    padding: 22px 24px;
    box-shadow: 0 30px 70px rgba(0, 0, 0, 0.72);
    max-height: 92vh;
    overflow-y: auto;
  }
  .modal-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
  .field-label { display: block; font-size: 12px; font-weight: 700; color: #a5b4fc; margin: 12px 0 6px; text-transform: uppercase; letter-spacing: 0.4px; }
  textarea.code-area { min-height: 300px; font-size: 13px; line-height: 1.55; resize: vertical; }
  .custom-cmd-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    background: var(--glass-2);
    border: 1px solid var(--line);
    border-radius: 13px;
    padding: 11px 14px;
    margin-top: 8px;
  }
  .session-filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .session-filter-bar select { width: auto; min-width: 230px; padding: 9px 12px; font-size: 12.5px; }

  /* Chat Viewer Styles */
  .chat-list { display: flex; flex-direction: column; gap: 10px; max-height: 60vh; overflow-y: auto; padding-right: 4px; margin-top: 10px; }
  .chat-bubble {
    background: rgba(15, 23, 42, 0.85);
    border: 1px solid var(--line);
    border-left: 3px solid var(--primary);
    border-radius: 14px;
    padding: 12px 15px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .chat-bubble.is-vv { border-left-color: var(--sky); }
  .chat-bubble.is-del { border-left-color: var(--rose); }
  .chat-bubble-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
  .chat-sender { font-weight: 700; font-size: 13.5px; color: #f8fafc; }
  .chat-time { font-size: 11px; color: var(--sub); }
  .chat-body { font-size: 13.5px; color: #e2e8f0; white-space: pre-wrap; word-break: break-word; line-height: 1.5; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div>
      <h2 class="hero-title">⚡ ${BOT_TITLE} — Multi-Session Control</h2>
      <div class="sub" style="margin-top:6px;">
        Owner: <b style="color:#fff;">${OWNER_NAME}</b> • Mode: <b id="sSection" style="color:#a5b4fc;">MANUAL PAIR</b> • Baileys: <span id="bPkg" style="color:#67e8f9;">${BAILEYS_PKG}</span> • WA: <span id="waVer">-</span>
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
    <div id="pairStatus" class="sub" style="margin-top:8px;">Ready for pairing.</div>
  </div>

  <div class="box">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;">
      <div class="section-title" style="margin:0;">📱 Isolated Auth Sections &amp; Chat Sessions (<span id="sessionTableCount">0</span>)</div>
      <div class="session-filter-bar">
        <span class="sub">View Data For:</span>
        <select id="sessionFilterSelect" onchange="onSessionFilterChange()">
          <option value="">Auto (Active Session)</option>
        </select>
        <button class="btn btn-sm btn-sky" onclick="openChatViewer(selectedSessionId)">💬 View Chats</button>
        <button class="btn btn-sm" onclick="reconnectAllOldSessions()">🔄 Reconnect All</button>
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
    <div class="section-title">💬 Messages Status — <span id="activeViewLabel" style="color:var(--sky);">Selected Session</span></div>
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
      <button class="btn btn-sm btn-sky" onclick="reloadAllCommands()">🔄 Reload Commands</button>
      <button class="btn btn-amber" onclick="openEditFileModal()">📝 Edit Any File</button>
      <button class="btn btn-emerald" onclick="openAddCmdModal()">➕ Add Command</button>
    </div>
    <div id="cmdBrowserWrap" class="hidden" style="width:100%;margin-top:12px;">
      <input id="cmdSearchInput" placeholder="Search commands (e.g. ping, menu, ytmp3)..." oninput="filterCmdBrowser()" />
      <div id="cmdPillGrid" class="cmd-pill-grid"></div>
    </div>
    <div id="customCmdList" style="width:100%;margin-top:10px;"></div>
  </div>
</div>

<!-- VIEW USER CHATS MODAL -->
<div id="chatViewerModal" class="modal-backdrop hidden">
  <div class="modal-card">
    <div class="modal-head">
      <div>
        <div class="section-title" style="margin:0;">💬 User Chats Viewer</div>
        <div class="sub" id="chatViewerSubtitle">Showing messages for selected session</div>
      </div>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-sm btn-sky" onclick="loadUserChats(chatViewerSessionId)">🔄 Refresh</button>
        <button class="btn btn-sm btn-rose" onclick="closeChatViewer()">✖ Close</button>
      </div>
    </div>
    <input id="chatSearchInput" placeholder="Search by sender, number, or message text..." oninput="filterUserChats()" style="width:100%;" />
    <div id="chatViewerList" class="chat-list">
      <div class="sub">Loading chats...</div>
    </div>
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

<!-- EDIT ANY FILE MODAL -->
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
var chatViewerSessionId = '';
var chatViewerItems = [];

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

function openChatViewer(sid) {
  chatViewerSessionId = sid || selectedSessionId || '';
  document.getElementById('chatViewerModal').classList.remove('hidden');
  document.getElementById('chatSearchInput').value = '';
  document.getElementById('chatViewerSubtitle').textContent = chatViewerSessionId
    ? ('Session: ' + chatViewerSessionId)
    : 'All Active Sessions';
  loadUserChats(chatViewerSessionId);
}

function closeChatViewer() {
  document.getElementById('chatViewerModal').classList.add('hidden');
}

function loadUserChats(sid) {
  var listEl = document.getElementById('chatViewerList');
  listEl.innerHTML = '<div class="sub">Loading chats...</div>';
  var q = sid ? ('?session=' + encodeURIComponent(sid) + '&_=' + Date.now()) : ('?_=' + Date.now());
  fetch('/api/chats' + q).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { listEl.innerHTML = '<div class="sub">Failed to load chats.</div>'; return; }
    chatViewerItems = d.chats || [];
    renderChatViewerList(chatViewerItems);
  }).catch(function() {
    listEl.innerHTML = '<div class="sub">Error loading chats.</div>';
  });
}

function filterUserChats() {
  var q = (document.getElementById('chatSearchInput').value || '').toLowerCase();
  if (!q) return renderChatViewerList(chatViewerItems);
  var filtered = chatViewerItems.filter(function(item) {
    var hay = [item.sender, item.chat, item.text, item.kind, item.sessionId].join(' ').toLowerCase();
    return hay.indexOf(q) !== -1;
  });
  renderChatViewerList(filtered);
}

function renderChatViewerList(items) {
  var listEl = document.getElementById('chatViewerList');
  if (!items || !items.length) {
    listEl.innerHTML = '<div class="sub">No saved chat messages found for this session yet.</div>';
    return;
  }
  listEl.innerHTML = items.map(function(c) {
    var cls = c.kind === 'View-Once' ? 'is-vv' : (c.kind === 'Deleted' ? 'is-del' : '');
    var tagCls = c.kind === 'View-Once' ? 'tag-type' : (c.kind === 'Deleted' ? 'tag-fail' : 'tag-ok');
    var mediaHtml = c.mediaUrl ? renderMediaBlock({ mediaUrl: c.mediaUrl, mediaType: c.mediaType }) : '';
    var timeStr = c.ts ? new Date(c.ts).toLocaleString() : '';
    return '<div class="chat-bubble ' + cls + '">'
      + '<div class="chat-bubble-head">'
      + '<div><span class="chat-sender">' + esc(c.sender || 'Unknown') + '</span> <span class="sub">• ' + esc(c.chat || '') + '</span></div>'
      + '<div style="display:flex;align-items:center;gap:8px;"><span class="tag ' + tagCls + '">' + esc(c.kind || 'Message') + '</span><span class="chat-time">' + esc(timeStr) + '</span></div>'
      + '</div>'
      + (c.text ? '<div class="chat-body">' + esc(c.text) + '</div>' : '')
      + mediaHtml
      + '</div>';
  }).join('');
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
    return '<tr style="' + (isSelected ? 'background:rgba(99,102,241,0.12);' : '') + '">'
      + '<td><b>' + esc(s.connectedNumber || s.phone || s.sessionId) + '</b><br><span class="sub">' + esc(s.botName || '') + '</span></td>'
      + '<td><span class="tag tag-type">' + esc(s.section || '-') + '</span></td>'
      + '<td><span class="tag ' + badge + '">' + esc(s.status || 'idle') + '</span></td>'
      + '<td>' + (s.registered ? '✅ Yes' : '⏳ No') + '</td>'
      + '<td>' + esc(msgText) + '</td>'
      + '<td><code>' + esc(s.pairingCode || '-') + '</code></td>'
      + '<td>'
      + '<button class="btn btn-sm btn-sky" onclick="openChatViewer(\\'' + esc(s.sessionId) + '\\')">💬 View Chat</button> '
      + '<button class="btn btn-sm" onclick="selectSessionView(\\'' + esc(s.sessionId) + '\\')">👁 Select</button> '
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
        if (req.method === 'GET' && urlPath === '/api/chats') {
            try {
                const reqSession = searchParams.get('session') || '';
                const payload = getCombinedStatsPayload(reqSession);
                const chats = [];

                (payload.viewOnceVault || []).forEach((item) => {
                    chats.push({
                        kind: 'View-Once',
                        sessionId: item.sessionId || reqSession,
                        sender: item.sender || 'Unknown',
                        chat: item.chatType || 'Private',
                        text: item.caption || '',
                        mediaUrl: item.mediaUrl || '',
                        mediaType: item.mediaType || '',
                        ts: item.time || 0
                    });
                });

                (payload.antiDeleteVault || []).forEach((item) => {
                    const text = item.text || (item.message && (item.message.conversation || item.message.extendedTextMessage?.text)) || '';
                    chats.push({
                        kind: 'Deleted',
                        sessionId: item.sessionId || reqSession,
                        sender: item.sender || item.senderNumber || 'Unknown',
                        chat: item.chat || 'Private',
                        text,
                        mediaUrl: item.mediaUrl || '',
                        mediaType: item.mediaType || '',
                        ts: item.ts || item.time || 0
                    });
                });

                chats.sort((a, b) => (b.ts || 0) - (a.ts || 0));
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, session: reqSession, chats: chats.slice(0, 150) }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to load chats' }));
            }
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
                process.exit(0);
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
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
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
