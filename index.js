'use strict';

// Baileys package resolution: primary shadow-bailys with fallback to latest Baileys (baileys / @whiskeysockets/baileys)
const BAILEYS_CANDIDATES = Array.from(
    new Set(
        [
            process.env.BAILEYS_PKG,
            'shadow-bailys',
            'baileys',
            '@whiskeysockets/baileys'
        ].filter(Boolean)
    )
);

let BAILEYS_PKG = BAILEYS_CANDIDATES[0] || 'shadow-bailys';
let baileys = null;
let baileysPromise = null;

function resolveBaileysModule(mod) {
    if (!mod) return null;
    if (typeof mod.default === 'function' || typeof mod.makeWASocket === 'function') return mod;
    if (mod.default && (typeof mod.default.default === 'function' || typeof mod.default.makeWASocket === 'function')) {
        return mod.default;
    }
    return mod;
}

function getMakeSocketFn(lib) {
    if (!lib) return null;
    if (typeof lib.makeWASocket === 'function') return lib.makeWASocket;
    if (typeof lib.default === 'function') return lib.default;
    if (lib.default && typeof lib.default.makeWASocket === 'function') return lib.default.makeWASocket;
    return null;
}

function tryLoadBaileysSync() {
    if (baileys) return baileys;
    for (const pkg of BAILEYS_CANDIDATES) {
        try {
            const loaded = resolveBaileysModule(require(pkg));
            if (loaded && getMakeSocketFn(loaded)) {
                BAILEYS_PKG = pkg;
                baileys = loaded;
                global.__BAILEYS_MOD__ = baileys;
                return baileys;
            }
        } catch (err) {
            if (err && err.code === 'ERR_REQUIRE_ESM') {
                continue;
            }
        }
    }
    return null;
}

async function ensureBaileysLoaded() {
    const syncLoaded = tryLoadBaileysSync();
    if (syncLoaded) return syncLoaded;

    if (!baileysPromise) {
        baileysPromise = (async () => {
            for (const pkg of BAILEYS_CANDIDATES) {
                try {
                    const mod = resolveBaileysModule(await import(pkg));
                    if (mod && getMakeSocketFn(mod)) {
                        BAILEYS_PKG = pkg;
                        baileys = mod;
                        global.__BAILEYS_MOD__ = baileys;
                        return baileys;
                    }
                } catch (_) {}
            }
            throw new Error(
                `Failed to load any Baileys package (${BAILEYS_CANDIDATES.join(', ')})`
            );
        })();
    }
    return await baileysPromise;
}

tryLoadBaileysSync();

const { Boom } = require('@hapi/boom');
const P = require('pino');
const fs = require('fs');
const path = require('path');
const http = require('http');

// =====================================================================
// BOT IDENTITY & CONFIGURATION (NO DEFAULT AUTO-PAIRING NUMBER)
// =====================================================================
const BOT_TITLE = 'AITMAD MD BOT';
const OWNER_NAME = 'اعتماد';
const CHANNEL_URL = 'https://whatsapp.com/c2';

global.BOT_NAME = BOT_TITLE;
global.OWNER_NAME = OWNER_NAME;
global.owner = global.owner || '';
global.link = global.link || CHANNEL_URL;
global.prefa = global.prefa || ['.', '!', '#', '/', '@'];

const LEGACY_AUTH_DIR = path.join(__dirname, 'auth_info');
const PAIR_SESSIONS_DIR = path.join(__dirname, 'pair_sessions');
const VV_MEDIA_DIR = path.join(__dirname, 'database', 'vv-media');
const ANTIDELETE_MEDIA_DIR = path.join(__dirname, 'database', 'antidelete-media');
const STATUS_MEDIA_DIR = path.join(__dirname, 'database', 'status-media');
const STATE_FILE = path.join(__dirname, 'database', 'bot_state.json');
const STATS_FILE = path.join(__dirname, 'database', 'bot_stats.json');
const SETTINGS_FILE = path.join(__dirname, 'database', 'settings.json');
const WEB_PORT = Number(
    process.env.PORT || process.env.SERVER_PORT || process.env.WEB_PORT || 3000
);
const RESET_OLD_SESSION = process.env.RESET_OLD_SESSION === 'true';

// Global synced session map for commands.js (.arc, .follow, .unfollow, .sessions)
if (!(global.shadowSessions instanceof Map)) {
    global.shadowSessions = new Map();
}

// Separate command handler & view-once modules (safe-loaded)
let installViewOnceCache = () => {};
let captureViewOnceMessage = () => {};
let getExternalVvStats = null;
let listViewOnceVault = () => [];
let clearViewOnceCache = () => false;
try {
    const vvMod = require('./vv.js');
    if (typeof vvMod?.installViewOnceCache === 'function') {
        installViewOnceCache = vvMod.installViewOnceCache;
    }
    if (typeof vvMod?.captureViewOnceMessage === 'function') {
        captureViewOnceMessage = vvMod.captureViewOnceMessage;
    }
    if (typeof vvMod?.getViewOnceStats === 'function') {
        getExternalVvStats = vvMod.getViewOnceStats;
    }
    if (typeof vvMod?.listViewOnceVault === 'function') {
        listViewOnceVault = vvMod.listViewOnceVault;
    }
    if (typeof vvMod?.clearViewOnceCache === 'function') {
        clearViewOnceCache = vvMod.clearViewOnceCache;
    }
} catch (err) {
    console.warn('[VV-CACHE] vv.js optional load warning:', err?.message || err);
}

let handleMessage = async () => {};
let listAntiDeleteVault = () => [];
let clearAntiDeleteCache = () => false;
try {
    handleMessage = require('./commands.js');
    if (typeof handleMessage?.listAntiDeleteVault === 'function') {
        listAntiDeleteVault = handleMessage.listAntiDeleteVault;
    }
    if (typeof handleMessage?.clearAntiDeleteCache === 'function') {
        clearAntiDeleteCache = handleMessage.clearAntiDeleteCache;
    }
} catch (err) {
    console.warn('[COMMANDS] commands.js load warning:', err?.message || err);
}

// Shared raw message cache for commands.js / anti-delete compatibility across all sessions
const messageCache = new Map();
global.rawMsgCache = messageCache;
const MAX_CACHE_ITEMS = 500;
const MAX_GLOBAL_CACHE_ITEMS = 2000;
const BOT_START_TIME = Date.now();
let latestWaVersion = [2, 3000, 1027934701];
let lastWaVersionFetchAt = 0;
const manualCloseSocks = new WeakSet();

// =====================================================================
// STATUS VAULT & AUTO-STATUS STATE (View / Like / Anti-Delete Status)
// =====================================================================
const statusCache = new Map(); // msgId -> { key, sender, pushName, timestamp, mtype, text, caption, mediaFile, mimetype, ptt, recovered }
const MAX_STATUS_CACHE = 400;
const statusStats = {
    viewed: 0,
    liked: 0,
    cached: 0,
    recovered: 0,
    failed: 0
};
const recentRecoveredStatuses = [];

function getSessionSetting(sessionId, key, defVal) {
    const clean = normalizePhone(sessionId, sessionId);
    const scope = `session:${clean}`;
    if (typeof global.getBotSetting === 'function') {
        return global.getBotSetting(scope, key, defVal);
    }
    try {
        if (fs.existsSync(SETTINGS_FILE)) {
            const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
            const fullKey = `${scope}:${key}`;
            if (raw && Object.prototype.hasOwnProperty.call(raw, fullKey)) {
                return raw[fullKey];
            }
        }
    } catch (_) {}
    return defVal;
}

const SESSION_BRANDS_FILE = path.join(__dirname, 'database', 'session_brands.json');

function getSessionBrandSafe(sessionId) {
    const clean = normalizePhone(sessionId, sessionId);
    if (typeof global.getSessionBrand === 'function') {
        return global.getSessionBrand(clean);
    }
    let diskBrand = null;
    try {
        if (fs.existsSync(SESSION_BRANDS_FILE)) {
            const raw = JSON.parse(fs.readFileSync(SESSION_BRANDS_FILE, 'utf8'));
            if (raw && typeof raw[clean] === 'object') diskBrand = raw[clean];
        }
    } catch (_) {}
    const fromSetting = getSessionSetting(clean, 'brand', null);
    const saved = (fromSetting && typeof fromSetting === 'object')
        ? { ...(diskBrand || {}), ...fromSetting }
        : diskBrand;
    if (saved && typeof saved === 'object') {
        return {
            name: saved.name || BOT_TITLE,
            ownerName: saved.ownerName || OWNER_NAME,
            owner: saved.owner !== undefined ? saved.owner : (global.owner || ''),
            channel: saved.channel || CHANNEL_URL,
            _customName: Boolean(saved.name),
            _customOwnerName: Boolean(saved.ownerName)
        };
    }
    return {
        name: BOT_TITLE,
        ownerName: OWNER_NAME,
        owner: global.owner || '',
        channel: CHANNEL_URL,
        _customName: false,
        _customOwnerName: false
    };
}

function setSessionBrandSafe(sessionId, patch) {
    const clean = normalizePhone(sessionId, sessionId);
    if (!clean) return getSessionBrandSafe(sessionId);
    try {
        const coreMod = require('./lib/core');
        if (coreMod) {
            const sc = coreMod.sessionModeKey(clean);
            if (patch?.name) coreMod.setSetting(sc, 'botName', patch.name);
            if (patch?.ownerName) coreMod.setSetting(sc, 'ownerName', patch.ownerName);
            if (typeof coreMod.setSessionBrand === 'function') {
                coreMod.setSessionBrand(clean, patch);
            }
        }
    } catch (_) {}
    if (!global.sessionBrands || typeof global.sessionBrands !== 'object') global.sessionBrands = {};
    global.sessionBrands[clean] = { ...(global.sessionBrands[clean] || {}), ...patch };
    const scope = `session:${clean}`;
    if (typeof global.setBotSetting === 'function') {
        const cur = (typeof global.getBotSetting === 'function' ? global.getBotSetting(scope, 'brand', {}) : {}) || {};
        global.setBotSetting(scope, 'brand', { ...cur, ...patch });
    }
    try {
        let raw = {};
        if (fs.existsSync(SETTINGS_FILE)) {
            raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {};
        }
        const fullKey = `${scope}:brand`;
        const cur = (raw[fullKey] && typeof raw[fullKey] === 'object') ? raw[fullKey] : {};
        raw[fullKey] = { ...cur, ...patch };
        fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
        fs.writeFileSync(SETTINGS_FILE, JSON.stringify(raw, null, 2));
    } catch (_) {}
    try {
        let bRaw = {};
        if (fs.existsSync(SESSION_BRANDS_FILE)) {
            bRaw = JSON.parse(fs.readFileSync(SESSION_BRANDS_FILE, 'utf8')) || {};
        }
        const bCur = (bRaw[clean] && typeof bRaw[clean] === 'object') ? bRaw[clean] : {};
        bRaw[clean] = { ...bCur, ...patch };
        fs.mkdirSync(path.dirname(SESSION_BRANDS_FILE), { recursive: true });
        fs.writeFileSync(SESSION_BRANDS_FILE, JSON.stringify(bRaw, null, 2));
    } catch (_) {}
    return getSessionBrandSafe(clean);
}

function createSimpleCacheStore(maxEntries = 1000) {
    const store = new Map();
    return {
        get(key) {
            return store.get(key);
        },
        set(key, val) {
            if (store.size >= maxEntries) {
                const oldest = store.keys().next().value;
                if (oldest !== undefined) store.delete(oldest);
            }
            store.set(key, val);
        },
        del(key) {
            store.delete(key);
        },
        flushAll() {
            store.clear();
        }
    };
}

// Self-healing Signal session recovery scoped to a specific session's isolated authDir
async function healBrokenSession(session, sock, jidOrSender, wipeCorruptFiles = false) {
    try {
        if (!session || !sock || !jidOrSender) return;
        const raw = String(jidOrSender);
        const userPart = raw.split('@')[0].split(':')[0].replace(/[^0-9A-Za-z._-]/g, '');
        if (!userPart) return;

        const now = Date.now();
        const prev = session.lastSessionHealAt.get(userPart) || 0;
        if (now - prev < 15000) return;
        session.lastSessionHealAt.set(userPart, now);

        if (wipeCorruptFiles && session.authDir && fs.existsSync(session.authDir)) {
            const files = fs.readdirSync(session.authDir);
            const clearedIds = {};
            let removed = 0;
            for (const f of files) {
                if (f.startsWith(`session-${userPart}`) && f.endsWith('.json')) {
                    const sessionKey = f.slice('session-'.length, -'.json'.length);
                    clearedIds[sessionKey] = null;
                    try {
                        fs.unlinkSync(path.join(session.authDir, f));
                        removed++;
                    } catch (_) {}
                }
            }
            if (Object.keys(clearedIds).length > 0 && typeof sock?.authState?.keys?.set === 'function') {
                try {
                    await sock.authState.keys.set({ session: clearedIds });
                } catch (_) {}
            }
            if (removed > 0) {
                console.log(`[SIGNAL-HEAL][${session.id}] Cleared ${removed} stale session file(s) for ${userPart}`);
            }
        }

        if (typeof sock.assertSessions === 'function') {
            await sock.assertSessions([raw], true);
            console.log(`[SIGNAL-HEAL][${session.id}] Refreshed Signal session for ${raw}`);
        }
    } catch (err) {
        console.warn(`[SIGNAL-HEAL][${session?.id || '?'}] Session refresh warning:`, err?.message || err);
    }
}

function createBaileysLogger(session) {
    const base = P({ level: 'error' });
    const inspectLogArgs = (args) => {
        try {
            const first = args[0];
            const msg = typeof first === 'string' ? first : (first?.err?.message || first?.msg || '');
            if (/Over 2000 messages into the future|No matching sessions found|Bad MAC/i.test(String(msg))) {
                const target = first?.sender || first?.key?.participant || first?.key?.remoteJid || session?.sock?.user?.id;
                if (target && session?.sock) {
                    healBrokenSession(session, session.sock, target, true);
                }
            }
        } catch (_) {}
    };
    const wrap = (logger) => ({
        level: logger.level,
        trace: (...a) => logger.trace(...a),
        debug: (...a) => logger.debug(...a),
        info: (...a) => logger.info(...a),
        warn: (...a) => { inspectLogArgs(a); return logger.warn(...a); },
        error: (...a) => { inspectLogArgs(a); return logger.error(...a); },
        fatal: (...a) => { inspectLogArgs(a); return logger.fatal(...a); },
        child: (bindings) => wrap(logger.child(bindings))
    });
    return wrap(base);
}

const botState = {
    prefix: '.',
    isPublic: true,
    owners: [],
    autovv: true,
    autostatusview: true,
    autostatuslike: true,
    antistatus: true
};

const botStats = {
    messages: {
        total: 0,
        received: 0,
        sent: 0
    },
    viewOnce: {
        total: 0,
        saved: 0,
        failed: 0,
        photos: 0,
        videos: 0,
        voices: 0
    },
    recentViewOnce: []
};

