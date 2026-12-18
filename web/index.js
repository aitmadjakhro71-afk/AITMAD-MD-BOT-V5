'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');


// Pure-Node ZIP builder (no external npm packages required — works on any Railway container)
const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        tbl[i] = c >>> 0;
    }
    return tbl;
})();

function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
        c = CRC32_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function collectBotSourceFiles(rootDir) {
    const skipDirs = new Set(['node_modules', '.git', 'pair_sessions', 'auth_info', 'vv-media', 'antidelete-media', 'status-media', 'tmp']);
    const results = [];
    function walk(dir) {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const ent of entries) {
            if (skipDirs.has(ent.name)) continue;
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) {
                walk(full);
            } else if (ent.isFile()) {
                if (ent.name === '.env') continue;
                const rel = path.relative(rootDir, full).replace(/\\/g, '/');
                try {
                    const st = fs.statSync(full);
                    if (st.size <= 5 * 1024 * 1024) results.push({ full, rel });
                } catch (_) {}
            }
        }
    }
    walk(rootDir);
    return results;
}

function buildZipBuffer(rootDir) {
    const files = collectBotSourceFiles(rootDir);
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const f of files) {
        let data;
        try { data = fs.readFileSync(f.full); } catch (_) { continue; }
        const nameBuf = Buffer.from(f.rel, 'utf8');
        const crc = crc32(data);
        const compressed = zlib.deflateRawSync(data);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0, 6);
        localHeader.writeUInt16LE(8, 8);
        localHeader.writeUInt16LE(0, 10);
        localHeader.writeUInt16LE(0, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(data.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localParts.push(localHeader, nameBuf, compressed);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(data.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralParts.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressed.length;
    }

    const centralBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(centralParts.length / 2, 8);
    eocd.writeUInt16LE(centralParts.length / 2, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralBuf, eocd]);
}

