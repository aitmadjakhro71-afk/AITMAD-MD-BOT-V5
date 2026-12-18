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
const MAX_CACHE_ITEMS = 150;
const MAX_GLOBAL_CACHE_ITEMS = 600;
const BOT_START_TIME = Date.now();
let latestWaVersion = [2, 3000, 1027934701];
let lastWaVersionFetchAt = 0;
const manualCloseSocks = new WeakSet();

// =====================================================================
// STATUS VAULT & AUTO-STATUS STATE (View / Like / Anti-Delete Status)
// =====================================================================
const statusCache = new Map(); // msgId -> { key, sender, pushName, timestamp, mtype, text, caption, mediaFile, mimetype, ptt, recovered }
const MAX_STATUS_CACHE = 120;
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
    if (err && (tag === 'UNCAUGHT_EXCEPTION' || tag === 'WEB-SERVER' || err.name === 'SyntaxError')) {
        console.error(`[${tag}]`, err.stack || err.message || err);
    } else {
        console.error(`[${tag}]`, err?.message || err);
    }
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
            msgRetryCounterCache: createSimpleCacheStore(250),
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
                keepAliveIntervalMs: 15000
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
            shouldSyncHistoryMessage: () => false,
            generateHighQualityLinkPreview: false,
            connectTimeoutMs: 45000,
            defaultQueryTimeoutMs: 45000,
            keepAliveIntervalMs: 15000,
            retryRequestDelayMs: 250,
            msgRetryCounterCache: session ? session.msgRetryCounterCache : createSimpleCacheStore(250),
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