function loadBotState() {
    try {
        if (!fs.existsSync(STATE_FILE)) return;
        const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        Object.assign(botState, raw);
        if (!Array.isArray(botState.owners)) {
            botState.owners = [];
        }
        if (typeof botState.autovv !== 'boolean') botState.autovv = true;
        if (typeof botState.autostatusview !== 'boolean') botState.autostatusview = true;
        if (typeof botState.autostatuslike !== 'boolean') botState.autostatuslike = true;
        if (typeof botState.antistatus !== 'boolean') botState.antistatus = true;
    } catch (_) {}
}

function saveBotState() {
    try {
        fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
        fs.writeFileSync(STATE_FILE, JSON.stringify(botState, null, 2));
    } catch (_) {}
}

global.botState = botState;
global.saveBotState = saveBotState;

function loadBotStats() {
    try {
        if (!fs.existsSync(STATS_FILE)) return;
        const raw = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
        if (raw?.messages) Object.assign(botStats.messages, raw.messages);
        if (raw?.viewOnce) Object.assign(botStats.viewOnce, raw.viewOnce);
        if (Array.isArray(raw?.recentViewOnce)) {
            botStats.recentViewOnce = raw.recentViewOnce.slice(0, 25);
        }
        if (raw?.statusStats && typeof raw.statusStats === 'object') {
            Object.assign(statusStats, raw.statusStats);
        }
    } catch (_) {}
}

let statsSaveTimeout = null;
function scheduleSaveBotStats() {
    if (statsSaveTimeout) return;
    statsSaveTimeout = setTimeout(() => {
        statsSaveTimeout = null;
        try {
            fs.mkdirSync(path.dirname(STATS_FILE), { recursive: true });
            fs.writeFileSync(STATS_FILE, JSON.stringify({ ...botStats, statusStats }, null, 2));
        } catch (_) {}
    }, 1500);
}

loadBotState();
loadBotStats();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function logErr(tag, err) {
    console.error(`[${tag}]`, err?.message || err);
}

function normalizePhone(raw, fallback = '') {
    let digits = String(raw || '').replace(/[^0-9]/g, '');
    if (!digits && fallback) digits = String(fallback).replace(/[^0-9]/g, '');
    if (digits.startsWith('0') && digits.length === 11) {
        return '92' + digits.slice(1);
    }
    if (digits.length === 10 && digits.startsWith('3')) {
        return '92' + digits;
    }
    return digits;
}

function sanitizeSessionId(rawId) {
    return String(rawId || '').replace(/[^0-9A-Za-z._-]/g, '');
}

function jidToNumber(jid = '') {
    return String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function formatDetailedUptime(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${days}d ${hrs}h ${mins}m ${secs}s`;
}

// =====================================================================
// DISK & FOLDER STORAGE METRICS HELPERS
// =====================================================================
function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (b >= 1024 ** 3) return `${(b / (1024 ** 3)).toFixed(2)} GB`;
    if (b >= 1024 ** 2) return `${(b / (1024 ** 2)).toFixed(2)} MB`;
    if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${b} B`;
}

function getDiskStatsSafe() {
    try {
        if (typeof fs.statfsSync === 'function') {
            const st = fs.statfsSync(__dirname);
            const blockSize = Number(st.bsize || st.frsize || 4096);
            const totalBytes = Number(st.blocks || 0) * blockSize;
            const freeBytes = Number(st.bavail ?? st.bfree ?? 0) * blockSize;
            const usedBytes = Math.max(0, totalBytes - freeBytes);
            return {
                supported: true,
                totalBytes,
                freeBytes,
                usedBytes,
                totalMB: Number((totalBytes / (1024 ** 2)).toFixed(1)),
                freeMB: Number((freeBytes / (1024 ** 2)).toFixed(1)),
                usedMB: Number((usedBytes / (1024 ** 2)).toFixed(1)),
                totalGB: Number((totalBytes / (1024 ** 3)).toFixed(2)),
                freeGB: Number((freeBytes / (1024 ** 3)).toFixed(2)),
                usedGB: Number((usedBytes / (1024 ** 3)).toFixed(2)),
                usedPercent: totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0,
                totalFormatted: formatBytes(totalBytes),
                freeFormatted: formatBytes(freeBytes),
                usedFormatted: formatBytes(usedBytes)
            };
        }
    } catch (_) {}
    return {
        supported: false,
        totalBytes: 0,
        freeBytes: 0,
        usedBytes: 0,
        totalMB: 0,
        freeMB: 0,
        usedMB: 0,
        totalGB: 0,
        freeGB: 0,
        usedGB: 0,
        usedPercent: 0,
        totalFormatted: 'N/A',
        freeFormatted: 'N/A',
        usedFormatted: 'N/A'
    };
}

function getFolderStatsSafe(dirPath) {
    let totalBytes = 0;
    let fileCount = 0;
    const walk = (p) => {
        try {
            if (!fs.existsSync(p)) return;
            const entries = fs.readdirSync(p, { withFileTypes: true });
            for (const entry of entries) {
                const full = path.join(p, entry.name);
                if (entry.isDirectory()) {
                    walk(full);
                } else if (entry.isFile()) {
                    fileCount += 1;
                    try {
                        totalBytes += fs.statSync(full).size;
                    } catch (_) {}
                }
            }
        } catch (_) {}
    };
    walk(dirPath);
    return {
        exists: fs.existsSync(dirPath),
        fileCount,
        sizeBytes: totalBytes,
        sizeMB: Number((totalBytes / (1024 ** 2)).toFixed(2)),
        sizeFormatted: formatBytes(totalBytes)
    };
}

// =====================================================================
// MULTI-SESSION MANAGER (MANUAL PAIRING ONLY)
// SECTION 1: PAIRING SECTION (Unregistered Only -> Ubuntu/Chrome Pairing)
// SECTION 2: ANDROID SECTION (Registered Only -> Connected + VV)
// =====================================================================
const SessionManager = (() => {
    const LATEST_CHROME_VERSION = '136.0.7103.93';

    const CHROME_PAIRING_IDENTITY = {
        section: 'CHROME_PAIR',
        platform: 'Ubuntu',
        osName: 'Ubuntu Linux',
        osVersion: '20.0.04',
        clientName: 'Google Chrome',
        clientVersion: LATEST_CHROME_VERSION,
        browser: ['Ubuntu', 'Chrome', '20.0.04'],
        label: 'Section 1: Chrome Pairing (Ubuntu/Chrome)'
    };

    const ANDROID_MAIN_IDENTITY = {
        section: 'ANDROID',
        platform: 'Android',
        osName: 'Android',
        osVersion: '14',
        clientName: 'Google Chrome',
        clientVersion: LATEST_CHROME_VERSION,
        browser: ['Android', 'Chrome', LATEST_CHROME_VERSION],
        label: `Section 2: Android Main (${LATEST_CHROME_VERSION})`
    };

    const sessions = new Map();

    function syncShadowSession(session) {
        try {
            if (!session) return;
            const key = normalizePhone(session.id, session.phone || session.id);
            if (!key) return;
            if (session.sock && session.currentSessionSection === 'ANDROID' && session.connectionStatus === 'open') {
                global.shadowSessions.set(key, session.sock);
            } else {
                const existing = global.shadowSessions.get(key);
                if (!existing || existing === session.sock || session.connectionStatus === 'close') {
                    global.shadowSessions.delete(key);
                }
            }
        } catch (_) {}
    }

    function createSessionInstance(rawSessionId) {
        const cleanId = sanitizeSessionId(normalizePhone(rawSessionId, rawSessionId));
        if (!cleanId) {
            throw new Error('Invalid session ID / phone number.');
        }
        if (sessions.has(cleanId)) {
            return sessions.get(cleanId);
        }

        const authDir = path.join(PAIR_SESSIONS_DIR, cleanId);
        const instance = {
            id: cleanId,
            phone: cleanId,
            authDir,
            sock: null,
            connectionStatus: 'idle',
            currentSessionSection: isSessionRegistered(null, authDir) ? 'ANDROID' : 'CHROME_PAIR',
            latestPairingCode: '',
            isStarting: false,
            pairingRequested: false,
            reconnectTimer: null,
            consecutive401Count: 0,
            consecutive405Count: 0,
            useWebBrowserFallback: false,
            pendingPairWaiter: null,
            connectedAt: null,
            pdoRequestedIds: new Set(),
            seenStatusIds: new Set(),
            lastSessionHealAt: new Map(),
            rawStanzaInfo: new Map(),
            messageCache: new Map(),
            msgRetryCounterCache: createSimpleCacheStore(1000),
            stats: {
                messages: { total: 0, received: 0, sent: 0 }
            }
        };

        sessions.set(cleanId, instance);
        return instance;
    }

    function getSession(sessionId) {
        const cleanId = sanitizeSessionId(normalizePhone(sessionId, sessionId));
        return sessions.get(cleanId) || null;
    }

    function getAllSessions() {
        return Array.from(sessions.values());
    }

    function getActiveIdentity(sectionMode = 'CHROME_PAIR') {
        return sectionMode === 'ANDROID'
            ? ANDROID_MAIN_IDENTITY
            : CHROME_PAIRING_IDENTITY;
    }

    function resolvePairingBrowser(baileysModule) {
        if (typeof baileysModule?.Browsers?.ubuntu === 'function') {
            try {
                const tuple = baileysModule.Browsers.ubuntu('Chrome');
                if (Array.isArray(tuple) && tuple.length === 3) return tuple;
            } catch (_) {}
        }
        if (typeof baileysModule?.Browsers?.macOS === 'function') {
            try {
                const tuple = baileysModule.Browsers.macOS('Chrome');
                if (Array.isArray(tuple) && tuple.length === 3) return tuple;
            } catch (_) {}
        }
        return CHROME_PAIRING_IDENTITY.browser;
    }

    function resolveAndroidMainBrowser(baileysModule) {
        if (typeof baileysModule?.Browsers?.android === 'function') {
            try {
                const tuple = baileysModule.Browsers.android('Chrome');
                if (Array.isArray(tuple) && tuple.length === 3) return tuple;
            } catch (_) {}
        }
        return ANDROID_MAIN_IDENTITY.browser;
    }

    function isSessionRegistered(state, authDir = null) {
        if (state?.creds?.registered) return true;
        if (!authDir) return false;
        try {
            const credsPath = path.join(authDir, 'creds.json');
            if (fs.existsSync(credsPath)) {
                const data = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
                return Boolean(data?.registered);
            }
        } catch (_) {}
        return false;
    }

    async function fetchLiveWaWebRevision() {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 7000);
            try {
                const res = await fetch('https://web.whatsapp.com/sw.js', {
                    signal: controller.signal,
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
                    }
                });
                const text = await res.text();
                const m = text.match(/client_revision["']?\s*[:=]\s*(\d{8,12})/i) || text.match(/2\.3000\.(\d{8,12})/);
                if (m && m[1]) {
                    const rev = Number(m[1]);
                    if (Number.isFinite(rev) && rev > 1000000000) {
                        return [2, 3000, rev];
                    }
                }
            } finally {
                clearTimeout(timer);
            }
        } catch (_) {}
        return null;
    }

    async function resolveLatestWaVersion(baileysModule, forceRefresh = false) {
        const now = Date.now();
        if (!forceRefresh && lastWaVersionFetchAt && (now - lastWaVersionFetchAt) < 10 * 60 * 1000) {
            return { version: latestWaVersion, isLatest: true };
        }
        if (typeof baileysModule?.fetchLatestWaWebVersion === 'function') {
            try {
                const live = await baileysModule.fetchLatestWaWebVersion({});
                if (Array.isArray(live?.version) && live.version.length === 3) {
                    latestWaVersion = live.version;
                    lastWaVersionFetchAt = now;
                    return live;
                }
            } catch (_) {}
        }
        const swVer = await fetchLiveWaWebRevision();
        if (swVer) {
            latestWaVersion = swVer;
            lastWaVersionFetchAt = now;
            return { version: swVer, isLatest: true };
        }
        if (typeof baileysModule?.fetchLatestBaileysVersion === 'function') {
            try {
                const fetched = await baileysModule.fetchLatestBaileysVersion();
                if (Array.isArray(fetched?.version) && fetched.version.length === 3) {
                    if (fetched.version[2] >= latestWaVersion[2]) {
                        latestWaVersion = fetched.version;
                    }
                    lastWaVersionFetchAt = now;
                    return { version: latestWaVersion, isLatest: Boolean(fetched?.isLatest) };
                }
            } catch (_) {}
        }
        return { version: latestWaVersion, isLatest: false };
    }

    function buildAuthConfig(baileysModule, state, sectionMode) {
        if (sectionMode === 'CHROME_PAIR') {
            return state;
        }
        if (
            typeof baileysModule?.makeCacheableSignalKeyStore === 'function' &&
            state?.creds &&
            state?.keys
        ) {
            return {
                creds: state.creds,
                keys: baileysModule.makeCacheableSignalKeyStore(state.keys, P({ level: 'silent' }))
            };
        }
        return state;
    }

    function getSocketConfig(baileysModule, version, authConfig, getMessageFn, sectionMode, markOnline = true, session = null) {
        const logger = createBaileysLogger(session);
        if (sectionMode === 'CHROME_PAIR') {
            const pairBrowser = resolvePairingBrowser(baileysModule);
            return {
                version,
                auth: authConfig,
                logger,
                printQRInTerminal: false,
                browser: pairBrowser,
                markOnlineOnConnect: false,
                syncFullHistory: false,
                generateHighQualityLinkPreview: false,
                connectTimeoutMs: 60000,
                defaultQueryTimeoutMs: 60000,
                keepAliveIntervalMs: 20000
            };
        }

        return {
            version,
            auth: authConfig,
            logger,
            printQRInTerminal: false,
            browser: session?.useWebBrowserFallback ? resolvePairingBrowser(baileysModule) : resolveAndroidMainBrowser(baileysModule),
            markOnlineOnConnect: Boolean(markOnline),
            emitOwnEvents: true,
            syncFullHistory: false,
            generateHighQualityLinkPreview: false,
            connectTimeoutMs: 60000,
            defaultQueryTimeoutMs: 60000,
            keepAliveIntervalMs: 20000,
            retryRequestDelayMs: 500,
            msgRetryCounterCache: session ? session.msgRetryCounterCache : createSimpleCacheStore(1000),
            getMessage: getMessageFn
        };
    }

    function ensureSessionDirs(session = null) {
        try {
            if (!fs.existsSync(PAIR_SESSIONS_DIR)) {
                fs.mkdirSync(PAIR_SESSIONS_DIR, { recursive: true });
            }
            if (session?.authDir && !fs.existsSync(session.authDir)) {
                fs.mkdirSync(session.authDir, { recursive: true });
            }
        } catch (err) {
            console.error('[SESSION] Failed creating session directories:', err?.message || err);
        }
    }

    function wipeSessionAuthDir(session) {
        try {
            if (session?.authDir && fs.existsSync(session.authDir)) {
                fs.rmSync(session.authDir, { recursive: true, force: true });
            }
            ensureSessionDirs(session);
            return true;
        } catch (err) {
            console.error(`[SESSION][${session?.id || '?'}] Failed wiping auth dir:`, err?.message || err);
            return false;
        }
    }

    function resetStaleSessionIfEnabled() {
        if (!RESET_OLD_SESSION) return false;
        try {
            if (fs.existsSync(LEGACY_AUTH_DIR)) {
                fs.rmSync(LEGACY_AUTH_DIR, { recursive: true, force: true });
            }
            if (fs.existsSync(PAIR_SESSIONS_DIR)) {
                fs.rmSync(PAIR_SESSIONS_DIR, { recursive: true, force: true });
            }
            ensureSessionDirs();
            console.log('[SESSION] RESET_OLD_SESSION=true -> Wiped stale session directories.');
            return true;
        } catch (err) {
            console.error('[SESSION] Session reset failed:', err?.message || err);
            return false;
        }
    }

    function migrateLegacyAuthIfPresent() {
        try {
            const legacyCredsPath = path.join(LEGACY_AUTH_DIR, 'creds.json');
            if (!fs.existsSync(legacyCredsPath)) return;
            const creds = JSON.parse(fs.readFileSync(legacyCredsPath, 'utf8'));
            if (!creds?.registered) return;

            const legacyId = sanitizeSessionId(jidToNumber(creds?.me?.id || ''));
            if (!legacyId) return;

            const targetDir = path.join(PAIR_SESSIONS_DIR, legacyId);
            if (!fs.existsSync(path.join(targetDir, 'creds.json'))) {
                fs.mkdirSync(targetDir, { recursive: true });
                fs.cpSync(LEGACY_AUTH_DIR, targetDir, { recursive: true });
                console.log(`[SESSION] Migrated legacy auth_info -> pair_sessions/${legacyId}`);
            }
        } catch (err) {
            console.warn('[SESSION] Legacy auth migration warning:', err?.message || err);
        }
    }

    function discoverStoredSessionIds() {
        ensureSessionDirs();
        migrateLegacyAuthIfPresent();
        const ids = [];
        try {
            const entries = fs.readdirSync(PAIR_SESSIONS_DIR, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                const dirPath = path.join(PAIR_SESSIONS_DIR, entry.name);
                if (isSessionRegistered(null, dirPath)) {
                    ids.push(entry.name);
                }
            }
        } catch (err) {
            console.error('[SESSION] Failed scanning pair_sessions:', err?.message || err);
        }
        return ids;
    }

    function getSessionStats(session) {
        const active = getActiveIdentity(session?.currentSessionSection || 'CHROME_PAIR');
        const authFiles = session?.authDir && fs.existsSync(session.authDir)
            ? fs.readdirSync(session.authDir).length
            : 0;
        const pairFolders = fs.existsSync(PAIR_SESSIONS_DIR)
            ? fs.readdirSync(PAIR_SESSIONS_DIR).length
            : 0;
        const registered = isSessionRegistered(null, session?.authDir);
        const sBrand = getSessionBrandSafe(session?.id || session?.phone || '');
        const sAutovv = Boolean(getSessionSetting(session?.id || '', 'autovv', botState.autovv));
        return {
            sessionId: session?.id || '',
            phone: session?.phone || '',
            botName: sBrand.name,
            ownerName: sBrand.ownerName,
            autovv: sAutovv,
            connectedNumber: session?.sock?.user?.id ? jidToNumber(session.sock.user.id) : '',
            connectedName: session?.sock?.user?.name || session?.sock?.user?.verifiedName || '',
            section: active.section,
            platform: active.platform,
            osName: active.osName,
            osVersion: active.osVersion,
            clientName: active.clientName,
            clientVersion: active.clientVersion,
            browser: active.browser,
            label: active.label,
            registered,
            authFiles,
            pairFolders,
            status: session?.connectionStatus || 'idle',
            pairingCode: session?.latestPairingCode || '',
            cacheCount: session?.messageCache ? session.messageCache.size : 0,
            uptime: session?.connectedAt ? formatDetailedUptime(Date.now() - session.connectedAt) : '-',
            messages: session?.stats?.messages ? { ...session.stats.messages } : { total: 0, received: 0, sent: 0 }
        };
    }

    async function requestPrimaryPairingCode(session, sock, targetNumber) {
        if (session.currentSessionSection !== 'CHROME_PAIR') {
            throw new Error('Pairing is disabled in Android Main Section.');
        }
        const cleanNumber = normalizePhone(targetNumber, session.phone).replace(/[^0-9]/g, '');
        if (!cleanNumber || cleanNumber.length < 10) {
            throw new Error('Invalid phone number for pairing.');
        }
        if (sock?.authState?.creds?.registered) {
            throw new Error('Session is already registered.');
        }
        console.log(`[CHROME-PAIR][${session.id}] Requesting pairing code for ${cleanNumber} (WA ${latestWaVersion.join('.')})...`);
        const rawCode = await sock.requestPairingCode(cleanNumber);
        const formatted = String(rawCode || '').trim();
        if (!formatted) {
            throw new Error('Empty pairing code returned by WhatsApp servers.');
        }
        session.phone = cleanNumber;
        session.latestPairingCode = formatted;
        console.log('====================================================');
        console.log(`[CHROME-PAIR][${session.id}] Manual Pairing Code (${cleanNumber}): ${formatted}`);
        console.log('====================================================');
        return { sessionId: session.id, phone: cleanNumber, code: formatted };
    }

    // Manual pairing ONLY — requires explicit valid phone number
    async function requestOnDemandPairingCode(rawPhone, branding = {}) {
        const target = normalizePhone(rawPhone, '');
        if (!target || target.length < 10 || target.length > 15) {
            throw new Error('Valid phone number likhein with country code (e.g. 923001234567)');
        }

        const cleanBotName = String(branding?.botName || '').trim().slice(0, 60);
        const cleanOwnerName = String(branding?.ownerName || '').trim().slice(0, 60);
        const brandPatch = {};
        if (cleanBotName) brandPatch.name = cleanBotName;
        if (cleanOwnerName) brandPatch.ownerName = cleanOwnerName;
        const existingBrand = getSessionBrandSafe(target);
        if (!existingBrand.owner) brandPatch.owner = target;
        if (Object.keys(brandPatch).length > 0) {
            setSessionBrandSafe(target, brandPatch);
        }

        const session = createSessionInstance(target);

        if (session.pendingPairWaiter) {
            try {
                clearTimeout(session.pendingPairWaiter.timer);
                session.pendingPairWaiter.reject(new Error('Superseded by a new pairing request'));
            } catch (_) {}
            session.pendingPairWaiter = null;
        }

        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }

        if (session.sock) {
            manualCloseSocks.add(session.sock);
            try { session.sock.end(new Error('Switching this session to Pairing Section')); } catch (_) {}
            session.sock = null;
        }

        wipeSessionAuthDir(session);
        session.isStarting = false;
        session.pairingRequested = false;
        session.currentSessionSection = 'CHROME_PAIR';
        session.latestPairingCode = '';
        session.phone = target;
        session.connectedAt = null;
        session.consecutive401Count = 0;
        session.consecutive405Count = 0;
        session.useWebBrowserFallback = false;
        session.connectionStatus = 'connecting';
        syncShadowSession(session);

        console.log(`[CHROME-PAIR][${session.id}] Starting isolated Section 1 (Manual Pairing) for ${target}...`);

        return await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (session.pendingPairWaiter && session.pendingPairWaiter.timer === timer) {
                    session.pendingPairWaiter = null;
                    reject(new Error('Pairing code timeout — dobara try karein'));
                }
            }, 45000);

            session.pendingPairWaiter = {
                timer,
                resolve: (info) => {
                    clearTimeout(timer);
                    session.pendingPairWaiter = null;
                    resolve(info);
                },
                reject: (err) => {
                    clearTimeout(timer);
                    session.pendingPairWaiter = null;
                    reject(err);
                }
            };

            startSession(session);
        });
    }

    async function reconnectSession(rawSessionId) {
        const session = getSession(rawSessionId);
        if (!session) {
            throw new Error('Session not found.');
        }
        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }
        if (session.sock) {
            manualCloseSocks.add(session.sock);
            try { session.sock.end(new Error('Manual reconnect')); } catch (_) {}
            session.sock = null;
        }
        session.isStarting = false;
        session.pairingRequested = false;
        session.connectionStatus = 'connecting';
        syncShadowSession(session);
        startSession(session);
        return session.id;
    }

    async function logoutAndRemoveSession(rawSessionId) {
        const session = getSession(rawSessionId);
        if (!session) {
            throw new Error('Session not found.');
        }

        if (session.pendingPairWaiter) {
            try {
                clearTimeout(session.pendingPairWaiter.timer);
                session.pendingPairWaiter.reject(new Error('Session logged out'));
            } catch (_) {}
            session.pendingPairWaiter = null;
        }

        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }

        if (session.sock) {
            manualCloseSocks.add(session.sock);
            try {
                if (typeof session.sock.logout === 'function') {
                    await session.sock.logout().catch(() => {});
                }
            } catch (_) {}
            try { session.sock.end(new Error('Session removed by user')); } catch (_) {}
            session.sock = null;
        }

        session.isStarting = false;
        session.pairingRequested = false;
        session.connectionStatus = 'close';
        session.latestPairingCode = '';
        syncShadowSession(session);

        try {
            if (session.authDir && fs.existsSync(session.authDir)) {
                fs.rmSync(session.authDir, { recursive: true, force: true });
            }
        } catch (err) {
            console.warn(`[SESSION][${session.id}] Auth dir removal warning:`, err?.message || err);
        }

        sessions.delete(session.id);
        global.shadowSessions.delete(session.id);
        return true;
    }

    return {
        CHROME_PAIRING_IDENTITY,
        ANDROID_MAIN_IDENTITY,
        createSessionInstance,
        getSession,
        getAllSessions,
        getActiveIdentity,
        isSessionRegistered,
        resolveLatestWaVersion,
        buildAuthConfig,
        getSocketConfig,
        ensureSessionDirs,
        wipeSessionAuthDir,
        resetStaleSessionIfEnabled,
        discoverStoredSessionIds,
        getSessionStats,
        requestPrimaryPairingCode,
        requestOnDemandPairingCode,
        reconnectSession,
        logoutAndRemoveSession,
        syncShadowSession
    };
})();