function getDashboardHtml(ctx = {}) {
    const BOT_TITLE = ctx.BOT_TITLE || 'AITMAD MD BOT';
    const OWNER_NAME = ctx.OWNER_NAME || 'اعتماد';
    const BAILEYS_PKG = ctx.getBaileysPkg ? ctx.getBaileysPkg() : 'shadow-bailys';

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${BOT_TITLE} — Control Studio</title>
<style>
  :root {
    --bg: #0c0a0e;
    --bg-2: #141019;
    --surface: rgba(24, 19, 31, 0.92);
    --surface-2: rgba(35, 27, 46, 0.95);
    --surface-hover: rgba(46, 36, 61, 0.95);
    --ink: #faf7f2;
    --muted: #b5a9c0;
    --line: rgba(245, 158, 11, 0.20);
    --line-soft: rgba(255, 255, 255, 0.08);
    --gold: #f59e0b;
    --gold-bright: #fbbf24;
    --coral: #fb7185;
    --mint: #10b981;
    --mint-soft: rgba(16, 185, 129, 0.14);
    --magenta: #d946ef;
    --magenta-soft: rgba(217, 70, 239, 0.14);
    --danger: #f43f5e;
    --danger-soft: rgba(244, 63, 94, 0.14);
    --radius: 18px;
    --radius-sm: 12px;
  }

  * { box-sizing: border-box; font-family: 'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
  html, body { margin: 0; padding: 0; min-height: 100vh; color: var(--ink); }
  body {
    background:
      radial-gradient(circle at 12% 8%, rgba(245, 158, 11, 0.14), transparent 34%),
      radial-gradient(circle at 88% 12%, rgba(217, 70, 239, 0.12), transparent 32%),
      radial-gradient(circle at 50% 92%, rgba(16, 185, 129, 0.10), transparent 38%),
      linear-gradient(160deg, #0b080d 0%, #120d17 50%, #09070b 100%);
    padding: 16px 14px 40px;
  }

  .app { max-width: 1180px; margin: 0 auto; }

  /* TOP NAVBAR */
  .topbar {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 22px;
    padding: 16px 20px;
    margin-bottom: 16px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    backdrop-filter: blur(14px);
    box-shadow: 0 18px 45px rgba(0, 0, 0, 0.45);
  }
  .brand-wrap { display: flex; align-items: center; gap: 13px; }
  .brand-logo {
    width: 46px; height: 46px; border-radius: 14px;
    background: linear-gradient(135deg, var(--gold) 0%, var(--coral) 55%, var(--magenta) 100%);
    display: grid; place-items: center; font-size: 22px; font-weight: 900; color: #160c00;
    box-shadow: 0 8px 24px rgba(245, 158, 11, 0.35);
    flex-shrink: 0;
  }
  .brand-title { font-size: 19px; font-weight: 900; letter-spacing: 0.4px; margin: 0; color: var(--ink); }
  .brand-sub { font-size: 12px; color: var(--muted); margin-top: 3px; }
  .brand-sub b { color: var(--gold-bright); }

  .top-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; }
  .status-pill {
    display: inline-flex; align-items: center; gap: 7px;
    padding: 8px 14px; border-radius: 999px; font-size: 12px; font-weight: 800;
    background: var(--surface-2); border: 1px solid var(--line-soft); color: var(--muted);
  }
  .status-pill.live { color: #34d399; border-color: rgba(16, 185, 129, 0.45); background: var(--mint-soft); }
  .status-pill.offline { color: #fb7185; border-color: rgba(244, 63, 94, 0.45); background: var(--danger-soft); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; box-shadow: 0 0 10px currentColor; }

  /* NAV TABS */
  .nav-tabs {
    display: flex; flex-wrap: wrap; gap: 8px;
    margin-bottom: 16px;
    padding: 6px;
    background: var(--surface);
    border: 1px solid var(--line-soft);
    border-radius: 16px;
  }
  .nav-tab {
    flex: 1 1 130px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--muted);
    font-weight: 800;
    font-size: 13px;
    padding: 11px 14px;
    border-radius: 12px;
    cursor: pointer;
    transition: all 0.16s ease;
  }
  .nav-tab:hover { color: var(--ink); background: rgba(255, 255, 255, 0.04); }
  .nav-tab.active {
    background: linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(217, 70, 239, 0.16));
    border-color: rgba(245, 158, 11, 0.45);
    color: var(--gold-bright);
    box-shadow: 0 4px 16px rgba(245, 158, 11, 0.15);
  }

  /* PANELS & CARDS */
  .panel {
    background: var(--surface);
    border: 1px solid var(--line-soft);
    border-radius: var(--radius);
    padding: 20px;
    margin-bottom: 16px;
    backdrop-filter: blur(12px);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.3);
  }
  .panel-accent { border-color: var(--line); }
  .panel-head {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
    gap: 10px; margin-bottom: 14px;
  }
  .panel-title { margin: 0; font-size: 15.5px; font-weight: 800; color: var(--gold-bright); letter-spacing: 0.2px; }
  .muted { color: var(--muted); font-size: 12.5px; }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 12px;
    margin-bottom: 16px;
  }
  .kpi {
    background: linear-gradient(160deg, var(--surface-2) 0%, rgba(20, 15, 26, 0.96) 100%);
    border: 1px solid var(--line-soft);
    border-radius: 16px;
    padding: 16px;
    position: relative;
    overflow: hidden;
  }
  .kpi::after {
    content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;
    background: linear-gradient(90deg, var(--gold), var(--magenta));
    opacity: 0.7;
  }
  .kpi.mint::after { background: linear-gradient(90deg, var(--mint), #34d399); }
  .kpi.coral::after { background: linear-gradient(90deg, var(--coral), var(--gold)); }
  .kpi.magenta::after { background: linear-gradient(90deg, var(--magenta), var(--coral)); }
  .kpi-label { font-size: 12px; color: var(--muted); font-weight: 600; }
  .kpi-val { font-size: 24px; font-weight: 900; margin-top: 6px; color: var(--ink); }
  .kpi-sub { font-size: 11.5px; color: var(--muted); margin-top: 3px; }

  /* FORMS & BUTTONS */
  .form-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
  input, select, textarea {
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--line-soft);
    border-radius: var(--radius-sm);
    padding: 12px 14px;
    font-size: 13.5px;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  input:focus, select:focus, textarea:focus {
    border-color: var(--gold);
    box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.15);
  }
  .form-row input { flex: 1; min-width: 190px; }
  select, textarea { width: 100%; }
  textarea.code-area {
    min-height: 320px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13px;
    line-height: 1.55;
    background: #09060c;
    border-color: rgba(245, 158, 11, 0.25);
    resize: vertical;
  }

  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    padding: 11px 16px;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
    color: #160c00;
    background: linear-gradient(135deg, var(--gold) 0%, var(--gold-bright) 100%);
    transition: transform 0.12s ease, opacity 0.15s ease, box-shadow 0.15s ease;
  }
  .btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 8px 20px rgba(245, 158, 11, 0.28); }
  .btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .btn-sm { padding: 7px 12px; font-size: 11.5px; border-radius: 10px; }
  .btn-mint { background: linear-gradient(135deg, #059669 0%, #10b981 100%); color: #fff; }
  .btn-mint:hover:not(:disabled) { box-shadow: 0 8px 20px rgba(16, 185, 129, 0.28); }
  .btn-magenta { background: linear-gradient(135deg, #a21caf 0%, #d946ef 100%); color: #fff; }
  .btn-magenta:hover:not(:disabled) { box-shadow: 0 8px 20px rgba(217, 70, 239, 0.28); }
  .btn-ghost { background: var(--surface-2); color: var(--ink); border-color: var(--line-soft); }
  .btn-ghost:hover:not(:disabled) { background: var(--surface-hover); box-shadow: none; }
  .btn-danger { background: var(--danger-soft); color: #fda4af; border-color: rgba(244, 63, 94, 0.4); }
  .btn-danger:hover:not(:disabled) { background: var(--danger); color: #fff; box-shadow: 0 8px 20px rgba(244, 63, 94, 0.3); }

  /* PAIRING DISPLAY */
  .pair-banner {
    margin-top: 14px;
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    padding: 14px 18px;
    border-radius: 14px;
    background: linear-gradient(135deg, rgba(16, 185, 129, 0.10), rgba(245, 158, 11, 0.08));
    border: 1px dashed rgba(245, 158, 11, 0.35);
  }
  .pair-code {
    font-size: 28px; font-weight: 900; letter-spacing: 5px;
    color: var(--gold-bright); font-family: ui-monospace, monospace;
  }

  /* TABLES */
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 11px 10px; border-bottom: 1px solid rgba(255, 255, 255, 0.06); white-space: nowrap; }
  th { color: var(--muted); font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 700; }
  tbody tr:hover { background: rgba(245, 158, 11, 0.05); }
  tbody tr.selected-row { background: rgba(245, 158, 11, 0.11); }

  .badge {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800;
  }
  .badge-mint { background: var(--mint-soft); color: #34d399; }
  .badge-gold { background: rgba(245, 158, 11, 0.16); color: var(--gold-bright); }
  .badge-danger { background: var(--danger-soft); color: #fda4af; }
  .badge-magenta { background: var(--magenta-soft); color: #f0abfc; }

  /* CHAT & VAULT UI */
  .chat-shell {
    background: #0f0b14;
    border: 1px solid var(--line-soft);
    border-radius: 16px;
    padding: 14px;
    max-height: 480px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .chat-bubble {
    background: var(--surface-2);
    border: 1px solid var(--line-soft);
    border-left: 3px solid var(--gold);
    border-radius: 12px;
    padding: 11px 14px;
  }
  .chat-bubble.deleted { border-left-color: var(--coral); }
  .chat-bubble.viewonce { border-left-color: var(--mint); }
  .chat-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; font-size: 11.5px; color: var(--muted); margin-bottom: 6px; }
  .chat-body { font-size: 13.5px; color: var(--ink); white-space: pre-wrap; word-break: break-word; }

  .vault-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 12px; }
  .vault-card {
    background: var(--surface-2);
    border: 1px solid var(--line-soft);
    border-radius: 14px;
    padding: 14px;
    display: flex; flex-direction: column; gap: 10px;
  }
  .vault-media img, .vault-media video { width: 100%; max-height: 230px; object-fit: contain; border-radius: 10px; background: #07050a; }
  .vault-media audio { width: 100%; height: 38px; }
  .vault-text {
    background: #0b080f; border: 1px solid var(--line-soft);
    border-radius: 10px; padding: 10px; font-size: 13px;
    white-space: pre-wrap; word-break: break-word; max-height: 150px; overflow-y: auto;
  }
  .vault-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: auto; }

  .cmd-grid { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 12px; max-height: 260px; overflow-y: auto; }
  .cmd-chip {
    background: rgba(217, 70, 239, 0.12);
    border: 1px solid rgba(217, 70, 239, 0.3);
    color: #f5d0fe;
    padding: 5px 11px;
    border-radius: 9px;
    font-size: 12px;
    font-family: ui-monospace, monospace;
  }
  .custom-item {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px;
    background: var(--surface-2); border: 1px solid var(--line-soft);
    border-radius: 12px; padding: 10px 14px; margin-top: 8px;
  }

  /* MODAL */
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(7, 4, 10, 0.85);
    backdrop-filter: blur(8px);
    display: flex; align-items: center; justify-content: center;
    padding: 16px; z-index: 9999;
  }
  .modal-card {
    width: 100%; max-width: 860px;
    background: #140f1b;
    border: 1px solid var(--line);
    border-radius: 20px;
    padding: 22px;
    max-height: 92vh;
    overflow-y: auto;
    box-shadow: 0 28px 70px rgba(0, 0, 0, 0.7);
  }
  .field-label { display: block; font-size: 12px; font-weight: 800; color: var(--gold-bright); margin: 12px 0 6px; text-transform: uppercase; letter-spacing: 0.4px; }
  .hidden { display: none !important; }
  .filter-select { width: auto; min-width: 230px; padding: 8px 12px; font-size: 12.5px; }
  .sub-tabs { display: flex; flex-wrap: wrap; gap: 8px; }

  /* TOAST */
  .toast {
    position: fixed; bottom: 20px; right: 20px; z-index: 10000;
    background: #1f1729; border: 1px solid var(--gold); color: var(--ink);
    padding: 12px 18px; border-radius: 12px; font-size: 13px; font-weight: 700;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
  }
</style>
</head>
<body>
<div class="app">

  <!-- TOP BAR -->
  <header class="topbar">
    <div class="brand-wrap">
      <div class="brand-logo">⚡</div>
      <div>
        <h1 class="brand-title">${BOT_TITLE}</h1>
        <div class="brand-sub">Owner: <b>${OWNER_NAME}</b> • Mode: <b id="sSection">IDLE</b> • Engine: <span id="bPkg">${BAILEYS_PKG}</span> • WA: <span id="waVer">-</span></div>
      </div>
    </div>
    <div class="top-actions">
      <span id="connBadge" class="status-pill offline"><span class="dot"></span>0 / 0 ONLINE</span>
      <button class="btn btn-sm btn-magenta" onclick="openViewChatTab()">💬 View Chat</button>
      <button class="btn btn-sm btn-danger" onclick="clearAllCache()">🧹 Clear Cache</button>
    </div>
  </header>

  <!-- NAVIGATION TABS -->
  <nav class="nav-tabs">
    <button id="navOverview" class="nav-tab active" onclick="switchMainTab('overview')">📊 Overview &amp; Pair</button>
    <button id="navSessions" class="nav-tab" onclick="switchMainTab('sessions')">📱 Sessions (<span id="navSessionCount">0</span>)</button>
    <button id="navChat" class="nav-tab" onclick="switchMainTab('chat')">💬 View Chat &amp; Vault</button>
    <button id="navCode" class="nav-tab" onclick="switchMainTab('code')">🛠️ Commands &amp; Code</button>
  </nav>

  <!-- KPI ROW (ALWAYS VISIBLE) -->
  <section class="kpi-grid">
    <div class="kpi mint">
      <div class="kpi-label">Active Sessions</div>
      <div id="sSessions" class="kpi-val">0 / 0</div>
      <div class="kpi-sub">Multi-User Isolated Auth</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Bot Uptime</div>
      <div id="sUptime" class="kpi-val">0d 0h 0m 0s</div>
      <div class="kpi-sub">24/7 Persistent Mode</div>
    </div>
    <div class="kpi magenta">
      <div class="kpi-label">Heap RAM</div>
      <div id="sRam" class="kpi-val">0.0 MB</div>
      <div class="kpi-sub">Cache: <span id="sCache">0 / 500</span></div>
    </div>
    <div class="kpi coral">
      <div class="kpi-label">Disk Free</div>
      <div id="sDiskFree" class="kpi-val">-</div>
      <div id="sDiskSub" class="kpi-sub">-</div>
    </div>
  </section>

  <!-- TAB 1: OVERVIEW & PAIR -->
  <main id="tabOverview">
    <section class="panel panel-accent">
      <div class="panel-head">
        <h2 class="panel-title">🔐 Connect New WhatsApp Section</h2>
        <span class="badge badge-gold">Isolated Auth Per User</span>
      </div>
      <div class="muted">Naya number pair karein — pehle se connected users bilkul safe aur online rahenge:</div>
      <div class="form-row">
        <input id="pairBotName" placeholder="Bot name (e.g. Noor MD Bot)" />
        <input id="pairOwnerName" placeholder="Owner name (e.g. Noor)" />
        <input id="pairPhone" placeholder="Phone with country code (e.g. 923XXXXXXXXX)" />
        <button id="pairBtn" class="btn btn-mint" onclick="genPair()">Generate Code</button>
      </div>
      <div class="pair-banner">
        <div>
          <div class="muted">Pairing Code</div>
          <div id="pairCode" class="pair-code">--- ---</div>
        </div>
        <div id="pairStatus" class="muted">Ready for manual pairing.</div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2 class="panel-title">📈 Selected Session Metrics — <span id="activeViewLabel">Auto</span></h2>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <select id="sessionFilterSelect" class="filter-select" onchange="onSessionFilterChange()">
            <option value="">Auto (Active Session)</option>
          </select>
          <button class="btn btn-sm btn-magenta" onclick="openViewChatTab()">💬 View Chat</button>
        </div>
      </div>
      <div class="kpi-grid" style="margin-bottom:0;">
        <div class="kpi"><div class="kpi-label">Total Messages</div><div id="mTotal" class="kpi-val">0</div></div>
        <div class="kpi mint"><div class="kpi-label">Received</div><div id="mRecv" class="kpi-val">0</div></div>
        <div class="kpi magenta"><div class="kpi-label">Sent</div><div id="mSent" class="kpi-val">0</div></div>
        <div class="kpi coral"><div class="kpi-label">Private Chats</div><div id="mChats" class="kpi-val">0</div></div>
        <div class="kpi"><div class="kpi-label">View-Once</div><div id="vvTotal" class="kpi-val">0</div><div class="kpi-sub">Saved: <span id="vvSaved">0</span> • Failed: <span id="vvFailed">0</span></div></div>
        <div class="kpi coral"><div class="kpi-label">Anti-Delete</div><div id="adTotal" class="kpi-val">0</div><div class="kpi-sub">Status: <span id="stStats">0 / 0</span></div></div>
      </div>
    </section>
  </main>

  <!-- TAB 2: SESSIONS -->
  <section id="tabSessions" class="panel hidden">
    <div class="panel-head">
      <h2 class="panel-title">📱 Connected &amp; Pairing Auth Sections (<span id="sessionTableCount">0</span>)</h2>
      <button class="btn btn-sm" onclick="reconnectAllOldSessions()">🔄 Reconnect Old Sessions</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>User / Bot</th>
            <th>Auth Section</th>
            <th>Status</th>
            <th>Registered</th>
            <th>In / Out</th>
            <th>Code</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="sessionsBody">
          <tr><td colspan="7" class="muted">No active sessions yet.</td></tr>
        </tbody>
      </table>
    </div>
  </section>

  <!-- TAB 3: VIEW CHAT & VAULT -->
  <section id="tabChat" class="panel hidden">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">💬 Separate Session Chat &amp; Vault Viewer</h2>
        <div class="muted">Showing isolated chats &amp; vault strictly for: <b id="chatSessionTitle">Auto</b></div>
      </div>
      <div class="sub-tabs">
        <button id="subFeedBtn" class="btn btn-sm" onclick="switchVaultTab('feed')">💬 Chat Feed</button>
        <button id="subVvBtn" class="btn btn-sm btn-ghost" onclick="switchVaultTab('vv')">👁️ View-Once (<span id="tabVvCount">0</span>)</button>
        <button id="subAdBtn" class="btn btn-sm btn-ghost" onclick="switchVaultTab('ad')">🗑️ Anti-Delete (<span id="tabAdCount">0</span>)</button>
      </div>
    </div>

    <div id="chatFeedPane">
      <div id="chatFeedShell" class="chat-shell">
        <div class="muted">No chat activity captured for this session yet.</div>
      </div>
    </div>
    <div id="vvVaultPane" class="hidden">
      <div id="vvVaultGrid" class="vault-grid"><div class="muted">No View-Once items for this session yet.</div></div>
    </div>
    <div id="adVaultPane" class="hidden">
      <div id="adVaultGrid" class="vault-grid"><div class="muted">No Anti-Delete items for this session yet.</div></div>
    </div>
  </section>

  <!-- TAB 4: COMMANDS & FULL CODE UPDATER -->
  <section id="tabCode" class="panel hidden">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">🛠️ Code Updater &amp; Command Studio</h2>
        <div class="muted">Edit <b>index.js</b>, <b>web/index.js</b>, <b>commands.js</b>, <b>commands/*</b>, <b>lib/*</b>, <b>handlers/*</b> up to <b>package.json</b>.</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button class="btn btn-sm btn-ghost" onclick="reloadAllCommands()">🔄 Reload Commands</button>
        <button class="btn btn-sm btn-mint" onclick="openAddCmdModal()">➕ Add Command</button>
        <button class="btn btn-sm" onclick="openEditFileModal()">📝 Edit Any File</button>
        <button class="btn btn-sm btn-magenta" onclick="downloadFullBotZip()">📦 Download Full Code (ZIP)</button>
        <button class="btn btn-sm btn-danger" onclick="restartBotServer()">🔁 Restart Bot</button>
      </div>
    </div>
    <input id="cmdSearchInput" style="width:100%;" placeholder="Search commands (e.g. menu, ping, ytmp3)..." oninput="filterCmdBrowser()" />
    <div id="cmdPillGrid" class="cmd-grid"></div>
    <div id="customCmdList" style="margin-top:14px;"></div>
  </section>

</div>

<!-- ADD CUSTOM COMMAND MODAL -->
<div id="addCmdModal" class="modal-backdrop hidden">
  <div class="modal-card">
    <div class="panel-head">
      <h3 class="panel-title">➕ Add / Edit Custom Command</h3>
      <button class="btn btn-sm btn-danger" onclick="closeAddCmdModal()">✖ Close</button>
    </div>
    <label class="field-label">Command Name</label>
    <input id="newCmdName" style="width:100%;" placeholder="e.g. salam" />
    <label class="field-label">Aliases (comma separated)</label>
    <input id="newCmdAliases" style="width:100%;" placeholder="e.g. hi, hello" />
    <label class="field-label">Category</label>
    <input id="newCmdCategory" style="width:100%;" value="custom" />
    <label class="field-label">Description</label>
    <input id="newCmdDesc" style="width:100%;" placeholder="Short description" />
    <label class="field-label">JS Handler Code</label>
    <textarea id="newCmdCode" class="code-area" placeholder="await reply('Wa Alaikum Assalam!');"></textarea>
    <div id="addCmdStatus" class="muted" style="margin-top:8px;"></div>
    <div class="form-row">
      <button class="btn btn-mint" onclick="saveNewCommand()">💾 Save Command</button>
    </div>
  </div>
</div>

<!-- FULL CODE UPDATER MODAL -->
<div id="editFileModal" class="modal-backdrop hidden">
  <div class="modal-card">
    <div class="panel-head">
      <h3 class="panel-title">📝 Full Code Updater (index.js → package.json)</h3>
      <button class="btn btn-sm btn-danger" onclick="closeEditFileModal()">✖ Close</button>
    </div>
    <label class="field-label">Select File</label>
    <select id="editFileSelect" onchange="loadSelectedFile()"></select>
    <label class="field-label">File Content</label>
    <textarea id="editFileContent" class="code-area"></textarea>
    <div id="editFileStatus" class="muted" style="margin-top:8px;"></div>
    <div class="form-row">
      <button class="btn btn-mint" onclick="saveEditedFile()">💾 Save &amp; Update File</button>
      <button class="btn btn-ghost" onclick="downloadSelectedFile()">⬇ Download File</button>
      <button class="btn btn-magenta" onclick="downloadFullBotZip()">📦 Download Full ZIP</button>
      <button id="restartAfterSaveBtn" class="btn hidden" onclick="restartBotServer()">🔁 Restart Bot Now</button>
    </div>
  </div>
</div>

<div id="toast" class="toast hidden"></div>

<script>
var selectedSessionId = '';
var currentMainTab = 'overview';
var currentVaultTab = 'feed';
var allKnownCommands = [];
var customCommandsCache = [];
var toastTimer = null;

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(msg) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function() { el.classList.add('hidden'); }, 3200);
}

function switchMainTab(tab) {
  currentMainTab = tab;
  document.getElementById('tabOverview').classList.toggle('hidden', tab !== 'overview');
  document.getElementById('tabSessions').classList.toggle('hidden', tab !== 'sessions');
  document.getElementById('tabChat').classList.toggle('hidden', tab !== 'chat');
  document.getElementById('tabCode').classList.toggle('hidden', tab !== 'code');

  document.getElementById('navOverview').className = 'nav-tab' + (tab === 'overview' ? ' active' : '');
  document.getElementById('navSessions').className = 'nav-tab' + (tab === 'sessions' ? ' active' : '');
  document.getElementById('navChat').className = 'nav-tab' + (tab === 'chat' ? ' active' : '');
  document.getElementById('navCode').className = 'nav-tab' + (tab === 'code' ? ' active' : '');

  if (tab === 'code') loadCustomCommandsList();
}

function openViewChatTab(sid) {
  if (sid) {
    selectedSessionId = sid;
    var sel = document.getElementById('sessionFilterSelect');
    if (sel) sel.value = sid;
  }
  switchMainTab('chat');
  refresh();
}

function switchVaultTab(tab) {
  currentVaultTab = tab;
  document.getElementById('chatFeedPane').classList.toggle('hidden', tab !== 'feed');
  document.getElementById('vvVaultPane').classList.toggle('hidden', tab !== 'vv');
  document.getElementById('adVaultPane').classList.toggle('hidden', tab !== 'ad');

  document.getElementById('subFeedBtn').className = 'btn btn-sm' + (tab === 'feed' ? '' : ' btn-ghost');
  document.getElementById('subVvBtn').className = 'btn btn-sm' + (tab === 'vv' ? ' btn-mint' : ' btn-ghost');
  document.getElementById('subAdBtn').className = 'btn btn-sm' + (tab === 'ad' ? ' btn-magenta' : ' btn-ghost');
}

function onSessionFilterChange() {
  var sel = document.getElementById('sessionFilterSelect');
  selectedSessionId = sel ? sel.value : '';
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
  var count = (list || []).length;
  document.getElementById('sessionTableCount').textContent = count;
  document.getElementById('navSessionCount').textContent = count;
  var body = document.getElementById('sessionsBody');
  if (!count) {
    body.innerHTML = '<tr><td colspan="7" class="muted">No active sessions yet. Open Overview &amp; Pair to connect a user.</td></tr>';
    return;
  }
  body.innerHTML = list.map(function(s) {
    var isSelected = selectedSessionId && selectedSessionId === s.sessionId;
    var badge = s.status === 'open' ? 'badge-mint' : (s.status === 'connecting' ? 'badge-gold' : 'badge-danger');
    var msgText = (s.messages ? s.messages.received : 0) + ' / ' + (s.messages ? s.messages.sent : 0);
    return '<tr class="' + (isSelected ? 'selected-row' : '') + '">'
      + '<td><b>' + esc(s.connectedNumber || s.phone || s.sessionId) + '</b><br><span class="muted">' + esc(s.botName || '') + '</span></td>'
      + '<td><span class="badge badge-magenta">' + esc(s.section || '-') + '</span></td>'
      + '<td><span class="badge ' + badge + '">' + esc(s.status || 'idle') + '</span></td>'
      + '<td>' + (s.registered ? '✅ Yes' : '⏳ No') + '</td>'
      + '<td>' + esc(msgText) + '</td>'
      + '<td><code>' + esc(s.pairingCode || '-') + '</code></td>'
      + '<td>'
      + '<button class="btn btn-sm btn-magenta" onclick="openViewChatTab(\\'' + esc(s.sessionId) + '\\')">💬 View Chat</button> '
      + '<button class="btn btn-sm btn-mint" onclick="reconnectSession(\\'' + esc(s.sessionId) + '\\')">🔄</button> '
      + '<button class="btn btn-sm btn-danger" onclick="logoutSession(\\'' + esc(s.sessionId) + '\\')">🗑️</button>'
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

function renderChatFeed(vvItems, adItems) {
  var shell = document.getElementById('chatFeedShell');
  var combined = [];
  (vvItems || []).forEach(function(item) {
    combined.push({
      kind: 'viewonce',
      title: 'View-Once (' + (item.mediaType || 'media') + ')',
      sender: item.sender || 'Unknown',
      chat: item.chatType || 'Private',
      ts: item.time || 0,
      text: item.caption || '',
      mediaUrl: item.mediaUrl || '',
      mediaType: item.mediaType || ''
    });
  });
  (adItems || []).forEach(function(item) {
    var text = item.text || (item.message && (item.message.conversation || (item.message.extendedTextMessage && item.message.extendedTextMessage.text))) || '';
    combined.push({
      kind: 'deleted',
      title: 'Deleted Message',
      sender: item.sender || 'Unknown',
      chat: item.chat || 'Private',
      ts: item.ts || item.time || 0,
      text: text,
      mediaUrl: item.mediaUrl || '',
      mediaType: item.mediaType || ''
    });
  });
  combined.sort(function(a, b) { return (b.ts || 0) - (a.ts || 0); });
  if (!combined.length) {
    shell.innerHTML = '<div class="muted">No chat activity captured for this session yet.</div>';
    return;
  }
  shell.innerHTML = combined.slice(0, 60).map(function(c) {
    var timeStr = c.ts ? new Date(c.ts).toLocaleString() : '';
    var badge = c.kind === 'deleted' ? 'badge-danger' : 'badge-mint';
    return '<div class="chat-bubble ' + esc(c.kind) + '">'
      + '<div class="chat-meta"><span><b>' + esc(c.sender) + '</b> • ' + esc(c.chat) + '</span><span><span class="badge ' + badge + '">' + esc(c.title) + '</span> ' + esc(timeStr) + '</span></div>'
      + (c.text ? '<div class="chat-body">' + esc(c.text) + '</div>' : '<div class="muted">(Media item — open its vault tab to view/download)</div>')
      + '</div>';
  }).join('');
}

function renderVvVault(items) {
  document.getElementById('tabVvCount').textContent = (items || []).length;
  if (isMediaPlaying('vvVaultGrid')) return;
  var grid = document.getElementById('vvVaultGrid');
  if (!items || !items.length) {
    grid.innerHTML = '<div class="muted">No View-Once items for this session yet.</div>';
    return;
  }
  grid.innerHTML = items.slice(0, 60).map(function(item) {
    var dl = item.downloadUrl ? '<a class="btn btn-sm" style="text-decoration:none;" href="' + esc(item.downloadUrl) + '">⬇ Download</a>' : '';
    var cap = item.caption ? '<div class="vault-text">' + esc(item.caption) + '</div>' : '';
    return '<div class="vault-card">'
      + '<div style="display:flex;justify-content:space-between;gap:8px;"><b>' + esc(item.sender || 'Unknown') + '</b><span class="badge badge-mint">' + esc(item.mediaType || 'media') + '</span></div>'
      + '<div class="muted">' + esc(item.chatType || 'Private') + ' • ' + esc(item.time ? new Date(item.time).toLocaleString() : '') + '</div>'
      + renderMediaBlock(item) + cap
      + '<div class="vault-foot"><span class="muted">' + esc(item.status || 'Saved') + '</span>' + dl + '</div>'
      + '</div>';
  }).join('');
}

function renderAdVault(items) {
  document.getElementById('tabAdCount').textContent = (items || []).length;
  if (isMediaPlaying('adVaultGrid')) return;
  var grid = document.getElementById('adVaultGrid');
  if (!items || !items.length) {
    grid.innerHTML = '<div class="muted">No Anti-Delete items for this session yet.</div>';
    return;
  }
  grid.innerHTML = items.slice(0, 60).map(function(item) {
    var text = item.text || (item.message && (item.message.conversation || (item.message.extendedTextMessage && item.message.extendedTextMessage.text))) || '';
    var body = text ? '<div class="vault-text">' + esc(text) + '</div>' : '';
    var idForDl = item.cacheKey || item.id || '';
    var dlHref = item.downloadUrl || ('/api/vault/ad-text/' + encodeURIComponent(idForDl) + '?download=1');
    return '<div class="vault-card">'
      + '<div style="display:flex;justify-content:space-between;gap:8px;"><b>' + esc(item.sender || 'Unknown') + '</b><span class="badge badge-danger">Deleted</span></div>'
      + '<div class="muted">' + esc(item.chat || '') + ' • ' + esc(item.ts ? new Date(item.ts).toLocaleString() : '') + '</div>'
      + renderMediaBlock(item) + body
      + '<div class="vault-foot"><span class="muted">Session: ' + esc(item.sessionId || '-') + '</span><a class="btn btn-sm btn-magenta" style="text-decoration:none;" href="' + esc(dlHref) + '">⬇ Download</a></div>'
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
    var live = (d.activeSessions || 0) > 0;
    var badge = document.getElementById('connBadge');
    badge.className = 'status-pill ' + (live ? 'live' : 'offline');
    badge.innerHTML = '<span class="dot"></span>' + (d.activeSessions || 0) + ' / ' + (d.totalSessions || 0) + ' ONLINE';
    if (d.disk && d.disk.freeFormatted) {
      document.getElementById('sDiskFree').textContent = d.disk.freeFormatted;
      document.getElementById('sDiskSub').textContent = (d.disk.usedFormatted || '-') + ' used / ' + (d.disk.totalFormatted || '-');
    }
    var viewLabel = d.primarySessionId ? ('Session ' + d.primarySessionId) : 'No Session Selected';
    document.getElementById('activeViewLabel').textContent = viewLabel;
    document.getElementById('chatSessionTitle').textContent = viewLabel;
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
    if (!isMediaPlaying('chatFeedShell')) renderChatFeed(d.viewOnceVault || [], d.antiDeleteVault || []);
  }).catch(function() {});
}

function genPair() {
  var phone = document.getElementById('pairPhone').value.trim();
  var botName = document.getElementById('pairBotName').value.trim();
  var ownerName = document.getElementById('pairOwnerName').value.trim();
  var statusEl = document.getElementById('pairStatus');
  var btn = document.getElementById('pairBtn');
  if (!phone) { statusEl.textContent = 'Please enter a valid phone number.'; return; }
  btn.disabled = true;
  statusEl.textContent = 'Requesting pairing code...';
  fetch('/api/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: phone, botName: botName, ownerName: ownerName })
  }).then(function(r) { return r.json(); }).then(function(d) {
    btn.disabled = false;
    if (!d.ok) { statusEl.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    document.getElementById('pairCode').textContent = d.code || '--- ---';
    statusEl.textContent = 'Code generated for ' + d.phone + ' (valid ~120s).';
    selectedSessionId = d.sessionId || '';
    showToast('Pairing code ready!');
    refresh();
  }).catch(function(e) {
    btn.disabled = false;
    statusEl.textContent = 'Error: ' + e.message;
  });
}

function reconnectAllOldSessions() {
  fetch('/api/sessions/reconnect-all', { method: 'POST' }).then(function() {
    showToast('Reconnecting old sessions...');
    refresh();
  });
}

function reconnectSession(sid) {
  fetch('/api/sessions/reconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid }) }).then(function() {
    showToast('Reconnecting ' + sid + '...');
    refresh();
  });
}

function logoutSession(sid) {
  if (!confirm('Logout and remove session ' + sid + '?')) return;
  fetch('/api/sessions/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid }) }).then(function() {
    if (selectedSessionId === sid) selectedSessionId = '';
    showToast('Removed session ' + sid);
    refresh();
  });
}

function clearAllCache() {
  var q = selectedSessionId ? ('?session=' + encodeURIComponent(selectedSessionId)) : '';
  fetch('/api/cache/clear' + q, { method: 'POST' }).then(function() {
    showToast('Cache cleared!');
    refresh();
  });
}

function reloadAllCommands() {
  fetch('/api/commands/reload', { method: 'POST' }).then(function(r) { return r.json(); }).then(function(d) {
    showToast(d.ok ? ('Reloaded ' + (d.totalCommands || 0) + ' commands!') : ('Reload failed: ' + (d.error || '')));
    loadCustomCommandsList();
  });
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
      return '<div class="custom-item"><div><b>.' + esc(c.name) + '</b> <span class="muted">' + esc(c.description || '') + '</span></div>'
        + '<div><button class="btn btn-sm btn-ghost" onclick="editCustomCmd(\\'' + esc(c.name) + '\\')">✏ Edit</button> '
        + '<button class="btn btn-sm btn-danger" onclick="deleteCustomCmd(\\'' + esc(c.name) + '\\')">🗑 Delete</button></div></div>';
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
  fetch('/api/commands/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name }) }).then(function() {
    showToast('Deleted .' + name);
    loadCustomCommandsList();
  });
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
    showToast('Custom command saved!');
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

function closeEditFileModal() { document.getElementById('editFileModal').classList.add('hidden'); }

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
      st.textContent = 'Saved ' + d.file + ' successfully! Click Restart Bot Now to apply changes.';
      document.getElementById('restartAfterSaveBtn').classList.remove('hidden');
    } else {
      st.textContent = 'Saved & live-reloaded ' + d.file + ' (' + (d.totalCommands || 0) + ' commands)!';
      document.getElementById('restartAfterSaveBtn').classList.add('hidden');
    }
    showToast('Updated ' + d.file);
    loadCustomCommandsList();
  });
}

function downloadSelectedFile() {
  var file = document.getElementById('editFileSelect').value;
  if (!file) { showToast('Select a file first'); return; }
  window.location.href = '/api/files/download?file=' + encodeURIComponent(file);
  showToast('Downloading ' + file + '...');
}

function downloadFullBotZip() {
  window.location.href = '/api/files/download-all?_=' + Date.now();
  showToast('Preparing full latest bot ZIP...');
}

function restartBotServer() {
  if (!confirm('Restart bot now to apply updated core files?')) return;
  showToast('Restarting bot...');
  fetch('/api/system/restart', { method: 'POST' }).then(function() {
    setTimeout(function() { location.reload(); }, 4500);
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
        if (req.method === 'GET' && urlPath === '/api/files/download') {
            try {
                const reg = getRegistry();
                const data = reg.readEditableFile(searchParams.get('file') || '');
                const baseName = path.basename(data.file || 'file.txt').replace(/[^A-Za-z0-9._-]/g, '_');
                res.writeHead(200, {
                    'Content-Type': 'application/octet-stream',
                    'Content-Disposition': `attachment; filename="${baseName}"`,
                    'Cache-Control': 'no-store'
                });
                return res.end(Buffer.from(data.content, 'utf8'));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Download failed' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/download-all') {
            try {
                const rootDir = path.resolve(__dirname, '..');
                const zipBuf = buildZipBuffer(rootDir);
                res.writeHead(200, {
                    'Content-Type': 'application/zip',
                    'Content-Disposition': 'attachment; filename="AITMAD_MD_BOT_LATEST.zip"',
                    'Content-Length': zipBuf.length,
                    'Cache-Control': 'no-store'
                });
                return res.end(zipBuf);
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'ZIP backup failed' }));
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
    startWebServer,
    buildZipBuffer
};