function clearGlobalSessionCaches(sessionId = '') {
    const cleanSid = normalizePhone(sessionId, '');
    if (cleanSid) {
        const s = SessionManager.getSession(cleanSid);
        if (s) {
            if (s.messageCache) s.messageCache.clear();
            if (s.rawStanzaInfo) s.rawStanzaInfo.clear();
            if (s.pdoRequestedIds) s.pdoRequestedIds.clear();
            if (s.msgRetryCounterCache && typeof s.msgRetryCounterCache.clear === 'function') {
                try { s.msgRetryCounterCache.clear(); } catch (_) {}
            }
        }
        return true;
    }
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
    const allMergedVvVault = Array.from(vvMap.values()).sort((a, b) => (b.time || 0) - (a.time || 0));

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
    const nowMs = Date.now();
    if (!global.__AITMAD_DISK_CACHE__ || (nowMs - global.__AITMAD_DISK_CACHE__.ts) > 30000) {
        global.__AITMAD_DISK_CACHE__ = {
            ts: nowMs,
            disk: getDiskStatsSafe(),
            storage: {
                pairSessions: getFolderStatsSafe(PAIR_SESSIONS_DIR),
                vvMedia: getFolderStatsSafe(VV_MEDIA_DIR),
                antideleteMedia: getFolderStatsSafe(ANTIDELETE_MEDIA_DIR),
                statusMedia: getFolderStatsSafe(STATUS_MEDIA_DIR)
            }
        };
    }
    const disk = global.__AITMAD_DISK_CACHE__.disk;
    const storage = global.__AITMAD_DISK_CACHE__.storage;

    const activeSid = normalizePhone(focusStats.sessionId || focusStats.connectedNumber || '', '');
    const filteredVvVault = activeSid
        ? allMergedVvVault.filter((item) => normalizePhone(item?.sessionId || '', '') === activeSid)
        : allMergedVvVault;
    let adVault = [];
    try {
        adVault = listAntiDeleteVault(activeSid);
    } catch (_) { adVault = []; }
    const privateChatsList = activeSid
        ? getSessionSetting(activeSid, 'knownPrivateJids', [])
        : [];
    const sessionMessages = focusSession?.stats?.messages
        ? { ...focusSession.stats.messages }
        : { ...botStats.messages };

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
        cacheCount: focusSession?.messageCache ? focusSession.messageCache.size : messageCache.size,
        cacheLimit: focusSession ? MAX_CACHE_ITEMS : MAX_GLOBAL_CACHE_ITEMS,
        messages: sessionMessages,
        privateChatsCount: Array.isArray(privateChatsList) ? privateChatsList.length : 0,
        statusSettings: {
            autovv: Boolean(activeSid ? getSessionSetting(activeSid, 'autovv', botState.autovv) : botState.autovv),
            autostatusview: Boolean(activeSid ? getSessionSetting(activeSid, 'autostatusview', botState.autostatusview) : botState.autostatusview),
            autostatuslike: Boolean(activeSid ? getSessionSetting(activeSid, 'autostatuslike', botState.autostatuslike) : botState.autostatuslike),
            antistatus: Boolean(activeSid ? getSessionSetting(activeSid, 'antistatus', botState.antistatus) : botState.antistatus)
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
        antiDelete: { total: adVault.length },
        recentViewOnce: filteredVvVault.slice(0, 15),
        viewOnceVault: filteredVvVault,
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
// WEB SYSTEM LOADER (UI & Code Updater moved to ./web/index.js)
// =====================================================================
function startWebServer() {
    try {
        const webSystem = require('./web/index.js');
        return webSystem.startWebServer({
            BOT_TITLE,
            OWNER_NAME,
            WEB_PORT,
            BOT_START_TIME,
            VV_MEDIA_DIR,
            ANTIDELETE_MEDIA_DIR,
            STATUS_MEDIA_DIR,
            SessionManager,
            getBaileysPkg: () => BAILEYS_PKG,
            getSessionBrandSafe,
            getCombinedStatsPayload,
            clearGlobalSessionCaches,
            clearViewOnceCache,
            clearAntiDeleteCache,
            logErr
        });
    } catch (err) {
        logErr('WEB-SERVER', err);
        const fallback = http.createServer((req, res) => {
            if ((req.url || '').startsWith('/health')) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err?.message || 'web/index.js load failed' }));
            }
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('web/index.js failed to load: ' + (err?.stack || err?.message || err));
        });
        fallback.listen(WEB_PORT, '0.0.0.0', () => {
            console.log(`[WEB-SYSTEM] Fallback server listening on http://0.0.0.0:${WEB_PORT} (check web/index.js!)`);
        });
        return fallback;
    }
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
    session.startingSince = Date.now();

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

        sock.__aitmadSessionId = session.id;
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
                if (session.sock && session.sock !== sock) {
                    return;
                }
                if (session.sock === sock) session.sock = null;
                session.isStarting = false;
                session.startingSince = 0;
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
                    if (session.currentSessionSection === 'CHROME_PAIR' && !SessionManager.isSessionRegistered(null, session.authDir)) {
                        console.log(`[SESSION][${session.id}] Unregistered pairing rejected (${statusCode}). Stopping pairing attempt.`);
                        session.latestPairingCode = '';
                        if (session.pendingPairWaiter) {
                            session.pendingPairWaiter.reject(new Error(`Connection rejected (${statusCode})`));
                        }
                        SessionManager.wipeSessionAuthDir(session);
                        session.connectionStatus = 'close';
                        return;
                    }
                    // Registered ANDROID session: NEVER wipe auth and NEVER switch back to CHROME_PAIR
                    session.consecutive401Count += 1;
                    const retryDelay = Math.min(4000 * session.consecutive401Count, 20000);
                    console.log(`[SESSION][${session.id}] Temporary disconnect (${statusCode}, attempt=${session.consecutive401Count}) — keeping auth intact & reconnecting silently in ${retryDelay / 1000}s...`);
                    scheduleSessionReconnect(session, retryDelay);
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
                    console.log(`[SESSION][${session.id}] Connection replaced (440) — keeping session intact & reconnecting in 10s...`);
                    scheduleSessionReconnect(session, 10000);
                } else if (statusCode === restartRequiredCode || statusCode === 515) {
                    console.log(`[SESSION][${session.id}] Restart required (515). Switching to Android Main Section...`);
                    scheduleSessionReconnect(session, 500);
                } else {
                    console.log(`[SESSION][${session.id}] Connection closed (${statusCode || 'unknown'}). Reconnecting...`);
                    scheduleSessionReconnect(session, 2500);
                }
            } else if (connection === 'open') {
                if (session.sock && session.sock !== sock) return;
                session.startingSince = 0;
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
                                recoverDeletedStatus(session, sock, deletedId, item?.key?.participant || '').catch(() => {});
                            } else if (msgObj) {
                                handleIncomingStatus(lib, session, sock, {
                                    key: item.key,
                                    message: msgObj,
                                    pushName: item?.pushName || ''
                                }).catch(() => {});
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
                            recoverDeletedStatus(session, sock, deletedId, rawMsg.key.participant || '').catch(() => {});
                        } else {
                            handleIncomingStatus(lib, session, sock, rawMsg).catch(() => {});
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
                        setImmediate(() => {
                            Promise.resolve(handleMessage(sock, normalized, upsert, null)).catch((err) => {
                                logErr(`HANDLE_MESSAGE:${session.id}`, err);
                            });
                        });
                    } catch (err) {
                        logErr(`HANDLE_MESSAGE:${session.id}`, err);
                    }
                }
            });
        }
    } catch (err) {
        session.isStarting = false;
        session.startingSince = 0;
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
        storedIds.forEach((id, idx) => {
            const session = SessionManager.createSessionInstance(id);
            setTimeout(() => startSession(session), idx * 400);
        });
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
            if (session.isStarting && !session.pendingPairWaiter && session.currentSessionSection === 'ANDROID' && session.connectionStatus !== 'open' && session.startingSince && (Date.now() - session.startingSince) > 90000) {
                console.log(`[WATCHDOG][${session.id}] Clearing stuck starting lock (>90s)...`);
                session.isStarting = false;
                session.startingSince = 0;
            }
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

// 1GB RAM Optimizer: keeps memory flat across 10-20 concurrent users without disconnecting anyone
setInterval(() => {
    try {
        while (messageCache.size > MAX_GLOBAL_CACHE_ITEMS) {
            messageCache.delete(messageCache.keys().next().value);
        }
        while (statusCache.size > MAX_STATUS_CACHE) {
            statusCache.delete(statusCache.keys().next().value);
        }
        for (const session of SessionManager.getAllSessions()) {
            if (session.messageCache) {
                while (session.messageCache.size > MAX_CACHE_ITEMS) {
                    session.messageCache.delete(session.messageCache.keys().next().value);
                }
            }
            if (session.rawStanzaInfo && session.rawStanzaInfo.size > 100) {
                while (session.rawStanzaInfo.size > 100) {
                    session.rawStanzaInfo.delete(session.rawStanzaInfo.keys().next().value);
                }
            }
            if (session.pdoRequestedIds && session.pdoRequestedIds.size > 150) {
                while (session.pdoRequestedIds.size > 150) {
                    session.pdoRequestedIds.delete(session.pdoRequestedIds.values().next().value);
                }
            }
            if (session.seenStatusIds && session.seenStatusIds.size > 200) {
                while (session.seenStatusIds.size > 200) {
                    session.seenStatusIds.delete(session.seenStatusIds.values().next().value);
                }
            }
        }
        const heapMB = process.memoryUsage().heapUsed / 1024 / 1024;
        if (heapMB > 420 && typeof global.gc === 'function') {
            try { global.gc(); } catch (_) {}
        }
    } catch (_) {}
}, 60000);