global.SessionManager = SessionManager;

function clearGlobalSessionCaches() {
    if (statsSaveTimeout) {
        clearTimeout(statsSaveTimeout);
        statsSaveTimeout = null;
    }
    messageCache.clear();
    statusCache.clear();
    let sessionsCleared = 0;
    for (const s of SessionManager.getAllSessions()) {
        try {
            if (s.messageCache instanceof Map) s.messageCache.clear();
            if (s.pdoRequestedIds instanceof Set) s.pdoRequestedIds.clear();
            if (s.rawStanzaInfo instanceof Map) s.rawStanzaInfo.clear();
            if (s.msgRetryCounterCache && typeof s.msgRetryCounterCache.flushAll === 'function') {
                s.msgRetryCounterCache.flushAll();
            }
            s.stats.messages = { total: 0, received: 0, sent: 0 };
            sessionsCleared += 1;
        } catch (_) {}
    }

    botStats.messages = { total: 0, received: 0, sent: 0 };
    botStats.viewOnce = { total: 0, saved: 0, failed: 0, photos: 0, videos: 0, voices: 0 };
    botStats.recentViewOnce = [];
    statusStats.viewed = 0;
    statusStats.liked = 0;
    statusStats.cached = 0;
    statusStats.recovered = 0;
    statusStats.failed = 0;
    recentRecoveredStatuses.length = 0;

    if (fs.existsSync(STATS_FILE)) {
        try { fs.unlinkSync(STATS_FILE); } catch (_) {}
    }
    if (fs.existsSync(STATUS_MEDIA_DIR)) {
        for (const f of fs.readdirSync(STATUS_MEDIA_DIR)) {
            try { fs.unlinkSync(path.join(STATUS_MEDIA_DIR, f)); } catch (_) {}
        }
    }

    return { sessionsCleared };
}

global.clearGlobalSessionCaches = clearGlobalSessionCaches;

// =====================================================================
// AUTO STATUS VIEW / LIKE + ANTI-DELETE STATUS VAULT
// =====================================================================
function unwrapStatusMessage(msgObj) {
    let cur = msgObj || null;
    let guard = 0;
    while (cur && typeof cur === 'object' && guard < 12) {
        guard++;
        if (cur.ephemeralMessage?.message) { cur = cur.ephemeralMessage.message; continue; }
        if (cur.viewOnceMessage?.message) { cur = cur.viewOnceMessage.message; continue; }
        if (cur.viewOnceMessageV2?.message) { cur = cur.viewOnceMessageV2.message; continue; }
        if (cur.viewOnceMessageV2Extension?.message) { cur = cur.viewOnceMessageV2Extension.message; continue; }
        if (cur.documentWithCaptionMessage?.message) { cur = cur.documentWithCaptionMessage.message; continue; }
        if (cur.associatedChildMessage?.message) { cur = cur.associatedChildMessage.message; continue; }
        break;
    }
    return cur;
}

function getStatusMediaExt(kind, mimetype = '') {
    const mt = String(mimetype || '').toLowerCase();
    if (mt.includes('jpeg') || mt.includes('jpg')) return '.jpg';
    if (mt.includes('png')) return '.png';
    if (mt.includes('webp')) return '.webp';
    if (mt.includes('mp4')) return '.mp4';
    if (mt.includes('ogg') || mt.includes('opus')) return '.ogg';
    if (mt.includes('mp3') || mt.includes('mpeg')) return '.mp3';
    if (kind === 'image') return '.jpg';
    if (kind === 'video') return '.mp4';
    if (kind === 'audio') return '.ogg';
    return '.bin';
}

async function handleIncomingStatus(lib, session, sock, rawMsg) {
    try {
        if (!rawMsg?.key || rawMsg.key.remoteJid !== 'status@broadcast') return;
        if (rawMsg.key.fromMe) return;

        const participant = rawMsg.key.participant || rawMsg.key.participantAlt || rawMsg.participant || '';
        const participantAlt = rawMsg.key.participantAlt || '';
        const msgId = rawMsg.key.id;
        if (!msgId) return;

        const viewEnabled = Boolean(getSessionSetting(session.id, 'autostatusview', botState.autostatusview));
        const likeEnabled = Boolean(getSessionSetting(session.id, 'autostatuslike', botState.autostatuslike));
        const antiStatusEnabled = Boolean(getSessionSetting(session.id, 'antistatus', botState.antistatus));

        if (!(session.seenStatusIds instanceof Set)) session.seenStatusIds = new Set();
        const alreadyInteracted = session.seenStatusIds.has(msgId);
        if (!alreadyInteracted) {
            session.seenStatusIds.add(msgId);
            if (session.seenStatusIds.size > 600) {
                session.seenStatusIds.delete(session.seenStatusIds.values().next().value);
            }
        }

        // 1. Auto Status View
        if (viewEnabled && !alreadyInteracted) {
            let viewed = false;
            try {
                const viewKey = {
                    ...rawMsg.key,
                    remoteJid: 'status@broadcast',
                    id: msgId,
                    fromMe: false,
                    ...(participant ? { participant } : {})
                };
                if (typeof sock.readMessages === 'function') {
                    await sock.readMessages([viewKey]);
                    viewed = true;
                }
            } catch (_) {}
            if (!viewed && typeof sock.sendReceipt === 'function' && (participant || participantAlt)) {
                try {
                    await sock.sendReceipt('status@broadcast', participant || participantAlt, [msgId], 'read');
                    viewed = true;
                } catch (err) {
                    logErr(`STATUS-VIEW:${session.id}`, err);
                }
            }
            if (viewed) {
                statusStats.viewed += 1;
                scheduleSaveBotStats();
            }
        }

        // 2. Auto Status Like
        if (likeEnabled && !alreadyInteracted && (participant || participantAlt)) {
            try {
                const senderNum = jidToNumber(participantAlt || participant);
                const normalizedSender = senderNum ? `${senderNum}@s.whatsapp.net` : '';
                const ownNum = jidToNumber(sock?.user?.id || session?.phone || '');
                const normalizedOwn = ownNum ? `${ownNum}@s.whatsapp.net` : '';
                const jidList = Array.from(new Set([
                    participant,
                    participantAlt,
                    normalizedSender,
                    normalizedOwn
                ].filter(Boolean)));
                const reactKey = {
                    ...rawMsg.key,
                    remoteJid: 'status@broadcast',
                    id: msgId,
                    fromMe: false,
                    ...(participant ? { participant } : {})
                };
                await sock.sendMessage(
                    'status@broadcast',
                    { react: { text: '❤️', key: reactKey } },
                    { statusJidList: jidList }
                );
                statusStats.liked += 1;
                scheduleSaveBotStats();
            } catch (err) {
                logErr(`STATUS-LIKE:${session.id}`, err);
            }
        }

        // 3. Anti-Delete Status Cache (on arrival)
        if (!rawMsg.message) {
            requestResendIfEmpty(session, sock, rawMsg);
            return;
        }
        if (!antiStatusEnabled) return;
        if (statusCache.has(msgId)) return;

        const unwrapped = unwrapStatusMessage(rawMsg.message);
        if (!unwrapped || typeof unwrapped !== 'object') return;

        let kind = null;
        let mediaNode = null;
        if (unwrapped.imageMessage) { kind = 'image'; mediaNode = unwrapped.imageMessage; }
        else if (unwrapped.videoMessage || unwrapped.ptvMessage) { kind = 'video'; mediaNode = unwrapped.videoMessage || unwrapped.ptvMessage; }
        else if (unwrapped.audioMessage) { kind = 'audio'; mediaNode = unwrapped.audioMessage; }

        const text = unwrapped.conversation || unwrapped.extendedTextMessage?.text || '';
        const caption = mediaNode?.caption || '';
        const mimetype = mediaNode?.mimetype || '';
        const ptt = Boolean(mediaNode?.ptt);

        let mediaFile = null;
        if (kind && mediaNode && typeof lib?.downloadContentFromMessage === 'function') {
            try {
                const stream = await lib.downloadContentFromMessage(mediaNode, kind);
                const chunks = [];
                let total = 0;
                for await (const chunk of stream) {
                    chunks.push(chunk);
                    total += chunk.length;
                    if (total > 20 * 1024 * 1024) break;
                }
                if (total > 0 && total <= 20 * 1024 * 1024) {
                    fs.mkdirSync(STATUS_MEDIA_DIR, { recursive: true });
                    const ext = getStatusMediaExt(kind, mimetype);
                    const safeId = String(msgId).replace(/[^A-Za-z0-9._-]/g, '_');
                    const dest = path.join(STATUS_MEDIA_DIR, `status-${safeId}${ext}`);
                    fs.writeFileSync(dest, Buffer.concat(chunks));
                    mediaFile = dest;
                }
            } catch (err) {
                logErr(`STATUS-CACHE:${session.id}`, err);
            }
        }

        if (!kind && !text) return;

        while (statusCache.size >= MAX_STATUS_CACHE) {
            const oldestKey = statusCache.keys().next().value;
            if (!oldestKey) break;
            const old = statusCache.get(oldestKey);
            if (old?.mediaFile && fs.existsSync(old.mediaFile)) {
                try { fs.unlinkSync(old.mediaFile); } catch (_) {}
            }
            statusCache.delete(oldestKey);
        }

        statusCache.set(msgId, {
            id: msgId,
            sessionId: session.id,
            key: rawMsg.key,
            participant,
            senderNumber: jidToNumber(participantAlt || participant),
            pushName: rawMsg.pushName || '',
            timestamp: rawMsg.messageTimestamp ? Number(rawMsg.messageTimestamp) * 1000 : Date.now(),
            kind: kind || 'text',
            text,
            caption,
            mimetype,
            ptt,
            mediaFile,
            recovered: false
        });
        statusStats.cached += 1;
        scheduleSaveBotStats();
    } catch (err) {
        logErr(`STATUS-HANDLER:${session?.id || '?'}`, err);
    }
}

async function recoverDeletedStatus(session, sock, msgId, participantHint = '') {
    try {
        const antiStatusEnabled = Boolean(getSessionSetting(session?.id, 'antistatus', botState.antistatus));
        if (!antiStatusEnabled || !msgId) return;
        const cached = statusCache.get(msgId);
        if (!cached || cached.recovered) return;
        cached.recovered = true;

        const connectedNumber = jidToNumber(sock?.user?.id) || session.phone;
        if (!connectedNumber) return;
        const selfJid = `${connectedNumber}@s.whatsapp.net`;

        const senderJid = cached.participant || participantHint || '';
        const senderNum = cached.senderNumber || jidToNumber(senderJid) || 'Unknown';
        const timeStr = new Date(cached.timestamp || Date.now()).toLocaleString();
        const header =
            `🛡️ *ANTI-DELETE STATUS RECOVERED*\n` +
            `👤 *From:* @${senderNum}${cached.pushName ? ` (${cached.pushName})` : ''}\n` +
            `🕒 *Posted:* ${timeStr}`;

        const mentions = senderJid ? [senderJid] : [];

        if (cached.kind === 'text') {
            await sock.sendMessage(selfJid, {
                text: `${header}\n\n📝 *Status Text:*\n${cached.text}`,
                mentions
            });
        } else if (cached.mediaFile && fs.existsSync(cached.mediaFile)) {
            const buf = fs.readFileSync(cached.mediaFile);
            const fullCap = cached.caption ? `${header}\n\n💬 *Caption:* ${cached.caption}` : header;
            if (cached.kind === 'image') {
                await sock.sendMessage(selfJid, { image: buf, caption: fullCap, mentions });
            } else if (cached.kind === 'video') {
                await sock.sendMessage(selfJid, { video: buf, caption: fullCap, mimetype: cached.mimetype || 'video/mp4', mentions });
            } else if (cached.kind === 'audio') {
                await sock.sendMessage(selfJid, { text: fullCap, mentions });
                await sock.sendMessage(selfJid, {
                    audio: buf,
                    mimetype: cached.mimetype || 'audio/ogg; codecs=opus',
                    ptt: cached.ptt
                });
            }
        } else {
            statusStats.failed += 1;
            await sock.sendMessage(selfJid, {
                text: `${header}\n\n⚠️ Deleted ${cached.kind} status cache se read nahi ho saka.${cached.caption ? `\n💬 *Caption:* ${cached.caption}` : ''}`,
                mentions
            });
            scheduleSaveBotStats();
            return;
        }

        statusStats.recovered += 1;
        recentRecoveredStatuses.unshift({
            id: cached.id,
            sender: cached.pushName || senderNum,
            senderNumber: senderNum,
            kind: cached.kind,
            caption: cached.caption || cached.text || '',
            time: Date.now(),
            mediaUrl: cached.mediaFile ? `/api/media/status/${encodeURIComponent(path.basename(cached.mediaFile))}` : ''
        });
        if (recentRecoveredStatuses.length > 30) recentRecoveredStatuses.length = 30;
        scheduleSaveBotStats();
        console.log(`[ANTI-STATUS][${session.id}] Recovered deleted ${cached.kind} status from ${senderNum} -> ${connectedNumber}`);
    } catch (err) {
        statusStats.failed += 1;
        logErr(`ANTI-STATUS:${session?.id || '?'}`, err);
    }
}

// =====================================================================
// VIEW-ONCE & MESSAGE STATS TRACKER
// =====================================================================
function inspectViewOnceMessage(rawMsg) {
    if (!rawMsg?.message) return null;

    let current = rawMsg.message;
    let isViewOnce = false;
    let guard = 0;

    while (current && typeof current === 'object' && guard < 12) {
        guard++;
        if (current.viewOnceMessage?.message) {
            isViewOnce = true;
            current = current.viewOnceMessage.message;
            continue;
        }
        if (current.viewOnceMessageV2?.message) {
            isViewOnce = true;
            current = current.viewOnceMessageV2.message;
            continue;
        }
        if (current.viewOnceMessageV2Extension?.message) {
            isViewOnce = true;
            current = current.viewOnceMessageV2Extension.message;
            continue;
        }
        if (current.ephemeralMessage?.message) {
            current = current.ephemeralMessage.message;
            continue;
        }
        if (current.deviceSentMessage?.message) {
            current = current.deviceSentMessage.message;
            continue;
        }
        if (current.editedMessage?.message?.protocolMessage?.editedMessage) {
            current = current.editedMessage.message.protocolMessage.editedMessage;
            continue;
        }
        if (current.editedMessage?.message) {
            current = current.editedMessage.message;
            continue;
        }
        if (current.associatedChildMessage?.message) {
            current = current.associatedChildMessage.message;
            continue;
        }
        if (current.botInvokeMessage?.message) {
            current = current.botInvokeMessage.message;
            continue;
        }
        if (current.groupStatusMentionMessage?.message) {
            current = current.groupStatusMentionMessage.message;
            continue;
        }
        if (current.futureProofMessage?.message) {
            current = current.futureProofMessage.message;
            continue;
        }
        if (current.documentWithCaptionMessage?.message) {
            current = current.documentWithCaptionMessage.message;
            continue;
        }
        break;
    }

    if (!current || typeof current !== 'object') return null;

    let mediaType = null;
    let mediaNode = null;

    if (current.imageMessage) {
        mediaNode = current.imageMessage;
        mediaType = 'photo';
        if (mediaNode.viewOnce) isViewOnce = true;
    } else if (current.videoMessage || current.ptvMessage) {
        mediaNode = current.videoMessage || current.ptvMessage;
        mediaType = 'video';
        if (mediaNode.viewOnce) isViewOnce = true;
    } else if (current.audioMessage) {
        mediaNode = current.audioMessage;
        mediaType = 'voice';
        if (mediaNode.viewOnce) isViewOnce = true;
    }

    if (!isViewOnce || !mediaType) return null;

    const hasMediaPayload = Boolean(
        mediaNode?.mediaKey || mediaNode?.url || mediaNode?.directPath
    );

    return {
        mediaType,
        saved: hasMediaPayload
    };
}

function recordMessageStats(rawMsg, session = null) {
    if (!rawMsg?.key?.id || !rawMsg?.message) return;

    botStats.messages.total += 1;
    if (session?.stats?.messages) session.stats.messages.total += 1;

    if (rawMsg.key.fromMe) {
        botStats.messages.sent += 1;
        if (session?.stats?.messages) session.stats.messages.sent += 1;
    } else {
        botStats.messages.received += 1;
        if (session?.stats?.messages) session.stats.messages.received += 1;
    }

    const vvInfo = inspectViewOnceMessage(rawMsg);
    if (vvInfo) {
        botStats.viewOnce.total += 1;
        if (vvInfo.mediaType === 'photo') botStats.viewOnce.photos += 1;
        else if (vvInfo.mediaType === 'video') botStats.viewOnce.videos += 1;
        else if (vvInfo.mediaType === 'voice') botStats.viewOnce.voices += 1;

        if (vvInfo.saved) {
            botStats.viewOnce.saved += 1;
        } else {
            botStats.viewOnce.failed += 1;
        }

        const senderNum = jidToNumber(
            rawMsg.key.fromMe
                ? (session?.sock?.user?.id || session?.phone || '')
                : (rawMsg.key.participant || rawMsg.key.remoteJid || '')
        );

        botStats.recentViewOnce.unshift({
            id: rawMsg.key.id,
            sessionId: session?.id || '',
            sender: rawMsg.pushName || senderNum || 'Unknown',
            chatType: String(rawMsg.key.remoteJid || '').endsWith('@g.us') ? 'Group' : 'Private',
            mediaType: vvInfo.mediaType,
            status: vvInfo.saved ? 'Saved' : 'Not Saved',
            time: new Date().toISOString()
        });
        if (botStats.recentViewOnce.length > 25) {
            botStats.recentViewOnce.length = 25;
        }
    }

    scheduleSaveBotStats();
}

function getCombinedStatsPayload(requestedSessionId = '') {
    let externalVv = null;
    if (typeof getExternalVvStats === 'function') {
        try {
            externalVv = getExternalVvStats();
        } catch (_) {}
    }

    let vvVault = [];
    try {
        vvVault = listViewOnceVault();
    } catch (_) { vvVault = []; }

    const vvMap = new Map();
    for (const item of vvVault) {
        if (item?.id) vvMap.set(item.id, item);
    }
    for (const r of (botStats.recentViewOnce || [])) {
        if (r?.id && !vvMap.has(r.id)) {
            vvMap.set(r.id, {
                id: r.id,
                sessionId: r.sessionId || '',
                sender: r.sender || 'Unknown',
                chatType: r.chatType || 'Private',
                direction: r.direction || 'incoming',
                mediaType: r.mediaType || 'photo',
                caption: '',
                time: r.time ? new Date(r.time).getTime() : Date.now(),
                mediaUrl: '',
                downloadUrl: '',
                status: r.status || 'Not Saved'
            });
        }
    }
    const mergedVvVault = Array.from(vvMap.values()).sort((a, b) => (b.time || 0) - (a.time || 0));

    let adVault = [];
    try {
        adVault = listAntiDeleteVault();
    } catch (_) { adVault = []; }

    const adStats = global.antiDeleteStats || {
        total: adVault.length,
        text: 0,
        photo: 0,
        video: 0,
        voice: 0,
        document: 0,
        sticker: 0
    };

    const realSaved = externalVv?.stats?.saved;
    const realFailed = externalVv?.stats?.failed;

    const allSessions = SessionManager.getAllSessions();
    const sessionSummaries = allSessions.map((s) => SessionManager.getSessionStats(s));
    const activeCount = sessionSummaries.filter((s) => s.status === 'open').length;
    const pairingCount = sessionSummaries.filter((s) => s.section === 'CHROME_PAIR' && s.status !== 'open').length;
    const disconnectedCount = sessionSummaries.filter((s) => s.status === 'close' || s.status === 'idle').length;

    let focusSession = requestedSessionId ? SessionManager.getSession(requestedSessionId) : null;
    if (!focusSession) {
        focusSession =
            allSessions.find((s) => s.connectionStatus === 'open') ||
            allSessions.find((s) => s.latestPairingCode) ||
            allSessions[0] ||
            null;
    }

    const focusStats = focusSession
        ? SessionManager.getSessionStats(focusSession)
        : {
            sessionId: '',
            phone: '',
            connectedNumber: '',
            section: 'IDLE',
            label: 'Manual Pairing Ready (No Default Session)',
            browser: SessionManager.CHROME_PAIRING_IDENTITY.browser,
            registered: false,
            authFiles: 0,
            pairFolders: sessionSummaries.length,
            status: 'idle',
            pairingCode: ''
        };

    const mem = process.memoryUsage();
    const disk = getDiskStatsSafe();
    const storage = {
        pairSessions: getFolderStatsSafe(PAIR_SESSIONS_DIR),
        vvMedia: getFolderStatsSafe(VV_MEDIA_DIR),
        antideleteMedia: getFolderStatsSafe(ANTIDELETE_MEDIA_DIR),
        statusMedia: getFolderStatsSafe(STATUS_MEDIA_DIR)
    };

    return {
        botTitle: BOT_TITLE,
        ownerName: OWNER_NAME,
        baileysPkg: BAILEYS_PKG,
        waVersion: latestWaVersion.join('.'),
        manualPairingOnly: true,
        totalSessions: sessionSummaries.length,
        activeSessions: activeCount,
        pairingSessions: pairingCount,
        disconnectedSessions: disconnectedCount,
        primarySessionId: focusStats.sessionId,
        sessions: sessionSummaries,
        sessionSection: focusStats.section,
        sessionType: focusStats.label,
        sessionStats: focusStats,
        browser: focusStats.browser,
        connectionStatus: focusStats.status,
        connectedNumber: focusStats.connectedNumber,
        pairingCode: focusStats.pairingCode,
        pairingNumber: focusStats.phone || '',
        uptime: formatDetailedUptime(Date.now() - BOT_START_TIME),
        uptimeSeconds: Math.floor((Date.now() - BOT_START_TIME) / 1000),
        ramMB: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
        system: {
            platform: process.platform,
            arch: process.arch,
            nodeVersion: process.version,
            pid: process.pid,
            heapUsedMB: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
            heapTotalMB: Number((mem.heapTotal / 1024 / 1024).toFixed(1)),
            rssMB: Number((mem.rss / 1024 / 1024).toFixed(1))
        },
        disk,
        storage,
        cacheCount: messageCache.size,
        cacheLimit: MAX_GLOBAL_CACHE_ITEMS,
        messages: { ...botStats.messages },
        statusSettings: {
            autovv: Boolean(botState.autovv),
            autostatusview: Boolean(botState.autostatusview),
            autostatuslike: Boolean(botState.autostatuslike),
            antistatus: Boolean(botState.antistatus)
        },
        statusVault: {
            ...statusStats,
            cachedInMemory: statusCache.size,
            recentRecovered: recentRecoveredStatuses.slice(0, 15)
        },
        viewOnce: {
            ...botStats.viewOnce,
            saved: typeof realSaved === 'number' ? realSaved : botStats.viewOnce.saved,
            failed: typeof realFailed === 'number' ? realFailed : botStats.viewOnce.failed,
            diskFiles: externalVv?.totalFiles ?? null,
            externalCacheCount: externalVv?.cachedCount ?? null
        },
        antiDelete: { ...adStats },
        recentViewOnce: botStats.recentViewOnce.slice(0, 15),
        viewOnceVault: mergedVvVault,
        antiDeleteVault: adVault
    };
}

// =====================================================================
// SMSG NORMALIZER FOR commands.js & vv.js
// =====================================================================
function getContentTypeSafe(lib, msgObj) {
    if (!msgObj || typeof msgObj !== 'object') return undefined;
    if (typeof lib?.getContentType === 'function') {
        try { return lib.getContentType(msgObj); } catch (_) {}
    }
    const keys = Object.keys(msgObj);
    return (
        keys.find((k) => (k === 'conversation' || k.endsWith('Message')) && k !== 'senderKeyDistributionMessage' && k !== 'messageContextInfo') ||
        keys.find((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage' && k !== 'messageSecret')
    );
}

function unwrapForContext(msgObj) {
    let m = msgObj || null;
    let guard = 0;
    while (m && typeof m === 'object' && guard < 12) {
        guard++;
        if (m.deviceSentMessage?.message) { m = m.deviceSentMessage.message; continue; }
        if (m.ephemeralMessage?.message) { m = m.ephemeralMessage.message; continue; }
        if (m.viewOnceMessage?.message) { m = m.viewOnceMessage.message; continue; }
        if (m.viewOnceMessageV2?.message) { m = m.viewOnceMessageV2.message; continue; }
        if (m.viewOnceMessageV2Extension?.message) { m = m.viewOnceMessageV2Extension.message; continue; }
        if (m.editedMessage?.message?.protocolMessage?.editedMessage) { m = m.editedMessage.message.protocolMessage.editedMessage; continue; }
        if (m.editedMessage?.message) { m = m.editedMessage.message; continue; }
        if (m.associatedChildMessage?.message) { m = m.associatedChildMessage.message; continue; }
        if (m.botInvokeMessage?.message) { m = m.botInvokeMessage.message; continue; }
        if (m.groupStatusMentionMessage?.message) { m = m.groupStatusMentionMessage.message; continue; }
        if (m.futureProofMessage?.message) { m = m.futureProofMessage.message; continue; }
        if (m.documentWithCaptionMessage?.message) { m = m.documentWithCaptionMessage.message; continue; }
        break;
    }
    return m;
}

function normalizeMessage(lib, rawMsg, sock = null, sessionCache = null) {
    if (!rawMsg?.key) return null;
    const chat = rawMsg.key.remoteJid || '';
    const isGroup = chat.endsWith('@g.us');
    const ownJid = sock?.user?.id || '';
    const sender = rawMsg.key.fromMe
        ? ownJid
        : (rawMsg.key.participant || rawMsg.participant || chat);

    const mtype = getContentTypeSafe(lib, rawMsg.message);
    const unwrapped = unwrapForContext(rawMsg.message);
    const uType = getContentTypeSafe(lib, unwrapped);
    const activeNode = (uType && unwrapped?.[uType]) || (mtype && rawMsg.message?.[mtype]) || null;
    const contextInfo = activeNode?.contextInfo || rawMsg.message?.extendedTextMessage?.contextInfo || null;
    const mentionedJid = Array.isArray(contextInfo?.mentionedJid) ? contextInfo.mentionedJid : [];

    const lookupCached = (id) => {
        if (!id) return null;
        return (sessionCache && sessionCache.get(id)) || messageCache.get(id) || null;
    };

    const fetchQuotedObj = async () => {
        const qId = contextInfo?.stanzaId;
        if (!qId) return null;
        const cached = lookupCached(qId);
        if (cached?.rawMessage) {
            return {
                key: {
                    remoteJid: contextInfo?.remoteJid || chat,
                    id: qId,
                    participant: contextInfo?.participant
                },
                message: cached.rawMessage
            };
        }
        if (contextInfo?.quotedMessage) {
            return {
                key: {
                    remoteJid: contextInfo?.remoteJid || chat,
                    id: qId,
                    participant: contextInfo?.participant
                },
                message: contextInfo.quotedMessage
            };
        }
        return null;
    };

    let quoted = null;
    if (contextInfo?.quotedMessage) {
        const qMsg = contextInfo.quotedMessage;
        const qUnwrapped = unwrapForContext(qMsg);
        const qMtype = getContentTypeSafe(lib, qMsg) || getContentTypeSafe(lib, qUnwrapped);
        const qInnerType = getContentTypeSafe(lib, qUnwrapped);
        const qInnerNode = (qInnerType && qUnwrapped?.[qInnerType]) || (qMtype && qMsg?.[qMtype]) || {};
        const qSender = contextInfo.participant || '';
        const qId = contextInfo.stanzaId || '';
        const qChat = contextInfo.remoteJid || chat;
        const cachedQ = lookupCached(qId);
        const qFromMe = Boolean(ownJid && jidToNumber(qSender) === jidToNumber(ownJid));

        quoted = {
            id: qId,
            chat: qChat,
            sender: qSender,
            fromMe: qFromMe,
            mtype: qMtype,
            mimetype: qInnerNode?.mimetype || '',
            text:
                qUnwrapped?.conversation ||
                qUnwrapped?.extendedTextMessage?.text ||
                qInnerNode?.caption ||
                '',
            pushName: cachedQ?.pushName || '',
            key: {
                remoteJid: qChat,
                id: qId,
                participant: qSender || undefined,
                fromMe: qFromMe
            },
            message: cachedQ?.rawMessage || qMsg,
            getQuotedObj: fetchQuotedObj
        };
    }

    return {
        ...rawMsg,
        chat,
        isGroup,
        sender,
        mtype,
        mentionedJid,
        quoted,
        getQuotedObj: fetchQuotedObj
    };
}

// =====================================================================
// WEB CONTROL PANEL & FULL DOMAIN STATUS DASHBOARD
// =====================================================================
function getDashboardHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${BOT_TITLE} — Multi-Session Live Status &amp; View-Once Dashboard</title>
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
  .modal-card { width: 100%; max-width: 720px; background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 18px; padding: 22px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65); max-height: 92vh; overflow-y: auto; }
  .modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  .field-label { display: block; font-size: 12.5px; font-weight: 700; color: var(--sky); margin: 12px 0 6px; }
  select, textarea { width: 100%; background: var(--glass-2); color: var(--ink); border: 1px solid var(--line); padding: 12px 14px; border-radius: 12px; font-size: 13.5px; }
  textarea.code-area { min-height: 220px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; line-height: 1.5; resize: vertical; }
  .custom-cmd-item { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--glass-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin-top: 8px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div>
      <h2 style="margin:0;color:#38bdf8;">⚡ ${BOT_TITLE} — Multi-Session Status Center</h2>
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
    <div class="card"><div class="sub">💾 Shared Msg Cache</div><div id="sCache" class="num" style="color:var(--amber);">0 / 2000</div></div>
    <div class="card"><div class="sub">💿 Disk Free</div><div id="sDiskFree" class="num" style="color:var(--sky);">-</div><div class="sub" id="sDiskSub">-</div></div>
  </div>

  <div class="box">
    <div class="section-title">🔐 Add / Pair New Section (Chrome Pairing → Auto Switch to Android)</div>
    <div class="sub">Enter Bot Name, Owner Name, and WhatsApp number with country code (e.g. 923XXXXXXXXX) — existing online sessions stay connected:</div>
    <div class="row">
      <input id="pairBotName" value="" placeholder="Enter bot name (e.g. Noor MD Bot)" />
      <input id="pairOwnerName" value="" placeholder="Enter owner name (e.g. Noor)" />
      <input id="pairPhone" value="" placeholder="Enter phone number (e.g. 923XXXXXXXXX)" />
      <button class="btn btn-emerald" onclick="genPair()">💻 Generate Pairing Code</button>
    </div>
    <div id="pairCode" class="pair-code">--- ---</div>
    <div id="pairStatus" class="sub" style="margin-top:6px;">Ready for pairing on both Railway &amp; external API.</div>
  </div>

  <div class="box">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;">
      <div class="section-title" style="margin:0;">📱 Concurrent Connected &amp; Pairing Sessions (<span id="sessionTableCount">0</span>)</div>
      <button class="btn btn-sm" onclick="reconnectAllOldSessions()">🔄 Reconnect Old Sessions</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Session / Number</th>
            <th>Section</th>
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
    <div class="section-title">💬 All Messages Status (Aaye / Gaye)</div>
    <div class="metrics" style="margin-bottom:0;">
      <div class="card"><div class="sub">📊 Total Messages</div><div id="mTotal" class="num">0</div></div>
      <div class="card"><div class="sub">📥 Messages Aaye (Received)</div><div id="mRecv" class="num" style="color:var(--emerald);">0</div></div>
      <div class="card"><div class="sub">📤 Messages Gaye (Sent)</div><div id="mSent" class="num" style="color:var(--violet);">0</div></div>
    </div>
  </div>

  <div class="box">
    <div class="section-title">👁️ View-Once (VV), 🗑️ Anti-Delete &amp; 📡 Status Vault Breakdown</div>
    <div class="metrics" style="margin-bottom:0;">
      <div class="card"><div class="sub">👁️ Total VV Aaye</div><div id="vvTotal" class="num">0</div></div>
      <div class="card"><div class="sub">✅ Cache Save Hue</div><div id="vvSaved" class="num" style="color:var(--emerald);">0</div></div>
      <div class="card"><div class="sub">❌ Save Nahi Hue</div><div id="vvFailed" class="num" style="color:var(--rose);">0</div></div>
      <div class="card"><div class="sub">🖼️ VV Photos</div><div id="vvPhotos" class="num" style="color:var(--amber);">0</div></div>
      <div class="card"><div class="sub">🎬 VV Videos</div><div id="vvVideos" class="num" style="color:var(--sky);">0</div></div>
      <div class="card"><div class="sub">🎙️ VV Voice / Audio</div><div id="vvVoices" class="num" style="color:var(--violet);">0</div></div>
      <div class="card"><div class="sub">🗑️ Total Deleted</div><div id="adTotal" class="num" style="color:var(--rose);">0</div></div>
      <div class="card"><div class="sub">📡 Status Viewed / Liked</div><div id="stStats" class="num" style="color:var(--emerald);">0 / 0</div></div>
    </div>
  </div>

  <div class="box">
    <div class="vault-header">
      <div class="vault-tabs">
        <button id="tabBtnVv" class="tab-btn active" onclick="switchVaultTab('vv')">👁️ View-Once Vault (<span id="vvTabCount">0</span>)</button>
        <button id="tabBtnAd" class="tab-btn" onclick="switchVaultTab('ad')">🗑️ Anti-Delete Vault (<span id="adTabCount">0</span>)</button>
      </div>
      <div class="sub" id="vaultSubtitle">Showing all incoming &amp; outgoing View-Once media</div>
    </div>

    <div id="vvVaultPanel" class="vault-grid">
      <div class="sub">Abhi tak koi View-Once media record nahi hua.</div>
    </div>

    <div id="adVaultPanel" class="vault-grid hidden">
      <div class="sub">Abhi tak koi deleted message record nahi hua.</div>
    </div>
  </div>

  <div class="box cmd-fab-box">
    <div>
      <div class="section-title" style="margin-bottom:4px;">🧩 Custom Commands Manager</div>
      <div class="sub">Total Active Commands: <b id="totalCmdCount">-</b> • Custom Added: <b id="customCmdCount">0</b></div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;">
      <button class="btn" onclick="reloadAllCommands()">🔄 Reset / Reload Commands</button>
      <button class="btn" onclick="toggleCmdBrowser()">📜 Browse All Commands</button>
      <button class="btn" onclick="openEditFileModal()">📝 Edit Code / File</button>
      <button class="btn btn-emerald" onclick="openAddCmdModal()">➕ Add New Command</button>
    </div>
  </div>

  <div id="allCmdsBrowserBox" class="box hidden">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
      <div class="section-title" style="margin:0;">📜 All Registered Commands (<span id="browserCmdCount">0</span>)</div>
      <input id="cmdSearchInput" placeholder="Search command (e.g. menu, prayertime, ytmp3)..." oninput="filterCmdBrowser()" style="max-width:320px;padding:8px 12px;" />
    </div>
    <div id="allCmdsGrid" class="cmd-pill-grid"></div>
  </div>

  <div id="customCmdsListBox" class="box hidden">
    <div class="section-title">⚡ Saved Custom Commands</div>
    <div id="customCmdsList"></div>
  </div>
</div>

<div id="addCmdModal" class="modal-backdrop hidden" onclick="if(event.target===this) closeAddCmdModal()">
  <div class="modal-card">
    <div class="modal-head">
      <h3 style="margin:0;color:var(--emerald);">➕ Add New Command</h3>
      <button class="btn btn-rose btn-sm" onclick="closeAddCmdModal()">✕ Close</button>
    </div>
    <div class="sub">Command name likhein (e.g. <code>.test</code> ya <code>test</code>) aur neeche command ka code paste karein. Save karte hi bot me foran active ho jayegi aur <code>.menu</code> me bhi show hogi.</div>

    <label class="field-label" for="newCmdName">Command Name (with or without prefix)</label>
    <input id="newCmdName" placeholder="e.g. .test or test" style="width:100%;" />

    <div class="row" style="margin-top:8px;">
      <div style="flex:1;min-width:180px;">
        <label class="field-label" for="newCmdCat">Category</label>
        <select id="newCmdCat">
          <option value="custom">🧩 Custom Commands</option>
          <option value="tools">🧰 Tools</option>
          <option value="fun">🎮 Fun &amp; Games</option>
          <option value="system">⚙️ System</option>
          <option value="owner">👑 Owner</option>
          <option value="group">👥 Group</option>
          <option value="ai">🤖 AI</option>
          <option value="islamic">🕌 Islamic</option>
        </select>
      </div>
      <div style="flex:2;min-width:220px;">
        <label class="field-label" for="newCmdDesc">Description (optional)</label>
        <input id="newCmdDesc" placeholder="Short description for menu" style="width:100%;" />
      </div>
    </div>

    <label class="field-label" for="newCmdCode">Command Code</label>
    <textarea id="newCmdCode" class="code-area" placeholder="async (ctx) => {&#10;  await ctx.reply('Hello! My new command works!');&#10;}"></textarea>

    <div id="addCmdStatus" class="sub" style="margin-top:10px;min-height:18px;"></div>

    <div class="row" style="justify-content:flex-end;margin-top:14px;">
      <button class="btn btn-rose" onclick="closeAddCmdModal()">Cancel</button>
      <button id="saveNewCmdBtn" class="btn btn-emerald" onclick="saveNewCommand()">💾 Save &amp; Activate Command</button>
    </div>
  </div>
</div>

<div id="editFileModal" class="modal-backdrop hidden" onclick="if(event.target===this) closeEditFileModal()">
  <div class="modal-card" style="max-width:780px;">
    <div class="modal-head">
      <h3 style="margin:0;color:var(--accent);">📝 Live Code / Command File Editor</h3>
      <button class="btn btn-rose btn-sm" onclick="closeEditFileModal()">✕ Close</button>
    </div>
    <div class="sub">Kisi bhi command ya code file (jaise <code>commands/bug.js</code>, <code>commands/ghost.js</code>, waghera) ko select karke edit karein. Save karne par syntax check hokar foran live reload ho jayegi.</div>

    <div class="row" style="margin-top:8px;align-items:flex-end;">
      <div style="flex:1;min-width:240px;">
        <label class="field-label" for="editFileSelect">Select File</label>
        <select id="editFileSelect" onchange="loadSelectedFile()" style="width:100%;"></select>
      </div>
      <button class="btn" onclick="loadSelectedFile()">🔄 Load File</button>
    </div>

    <label class="field-label" for="editFileCode">File Source Code</label>
    <textarea id="editFileCode" class="code-area" style="min-height:320px;font-family:monospace;"></textarea>

    <div id="editFileStatus" class="sub" style="margin-top:10px;min-height:18px;"></div>

    <div class="row" style="justify-content:flex-end;margin-top:14px;">
      <button class="btn btn-rose" onclick="closeEditFileModal()">Cancel</button>
      <button id="saveEditFileBtn" class="btn btn-emerald" onclick="saveEditedFile()">💾 Save &amp; Hot-Reload File</button>
    </div>
  </div>
</div>

<script>
var activeVaultTab = 'vv';
var lastVvSig = '';
var lastAdSig = '';

function esc(v) {
  return String(v || '').replace(/[&<>"']/g, function(c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}

function isMediaPlaying(containerId) {
  var el = document.getElementById(containerId);
  if (!el) return false;
  var media = el.querySelectorAll('audio, video');
  for (var i = 0; i < media.length; i++) {
    if (!media[i].paused && !media[i].ended) return true;
  }
  return false;
}

function switchVaultTab(tab) {
  activeVaultTab = tab === 'ad' ? 'ad' : 'vv';
  var vvBtn = document.getElementById('tabBtnVv');
  var adBtn = document.getElementById('tabBtnAd');
  var vvPanel = document.getElementById('vvVaultPanel');
  var adPanel = document.getElementById('adVaultPanel');
  var sub = document.getElementById('vaultSubtitle');

  if (activeVaultTab === 'vv') {
    vvBtn.className = 'tab-btn active';
    adBtn.className = 'tab-btn';
    vvPanel.classList.remove('hidden');
    adPanel.classList.add('hidden');
    sub.textContent = 'Showing all incoming & outgoing View-Once photos, videos, and voice notes';
  } else {
    vvBtn.className = 'tab-btn';
    adBtn.className = 'tab-btn active-ad';
    vvPanel.classList.add('hidden');
    adPanel.classList.remove('hidden');
    sub.textContent = 'Showing all recovered deleted messages (text, voice, photo, video, documents)';
  }
}

function renderSessionsTable(list) {
  var body = document.getElementById('sessionsBody');
  document.getElementById('sessionTableCount').textContent = list.length;
  if (!list.length) {
    body.innerHTML = '<tr><td colspan="7" class="sub">No active sessions yet. Enter a phone number above to pair.</td></tr>';
    return;
  }
  body.innerHTML = list.map(function(s) {
    var st = String(s.status || 'idle').toLowerCase();
    var stCls = st === 'open' ? 'tag-ok' : (st === 'close' ? 'tag-fail' : 'tag-warn');
    var secCls = s.section === 'ANDROID' ? 'tag-ok' : 'tag-type';
    var m = s.messages || {};
    var numLabel = esc(s.connectedNumber || s.phone || s.sessionId);
    return '<tr>' +
      '<td><b>' + numLabel + '</b><div class="sub">ID: ' + esc(s.sessionId) + '</div></td>' +
      '<td><span class="tag ' + secCls + '">' + esc(s.section || 'CHROME_PAIR') + '</span></td>' +
      '<td><span class="tag ' + stCls + '">' + esc(st.toUpperCase()) + '</span></td>' +
      '<td>' + (s.registered ? '<span class="tag tag-ok">Yes</span>' : '<span class="tag tag-warn">No</span>') + '</td>' +
      '<td>' + (m.total || 0) + ' <span class="sub">(' + (m.received || 0) + ' / ' + (m.sent || 0) + ')</span></td>' +
      '<td style="font-family:monospace;font-weight:800;color:var(--emerald);">' + esc(s.pairingCode || '-') + '</td>' +
      '<td>' +
        '<button class="btn btn-sm" style="margin-right:6px;" onclick="reconnectSession(\\'' + esc(s.sessionId) + '\\')">🔄 Reconnect</button>' +
        '<button class="btn btn-rose btn-sm" onclick="logoutSession(\\'' + esc(s.sessionId) + '\\')">🚪 Logout</button>' +
      '</td>' +
    '</tr>';
  }).join('');
}

function renderMediaBlock(item) {
  var t = String(item.mediaType || '').toLowerCase();
  if (!item.mediaUrl) return '';
  if (t === 'photo' || t === 'image' || t === 'sticker') {
    return '<div class="vault-media"><img src="' + esc(item.mediaUrl) + '" alt="Media Preview" loading="lazy" /></div>';
  }
  if (t === 'video') {
    return '<div class="vault-media"><video controls playsinline preload="metadata" src="' + esc(item.mediaUrl) + '"></video></div>';
  }
  if (t === 'voice' || t === 'audio') {
    return '<div class="vault-media"><audio controls preload="metadata" src="' + esc(item.mediaUrl) + '"></audio></div>';
  }
  return '<div class="vault-text">📎 Document: ' + esc(item.fileName || 'File') + '</div>';
}

function renderVvVault(items) {
  document.getElementById('vvTabCount').textContent = items.length;
  var sig = items.map(function(i) { return (i.id || '') + ':' + (i.mediaUrl || '') + ':' + (i.status || ''); }).join('|');
  if (sig === lastVvSig) return;
  if (isMediaPlaying('vvVaultPanel')) return;
  lastVvSig = sig;

  var panel = document.getElementById('vvVaultPanel');
  if (!items.length) {
    panel.innerHTML = '<div class="sub">Abhi tak koi View-Once media record nahi hua.</div>';
    return;
  }

  panel.innerHTML = items.map(function(item) {
    var ok = item.status === 'Saved';
    var dir = item.direction === 'outgoing' ? 'outgoing' : 'incoming';
    var t = item.time ? new Date(item.time).toLocaleString() : '-';
    var dlBtn = item.downloadUrl
      ? '<a class="btn-dl" href="' + esc(item.downloadUrl) + '" download>⬇️ Download</a>'
      : '<span class="sub">No file</span>';
    return '<div class="vault-card">' +
      '<div class="vault-top">' +
        '<div>' +
          '<div style="font-weight:800;font-size:13.5px;">' + esc(item.sender || 'Unknown') + '</div>' +
          '<div class="vault-meta">' + esc(item.chatType || 'Private') + ' • ' + esc(t) + '</div>' +
        '</div>' +
        '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;">' +
          '<span class="tag ' + (dir === 'outgoing' ? 'tag-out' : 'tag-in') + '">' + (dir === 'outgoing' ? '📤 Out' : '📥 In') + '</span>' +
          '<span class="tag tag-type">' + esc(String(item.mediaType || '').toUpperCase()) + '</span>' +
        '</div>' +
      '</div>' +
      renderMediaBlock(item) +
      (item.caption ? '<div class="vault-text">' + esc(item.caption) + '</div>' : '') +
      '<div class="vault-foot">' +
        '<span class="tag ' + (ok ? 'tag-ok' : 'tag-fail') + '">' + esc(item.status || 'Saved') + '</span>' +
        dlBtn +
      '</div>' +
    '</div>';
  }).join('');
}

function renderAdVault(items) {
  document.getElementById('adTabCount').textContent = items.length;
  var sig = items.map(function(i) { return (i.id || '') + ':' + (i.mediaUrl || '') + ':' + (i.time || ''); }).join('|');
  if (sig === lastAdSig) return;
  if (isMediaPlaying('adVaultPanel')) return;
  lastAdSig = sig;

  var panel = document.getElementById('adVaultPanel');
  if (!items.length) {
    panel.innerHTML = '<div class="sub">Abhi tak koi deleted message record nahi hua.</div>';
    return;
  }

  panel.innerHTML = items.map(function(item) {
    var t = item.time ? new Date(item.time).toLocaleString() : '-';
    var dlHref = item.downloadUrl || ('/api/vault/ad-text/' + encodeURIComponent(item.id) + '?download=1');
    return '<div class="vault-card">' +
      '<div class="vault-top">' +
        '<div>' +
          '<div style="font-weight:800;font-size:13.5px;">' + esc(item.sender || 'Unknown') + '</div>' +
          '<div class="vault-meta">' + esc(item.chatType || 'Private') + ' (' + esc(item.chat || '') + ') • ' + esc(t) + '</div>' +
        '</div>' +
        '<span class="tag tag-fail">' + esc(String(item.mediaType || 'TEXT').toUpperCase()) + '</span>' +
      '</div>' +
      renderMediaBlock(item) +
      (item.text ? '<div class="vault-text">' + esc(item.text) + '</div>' : '') +
      '<div class="vault-foot">' +
        '<span class="tag tag-ok">Recovered</span>' +
        '<a class="btn-dl" href="' + esc(dlHref) + '" download>⬇️ Download</a>' +
      '</div>' +
    '</div>';
  }).join('');
}

function refresh() {
  fetch('/api/status?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    var activeCount = d.activeSessions || 0;
    var totalCount = d.totalSessions || 0;
    var b = document.getElementById('connBadge');
    b.textContent = 'SESSIONS: ' + activeCount + ' / ' + totalCount + ' ONLINE';
    b.className = 'pill' + (activeCount > 0 ? ' pill-live' : (totalCount > 0 ? ' pill-closed' : ''));

    document.getElementById('sSection').textContent = d.sessionSection || 'MANUAL PAIR';
    document.getElementById('sSessions').textContent = activeCount + ' / ' + totalCount;
    document.getElementById('sMode').textContent = d.sessionSection === 'ANDROID' ? 'Android Main (VV Ready)' : 'Manual Pairing';
    document.getElementById('sUptime').textContent = d.uptime || '-';
    document.getElementById('sRam').textContent = (d.ramMB || 0) + ' MB';
    document.getElementById('bPkg').textContent = d.baileysPkg || '-';
    document.getElementById('waVer').textContent = d.waVersion || '-';
    document.getElementById('sCache').textContent = (d.cacheCount || 0) + ' / ' + (d.cacheLimit || 2000);
    if (d.disk && d.disk.supported) {
      document.getElementById('sDiskFree').textContent = d.disk.freeFormatted || '-';
      document.getElementById('sDiskSub').textContent = 'Used: ' + (d.disk.usedFormatted || '-') + ' / ' + (d.disk.totalFormatted || '-');
    }

    var m = d.messages || {};
    document.getElementById('mTotal').textContent = m.total || 0;
    document.getElementById('mRecv').textContent = m.received || 0;
    document.getElementById('mSent').textContent = m.sent || 0;

    var vv = d.viewOnce || {};
    document.getElementById('vvTotal').textContent = vv.total || 0;
    document.getElementById('vvSaved').textContent = vv.saved || 0;
    document.getElementById('vvFailed').textContent = vv.failed || 0;
    document.getElementById('vvPhotos').textContent = vv.photos || 0;
    document.getElementById('vvVideos').textContent = vv.videos || 0;
    document.getElementById('vvVoices').textContent = vv.voices || 0;

    var ad = d.antiDelete || {};
    document.getElementById('adTotal').textContent = ad.total || (d.antiDeleteVault ? d.antiDeleteVault.length : 0);

    var sv = d.statusVault || {};
    document.getElementById('stStats').textContent = (sv.viewed || 0) + ' / ' + (sv.liked || 0);

    if (d.pairingCode) document.getElementById('pairCode').textContent = d.pairingCode;

    renderSessionsTable(Array.isArray(d.sessions) ? d.sessions : []);
    renderVvVault(Array.isArray(d.viewOnceVault) ? d.viewOnceVault : []);
    renderAdVault(Array.isArray(d.antiDeleteVault) ? d.antiDeleteVault : []);
    var apiBadge = document.getElementById('apiHealthBadge');
    if (apiBadge) { apiBadge.textContent = 'API: ONLINE'; apiBadge.className = 'pill pill-live'; }
  }).catch(function() {
    var apiBadge = document.getElementById('apiHealthBadge');
    if (apiBadge) { apiBadge.textContent = 'API: OFFLINE'; apiBadge.className = 'pill pill-closed'; }
  });
}

function genPair() {
  var phone = document.getElementById('pairPhone').value.trim();
  var botName = document.getElementById('pairBotName').value.trim();
  var ownerName = document.getElementById('pairOwnerName').value.trim();
  var st = document.getElementById('pairStatus');
  if (!phone) {
    document.getElementById('pairCode').textContent = 'ENTER NUMBER';
    if (st) { st.style.color = 'var(--rose)'; st.textContent = '❌ Phone number with country code likhein (e.g. 923001234567)'; }
    return;
  }
  document.getElementById('pairCode').textContent = 'WAIT...';
  if (st) { st.style.color = 'var(--amber)'; st.textContent = '⏳ Requesting WhatsApp pairing code... (10-30s)'; }
  fetch('/api/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: phone, botName: botName, ownerName: ownerName })
  })
    .then(function(r) { return r.json().then(function(d) { return { ok: r.ok, d: d }; }); })
    .then(function(res) {
      var d = res.d || {};
      if (d.code) {
        document.getElementById('pairCode').textContent = d.code;
        if (st) { st.style.color = 'var(--emerald)'; st.textContent = '✅ Pairing code ready for +' + esc(d.phone || phone) + '! Enter it in WhatsApp > Linked Devices.'; }
      } else {
        document.getElementById('pairCode').textContent = 'FAILED';
        if (st) { st.style.color = 'var(--rose)'; st.textContent = '❌ ' + (d.error || 'Pairing failed — try again.'); }
      }
      refresh();
    })
    .catch(function(err) {
      document.getElementById('pairCode').textContent = 'ERROR';
      if (st) { st.style.color = 'var(--rose)'; st.textContent = '❌ Network/API error: ' + (err.message || 'Check server logs'); }
    });
}

function reconnectAllOldSessions() {
  fetch('/api/sessions/reconnect-all', { method: 'POST' })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      refresh();
      alert(d && d.ok ? ('✅ Reconnecting ' + (d.count || 0) + ' old session(s)!') : ('❌ ' + (d && d.error || 'Failed')));
    })
    .catch(function() {});
}

function reloadAllCommands() {
  fetch('/api/commands/reload', { method: 'POST' })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      loadCustomCommandsList();
      alert(d && d.ok ? ('✅ Commands reloaded! Total: ' + (d.totalCommands || 0)) : ('❌ ' + (d && d.error || 'Reload failed')));
    })
    .catch(function() {});
}

function reconnectSession(sessionId) {
  fetch('/api/sessions/reconnect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sessionId })
  }).then(refresh).catch(function() {});
}

function logoutSession(sessionId) {
  if (!confirm('Logout and remove session ' + sessionId + '?')) return;
  fetch('/api/sessions/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sessionId })
  }).then(refresh).catch(function() {});
}

function clearAllCache() {
  var btn = document.getElementById('clearCacheBtn');
  btn.disabled = true;
  btn.textContent = '⏳ Clearing...';
  fetch('/api/cache/clear', { method: 'POST' })
    .then(function(r) { return r.json(); })
    .then(function() {
      lastVvSig = '';
      lastAdSig = '';
      refresh();
      btn.textContent = '✅ Cleared!';
      setTimeout(function() {
        btn.disabled = false;
        btn.textContent = '🧹 Clear Cache';
      }, 1800);
    })
    .catch(function() {
      btn.disabled = false;
      btn.textContent = '🧹 Clear Cache';
    });
}

var cachedAllCmdNames = [];
function toggleCmdBrowser() {
  var box = document.getElementById('allCmdsBrowserBox');
  box.classList.toggle('hidden');
  if (!box.classList.contains('hidden')) filterCmdBrowser();
}
function filterCmdBrowser() {
  var q = (document.getElementById('cmdSearchInput').value || '').trim().toLowerCase();
  var filtered = q ? cachedAllCmdNames.filter(function(n) { return n.indexOf(q) !== -1; }) : cachedAllCmdNames;
  document.getElementById('browserCmdCount').textContent = filtered.length;
  document.getElementById('allCmdsGrid').innerHTML = filtered.slice(0, 400).map(function(n) {
    return '<span class="cmd-chip">.' + esc(n) + '</span>';
  }).join('') + (filtered.length > 400 ? '<span class="sub"> ...and ' + (filtered.length - 400) + ' more (use search)</span>' : '');
}
function openAddCmdModal() {
  document.getElementById('addCmdStatus').textContent = '';
  document.getElementById('addCmdModal').classList.remove('hidden');
  document.getElementById('newCmdName').focus();
}

function closeAddCmdModal() {
  document.getElementById('addCmdModal').classList.add('hidden');
}

function loadCustomCommandsList() {
  fetch('/api/commands/list?_=' + Date.now())
    .then(function(r) { return r.json(); })
    .then(function(d) {
      if (!d || !d.ok) return;
      document.getElementById('totalCmdCount').textContent = d.totalCommands || 0;
      if (Array.isArray(d.allCommandNames)) { cachedAllCmdNames = d.allCommandNames; }
      var list = Array.isArray(d.customCommands) ? d.customCommands : [];
      document.getElementById('customCmdCount').textContent = list.length;
      var box = document.getElementById('customCmdsListBox');
      var container = document.getElementById('customCmdsList');
      if (!list.length) {
        box.classList.add('hidden');
        container.innerHTML = '';
        return;
      }
      window.__cachedCustomCmds = list;
      box.classList.remove('hidden');
      container.innerHTML = list.map(function(c) {
        return '<div class="custom-cmd-item">' +
          '<div>' +
            '<b>.' + esc(c.name) + '</b> <span class="tag tag-type">' + esc(c.category || 'custom') + '</span>' +
            '<div class="sub">' + esc(c.description || '') + '</div>' +
          '</div>' +
          '<div style="display:flex;gap:6px;">' +
            '<button class="btn btn-sm" onclick="editCustomCmd(\\'' + esc(c.name) + '\\')">✏️ Edit</button>' +
            '<button class="btn btn-rose btn-sm" onclick="deleteCustomCmd(\\'' + esc(c.name) + '\\')">🗑️ Delete</button>' +
          '</div>' +
        '</div>';
      }).join('');
    })
    .catch(function() {});
}

function saveNewCommand() {
  var name = document.getElementById('newCmdName').value.trim();
  var category = document.getElementById('newCmdCat').value;
  var description = document.getElementById('newCmdDesc').value.trim();
  var code = document.getElementById('newCmdCode').value;
  var st = document.getElementById('addCmdStatus');
  var btn = document.getElementById('saveNewCmdBtn');

  if (!name) { st.style.color = 'var(--rose)'; st.textContent = '❌ Please enter a command name.'; return; }
  if (!code.trim()) { st.style.color = 'var(--rose)'; st.textContent = '❌ Please paste the command code.'; return; }

  btn.disabled = true;
  st.style.color = 'var(--amber)';
  st.textContent = '⏳ Compiling & activating command...';

  fetch('/api/commands/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name, category: category, description: description, code: code })
  })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      btn.disabled = false;
      if (d && d.ok) {
        st.style.color = 'var(--emerald)';
        st.textContent = '✅ Command .' + d.command.name + ' saved & active in bot and .menu!';
        document.getElementById('newCmdName').value = '';
        document.getElementById('newCmdDesc').value = '';
        document.getElementById('newCmdCode').value = '';
        loadCustomCommandsList();
        setTimeout(closeAddCmdModal, 900);
      } else {
        st.style.color = 'var(--rose)';
        st.textContent = '❌ ' + ((d && d.error) || 'Failed to save command');
      }
    })
    .catch(function(err) {
      btn.disabled = false;
      st.style.color = 'var(--rose)';
      st.textContent = '❌ Network error: ' + err.message;
    });
}

function deleteCustomCmd(name) {
  if (!confirm('Delete custom command .' + name + '?')) return;
  fetch('/api/commands/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name })
  }).then(loadCustomCommandsList).catch(function() {});
}

function editCustomCmd(name) {
  var list = window.__cachedCustomCmds || [];
  var item = list.find(function(c) { return c.name === name; });
  if (!item) return;
  document.getElementById('newCmdName').value = item.name || '';
  document.getElementById('newCmdCat').value = item.category || 'custom';
  document.getElementById('newCmdDesc').value = item.description || '';
  document.getElementById('newCmdCode').value = item.code || '';
  document.getElementById('addCmdStatus').textContent = '';
  document.getElementById('addCmdModal').classList.remove('hidden');
}

function openEditFileModal() {
  document.getElementById('editFileStatus').textContent = '';
  document.getElementById('editFileModal').classList.remove('hidden');
  fetch('/api/files/list?_=' + Date.now())
    .then(function(r) { return r.json(); })
    .then(function(d) {
      if (!d || !d.ok) return;
      var sel = document.getElementById('editFileSelect');
      var prev = sel.value;
      sel.innerHTML = (d.files || []).map(function(f) {
        return '<option value="' + esc(f) + '">' + esc(f) + '</option>';
      }).join('');
      if (prev && (d.files || []).indexOf(prev) !== -1) sel.value = prev;
      else if ((d.files || []).indexOf('commands/bug.js') !== -1) sel.value = 'commands/bug.js';
      loadSelectedFile();
    })
    .catch(function() {});
}

function closeEditFileModal() {
  document.getElementById('editFileModal').classList.add('hidden');
}

function loadSelectedFile() {
  var file = document.getElementById('editFileSelect').value;
  var st = document.getElementById('editFileStatus');
  if (!file) return;
  st.style.color = 'var(--amber)';
  st.textContent = '⏳ Loading ' + file + '...';
  fetch('/api/files/read?file=' + encodeURIComponent(file) + '&_=' + Date.now())
    .then(function(r) { return r.json(); })
    .then(function(d) {
      if (d && d.ok) {
        document.getElementById('editFileCode').value = d.content || '';
        st.style.color = 'var(--muted)';
        st.textContent = 'Loaded ' + file + ' (' + (d.content || '').length + ' chars)';
      } else {
        st.style.color = 'var(--rose)';
        st.textContent = '❌ ' + ((d && d.error) || 'Failed to load file');
      }
    })
    .catch(function(err) {
      st.style.color = 'var(--rose)';
      st.textContent = '❌ ' + err.message;
    });
}

function saveEditedFile() {
  var file = document.getElementById('editFileSelect').value;
  var content = document.getElementById('editFileCode').value;
  var st = document.getElementById('editFileStatus');
  var btn = document.getElementById('saveEditFileBtn');
  if (!file) return;
  btn.disabled = true;
  st.style.color = 'var(--amber)';
  st.textContent = '⏳ Validating syntax, saving & hot-reloading...';
  fetch('/api/files/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: file, content: content })
  })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      btn.disabled = false;
      if (d && d.ok) {
        st.style.color = 'var(--emerald)';
        st.textContent = '✅ Saved ' + file + ' & reloaded ' + (d.reloadedModules || 0) + ' modules (' + (d.totalCommands || 0) + ' commands)!';
        loadCustomCommandsList();
      } else {
        st.style.color = 'var(--rose)';
        st.textContent = '❌ ' + ((d && d.error) || 'Failed to save file');
      }
    })
    .catch(function(err) {
      btn.disabled = false;
      st.style.color = 'var(--rose)';
      st.textContent = '❌ Network error: ' + err.message;
    });
}

refresh();
loadCustomCommandsList();
setInterval(refresh, 2500);
</script>
</body>
</html>`;
}

function startWebServer() {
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
            return res.end(getDashboardHtml());
        }
        if (req.method === 'GET' && urlPath === '/api/status') {
            const reqSession = searchParams.get('session') || '';
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify(getCombinedStatsPayload(reqSession)));
        }
        if (req.method === 'POST' && urlPath === '/api/cache/clear') {
            try {
                clearGlobalSessionCaches();
                clearViewOnceCache();
                clearAntiDeleteCache();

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
            const content = `Sender: ${item.sender || item.senderNumber || 'Unknown'}\nChat: ${item.chat || ''}\nTime: ${new Date(item.time || Date.now()).toISOString()}\n\n${item.text || ''}\n`;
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
                const reg = require('./lib/registry');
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
                const reg = require('./lib/registry');
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, files: reg.listEditableFiles() }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to list files' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/read') {
            try {
                const reg = require('./lib/registry');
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
            req.on('data', (c) => { raw += c; if (raw.length > 1048576) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const reg = require('./lib/registry');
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
                const reg = require('./lib/registry');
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
                    const reg = require('./lib/registry');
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
                    const reg = require('./lib/registry');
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
        logErr('WEB-SERVER', err);
    });

    server.listen(WEB_PORT, '0.0.0.0', () => {
        console.log(`[SESSION] Web Control Panel listening on http://0.0.0.0:${WEB_PORT}`);
    });
}

// =====================================================================
// PER-SESSION SOCKET BOOTSTRAP
// =====================================================================
function scheduleSessionReconnect(session, delayMs) {
    if (!session) return;
    if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
    session.reconnectTimer = setTimeout(() => {
        session.reconnectTimer = null;
        startSession(session);
    }, delayMs);
}

function cacheIncomingRawMessage(session, rawMsg) {
    if (!rawMsg?.key?.id || !rawMsg?.message) return;
    recordMessageStats(rawMsg, session);
    captureViewOnceMessage(rawMsg);

    const entry = {
        rawMessage: rawMsg.message,
        pushName: rawMsg.pushName || '',
        sessionId: session?.id || ''
    };

    if (session?.messageCache) {
        session.messageCache.set(rawMsg.key.id, entry);
        while (session.messageCache.size > MAX_CACHE_ITEMS) {
            session.messageCache.delete(session.messageCache.keys().next().value);
        }
    }

    messageCache.set(rawMsg.key.id, entry);
    while (messageCache.size > MAX_GLOBAL_CACHE_ITEMS) {
        messageCache.delete(messageCache.keys().next().value);
    }
}

async function requestResendIfEmpty(session, sock, rawMsg) {
    try {
        const msgId = rawMsg?.key?.id;
        if (!msgId || session.pdoRequestedIds.has(msgId)) return;
        if (typeof sock?.requestPlaceholderResend !== 'function') return;
        session.pdoRequestedIds.add(msgId);
        if (session.pdoRequestedIds.size > 500) {
            session.pdoRequestedIds.delete(session.pdoRequestedIds.values().next().value);
        }
        console.log(`[PDO-RESEND][${session.id}] Requesting decrypted copy for empty message ${msgId}...`);
        await sock.requestPlaceholderResend(rawMsg.key);
        setTimeout(() => {
            if (!session.messageCache.has(msgId) && session.sock === sock) {
                sock.requestPlaceholderResend(rawMsg.key).catch(() => {});
            }
        }, 2000);
    } catch (err) {
        console.warn(`[PDO-RESEND][${session?.id || '?'}] Failed for ${rawMsg?.key?.id}:`, err?.message || err);
    }
}

async function startSession(session) {
    if (!session || session.isStarting) return;
    session.isStarting = true;

    try {
        SessionManager.ensureSessionDirs(session);

        const lib = await ensureBaileysLoaded();
        const makeSocket = getMakeSocketFn(lib);
        if (!makeSocket) {
            throw new Error(`makeWASocket not found in ${BAILEYS_PKG}`);
        }

        const { state, saveCreds } = await lib.useMultiFileAuthState(session.authDir);
        const registeredAtBoot = SessionManager.isSessionRegistered(state, session.authDir);

        session.currentSessionSection = registeredAtBoot ? 'ANDROID' : 'CHROME_PAIR';
        const activeIdentity = SessionManager.getActiveIdentity(session.currentSessionSection);

        const { version } = await SessionManager.resolveLatestWaVersion(lib);
        const targetNumber = session.phone || '';

        console.log(
            `[SESSION][${session.id}] Starting ${activeIdentity.label} via ${BAILEYS_PKG} (WA=${version.join('.')}, registered=${registeredAtBoot})`
        );

        const sock = makeSocket(
            SessionManager.getSocketConfig(
                lib,
                version,
                SessionManager.buildAuthConfig(lib, state, session.currentSessionSection),
                async (key) => {
                    const cached = key?.id
                        ? (session.messageCache.get(key.id) || messageCache.get(key.id))
                        : null;
                    return cached?.rawMessage || undefined;
                },
                session.currentSessionSection,
                session.currentSessionSection === 'ANDROID',
                session
            )
        );

        session.sock = sock;

        if (session.currentSessionSection === 'ANDROID') {
            sock.public = getSessionSetting(session.id, 'mode', 'public') !== 'self';

            if (sock?.ws && typeof sock.ws.on === 'function') {
                sock.ws.on('CB:message', (node) => {
                    try {
                        const id = node?.attrs?.id;
                        if (!id) return;
                        const children = Array.isArray(node.content)
                            ? node.content.map((c) => `${c.tag}${c.attrs?.mediatype ? `(${c.attrs.mediatype})` : ''}`)
                            : [];
                        session.rawStanzaInfo.set(id, { attrs: node.attrs, children });
                        if (session.rawStanzaInfo.size > 300) {
                            session.rawStanzaInfo.delete(session.rawStanzaInfo.keys().next().value);
                        }
                    } catch (_) {}
                });
            }

            try {
                installViewOnceCache(sock, lib);
                console.log(`[VV-CACHE][${session.id}] Attached view-once hook to ${activeIdentity.label}.`);
            } catch (err) {
                logErr(`VV-CACHE:${session.id}`, err);
            }

            if (typeof handleMessage.setupEventListeners === 'function') {
                try {
                    handleMessage.setupEventListeners(sock, null);
                } catch (err) {
                    logErr(`EVENT-LISTENERS:${session.id}`, err);
                }
            }
        }

        sock.ev.on('creds.update', async () => {
            try {
                await saveCreds();
                const nowReg = Boolean(sock?.authState?.creds?.registered || state?.creds?.registered);
                if (nowReg && session.currentSessionSection === 'CHROME_PAIR') {
                    console.log(`[CHROME-PAIR][${session.id}] Credentials saved (registered=true)! Waiting for handoff to Android Section...`);
                }
            } catch (err) {
                logErr(`SAVE-CREDS:${session.id}`, err);
            }
        });

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update || {};
            if (connection) session.connectionStatus = connection;

            const isRegisteredNow = SessionManager.isSessionRegistered(sock?.authState || state, session.authDir);

            // SECTION 1 ONLY: Request pairing code when unregistered (only if targetNumber was provided)
            if (
                session.currentSessionSection === 'CHROME_PAIR' &&
                qr &&
                !isRegisteredNow &&
                !session.pairingRequested &&
                targetNumber
            ) {
                session.pairingRequested = true;
                try {
                    await sleep(1000);
                    if (session.sock !== sock || manualCloseSocks.has(sock)) return;
                    const pairInfo = await SessionManager.requestPrimaryPairingCode(session, sock, targetNumber);
                    if (session.pendingPairWaiter) {
                        session.pendingPairWaiter.resolve(pairInfo);
                    }
                } catch (err) {
                    session.pairingRequested = false;
                    logErr(`CHROME-PAIR:${session.id}`, err);
                    if (session.pendingPairWaiter) {
                        session.pendingPairWaiter.reject(err);
                    }
                }
            }

            if (connection === 'close') {
                const wasManualClose = manualCloseSocks.has(sock);
                if (session.sock === sock) session.sock = null;
                session.isStarting = false;
                session.pairingRequested = false;
                session.connectedAt = null;
                SessionManager.syncShadowSession(session);

                if (wasManualClose) {
                    return;
                }

                const statusCode =
                    lastDisconnect?.error instanceof Boom
                        ? lastDisconnect.error.output?.statusCode
                        : (lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.statusCode);

                const restartRequiredCode = lib?.DisconnectReason?.restartRequired || 515;
                const loggedOutCode = lib?.DisconnectReason?.loggedOut || 401;

                if (statusCode === loggedOutCode || statusCode === 401) {
                    session.consecutive401Count += 1;
                    if (session.currentSessionSection === 'CHROME_PAIR' || session.consecutive401Count >= 3) {
                        console.log(
                            `[SESSION][${session.id}] Logged out (${statusCode}, attempts=${session.consecutive401Count}). Removing unregistered/logged-out session...`
                        );
                        session.consecutive401Count = 0;
                        session.latestPairingCode = '';
                        if (session.pendingPairWaiter) {
                            session.pendingPairWaiter.reject(new Error(`Connection rejected (${statusCode})`));
                        }
                        SessionManager.wipeSessionAuthDir(session);
                        // Do NOT auto-restart unregistered manual pairing sessions endlessly
                        if (session.currentSessionSection === 'CHROME_PAIR') {
                            session.connectionStatus = 'close';
                            return;
                        }
                        session.currentSessionSection = 'CHROME_PAIR';
                        scheduleSessionReconnect(session, 3000);
                    } else {
                        console.log(`[SESSION][${session.id}] Transient 401 (${session.consecutive401Count}/3) — keeping session and reconnecting...`);
                        scheduleSessionReconnect(session, 4000);
                    }
                } else if (statusCode === 405) {
                    session.consecutive405Count = (session.consecutive405Count || 0) + 1;
                    if (session.currentSessionSection === 'ANDROID') {
                        session.useWebBrowserFallback = !session.useWebBrowserFallback;
                    }
                    console.log(
                        `[SESSION][${session.id}] Connection rejected (405, attempt=${session.consecutive405Count}) — refreshing WA version & retrying with ${session.useWebBrowserFallback ? 'Ubuntu/Chrome' : 'Android/Chrome'}...`
                    );
                    SessionManager.resolveLatestWaVersion(lib, true).catch(() => {});
                    if (session.pendingPairWaiter && session.currentSessionSection === 'CHROME_PAIR' && session.consecutive405Count >= 2) {
                        session.pendingPairWaiter.reject(new Error('Connection rejected (405) — WA version/IP blocked, dobara try karein'));
                        session.connectionStatus = 'close';
                        return;
                    }
                    const delay405 = Math.min(5000 * session.consecutive405Count, 20000);
                    scheduleSessionReconnect(session, delay405);
                } else if (statusCode === 403) {
                    console.log(`[SESSION][${session.id}] Temporary disconnect (403) — keeping session intact and reconnecting...`);
                    if (session.pendingPairWaiter && session.currentSessionSection === 'CHROME_PAIR') {
                        session.pendingPairWaiter.reject(new Error('Connection rejected (403)'));
                    }
                    scheduleSessionReconnect(session, 5000);
                } else if (statusCode === 440) {
                    console.log(`[SESSION][${session.id}] Connection replaced (440) — waiting 8s before reconnecting...`);
                    scheduleSessionReconnect(session, 8000);
                } else if (statusCode === restartRequiredCode || statusCode === 515) {
                    console.log(`[SESSION][${session.id}] Restart required (515). Switching to Android Main Section...`);
                    scheduleSessionReconnect(session, 500);
                } else {
                    console.log(`[SESSION][${session.id}] Connection closed (${statusCode || 'unknown'}). Reconnecting...`);
                    scheduleSessionReconnect(session, 2500);
                }
            } else if (connection === 'open') {
                session.consecutive401Count = 0;
                session.consecutive405Count = 0;
                if (session.currentSessionSection === 'CHROME_PAIR') {
                    console.log(`[SESSION][${session.id}] Paired in Section 1! Saving creds and switching to Section 2 (Android)...`);
                    try { await saveCreds(); } catch (_) {}
                    await sleep(600);
                    manualCloseSocks.add(sock);
                    if (session.sock === sock) session.sock = null;
                    session.isStarting = false;
                    session.pairingRequested = false;
                    session.latestPairingCode = '';
                    SessionManager.syncShadowSession(session);
                    try { sock.end(new Error('Handing off to Android Main Section')); } catch (_) {}
                    scheduleSessionReconnect(session, 500);
                    return;
                }

                // SECTION 2 (ANDROID): Silent Connection (no inbox message sent)
                session.connectionStatus = 'open';
                session.isStarting = false;
                session.pairingRequested = false;
                session.latestPairingCode = '';
                session.connectedAt = Date.now();
                SessionManager.syncShadowSession(session);
                const connectedTarget = jidToNumber(sock?.user?.id) || targetNumber;
                const sessionBrand = getSessionBrandSafe(connectedTarget || session.id);
                console.log(
                    `[ANDROID-MAIN][${session.id}] ${sessionBrand.name} (${sessionBrand.ownerName}) Connected silently as ${connectedTarget} via ${SessionManager.ANDROID_MAIN_IDENTITY.label}`
                );
            }
        });

        // Only process message history / upserts in Section 2 (ANDROID)
        if (session.currentSessionSection === 'ANDROID') {
            sock.ev.on('messaging-history.set', ({ messages }) => {
                try {
                    const list = Array.isArray(messages) ? messages : [];
                    for (const rawMsg of list) {
                        if (rawMsg?.key?.id && rawMsg?.message) {
                            cacheIncomingRawMessage(session, rawMsg);
                        }
                    }
                } catch (_) {}
            });

            sock.ev.on('messages.update', async (updates) => {
                try {
                    const REVOKE_STUB = lib?.proto?.WebMessageInfo?.StubType?.REVOKE ?? 1;
                    const list = Array.isArray(updates) ? updates : [];
                    for (const item of list) {
                        const msgObj = item?.update?.message || item?.message;
                        if (item?.key?.id && msgObj) {
                            cacheIncomingRawMessage(session, {
                                key: item.key,
                                message: msgObj,
                                pushName: item?.pushName || ''
                            });
                        }

                        // Status view/like/cache + Anti-Delete Status recovery on update
                        const remoteJid = item?.key?.remoteJid;
                        if (remoteJid === 'status@broadcast' && !item?.key?.fromMe) {
                            const protoMsg = item?.update?.message?.protocolMessage
                                || item?.update?.message?.ephemeralMessage?.message?.protocolMessage
                                || item?.message?.protocolMessage;
                            const isRevoke = item?.update?.messageStubType === REVOKE_STUB
                                || item?.update?.messageStubType === 1
                                || protoMsg?.type === 0
                                || protoMsg?.type === 'REVOKE';
                            if (isRevoke) {
                                const deletedId = protoMsg?.key?.id || item?.key?.id;
                                await recoverDeletedStatus(session, sock, deletedId, item?.key?.participant || '');
                            } else if (msgObj) {
                                await handleIncomingStatus(lib, session, sock, {
                                    key: item.key,
                                    message: msgObj,
                                    pushName: item?.pushName || ''
                                });
                            }
                        }
                    }
                } catch (_) {}
            });

            sock.ev.on('messages.upsert', async (upsert) => {
                const messages = Array.isArray(upsert?.messages) ? upsert.messages : [];
                for (const rawMsg of messages) {
                    if (!rawMsg?.key?.id) continue;

                    // Handle incoming WhatsApp Statuses (Auto View, Auto Like, Anti-Delete Status)
                    if (rawMsg.key.remoteJid === 'status@broadcast') {
                        const protoMsg = rawMsg.message?.protocolMessage || rawMsg.message?.ephemeralMessage?.message?.protocolMessage;
                        if (protoMsg && (protoMsg.type === 0 || protoMsg.type === 'REVOKE')) {
                            const deletedId = protoMsg?.key?.id || rawMsg.key.id;
                            await recoverDeletedStatus(session, sock, deletedId, rawMsg.key.participant || '');
                        } else {
                            await handleIncomingStatus(lib, session, sock, rawMsg);
                        }
                        continue;
                    }

                    if (!rawMsg?.message) {
                        const stanza = session.rawStanzaInfo.get(rawMsg.key.id);
                        console.warn(
                            `[MSG-EMPTY][${session.id}] type=${upsert?.type || 'unknown'} id=${rawMsg.key.id} fromMe=${Boolean(rawMsg.key.fromMe)} stub=${rawMsg?.messageStubType || 'none'} chat=${rawMsg.key.remoteJid} stanza=${stanza ? JSON.stringify(stanza.children) : 'none'}`
                        );
                        if (rawMsg?.messageStubType === 2) {
                            healBrokenSession(session, sock, rawMsg.key.participant || rawMsg.key.remoteJid, false);
                        }
                        requestResendIfEmpty(session, sock, rawMsg);
                        continue;
                    }

                    const msgKeys = Object.keys(rawMsg.message);
                    if (msgKeys.some((k) => /image|video|audio|ptv|viewOnce/i.test(k))) {
                        console.log(
                            `[MEDIA-IN][${session.id}] type=${upsert?.type || 'unknown'} fromMe=${Boolean(rawMsg.key.fromMe)} id=${rawMsg.key.id} keys=${JSON.stringify(msgKeys)}`
                        );
                    }

                    cacheIncomingRawMessage(session, rawMsg);

                    try {
                        const normalized = normalizeMessage(lib, rawMsg, sock, session.messageCache);
                        if (!normalized) continue;
                        await handleMessage(sock, normalized, upsert, null);
                    } catch (err) {
                        logErr(`HANDLE_MESSAGE:${session.id}`, err);
                    }
                }
            });
        }
    } catch (err) {
        session.isStarting = false;
        session.pairingRequested = false;
        logErr(`SESSION:${session.id}`, err);
        if (session.pendingPairWaiter) {
            session.pendingPairWaiter.reject(err);
        }
        scheduleSessionReconnect(session, 5000);
    }
}

SessionManager.startSession = startSession;

async function bootAllSessions() {
    try {
        await ensureBaileysLoaded();
    } catch (err) {
        logErr('BAILEYS_BOOT', err);
    }
    SessionManager.resetStaleSessionIfEnabled();
    const storedIds = SessionManager.discoverStoredSessionIds();

    if (storedIds.length > 0) {
        console.log(`[SESSION] Found ${storedIds.length} registered session(s): ${storedIds.join(', ')}`);
        for (const id of storedIds) {
            const session = SessionManager.createSessionInstance(id);
            startSession(session);
        }
        return;
    }

    // Manual pairing ONLY: do not auto-start any default number
    console.log('[SESSION] No registered sessions found. Waiting for manual pairing via Web Dashboard, /api/pair, or .pair command.');
}

process.on('unhandledRejection', (err) => logErr('UNHANDLED_REJECTION', err));
process.on('uncaughtException', (err) => logErr('UNCAUGHT_EXCEPTION', err));

startWebServer();
bootAllSessions();

// Auto-Reconnect Watchdog: if any registered session is offline and not currently reconnecting, reconnect automatically
setInterval(() => {
    try {
        for (const session of SessionManager.getAllSessions()) {
            if (
                SessionManager.isSessionRegistered(null, session.authDir) &&
                (!session.sock || session.connectionStatus === 'close') &&
                !session.isStarting &&
                !session.reconnectTimer
            ) {
                console.log(`[WATCHDOG][${session.id}] Registered session offline — triggering auto-reconnect...`);
                startSession(session);
            }
        }
    } catch (_) {}
}, 30000);