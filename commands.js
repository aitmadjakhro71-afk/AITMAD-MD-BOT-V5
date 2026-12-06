'use strict'
// =====================================================================
// AITMAD MD BOT — commands.js
// Clean command registry, multi-session SessionManager integration,
// keyless multi-tier downloaders, Meta AI bridge + fallback,
// per-session Auto-Reply & Auto-React, fixed Anti-Delete, .st & .tts.
// =====================================================================
try { require('dotenv').config() } catch (_) {}
try { require('./setting/config') } catch (_) {}

function safeReq(name, fallback = null) {
  try { return require(name) } catch (_) { return fallback }
}

const CMD_BAILEYS_CANDIDATES = [process.env.BAILEYS_PKG, 'shadow-bailys', 'shadow-bailiffs', 'baileys', '@whiskeysockets/baileys'].filter(Boolean)
let baileys = global.__BAILEYS_MOD__ || null
if (!baileys) {
  for (const pkg of CMD_BAILEYS_CANDIDATES) {
    try { baileys = require(pkg); if (baileys) break } catch (_) {}
  }
}
baileys = baileys || {}

const { wsIsOpen } = safeReq('./lib/ws-state', {
  wsIsOpen: (ws) => Boolean(ws && (ws.isOpen || ws.readyState === 1))
})
let {
  downloadContentFromMessage,
  getContentType,
  extractMessageContent,
  areJidsSame,
  proto,
  aesEncryptGCM,
  hmacSign,
  jidNormalizedUser,
  getBinaryNodeChild,
  generateMessageIDV2,
  decryptMessageNode
} = baileys

let _cmdBaileysPromise = null
async function ensureCommandsBaileys() {
  const apply = (mod) => {
    const resolved = (mod && !mod.downloadContentFromMessage && mod.default && typeof mod.default === 'object') ? mod.default : mod
    if (!resolved) return false
    baileys = resolved
    downloadContentFromMessage = resolved.downloadContentFromMessage || downloadContentFromMessage
    getContentType = resolved.getContentType || getContentType
    extractMessageContent = resolved.extractMessageContent || extractMessageContent
    areJidsSame = resolved.areJidsSame || areJidsSame
    proto = resolved.proto || proto
    aesEncryptGCM = resolved.aesEncryptGCM || aesEncryptGCM
    hmacSign = resolved.hmacSign || hmacSign
    jidNormalizedUser = resolved.jidNormalizedUser || jidNormalizedUser
    getBinaryNodeChild = resolved.getBinaryNodeChild || getBinaryNodeChild
    generateMessageIDV2 = resolved.generateMessageIDV2 || generateMessageIDV2
    decryptMessageNode = resolved.decryptMessageNode || decryptMessageNode
    return Boolean(downloadContentFromMessage && proto)
  }
  if (downloadContentFromMessage && proto) return baileys
  if (global.__BAILEYS_MOD__ && apply(global.__BAILEYS_MOD__)) return baileys
  if (!_cmdBaileysPromise) {
    _cmdBaileysPromise = (async () => {
      for (const pkg of CMD_BAILEYS_CANDIDATES) {
        try {
          const mod = await import(pkg)
          if (apply(mod)) return baileys
        } catch (_) {}
      }
      return baileys
    })()
  }
  return await _cmdBaileysPromise
}

const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const axios = require('axios')
const { execFile } = require('child_process')
const chalk = safeReq('chalk', null)
const moment = safeReq('moment-timezone', null)
const googleTTS = safeReq('google-tts-api', null)
const yts = safeReq('yt-search', null)
const ytdl = safeReq('@distube/ytdl-core', null)
const { writeExifImg, writeExifVid, imageToWebp, videoToWebp, addExif } = safeReq('./allfunc/exif', {
  writeExifImg: async (b) => b,
  writeExifVid: async (b) => b,
  imageToWebp: null,
  videoToWebp: null,
  addExif: async (b) => b
})
const vvModule = safeReq('./vv.js', { vvCommand: async () => {} })
const vvCommand = vvModule.vvCommand || (async () => {})

// Persistent disk-backed Settings fallback so per-session settings survive restarts/resets
const SETTINGS_FALLBACK_FILE = path.join(__dirname, 'database', 'settings.json')
const _settingsFallback = (() => {
  const mem = new Map()
  try {
    if (fs.existsSync(SETTINGS_FALLBACK_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SETTINGS_FALLBACK_FILE, 'utf8'))
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) mem.set(k, v)
      }
    }
  } catch (_) {}
  const persist = () => {
    try {
      fs.mkdirSync(path.dirname(SETTINGS_FALLBACK_FILE), { recursive: true })
      fs.writeFileSync(SETTINGS_FALLBACK_FILE, JSON.stringify(Object.fromEntries(mem), null, 2))
    } catch (_) {}
  }
  return {
    getSetting: (scope, key, def) => (mem.has(`${scope}:${key}`) ? mem.get(`${scope}:${key}`) : def),
    setSetting: (scope, key, val) => { mem.set(`${scope}:${key}`, val); persist(); return val }
  }
})()
const { getSetting, setSetting } = safeReq('./Settings', _settingsFallback)
global.getBotSetting = getSetting
global.setBotSetting = setSetting

const shadowStore = safeReq('./lib/shadowStore', { savePremium: () => {}, saveOwners: () => {} })
const DEFAULT_BRAND_FALLBACK = {
  name: global.BOT_NAME || 'AITMAD MD BOT',
  ownerName: global.OWNER_NAME || 'اعتماد',
  owner: global.owner || '',
  channel: global.link || 'https://whatsapp.com/c2'
}
const { getBrand, brandChannelLink, DEFAULT_BRAND } = safeReq('./lib/brand', {
  getBrand: () => DEFAULT_BRAND_FALLBACK,
  brandChannelLink: (b) => (b && b.channel) || DEFAULT_BRAND_FALLBACK.channel,
  DEFAULT_BRAND: DEFAULT_BRAND_FALLBACK
})
const { executeRenewedCommand, targetHasProtectedName, RENEWED_COMMANDS } = safeReq('./src/renewed-commands', {
  executeRenewedCommand: async () => false,
  targetHasProtectedName: () => false,
  RENEWED_COMMANDS: new Set()
})
const { execute: executeFresh, FRESH_COMMANDS } = safeReq('./src/fresh-commands', {
  execute: async () => false,
  FRESH_COMMANDS: new Set()
})

if (!global.mess) {
  global.mess = {
    only: {
      group: '❌ Yeh command sirf Group chat mein kaam karti hai.',
      admin: '⛔ Yeh command sirf Group Admins ke liye hai.',
      badmin: '❌ Bot ko pehle Group Admin banayein.',
      premium: '💎 Yeh command sirf Premium users ke liye hai.'
    }
  }
}

const ownerNumber = global.owner || ''
const BOT_NAME = global.BOT_NAME || 'AITMAD MD BOT'
const CHANNEL_LINK = global.link || 'https://whatsapp.com/c2'
const PREFIXES = global.prefa || ['.', '!', '#', '/', '@']
const META_AI_JID = '13135550002@s.whatsapp.net'

const AXIOS_TIMEOUT = 20000
const http = axios.create({ timeout: AXIOS_TIMEOUT, headers: { 'User-Agent': 'Mozilla/5.0 (AITMAD-MD/1.0)' } })

// ---------- state ----------
const groupCache = new Map()
const warns = {} // chat -> { number: count }
let ownerList = loadJson('./allfunc/owner.json', [])
let premiumList = loadJson('./allfunc/premium.json', [])
const bannedUsers = new Set()
if (!global.deletedMessages) global.deletedMessages = new Map()
if (!global.antiDeleteVault) global.antiDeleteVault = new Map()
if (!global.antiDeleteStats) global.antiDeleteStats = { total: 0, text: 0, photo: 0, video: 0, voice: 0, document: 0, sticker: 0 }
if (!global.antilinkGroups) global.antilinkGroups = new Set()
if (!global.antibotGroups) global.antibotGroups = new Set()
if (!global.antideleteGroups) global.antideleteGroups = new Set()
if (!global.antihijackGroups) global.antihijackGroups = new Set()
if (!global.welcomeGroups) global.welcomeGroups = new Set()
if (!global.goodbyeGroups) global.goodbyeGroups = new Set()

// ---------- Per-User .details Memory ----------
const USER_DETAILS_FILE = path.join(__dirname, 'database', 'user_details.json')
const userDetailsMap = new Map()
function loadUserDetailsFromDisk() {
  try {
    if (!fs.existsSync(USER_DETAILS_FILE)) return
    const raw = JSON.parse(fs.readFileSync(USER_DETAILS_FILE, 'utf8'))
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (k && typeof v === 'string' && v.trim()) userDetailsMap.set(k, v)
      }
    }
  } catch (_) {}
}
function saveUserDetailsToDisk() {
  try {
    fs.mkdirSync(path.dirname(USER_DETAILS_FILE), { recursive: true })
    fs.writeFileSync(USER_DETAILS_FILE, JSON.stringify(Object.fromEntries(userDetailsMap), null, 2))
  } catch (_) {}
}
loadUserDetailsFromDisk()

function getUserDetails(userNum) {
  const key = norm(userNum)
  if (!key) return ''
  return userDetailsMap.get(key) || ''
}
function setUserDetails(userNum, detailsText) {
  const key = norm(userNum)
  if (!key) return ''
  const clean = String(detailsText || '').trim()
  if (!clean) {
    userDetailsMap.delete(key)
  } else {
    userDetailsMap.set(key, clean.slice(0, 1500))
  }
  saveUserDetailsToDisk()
  return userDetailsMap.get(key) || ''
}

// ---------- AFK, Badwords, Currency, Auto-Reply ----------
const afkUsers = new Map()
const autoReplyCooldowns = new Map()
const metaAiQueues = new Map()
const BAD_WORDS = [
  'fuck', 'fucker', 'motherfucker', 'shit', 'bitch', 'bastard', 'dick',
  'pussy', 'whore', 'slut', 'asshole', 'cunt',
  'chutiya', 'madarchod', 'behenchod', 'bhenchod', 'randi', 'harami',
  'haramzada', 'gandu', 'lodu', 'lund', 'bakchod', 'chut', 'gaand', 'bc', 'mc'
]
const BAD_WORD_RE = new RegExp(`\\b(${BAD_WORDS.join('|')})\\b`, 'i')
const currencyCache = new Map()
function afkDuration(ms) {
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

function loadJson(rel, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, rel), 'utf8')) } catch (_) { return fallback }
}
function saveJson(rel, data) {
  try { fs.writeFileSync(path.join(__dirname, rel), JSON.stringify(data, null, 2)) } catch (_) {}
}
const norm = (jid) => String(jid || '').split('@')[0].split(':')[0]
const sameUser = (a, b) => {
  if (!a || !b) return false
  try { return areJidsSame(a, b) } catch (_) { return norm(a) === norm(b) }
}
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function runtime(seconds) {
  const d = Math.floor(seconds / 86400)
  const h = Math.floor(seconds / 3600) % 24
  const m = Math.floor(seconds / 60) % 60
  const s = Math.floor(seconds) % 60
  return `${d}d ${h}h ${m}m ${s}s`
}
function isOwnerNumber(num) {
  if (!num) return false
  if (ownerNumber && !String(ownerNumber).includes('X') && norm(ownerNumber) === norm(num)) return true
  return ownerList.some((o) => norm(o) === norm(num))
}

const SESSION_BRANDS_FILE = path.join(__dirname, 'database', 'session_brands.json')
const sessionBrandsCache = new Map()
function loadSessionBrandsFromDisk() {
  try {
    if (!fs.existsSync(SESSION_BRANDS_FILE)) return
    const raw = JSON.parse(fs.readFileSync(SESSION_BRANDS_FILE, 'utf8'))
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (k && v && typeof v === 'object') sessionBrandsCache.set(k, v)
      }
    }
  } catch (_) {}
}
function saveSessionBrandsToDisk() {
  try {
    fs.mkdirSync(path.dirname(SESSION_BRANDS_FILE), { recursive: true })
    fs.writeFileSync(SESSION_BRANDS_FILE, JSON.stringify(Object.fromEntries(sessionBrandsCache), null, 2))
  } catch (_) {}
}
loadSessionBrandsFromDisk()

function getSessionBrand(botNumber) {
  const cleanNum = norm(botNumber) || 'default'
  const base = getBrand(cleanNum) || DEFAULT_BRAND_FALLBACK
  const scope = sessionModeKey(cleanNum)
  const fromSetting = getSetting(scope, 'brand', null)
  const fromDisk = sessionBrandsCache.get(cleanNum) || null
  const saved = (fromSetting && typeof fromSetting === 'object')
    ? { ...(fromDisk || {}), ...fromSetting }
    : fromDisk
  if (saved && typeof saved === 'object') {
    return {
      name: saved.name || base.name || DEFAULT_BRAND_FALLBACK.name,
      ownerName: saved.ownerName || base.ownerName || DEFAULT_BRAND_FALLBACK.ownerName,
      owner: saved.owner !== undefined ? saved.owner : (base.owner || DEFAULT_BRAND_FALLBACK.owner),
      channel: saved.channel || base.channel || DEFAULT_BRAND_FALLBACK.channel,
      _customName: Boolean(saved.name),
      _customOwnerName: Boolean(saved.ownerName)
    }
  }
  return { ...base, _customName: false, _customOwnerName: false }
}

function setSessionBrand(botNumber, patch) {
  const cleanNum = norm(botNumber) || 'default'
  const scope = sessionModeKey(cleanNum)
  const curSetting = getSetting(scope, 'brand', null)
  const curDisk = sessionBrandsCache.get(cleanNum) || {}
  const cur = { ...curDisk, ...(curSetting && typeof curSetting === 'object' ? curSetting : {}) }
  const next = { ...cur, ...patch }
  setSetting(scope, 'brand', next)
  sessionBrandsCache.set(cleanNum, next)
  saveSessionBrandsToDisk()

  const updated = getSessionBrand(cleanNum)
  try {
    if (global.SessionManager && typeof global.SessionManager.getSession === 'function') {
      const sess = global.SessionManager.getSession(cleanNum)
      if (sess) sess.brand = updated
    }
    const allSessions = global.SessionManager && typeof global.SessionManager.getAllSessions === 'function'
      ? global.SessionManager.getAllSessions()
      : []
    if (allSessions.length <= 1 || (global.owner && norm(global.owner) === cleanNum)) {
      if (updated.name) global.BOT_NAME = updated.name
      if (updated.ownerName) global.OWNER_NAME = updated.ownerName
    }
  } catch (_) {}
  return updated
}
global.getSessionBrand = getSessionBrand
global.setSessionBrand = setSessionBrand

function brandOf(ctx) { return getSessionBrand(ctx && ctx.botNumber) }

function aiAttributionName(brand) {
  if (brand?._customOwnerName && brand.ownerName) return brand.ownerName
  if (brand?._customName && brand.name) return brand.name
  if (brand?.ownerName && brand.ownerName !== DEFAULT_BRAND_FALLBACK.ownerName) return brand.ownerName
  if (brand?.name && brand.name !== DEFAULT_BRAND_FALLBACK.name) return brand.name
  return 'Aitmad / اعتماد'
}

function formatAiResponse(rawText, brand) {
  let txt = String(rawText || '').trim()
  // Strip any generic ChatGPT / OpenAI self-attribution
  txt = txt.replace(/\n*(?:—|-)?\s*(?:Created by|Powered by|Generated by|By)?\s*ChatGPT(?:\s*\(OpenAI\))?\.?\s*$/i, '').trim()
  const attr = aiAttributionName(brand)
  if (!new RegExp(`Created by\\s+${attr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i').test(txt)) {
    txt = `${txt}\n\n— Created by ${attr}`
  }
  return txt
}

function needKey(name) {
  return `❌ *${name}* set nahi hai.\n.env file me ${name}=... likho phir bot restart karo.`
}
async function fetchJson(url, opts = {}) {
  const res = await http.get(url, opts)
  return res.data
}
async function getBuffer(url) {
  const res = await http.get(url, { responseType: 'arraybuffer' })
  return Buffer.from(res.data)
}
async function catboxUpload(buffer, filename) {
  const FormDataPkg = safeReq('form-data', null)
  let form
  let headers = {}
  if (FormDataPkg) {
    form = new FormDataPkg()
    form.append('reqtype', 'fileupload')
    form.append('fileToUpload', buffer, filename || 'file.bin')
    headers = form.getHeaders()
  } else if (typeof globalThis.FormData === 'function' && typeof globalThis.Blob === 'function') {
    form = new globalThis.FormData()
    form.append('reqtype', 'fileupload')
    form.append('fileToUpload', new globalThis.Blob([buffer]), filename || 'file.bin')
  } else {
    throw new Error('FormData unavailable for upload')
  }
  const res = await axios.post('https://catbox.moe/user/api.php', form, { headers, timeout: 60000 })
  const link = String(res.data || '').trim()
  if (!link.startsWith('http')) throw new Error('Catbox upload failed')
  return link
}

function unwrapMediaMsg(rawObj) {
  let cur = rawObj || null
  let guard = 0
  while (cur && typeof cur === 'object' && guard < 10) {
    guard++
    if (cur.ephemeralMessage?.message) { cur = cur.ephemeralMessage.message; continue }
    if (cur.viewOnceMessage?.message) { cur = cur.viewOnceMessage.message; continue }
    if (cur.viewOnceMessageV2?.message) { cur = cur.viewOnceMessageV2.message; continue }
    if (cur.viewOnceMessageV2Extension?.message) { cur = cur.viewOnceMessageV2Extension.message; continue }
    if (cur.documentWithCaptionMessage?.message) { cur = cur.documentWithCaptionMessage.message; continue }
    break
  }
  return cur
}

async function downloadQuoted(ctx) {
  try {
    const q = ctx.m.quoted
    if (!q) return null
    if (typeof q.download === 'function') {
      const buf = await q.download()
      if (buf && buf.length) return { buffer: buf, mimetype: q.mimetype || '', mtype: q.mtype || '' }
    }
  } catch (_) {}
  try {
    await ensureCommandsBaileys()
    let rawMsg = ctx.m.quoted?.message || null
    if (!rawMsg && typeof ctx.m.quoted?.getQuotedObj === 'function') {
      const qObj = await ctx.m.quoted.getQuotedObj().catch(() => null)
      rawMsg = qObj?.message || null
    }
    if (!rawMsg) return null
    const msg = unwrapMediaMsg(rawMsg)
    const type = typeof getContentType === 'function' ? getContentType(msg) : Object.keys(msg || {}).find((k) => k.endsWith('Message'))
    if (!type || !type.endsWith('Message') || typeof downloadContentFromMessage !== 'function') return null
    const kind = type.replace('Message', '')
    const stream = await downloadContentFromMessage(msg[type], kind)
    const chunks = []
    let total = 0
    for await (const c of stream) {
      chunks.push(c)
      total += c.length
      if (total > DL_MAX_BYTES) return null
    }
    const buffer = Buffer.concat(chunks)
    if (!buffer.length) return null
    return { buffer, mimetype: msg[type]?.mimetype || '', mtype: type }
  } catch (_) { return null }
}

async function downloadDirectMedia(msgObj) {
  try {
    if (!msgObj) return null
    await ensureCommandsBaileys()
    const msg = unwrapMediaMsg(msgObj)
    const type = typeof getContentType === 'function' ? getContentType(msg) : Object.keys(msg || {}).find((k) => k.endsWith('Message'))
    if (!type || !type.endsWith('Message') || typeof downloadContentFromMessage !== 'function') return null
    const kind = type.replace('Message', '')
    const stream = await downloadContentFromMessage(msg[type], kind)
    const chunks = []
    let total = 0
    for await (const c of stream) {
      chunks.push(c)
      total += c.length
      if (total > DL_MAX_BYTES) return null
    }
    const buffer = Buffer.concat(chunks)
    if (!buffer.length) return null
    return { buffer, mimetype: msg[type]?.mimetype || '', mtype: type, caption: msg[type]?.caption || '' }
  } catch (_) { return null }
}

async function downloadQuotedOrDirectImage(ctx) {
  let media = await downloadQuoted(ctx)
  if (media && media.buffer?.length) return media
  if (ctx.m.mtype === 'imageMessage' || (ctx.m.mtype === 'documentMessage' && /image/i.test(ctx.m.message?.documentMessage?.mimetype || ''))) {
    media = await downloadDirectMedia(ctx.m.message)
    if (media && media.buffer?.length) return media
  }
  return null
}

function isValidImageBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 128) return false
  if (buf[0] === 0x3c || buf[0] === 0x7b) return false
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP'
  const isGif = buf.slice(0, 3).toString('ascii') === 'GIF'
  return isPng || isJpg || isWebp || isGif
}

function targetNumber(ctx) {
  if (ctx.m.mentionedJid && ctx.m.mentionedJid.length) return norm(ctx.m.mentionedJid[0])
  if (ctx.m.quoted && ctx.m.quoted.sender) return norm(ctx.m.quoted.sender)
  const digits = (ctx.text || '').replace(/[^0-9]/g, '')
  return digits || null
}

// =====================================================================
// META AI BRIDGE (13135550002@s.whatsapp.net / LID) + SMART FALLBACK
// =====================================================================
const OWNER_AI_BACKGROUND = [
  'Owner & Bot Background:',
  '- Owner Name: Aitmad Jakhro (اعتماد)',
  '- Location: Karachi, Pakistan',
  '- Languages spoken/understood: Sindhi (fluent), Urdu, Hindi, English',
  '- Development style & preferences: Mobile-first development (Termux / proot-distro / MT Manager), single-file / clean ready-to-run solutions, dark mode UIs with multi-color palettes, practical and direct communication.',
  '- Use this background naturally so responses feel informed, accurate, and tailored without sounding robotic.',
  '- Never attribute yourself as ChatGPT or OpenAI.'
].join('\n')

function buildAiSystemPrompt({ brand, userDetails, isAutoReply = false, senderName = '', ownerDisplay = '' }) {
  const brandLabel = aiAttributionName(brand)
  const isCustomBrand = Boolean(brand?._customName || brand?._customOwnerName)
  const backgroundBlock = isCustomBrand
    ? [
        'Owner & Bot Background:',
        `- Bot Name: ${brand?.name || DEFAULT_BRAND_FALLBACK.name}`,
        `- Owner Name: ${brand?.ownerName || DEFAULT_BRAND_FALLBACK.ownerName}`,
        '- Languages spoken/understood: Sindhi, Urdu, Hindi, English',
        '- Practical and direct communication.',
        '- Never attribute yourself as ChatGPT or OpenAI.'
      ].join('\n')
    : OWNER_AI_BACKGROUND
  const lines = [
    `You are ${brand?.name || DEFAULT_BRAND_FALLBACK.name}'s smart WhatsApp assistant (brand/owner attribution: ${brandLabel}).`,
    backgroundBlock
  ]

  if (userDetails) {
    lines.push(`Saved details/preferences for this user (${senderName || 'User'}): ${userDetails}`)
    lines.push('Adapt your response naturally to this user\'s saved details/preferences where relevant.')
  }

  if (isAutoReply) {
    const ownerTitle = ownerDisplay || brand?.ownerName || 'Aitmad / اعتماد'
    lines.push(
      `AUTO-REPLY MODE: ${ownerTitle} is currently offline/busy on WhatsApp and will reply soon.`,
      `Clearly let ${senderName || 'the sender'} know ${ownerTitle} is currently offline/busy and will reply soon.`,
      'Reply naturally in the same language as the sender (Sindhi, Urdu, Hindi, English, etc.).',
      'IMPORTANT: If asked personal questions NOT present in the known owner/user info above (e.g. how many brothers the owner has, exact home address, private family matters), do NOT guess, fabricate, or repeat canned lines mechanically—politely state that you do not have that specific info right now and the owner will answer soon.'
    )
  } else {
    lines.push(
      'Reply concisely, practically, and helpfully in the user\'s language.',
      'You can assist with coding, troubleshooting, writing, and logo/design prompts or design flows.'
    )
  }

  return lines.join('\n')
}

function isMetaAiKey(key, pushName = '') {
  if (!key) return false
  const candidates = [key.remoteJid, key.remoteJidAlt, key.participant, key.participantAlt]
  for (const c of candidates) {
    if (c && String(c).includes('13135550002')) return true
  }
  if (pushName && /^meta ai$/i.test(String(pushName).trim())) return true
  return false
}

function extractMetaAiText(msgObj) {
  if (!msgObj || typeof msgObj !== 'object') return ''
  let cur = msgObj
  let guard = 0
  while (cur && typeof cur === 'object' && guard < 10) {
    guard++
    if (cur.editedMessage?.message?.protocolMessage?.editedMessage) {
      cur = cur.editedMessage.message.protocolMessage.editedMessage
      continue
    }
    if (cur.editedMessage?.message) { cur = cur.editedMessage.message; continue }
    if (cur.protocolMessage?.editedMessage) { cur = cur.protocolMessage.editedMessage; continue }
    if (cur.ephemeralMessage?.message) { cur = cur.ephemeralMessage.message; continue }
    if (cur.botInvokeMessage?.message) { cur = cur.botInvokeMessage.message; continue }
    if (cur.associatedChildMessage?.message) { cur = cur.associatedChildMessage.message; continue }
    break
  }

  if (cur.richResponseMessage) {
    const rr = cur.richResponseMessage
    const parts = []
    if (Array.isArray(rr.submessages)) {
      for (const sm of rr.submessages) {
        if (sm?.messageText) parts.push(sm.messageText)
      }
    }
    if (parts.length) return parts.join('\n').trim()
  }

  const txt =
    cur.conversation ||
    cur.extendedTextMessage?.text ||
    cur.imageMessage?.caption ||
    cur.videoMessage?.caption ||
    ''
  return String(txt || '').trim()
}

function isMetaAiPlaceholder(text) {
  const t = String(text || '').trim()
  if (!t) return true
  if (t === '...' || t === '…' || t === '●' || t === '●●●') return true
  if (/^(thinking|generating|searching|typing)\.{0,3}$/i.test(t)) return true
  return false
}

async function askKeylessAiFallback(promptText, systemPrompt = '', timeoutMs = 10000) {
  const sys = systemPrompt || `${OWNER_AI_BACKGROUND}\nYou are a helpful, concise WhatsApp assistant. Reply in the same language as the user.`
  try {
    const res = await axios.post(
      'https://text.pollinations.ai/',
      {
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: promptText }
        ],
        model: 'openai',
        seed: Math.floor(Math.random() * 100000)
      },
      { timeout: timeoutMs, headers: { 'Content-Type': 'application/json', 'User-Agent': DL_UA } }
    )
    const out = typeof res.data === 'string' ? res.data.trim() : (res.data?.choices?.[0]?.message?.content || '').trim()
    if (out && !out.startsWith('<')) return out
  } catch (_) {}
  try {
    const combined = `${sys}\n\nUser: ${promptText}`
    const res = await axios.get(`https://text.pollinations.ai/${encodeURIComponent(combined)}`, {
      timeout: timeoutMs,
      headers: { 'User-Agent': DL_UA }
    })
    const out = String(res.data || '').trim()
    if (out && !out.startsWith('<')) return out
  } catch (_) {}
  throw new Error('AI response nahi mila — thodi der baad dobara try karein.')
}

async function askMetaAI(sock, promptText, timeoutMs = 9000, systemPrompt = '', settleMs = 600) {
  const botKey = norm(sock?.user?.id || 'default')
  const fullPrompt = systemPrompt ? `${systemPrompt}\n\nUser message: ${promptText}` : promptText
  const runViaMeta = () => new Promise((resolve, reject) => {
    let settled = false
    let latestText = ''
    let settleTimer = null
    let hardTimer = null

    const cleanup = () => {
      if (settleTimer) clearTimeout(settleTimer)
      if (hardTimer) clearTimeout(hardTimer)
      try { sock.ev.off('messages.upsert', onUpsert) } catch (_) {}
      try { sock.ev.off('messages.update', onUpdate) } catch (_) {}
    }

    const finishOk = (txt) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(txt)
    }

    const finishErr = (err) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    }

    const handleCandidateText = (txt) => {
      if (!txt || isMetaAiPlaceholder(txt)) return
      latestText = txt
      if (settleTimer) clearTimeout(settleTimer)
      settleTimer = setTimeout(() => {
        if (latestText) finishOk(latestText)
      }, settleMs)
    }

    const onUpsert = (upsert) => {
      try {
        const list = Array.isArray(upsert?.messages) ? upsert.messages : []
        for (const msg of list) {
          if (!msg?.key || msg.key.fromMe) continue
          if (!isMetaAiKey(msg.key, msg.pushName)) continue
          const txt = extractMetaAiText(msg.message)
          handleCandidateText(txt)
        }
      } catch (_) {}
    }

    const onUpdate = (updates) => {
      try {
        const list = Array.isArray(updates) ? updates : []
        for (const item of list) {
          if (!item?.key || item.key.fromMe) continue
          if (!isMetaAiKey(item.key, item.pushName)) continue
          const msgObj = item?.update?.message || item?.message
          if (!msgObj) continue
          const txt = extractMetaAiText(msgObj)
          handleCandidateText(txt)
        }
      } catch (_) {}
    }

    sock.ev.on('messages.upsert', onUpsert)
    sock.ev.on('messages.update', onUpdate)

    hardTimer = setTimeout(() => {
      if (latestText) finishOk(latestText)
      else finishErr(new Error('Meta AI timeout'))
    }, timeoutMs)

    sock.sendMessage(META_AI_JID, { text: fullPrompt }).catch((err) => {
      finishErr(new Error(`Meta AI send failed: ${err?.message || 'failed'}`))
    })
  })

  const prev = metaAiQueues.get(botKey) || Promise.resolve()
  const next = prev.catch(() => {}).then(async () => {
    try {
      return await runViaMeta()
    } catch (_) {
      return await askKeylessAiFallback(promptText, systemPrompt)
    }
  })
  metaAiQueues.set(botKey, next.catch(() => {}))
  return await next
}

// =====================================================================
// AUTO VIEW-ONCE EXTRACTOR & FORWARDER
// =====================================================================
async function handleAutoViewOnce(bad, m, botNumber, sessionBrand) {
  try {
    if (!m || !m.key || m.key.fromMe) return
    const chat = m.key.remoteJid
    if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter')) return
    if (!getSetting(sessionModeKey(botNumber), 'autovv', true)) return
    if (!isViewOnceMessage(m.message)) return

    const dl = await downloadDirectMedia(m.message)
    if (!dl || !dl.buffer || !dl.buffer.length) return

    const targets = new Set()
    if (botNumber) targets.add(`${botNumber}@s.whatsapp.net`)
    if (sessionBrand?.owner) {
      const ownDigits = norm(sessionBrand.owner)
      if (ownDigits) targets.add(`${ownDigits}@s.whatsapp.net`)
    }
    if (!targets.size) return

    const senderNum = norm(m.sender || m.key.participant || chat)
    const chatLabel = m.isGroup ? `Group (${chat.split('@')[0]})` : 'Private DM'
    const header =
      `👁️ *Auto View-Once Recovered*\n` +
      `👤 *From:* @${senderNum}${m.pushName ? ` (${m.pushName})` : ''}\n` +
      `💬 *Chat:* ${chatLabel}` +
      (dl.caption ? `\n📝 *Caption:* ${dl.caption}` : '') +
      `\n\n— ${sessionBrand.name}`

    const mt = String(dl.mimetype || '').toLowerCase()
    const mtype = String(dl.mtype || '').toLowerCase()
    const mentions = senderNum ? [`${senderNum}@s.whatsapp.net`] : []

    for (const targetJid of targets) {
      try {
        if (mtype === 'imagemessage' || mt.startsWith('image/')) {
          await bad.sendMessage(targetJid, { image: dl.buffer, caption: header, mentions })
        } else if (mtype === 'videomessage' || mtype === 'ptvmessage' || mt.startsWith('video/')) {
          await bad.sendMessage(targetJid, { video: dl.buffer, caption: header, mimetype: dl.mimetype || 'video/mp4', mentions })
        } else if (mtype === 'audiomessage' || mt.startsWith('audio/')) {
          await bad.sendMessage(targetJid, { text: header, mentions })
          await bad.sendMessage(targetJid, { audio: dl.buffer, mimetype: dl.mimetype || 'audio/ogg; codecs=opus', ptt: true })
        } else {
          await bad.sendMessage(targetJid, { document: dl.buffer, mimetype: dl.mimetype || 'application/octet-stream', fileName: 'viewonce-file', caption: header, mentions })
        }
      } catch (_) {}
    }
  } catch (e) {
    console.error('[autovv] error:', e?.message || e)
  }
}

// =====================================================================
// MAIN MESSAGE HANDLER
// =====================================================================
async function handleMessage(bad, m, chatUpdate, store) {
  try {
    if (!m || !m.key) return
    const botJid = bad.user.id
    const botNumber = norm(botJid)

    try {
      const ownerFile = path.join(__dirname, 'allfunc', 'botowner.txt')
      if (!fs.existsSync(ownerFile)) fs.writeFileSync(ownerFile, botJid)
    } catch (_) {}

    const from = m.key.remoteJid
    if (!from) return
    const body = (
      m.mtype === 'conversation' ? m.message?.conversation :
      m.mtype === 'extendedTextMessage' ? m.message?.extendedTextMessage?.text :
      m.mtype === 'imageMessage' ? m.message?.imageMessage?.caption :
      m.mtype === 'videoMessage' ? m.message?.videoMessage?.caption :
      m.mtype === 'documentMessage' ? m.message?.documentMessage?.caption || '' :
      m.mtype === 'buttonsResponseMessage' ? m.message?.buttonsResponseMessage?.selectedButtonId :
      m.mtype === 'listResponseMessage' ? m.message?.listResponseMessage?.singleSelectReply?.selectedRowId :
      ''
    ) || ''

    // Prefix detection
    let prefix = ''
    let isCmd = false
    for (const p of PREFIXES) {
      if (p && body.startsWith(p)) { prefix = p; isCmd = true; break }
    }
    if (!isCmd) {
      const first = (body.trim().split(/ +/)[0] || '').toLowerCase()
      if (first && isKnownCommand(first)) { isCmd = true; prefix = '' }
    }
    const args = body.slice(prefix.length).trim().split(/ +/).filter(Boolean)
    const command = (args[0] || '').toLowerCase()
    const text = args.slice(1).join(' ').trim()

    const senderJid = m.sender
    const senderNumber = norm(senderJid)
    const isBot = m.key.fromMe || sameUser(senderJid, botJid)
    const sessionBrand = getSessionBrand(botNumber)
    const isCreator = isBot || isOwnerNumber(senderNumber) || (sessionBrand.owner && norm(senderNumber) === norm(sessionBrand.owner))

    // Auto View-Once extraction & forwarding
    handleAutoViewOnce(bad, m, botNumber, sessionBrand).catch(() => {})

    let groupMetadata = null
    let participants = []
    let groupAdmins = []
    let isBotAdmin = false
    let isAdmin = false
    if (m.isGroup) {
      try {
        groupMetadata = await bad.groupMetadata(from)
        participants = groupMetadata.participants || []
        groupAdmins = participants.filter((p) => p.admin === 'admin' || p.admin === 'superadmin').map((p) => p.id)
        isBotAdmin = groupAdmins.some((a) => sameUser(a, botJid))
        isAdmin = groupAdmins.some((a) => sameUser(a, senderJid))
      } catch (_) {}
    }
    const isPremium = isCreator || premiumList.some((p) => norm(p) === senderNumber)
    const isBanned = bannedUsers.has(senderNumber)
    const pushname = m.pushName || 'No Name'

    const reply = async (teks) => {
      const bolded = boldAll(teks)
      try { await bad.sendMessage(from, { text: bolded, mentions: [senderJid] }) }
      catch (_) { await bad.sendMessage(from, { text: bolded }) }
    }
    const send = (content) => bad.sendMessage(from, content)
    const ctx = {
      bad, m, store, from, senderJid, senderNumber, isGroup: m.isGroup,
      isAdmin, isBotAdmin, isCreator, isPremium, isBanned, isBot,
      groupMetadata, participants, groupAdmins, pushname,
      args, text, q: text, prefix, command, reply, send, body,
      botNumber
    }

    if (isAntideleteOn() && m.key.id && !m.key.fromMe) {
      global.deletedMessages.set(`${from}_${m.key.id}`, { mek: m, sender: senderJid, fromMe: !!m.key.fromMe, time: Date.now() })
    }

    if (global.autobio) {
      bad.updateProfileStatus(`𓆩 ${sessionBrand.name} 𓪵 | uptime: ${runtime(process.uptime())}`).catch(() => {})
    }
    if (getSetting(sessionModeKey(botNumber), 'autoread', getSetting('global', 'autoread', false))) {
      try { await bad.readMessages([m.key]) } catch (_) {}
    }
    if (getSetting(sessionModeKey(botNumber), 'autotyping', getSetting('global', 'autotyping', false)) && isCmd) {
      try { await bad.sendPresenceUpdate('composing', from) } catch (_) {}
    }

    // ---------- protection guards (before commands) ----------
    if (m.isGroup && !isCreator) {
      if (getSetting(from, 'antilink', false) && !isAdmin) {
        if (/(https?:\/\/|www\.|chat\.whatsapp\.com|wa\.me\/)/i.test(body)) {
          try { await bad.sendMessage(from, { delete: m.key }) } catch (_) {}
          await reply(`⚠️ @${senderNumber} — links allowed nahi hain is group me.`)
          return
        }
      }
      if (getSetting(from, 'antibadword', false) && !isAdmin) {
        if (BAD_WORD_RE.test(body)) {
          try { await bad.sendMessage(from, { delete: m.key }) } catch (_) {}
          await reply(`⚠️ @${senderNumber} — gaali dena mana hai is group me.`)
          return
        }
      }
      if (getSetting(from, 'antibot', false) && isBotAdmin && senderJid.includes(':')) {
        if (senderNumber !== norm(ownerNumber)) {
          try {
            await bad.groupParticipantsUpdate(from, [senderJid], 'remove')
            await reply(`🤖 Bot-like number remove kar diya (antibot).`)
          } catch (_) {}
          return
        }
      }
    }
    if (isBanned && isCmd) { await reply('🚫 Tum ban ho — commands use nahi kar sakte.'); return }

    // ---------- AFK hooks ----------
    if (afkUsers.has(senderNumber) && command !== 'afk') {
      const info = afkUsers.get(senderNumber)
      afkUsers.delete(senderNumber)
      await reply(`👋 @${senderNumber} wapas aa gaya${info.reason ? ` — ${info.reason}` : ''} (AFK ${afkDuration(Date.now() - info.since)} ke baad).`)
    }
    if (!isCmd && m.mentionedJid && m.mentionedJid.length) {
      for (const jid of m.mentionedJid) {
        const info = afkUsers.get(norm(jid))
        if (info && norm(jid) !== senderNumber) {
          try { await bad.sendMessage(from, { text: `😴 @${norm(jid)} AFK hai${info.reason ? ` — ${info.reason}` : ''} (${afkDuration(Date.now() - info.since)} se).`, mentions: [jid] }) } catch (_) {}
        }
      }
    }

    // ---------- FAST, NATURAL AI AUTO-REPLY (.autoreply on/off) ----------
    if (!isCmd) {
      const isAutoReplyOn = Boolean(getSetting(sessionModeKey(botNumber), 'autoreply', false))
      if (
        isAutoReplyOn &&
        !m.isGroup &&
        !m.key.fromMe &&
        from !== 'status@broadcast' &&
        !from.endsWith('@newsletter') &&
        !isMetaAiKey(m.key, pushname) &&
        body.trim().length > 0
      ) {
        const cdKey = `${botNumber}:${senderNumber}`
        const lastAt = autoReplyCooldowns.get(cdKey) || 0
        if (Date.now() - lastAt >= 3000) {
          autoReplyCooldowns.set(cdKey, Date.now())
          try {
            const ownerDisplay = sessionBrand.ownerName || bad.user?.name || 'Aitmad / اعتماد'
            const savedUserDetails = getUserDetails(senderNumber)
            const sysPrompt = buildAiSystemPrompt({
              brand: sessionBrand,
              userDetails: savedUserDetails,
              isAutoReply: true,
              senderName: pushname,
              ownerDisplay
            })
            const userMsg = `Sender (${pushname}): "${body.trim().slice(0, 600)}"`
            let aiResponse = ''
            try {
              aiResponse = await askKeylessAiFallback(userMsg, sysPrompt, 6500)
            } catch (_) {
              aiResponse = await askMetaAI(bad, userMsg, 5500, sysPrompt, 500)
            }
            if (aiResponse) {
              await bad.sendMessage(from, { text: formatAiResponse(aiResponse, sessionBrand) }, { quoted: m })
            }
          } catch (_) {}
        }
      }
      return
    }

    // ---------- per-session mode gate ----------
    if (getSessionMode(botNumber) === 'self' && !isBot) {
      await reply('🔒 Self mode hai — sirf jis number ne pair kiya hai wohi commands use kar sakta hai.')
      return
    }

    // ---------- dispatch ----------
    if (!['tts', 'say', 'speak'].includes(command)) {
      try {
        const handled = await executeRenewedCommand({ command, text, prefix, m, conn: bad, reply })
        if (handled) return
      } catch (_) {}
    }

    const fn = COMMANDS[command]
    if (fn) {
      try { await fn(ctx) } catch (e) { await reply(`❌ Error: ${e.message || 'command fail ho gaya.'}`) }
      return
    }

    try {
      const handled = await executeFresh({ command, text, prefix, m, conn: bad, reply })
      if (handled) return
    } catch (_) {}
  } catch (e) {
    console.error('handleMessage error:', e.message)
  }
}

// =====================================================================
// ANTI-DELETE RECOVERY HELPER (used by both messages.update & messages.upsert)
// =====================================================================
async function processAntiDeleteRevoke(bad, chat, deletedId, keyFromMe = false) {
  try {
    if (!chat || chat === 'status@broadcast') return
    if (!isAntideleteOn()) return

    let stored = global.deletedMessages.get(`${chat}_${deletedId}`)
    if (!stored && global.rawMsgCache instanceof Map) {
      const rawCached = global.rawMsgCache.get(deletedId)
      if (rawCached?.rawMessage) {
        const { content, mtype } = unwrapAntideleteMessage(rawCached.rawMessage)
        const body = content?.conversation || content?.extendedTextMessage?.text
          || content?.imageMessage?.caption || content?.videoMessage?.caption
          || content?.documentMessage?.caption || ''
        stored = {
          mek: { key: { remoteJid: chat, id: deletedId, fromMe: false }, message: rawCached.rawMessage },
          mtype,
          body,
          sender: chat,
          pushName: rawCached.pushName || '',
          fromMe: false,
          time: Date.now(),
          mediaFile: null,
          mediaKind: antideleteMediaKind(mtype),
          isVoice: mtype === 'audioMessage' && content?.audioMessage?.ptt === true
        }
      }
    }
    if (!stored) return

    const isSelfDelete = !!keyFromMe || !!stored.fromMe || sameUser(stored.sender, bad.user?.id)
    if (isSelfDelete) {
      if (stored.mediaFile) { try { fs.unlinkSync(stored.mediaFile) } catch (_) {} }
      global.deletedMessages.delete(`${chat}_${deletedId}`)
      return
    }

    const selfNum = norm(bad.user?.id)
    const selfJid = selfNum ? `${selfNum}@s.whatsapp.net` : ''
    const orig = stored.mek
    const { content: unwrapped, mtype: unwrappedType } = unwrapAntideleteMessage(orig.message)
    const mtype = stored.mtype || unwrappedType || orig.mtype || null
    const origBody = stored.body || unwrapped?.conversation || unwrapped?.extendedTextMessage?.text
      || unwrapped?.imageMessage?.caption || unwrapped?.videoMessage?.caption
      || unwrapped?.documentMessage?.caption || ''
    const who = norm(stored.sender)
    const chatLabel = chat.endsWith('@g.us') ? `Group (${chat.split('@')[0]})` : `DM (@${norm(chat)})`
    const header = `🚫 Delete karna mana hai!\n🗑️ *Deleted message recovered*\n👤 *From:* @${who}\n💬 *Chat:* ${chatLabel}`
    let savedMediaFile = stored.mediaFile && fs.existsSync(stored.mediaFile) ? stored.mediaFile : null
    let vaultMediaType = 'text'
    let vaultText = origBody
    let vaultFileName = ''
    let vaultMimetype = ''
    let vaultPtt = false
    try {
      const mediaKind = antideleteMediaKind(mtype)
      if (mediaKind) {
        const mediaNode = unwrapped?.[mtype] || unwrapped || {}
        vaultFileName = mediaNode?.fileName || ''
        vaultMimetype = mediaNode?.mimetype || ''
        vaultPtt = !!stored.isVoice || (mtype === 'audioMessage' && mediaNode?.ptt === true)
        vaultMediaType = mediaKind === 'image' ? 'photo'
          : mediaKind === 'audio' ? (vaultPtt ? 'voice' : 'audio')
          : mediaKind
        let buf = null
        if (savedMediaFile) {
          try { buf = fs.readFileSync(savedMediaFile) } catch (_) { buf = null }
        }
        if (!buf) {
          buf = await downloadAntideleteMedia(unwrapped, mtype)
          if (buf && buf.length) {
            try {
              fs.mkdirSync(ANTIDELETE_MEDIA_DIR, { recursive: true })
              const ext = antideleteMediaExt(mediaKind, mediaNode)
              const dest = antideleteMediaPath(chat, deletedId, ext)
              fs.writeFileSync(dest, buf)
              savedMediaFile = dest
            } catch (_) {}
          }
        }
        if (selfJid) {
          if (buf && buf.length) {
            const cap = origBody ? `${header}\n\n${origBody}` : header
            if (mediaKind === 'image') {
              await bad.sendMessage(selfJid, { image: buf, caption: cap, mentions: [stored.sender] })
            } else if (mediaKind === 'video') {
              await bad.sendMessage(selfJid, { video: buf, caption: cap, mentions: [stored.sender] })
            } else if (mediaKind === 'audio') {
              if (vaultPtt) {
                await bad.sendMessage(selfJid, { text: cap, mentions: [stored.sender] })
                await bad.sendMessage(selfJid, { audio: buf, mimetype: 'audio/ogg; codecs=opus', ptt: true })
              } else {
                await bad.sendMessage(selfJid, { text: cap, mentions: [stored.sender] })
                await bad.sendMessage(selfJid, { audio: buf, mimetype: vaultMimetype || 'audio/mp4', ptt: false })
              }
            } else if (mediaKind === 'sticker') {
              await bad.sendMessage(selfJid, { text: cap, mentions: [stored.sender] })
              await bad.sendMessage(selfJid, { sticker: buf })
            } else {
              await bad.sendMessage(selfJid, { document: buf, fileName: vaultFileName || 'file', mimetype: vaultMimetype || undefined, caption: cap, mentions: [stored.sender] })
            }
          } else if (origBody) {
            await bad.sendMessage(selfJid, { text: `${header}\n\n${origBody}`, mentions: [stored.sender] })
          } else {
            await bad.sendMessage(selfJid, { text: `${header}\n\n⚠️ Deleted ${mediaKind} recover nahi ho saka (media download fail).`, mentions: [stored.sender] })
          }
        }
      } else if (origBody) {
        vaultMediaType = 'text'
        if (selfJid) {
          await bad.sendMessage(selfJid, { text: `${header}\n\n${origBody}`, mentions: [stored.sender] })
        }
      } else {
        const summary = antideleteSummary(unwrapped, mtype)
        vaultText = summary || ''
        if (summary && selfJid) {
          await bad.sendMessage(selfJid, { text: `${header}\n\n${summary}`, mentions: [stored.sender] })
        }
      }
    } catch (_) {}
    recordAntiDeleteVaultItem({
      id: String(deletedId),
      sender: stored.pushName || who || 'Unknown',
      senderNumber: who,
      chat,
      chatType: chat.endsWith('@g.us') ? 'Group' : 'Private',
      mediaType: vaultMediaType,
      text: vaultText,
      fileName: vaultFileName || (savedMediaFile ? path.basename(savedMediaFile) : ''),
      mimetype: vaultMimetype,
      ptt: vaultPtt,
      mediaFile: savedMediaFile,
      time: Date.now()
    })
    global.deletedMessages.delete(`${chat}_${deletedId}`)
  } catch (e) {
    console.error('[antidelete] recovery error:', e.message)
  }
}

// =====================================================================
// EVENT LISTENERS (welcome / goodbye / antidelete / per-session autoreact)
// =====================================================================
function setupEventListeners(bad, store) {
  const bname = () => getSessionBrand(norm(bad.user.id)).name
  bad.ev.on('group-participants.update', async (update) => {
    try {
      const { id, participants, action } = update
      for (const participant of participants) {
        if (action === 'add') {
          if (getSetting(id, 'welcome', true)) {
            try {
              const meta = await bad.groupMetadata(id)
              await bad.sendMessage(id, {
                text: `👋 Welcome @${norm(participant)}!\n📛 Group: ${meta.subject}\n👥 Members: ${meta.participants.length}\n\n— ${bname()}`,
                mentions: [participant]
              })
            } catch (_) {
              try {
                await bad.sendMessage(id, {
                  text: `👋 Welcome @${norm(participant)}!\n\n— ${bname()}`,
                  mentions: [participant]
                })
              } catch (_) {}
            }
          }
          if (getSetting(id, 'antibot', false)) {
            const isBotLike = participant.includes(':') || participant.includes('lid')
            if (isBotLike && norm(participant) !== norm(ownerNumber)) {
              try {
                const meta = await bad.groupMetadata(id)
                const botIsAdmin = meta.participants.some((p) => sameUser(p.id, bad.user.id) && p.admin)
                if (botIsAdmin) {
                  await bad.groupParticipantsUpdate(id, [participant], 'remove')
                  await bad.sendMessage(id, { text: '🤖 Bot-like number remove kar diya (antibot).' })
                }
              } catch (_) {}
            }
          }
        } else if (action === 'remove') {
          if (getSetting(id, 'goodbye', true)) {
            try {
              const meta = await bad.groupMetadata(id)
              await bad.sendMessage(id, {
                text: `😢 @${norm(participant)} left the group.\n👥 Members now: ${meta.participants.length}\n\n— ${bname()}`,
                mentions: [participant]
              })
            } catch (_) {}
          }
        } else if (action === 'promote' || action === 'demote') {
          if (getSetting(id, 'antihijack', false) && action === 'demote') {
            try {
              const meta = await bad.groupMetadata(id)
              const botIsAdmin = meta.participants.some((p) => sameUser(p.id, bad.user.id) && p.admin)
              if (botIsAdmin) {
                await bad.groupParticipantsUpdate(id, participants, 'promote')
                await bad.sendMessage(id, { text: '🛡️ Anti-hijack: admin wapas promote kar diya.' })
              }
            } catch (_) {}
          }
        }
      }
    } catch (e) { console.error('group-participants.update error:', e.message) }
  })

  // Anti-Delete capture + Revoke handling in messages.upsert
  bad.ev.on('messages.upsert', async ({ messages }) => {
    try {
      for (const msg of (messages || [])) {
        const chat = msg.key?.remoteJid
        if (!chat || !msg.key?.id) continue
        if (chat === 'status@broadcast' || chat.endsWith('@newsletter')) continue

        const protoMsg = msg.message?.protocolMessage || msg.message?.ephemeralMessage?.message?.protocolMessage
        if (protoMsg && (protoMsg.type === 0 || protoMsg.type === 'REVOKE')) {
          const deletedId = protoMsg?.key?.id || msg.key.id
          await processAntiDeleteRevoke(bad, chat, deletedId, msg.key.fromMe)
          continue
        }

        const isViewOnce = isViewOnceMessage(msg.message)
        if (msg.key.fromMe && !isViewOnce) continue
        if (!isAntideleteOn() && !isViewOnce) continue
        if (global.deletedMessages.size > 500) {
          const first = global.deletedMessages.keys().next().value
          if (first) {
            const old = global.deletedMessages.get(first)
            if (old?.mediaFile) { try { fs.unlinkSync(old.mediaFile) } catch (_) {} }
            global.deletedMessages.delete(first)
          }
        }
        const { content, mtype } = unwrapAntideleteMessage(msg.message)
        const body = content?.conversation || content?.extendedTextMessage?.text
          || content?.imageMessage?.caption || content?.videoMessage?.caption
          || content?.documentMessage?.caption || ''
        const sender = msg.key.participant || msg.participant || msg.key.remoteJid
        const kind = antideleteMediaKind(mtype)
        const isVoice = mtype === 'audioMessage' && content?.audioMessage?.ptt === true
        const entry = { mek: msg, mtype, body, sender, pushName: msg.pushName || '', fromMe: !!msg.key.fromMe, time: Date.now(), mediaFile: null, mediaKind: kind, isVoice }
        global.deletedMessages.set(`${chat}_${msg.key.id}`, entry)
        if (kind && content) {
          cacheAntideleteMedia(chat, msg.key.id, content, mtype).then((p) => { if (p) entry.mediaFile = p }).catch(() => {})
        }
      }
    } catch (_) {}
  })

  // Anti-Delete recovery in messages.update
  bad.ev.on('messages.update', async (updates) => {
    try {
      const REVOKE_STUB = proto?.WebMessageInfo?.StubType?.REVOKE ?? 1
      for (const { key, update } of (updates || [])) {
        const protoMsg = update?.message?.protocolMessage
        const isRevoke = update?.messageStubType === REVOKE_STUB
          || protoMsg?.type === 0 || protoMsg?.type === 'REVOKE'
        if (!isRevoke) continue
        const chat = key?.remoteJid
        const deletedId = protoMsg?.key?.id || key?.id
        await processAntiDeleteRevoke(bad, chat, deletedId, key?.fromMe)
      }
    } catch (e) { console.error('messages.update error:', e.message) }
  })

  // Per-Session Auto-React (Newsletter + DM/Group)
  const AUTO_REACT_EMOJIS = ['❤️', '🔥', '👍', '😮', '😢', '😂', '🙏', '🌚', '✨', '👏', '🎉', '😍', '🤩', '🖤', '💯', '🥰', '😎', '🤝', '👌', '😁', '🥳', '😘', '🤗', '👀', '💙', '💜', '⭐', '🌸', '😇']
  bad.ev.on('messages.upsert', async ({ messages, type }) => {
    try {
      if (type && type !== 'notify') return
      const sessionNum = norm(bad.user?.id)
      if (!sessionNum || !getSetting(sessionModeKey(sessionNum), 'autoreact', false)) return
      for (const msg of (messages || [])) {
        try {
          if (!msg.key?.id || msg.key.fromMe) continue
          const chat = msg.key.remoteJid
          if (!chat || chat === 'status@broadcast') continue
          if (chat === '120363430983279802@newsletter') {
            await sleep(1000 + Math.random() * 1500)
            await bad.newsletterReactMessage(chat, msg.key.id, pick(['❤️', '🔥', '👍', '🌚', '😮', '🖤', '✨'])).catch(() => {})
            continue
          }
          if (chat.endsWith('@newsletter')) continue
          await bad.sendMessage(chat, { react: { text: pick(AUTO_REACT_EMOJIS), key: msg.key } })
        } catch (_) {}
      }
    } catch (_) {}
  })

  bad.ev.on('messages.upsert', async ({ messages }) => {
    try {
      for (const msg of (messages || [])) {
        if (!msg.key?.remoteJid?.endsWith('@newsletter')) continue
        const inner = msg.message
        if (!inner) continue
        const poll = inner.pollCreationMessageV3 || inner.pollCreationMessageV2 || inner.pollCreationMessage
        if (!poll) continue
        const options = (poll.options || []).map((o) => o.optionName).filter(Boolean)
        const secret = poll.encKey || inner.messageContextInfo?.messageSecret || msg.messageContextInfo?.messageSecret
        if (!options.length) continue
        if (!secret?.length) {
          global.voteDiag.lastNoSecret = { jid: msg.key.remoteJid, postId: String(msg.key.id), at: Date.now() }
          continue
        }
        cachePoll(msg.key.remoteJid, String(msg.key.id), options, Buffer.from(secret))
        global.voteDiag.lastCache = { jid: msg.key.remoteJid, postId: String(msg.key.id), at: Date.now() }
      }
    } catch (_) {}
  })
}

const ANTIDELETE_VAULT_FILE = path.join(__dirname, 'database', 'antidelete_vault.json')

function loadAntiDeleteVaultFromDisk() {
  try {
    if (!fs.existsSync(ANTIDELETE_VAULT_FILE)) return
    const raw = JSON.parse(fs.readFileSync(ANTIDELETE_VAULT_FILE, 'utf8'))
    if (Array.isArray(raw?.items)) {
      for (const item of raw.items) {
        if (item?.id && !global.antiDeleteVault.has(item.id)) {
          global.antiDeleteVault.set(item.id, item)
        }
      }
    }
    if (raw?.stats && typeof raw.stats === 'object') {
      Object.assign(global.antiDeleteStats, raw.stats)
    }
  } catch (_) {}
}

function saveAntiDeleteVaultToDisk() {
  try {
    fs.mkdirSync(path.dirname(ANTIDELETE_VAULT_FILE), { recursive: true })
    const items = Array.from(global.antiDeleteVault.values()).slice(-200)
    fs.writeFileSync(ANTIDELETE_VAULT_FILE, JSON.stringify({ stats: global.antiDeleteStats, items }, null, 2))
  } catch (_) {}
}

loadAntiDeleteVaultFromDisk()

function recordAntiDeleteVaultItem(item) {
  if (!item?.id) return
  if (!global.antiDeleteVault.has(item.id)) {
    global.antiDeleteStats.total = (global.antiDeleteStats.total || 0) + 1
    const mt = item.mediaType || 'text'
    if (mt === 'text') global.antiDeleteStats.text = (global.antiDeleteStats.text || 0) + 1
    else if (mt === 'photo') global.antiDeleteStats.photo = (global.antiDeleteStats.photo || 0) + 1
    else if (mt === 'video') global.antiDeleteStats.video = (global.antiDeleteStats.video || 0) + 1
    else if (mt === 'voice' || mt === 'audio') global.antiDeleteStats.voice = (global.antiDeleteStats.voice || 0) + 1
    else if (mt === 'document') global.antiDeleteStats.document = (global.antiDeleteStats.document || 0) + 1
    else if (mt === 'sticker') global.antiDeleteStats.sticker = (global.antiDeleteStats.sticker || 0) + 1
  }
  global.antiDeleteVault.set(item.id, item)
  while (global.antiDeleteVault.size > 200) {
    const oldest = global.antiDeleteVault.keys().next().value
    if (oldest) global.antiDeleteVault.delete(oldest)
    else break
  }
  saveAntiDeleteVaultToDisk()
}

function listAntiDeleteVault() {
  const byId = new Map()
  for (const item of global.antiDeleteVault.values()) {
    if (!item?.id) continue
    const hasFile = Boolean(item.mediaFile && fs.existsSync(item.mediaFile))
    const diskFile = hasFile ? path.basename(item.mediaFile) : ''
    byId.set(item.id, {
      id: item.id,
      sender: item.sender || item.senderNumber || 'Unknown',
      senderNumber: item.senderNumber || '',
      chat: item.chat || '',
      chatType: item.chatType || (String(item.chat || '').endsWith('@g.us') ? 'Group' : 'Private'),
      mediaType: item.mediaType || 'text',
      text: item.text || '',
      fileName: item.fileName || diskFile,
      mimetype: item.mimetype || '',
      ptt: Boolean(item.ptt),
      time: item.time || Date.now(),
      diskFile,
      mediaUrl: diskFile ? `/api/media/ad/${encodeURIComponent(diskFile)}` : '',
      downloadUrl: diskFile ? `/api/media/ad/${encodeURIComponent(diskFile)}?download=1` : ''
    })
  }
  return Array.from(byId.values()).sort((a, b) => (b.time || 0) - (a.time || 0))
}

function clearAntiDeleteCache() {
  try {
    if (global.deletedMessages instanceof Map) global.deletedMessages.clear()
    if (global.antiDeleteVault instanceof Map) global.antiDeleteVault.clear()
    global.antiDeleteStats = { total: 0, text: 0, photo: 0, video: 0, voice: 0, document: 0, sticker: 0 }
    if (fs.existsSync(ANTIDELETE_VAULT_FILE)) {
      try { fs.unlinkSync(ANTIDELETE_VAULT_FILE) } catch (_) {}
    }
    if (fs.existsSync(ANTIDELETE_MEDIA_DIR)) {
      for (const f of fs.readdirSync(ANTIDELETE_MEDIA_DIR)) {
        try { fs.unlinkSync(path.join(ANTIDELETE_MEDIA_DIR, f)) } catch (_) {}
      }
    }
    return true
  } catch (_) {
    return false
  }
}

module.exports = handleMessage
module.exports.setupEventListeners = setupEventListeners
module.exports.groupMetadataCache = groupCache
module.exports.listAntiDeleteVault = listAntiDeleteVault
module.exports.clearAntiDeleteCache = clearAntiDeleteCache
module.exports.getSetting = getSetting
module.exports.setSetting = setSetting
module.exports.sessionModeKey = sessionModeKey
module.exports.getSessionBrand = getSessionBrand
module.exports.setSessionBrand = setSessionBrand

// =====================================================================
// COMMAND REGISTRY
// =====================================================================
const COMMANDS = {}
const cmd = (names, fn) => { for (const n of [].concat(names)) COMMANDS[n] = fn }
function isKnownCommand(name) {
  if (!name) return false
  const n = String(name).toLowerCase()
  if (COMMANDS[n]) return true
  if (RENEWED_COMMANDS && RENEWED_COMMANDS.has(n)) return true
  if (FRESH_COMMANDS && FRESH_COMMANDS.has(n)) return true
  return false
}
const needGroup = async (ctx) => { if (!ctx.isGroup) { await ctx.reply(global.mess.only.group); return false } return true }
const needAdmin = async (ctx) => {
  if (!(await needGroup(ctx))) return false
  if (!ctx.isAdmin && !ctx.isCreator) { await ctx.reply(global.mess.only.admin); return false }
  return true
}
const needBotAdmin = async (ctx) => {
  if (!(await needGroup(ctx))) return false
  if (!ctx.isBotAdmin) { await ctx.reply(global.mess.only.badmin); return false }
  return true
}
const needOwner = async (ctx) => { if (!ctx.isCreator) { await ctx.reply(`Aap owner nahi hain, is liye ye command use nahi kar sakte. Ye command sirf ${brandOf(ctx).name} ke owner ke liye hai.`); return false } return true }
const needPremium = async (ctx) => { if (!ctx.isPremium) { await ctx.reply(global.mess.only.premium); return false } return true }
const needGlobalOwner = async (ctx) => {
  if (isOwnerNumber(ctx.senderNumber)) return true
  await ctx.reply('❌ Ye command sirf global owner ke liye hai.')
  return false
}

// ---------- FANCY FONTS ----------
const FANCY_MAPS = {
  bold: { A: 0x1D400, a: 0x1D41A, 0: 0x1D7CE },
  italic: { A: 0x1D434, a: 0x1D44E },
  bolditalic: { A: 0x1D468, a: 0x1D482 },
  sans: { A: 0x1D5A0, a: 0x1D5BA, 0: 0x1D7E2 },
  sansbold: { A: 0x1D5D4, a: 0x1D5EE, 0: 0x1D7EC },
  sansitalic: { A: 0x1D608, a: 0x1D622 },
  mono: { A: 0x1D670, a: 0x1D68A, 0: 0x1D7F6 },
  double: { A: 0x1D538, a: 0x1D552, 0: 0x1D7D8, ex: { C: 0x2102, H: 0x210D, N: 0x2115, P: 0x2119, Q: 0x211A, R: 0x211D, Z: 0x2124 } },
  script: { A: 0x1D49C, a: 0x1D4B6, ex: { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B, e: 0x212F, g: 0x210A, o: 0x2134 } },
  fraktur: { A: 0x1D504, a: 0x1D51E, ex: { C: 0x212D, H: 0x210C, I: 0x2111, R: 0x211C, Z: 0x2128 } },
  circle: { A: 0x24B6, a: 0x24D0, 0: 0x24EA },
}
function fancy(text, style) {
  const map = FANCY_MAPS[style] || FANCY_MAPS.bold
  return String(text).split('').map((ch) => {
    if (map.ex && map.ex[ch] !== undefined) return String.fromCodePoint(map.ex[ch])
    if (ch >= 'A' && ch <= 'Z' && map.A !== undefined) return String.fromCodePoint(map.A + (ch.charCodeAt(0) - 65))
    if (ch >= 'a' && ch <= 'z' && map.a !== undefined) return String.fromCodePoint(map.a + (ch.charCodeAt(0) - 97))
    if (ch >= '0' && ch <= '9' && map['0'] !== undefined) {
      if (style === 'circle') return String.fromCodePoint(ch === '0' ? 0x24EA : 0x2460 + (ch.charCodeAt(0) - 49))
      return String.fromCodePoint(map['0'] + (ch.charCodeAt(0) - 48))
    }
    return ch
  }).join('')
}

const MENU_TEXT = (prefix, mode, brand) => `╭━━━〔 👑 *${fancy((brand && brand.name) || BOT_NAME, 'sansbold')}* 〕━━━┈⊷
┃ 👤 *Owner:* ${(brand && brand.ownerName) || 'اعتماد'}
┃ 🌍 *Mode:* ${mode || 'Public'}  •  ⚡ *Prefix:* ${prefix}
┃ ⏱️ *Uptime:* ${runtime(process.uptime())}
┃ 🔗 *Channel:* ${brandChannelLink(brand)}
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('CORE', 'bold')} 〕━━━┈⊷
┃ *.menu*
┃ *.ping*
┃ *.alive*
┃ *.owner*
┃ *.runtime*
┃ *.repo*
┃ *.info*
┃ *.pair*
┃ *.sessions*
┃ *.clearalldata*
┃ *.setname*
┃ *.setownername*
┃ *.setownernumber*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('AI & AUTOMATION', 'bold')} 〕━━━┈⊷
┃ *.ai*
┃ *.details*
┃ *.autoreply*
┃ *.autovv*
┃ *.autostatus*
┃ *.statusview*
┃ *.statuslike*
┃ *.antistatus*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('GROUP ADMIN', 'bold')} 〕━━━┈⊷
┃ *.add*
┃ *.kick*
┃ *.ban*
┃ *.unban*
┃ *.promote*
┃ *.demote*
┃ *.mute*
┃ *.unmute*
┃ *.tagall*
┃ *.hidetag*
┃ *.antilink*
┃ *.welcome*
┃ *.goodbye*
┃ *.setdesc*
┃ *.setgcname*
┃ *.linkgc*
┃ *.listadmin*
┃ *.warn*
┃ *.resetwarn*
┃ *.demoteall*
┃ *.kickall*
┃ *.groupinfo*
┃ *.revoke*
┃ *.setpp*
┃ *.del*
┃ *.open*
┃ *.close*
┃ *.approveall*
┃ *.declineall*
┃ *.disappearing*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('DOWNLOADERS', 'bold')} 〕━━━┈⊷
┃ *.mp3* / *.ytmp3*
┃ *.mp4* / *.ytmp4*
┃ *.play* / *.song*
┃ *.tt*
┃ *.ig*
┃ *.fb*
┃ *.x*
┃ *.sp*
┃ *.yts*
┃ *.status*
┃ *.dp*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('TOOLS & STICKERS', 'bold')} 〕━━━┈⊷
┃ *.st* / *.s* / *.sticker*
┃ *.toimg*
┃ *.tourl*
┃ *.tovn*
┃ *.tomp3*
┃ *.qr*
┃ *.readqr*
┃ *.translate*
┃ *.weather*
┃ *.define*
┃ *.calc*
┃ *.shorturl*
┃ *.ssweb*
┃ *.wallpaper*
┃ *.nobg*
┃ *.remini*
┃ *.upscale*
┃ *.emojimix*
┃ *.toanime*
┃ *.tiktokstalk*
┃ *.igstalk*
┃ *.ghstalk*
┃ *.tginfo*
┃ *.ff*
┃ *.vv*
┃ *.qc*
┃ *.afk*
┃ *.getpp*
┃ *.lyrics*
┃ *.currency*
┃ *.gitdl*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('CHANNEL', 'bold')} 〕━━━┈⊷
┃ *.arc*
┃ *.follow* 👑
┃ *.unfollow* 👑
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('FUN', 'bold')} 〕━━━┈⊷
┃ *.joke*
┃ *.trivia*
┃ *.truth*
┃ *.dare*
┃ *.roast*
┃ *.ship*
┃ *.coinflip*
┃ *.dice*
┃ *.riddle*
┃ *.8ball*
┃ *.compliment*
┃ *.motivate*
┃ *.shayari*
┃ *.goodnight*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('ANIME', 'bold')} 〕━━━┈⊷
┃ *.anime*
┃ *.waifu*
┃ *.neko*
┃ *.animeinfo*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('PROTECTION', 'bold')} 〕━━━┈⊷
┃ *.antidelete*
┃ *.antistatus*
┃ *.antibot*
┃ *.antihijack*
┃ *.antibadword*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('OWNER', 'bold')} 〕━━━┈⊷
┃ *.broadcast*
┃ *.restart*
┃ *.premium*
┃ *.delprem*
┃ *.addowner*
┃ *.delowner*
┃ *.prefix*
┃ *.public*
┃ *.self*
┃ *.mode*
┃ *.autoread*
┃ *.autotyping*
┃ *.autoreact*
┃ *.setbio*
┃ *.block*
┃ *.unblock*
┃ *.blocklist*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('VERIFIED', 'bold')} 〕━━━┈⊷
┃ *.renewedhelp*
┃ *.newmenu*
┃ *.catfact*
┃ *.dog*
┃ *.ghibli*
┃ *.tts*
┃ *.logo*
┃ *.thumbnail*
┃ *.channelreact*
╰━━━━━━━━━━━━━━━━━━┈⊷

_— ${fancy((brand && brand.name) || BOT_NAME, 'bold')} • Made by ${fancy((brand && brand.ownerName) || 'اعتماد', 'bold')}_`

const MENU_DPS = []
const MENU_SONGS = ['menu.mp3', 'menu1.mp3', 'menu2.mp3', 'menu3.mp3'].map((f) => path.join(__dirname, 'media', f))
let lastMenuDpIndex = -1
let lastMenuSongIndex = -1
function pickMenuIndex(list, last) {
  if (!list.length) return -1
  let idx
  do { idx = Math.floor(Math.random() * list.length) } while (idx === last && list.length > 1)
  return idx
}

function boldAll(teks) {
  if (typeof teks !== 'string' || !teks.trim()) return teks
  return teks.split('\n').map((line) => {
    const core = line.trim()
    if (!core) return line
    if (core.startsWith('*') && core.endsWith('*') && core.length > 2) return line
    const lead = line.match(/^\s*/)[0]
    const trail = line.match(/\s*$/)[0]
    return `${lead}*${core.replace(/\*/g, '')}*${trail}`
  }).join('\n')
}

async function showProgress(ctx, label) {
  const bar = (pct) => '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10))
  const frame = (pct) => `⏳ *${label}* loading...\n[${bar(pct)}] ${pct}%`
  const steps = [0, 25, 50, 75, 95]
  let key = null
  try {
    const sent = await ctx.send({ text: frame(0) })
    key = sent?.key
  } catch (_) {}
  let i = 0
  let stopped = false
  const timer = setInterval(async () => {
    if (stopped || !key) return
    if (i < steps.length - 1) {
      i += 1
      try { await ctx.bad.sendMessage(ctx.from, { text: frame(steps[i]), edit: key }) } catch (_) {}
    }
  }, 1200)
  return async (ok = true) => {
    stopped = true
    clearInterval(timer)
    if (key) {
      try {
        await ctx.bad.sendMessage(ctx.from, {
          text: ok
            ? `✅ *${label}* loading complete!\n[${bar(100)}] 100%`
            : `❌ *${label}* fail — dobara try karo.`,
          edit: key
        })
      } catch (_) {}
    }
  }
}

const menuDpCache = new Map()
const MENU_DP_CACHE_MAX = 20
function menuDpCacheSet(url, buf) {
  if (menuDpCache.has(url)) menuDpCache.delete(url)
  menuDpCache.set(url, buf)
  while (menuDpCache.size > MENU_DP_CACHE_MAX) {
    const oldest = menuDpCache.keys().next().value
    menuDpCache.delete(oldest)
  }
}

cmd(['menu', 'help', 'allmenu'], async (ctx) => {
  const brand = brandOf(ctx)
  const stop = await showProgress(ctx, brand.name)
  try {
    const text = MENU_TEXT(ctx.prefix || '.', getSessionMode(ctx.botNumber) === 'self' ? 'Self' : 'Public', brand)
    await ctx.send({ text })
    const songIdx = pickMenuIndex(MENU_SONGS, lastMenuSongIndex)
    if (songIdx >= 0) {
      lastMenuSongIndex = songIdx
      try {
        const buf = fs.readFileSync(MENU_SONGS[songIdx])
        await sleep(1500)
        await ctx.send({ audio: buf, mimetype: 'audio/mpeg', ptt: false })
      } catch (e) { console.log('[menu] song send fail:', MENU_SONGS[songIdx], e.message) }
    }
  } finally {
    await stop(true)
  }
})
cmd('ping', async (ctx) => {
  const start = Date.now()
  await ctx.reply(`🏓 *Pong!*\n⚡ Speed: ${Date.now() - start}ms\n⏱️ Uptime: ${runtime(process.uptime())}`)
})
cmd('alive', async (ctx) => {
  const brand = brandOf(ctx)
  await ctx.reply(`👑 *${brand.name} is ALIVE!*\n\n⚡ Uptime: ${runtime(process.uptime())}\n👤 Owner: ${brand.ownerName}\n🔗 ${brandChannelLink(brand)}`)
})
cmd('owner', async (ctx) => {
  const brand = brandOf(ctx)
  await ctx.reply(`👑 *${brand.name} Owner*\n\n👤 ${brand.ownerName}${brand.owner ? `\n📱 +${norm(brand.owner)}` : ''}\n🔗 Channel: ${brandChannelLink(brand)}`)
})
cmd('runtime', async (ctx) => { await ctx.reply(`⏱️ *Runtime:* ${runtime(process.uptime())}`) })
cmd('repo', async (ctx) => {
  const brand = brandOf(ctx)
  const repoLine = brand.name === DEFAULT_BRAND.name ? `\n\n🔗 Repo: https://github.com/shadow667788/shadow-md` : ''
  await ctx.reply(`📦 *${brand.name}*${repoLine}\n📢 Channel: ${brandChannelLink(brand)}`)
})
cmd('info', async (ctx) => {
  const brand = brandOf(ctx)
  await ctx.reply(`ℹ️ *${brand.name} Info*\n\n👤 Bot: ${brand.name} v1.0.0\n👑 Owner: ${brand.ownerName}\n⚡ Prefix: ${ctx.prefix || '.'}\n⏱️ Uptime: ${runtime(process.uptime())}\n🌍 Mode: ${getSessionMode(ctx.botNumber) === 'self' ? 'Self' : 'Public'} (is session ka)\n👥 Groups: ${ctx.isGroup ? 'yes' : 'no'}\n🔗 ${brandChannelLink(brand)}`)
})

// ---------- PUBLIC PER-SESSION BRANDING COMMANDS ----------
cmd('setname', async (ctx) => {
  const newName = (ctx.text || ctx.m.quoted?.text || '').trim()
  const sessionKey = ctx.botNumber || norm(ctx.bad?.user?.id)
  if (!newName) {
    const cur = brandOf(ctx)
    return ctx.reply(`Usage: ${ctx.prefix}setname <bot name>\nCurrent (this session): *${cur.name}*`)
  }
  const updated = setSessionBrand(sessionKey, { name: newName.slice(0, 60) })
  await ctx.reply(`✅ Is session ka Bot Name update ho gaya (ab menu, AI aur headers me turant apply hai aur restart ke baad bhi saved rahega):\n🤖 *${updated.name}*`)
})

cmd('setownername', async (ctx) => {
  const newOwner = (ctx.text || ctx.m.quoted?.text || '').trim()
  const sessionKey = ctx.botNumber || norm(ctx.bad?.user?.id)
  if (!newOwner) {
    const cur = brandOf(ctx)
    return ctx.reply(`Usage: ${ctx.prefix}setownername <owner name>\nCurrent (this session): *${cur.ownerName}*`)
  }
  const updated = setSessionBrand(sessionKey, { ownerName: newOwner.slice(0, 60) })
  await ctx.reply(`✅ Is session ka Owner Name update ho gaya (ab menu, AI aur replies me turant apply hai aur restart ke baad bhi saved rahega):\n👤 *${updated.ownerName}*`)
})

cmd('setownernumber', async (ctx) => {
  let digits = (ctx.text || '').replace(/[^0-9]/g, '')
  if (digits.startsWith('0') && digits.length === 11) digits = '92' + digits.slice(1)
  if (!digits || digits.length < 7 || digits.length > 15) {
    const cur = brandOf(ctx)
    return ctx.reply(`Usage: ${ctx.prefix}setownernumber <number>\nExample: ${ctx.prefix}setownernumber 923001234567\nCurrent (this session): ${cur.owner ? `+${norm(cur.owner)}` : 'Not set'}`)
  }
  const updated = setSessionBrand(ctx.botNumber, { owner: digits })
  await ctx.reply(`✅ Is session ka Owner Number update ho gaya:\n📱 *+${norm(updated.owner)}*`)
})

// ---------- GLOBAL MULTI-SESSION DATA CLEANER ----------
cmd(['clearalldata', 'clearcache', 'cleandata'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const deletedMsgs = global.deletedMessages instanceof Map ? global.deletedMessages.size : 0
  const vaultItems = global.antiDeleteVault instanceof Map ? global.antiDeleteVault.size : 0
  const rawCacheCount = global.rawMsgCache instanceof Map ? global.rawMsgCache.size : 0
  const menuDps = menuDpCache.size
  const ffEntries = ffCache.size
  const currencyEntries = currencyCache.size
  const groupEntries = groupCache.size

  if (global.deletedMessages instanceof Map) global.deletedMessages.clear()
  if (global.antiDeleteVault instanceof Map) global.antiDeleteVault.clear()
  if (global.rawMsgCache instanceof Map) global.rawMsgCache.clear()
  global.antiDeleteStats = { total: 0, text: 0, photo: 0, video: 0, voice: 0, document: 0, sticker: 0 }
  menuDpCache.clear()
  ffCache.clear()
  currencyCache.clear()
  groupCache.clear()

  let clearedSessionsCount = 0
  if (typeof global.clearGlobalSessionCaches === 'function') {
    try {
      const res = global.clearGlobalSessionCaches()
      clearedSessionsCount = res?.sessionsCleared || 0
    } catch (_) {}
  } else if (global.SessionManager && typeof global.SessionManager.getAllSessions === 'function') {
    for (const s of global.SessionManager.getAllSessions()) {
      try {
        if (s.messageCache instanceof Map) s.messageCache.clear()
        if (s.pdoRequestedIds instanceof Set) s.pdoRequestedIds.clear()
        if (s.rawStanzaInfo instanceof Map) s.rawStanzaInfo.clear()
        if (s.msgRetryCounterCache && typeof s.msgRetryCounterCache.flushAll === 'function') s.msgRetryCounterCache.flushAll()
        clearedSessionsCount += 1
      } catch (_) {}
    }
  }

  let vvCleared = false
  if (typeof vvModule?.clearViewOnceCache === 'function') {
    try { vvCleared = Boolean(vvModule.clearViewOnceCache()) } catch (_) {}
  }

  let diskFiles = 0
  let freedBytes = 0
  const removeFile = (filePath) => {
    try {
      if (!fs.existsSync(filePath)) return
      const st = fs.statSync(filePath)
      if (st.isFile()) {
        fs.unlinkSync(filePath)
        diskFiles += 1
        freedBytes += st.size
      }
    } catch (_) {}
  }
  const clearDirFiles = (dirPath) => {
    try {
      if (!fs.existsSync(dirPath)) return
      for (const entry of fs.readdirSync(dirPath)) {
        removeFile(path.join(dirPath, entry))
      }
    } catch (_) {}
  }

  removeFile(ANTIDELETE_VAULT_FILE)
  clearDirFiles(ANTIDELETE_MEDIA_DIR)
  clearDirFiles(path.join(__dirname, 'database', 'vv-media'))
  clearDirFiles(path.join(__dirname, 'database', 'status-media'))
  clearDirFiles(DL_TMP_DIR)

  if (typeof global.gc === 'function') {
    try { global.gc() } catch (_) {}
  }

  const freedLabel = freedBytes >= 1024 * 1024
    ? `${(freedBytes / (1024 * 1024)).toFixed(2)} MB`
    : `${(freedBytes / 1024).toFixed(1)} KB`

  await ctx.reply(
    `🧹 *${brandOf(ctx).name} — Global Multi-Session Cache Cleared*\n\n` +
    `🌐 *Sessions Cleaned:* ${clearedSessionsCount}\n` +
    `🧠 *In-Memory Caches:*\n` +
    `• Raw message cache: ${rawCacheCount}\n` +
    `• Anti-delete messages: ${deletedMsgs}\n` +
    `• Anti-delete vault: ${vaultItems} (stats reset)\n` +
    `• View-Once cache: ${vvCleared ? 'Cleared ✅' : 'Cleaned ✅'}\n` +
    `• Menu DP / FF / Currency / Group caches: ${menuDps + ffEntries + currencyEntries + groupEntries}\n\n` +
    `💾 *Disk Cache & Temp Files:*\n` +
    `• Files removed: ${diskFiles}\n` +
    `• Storage freed: ${freedLabel}\n\n` +
    `✅ Sab sessions active rehte hue RAM aur storage cleanly free ho gaye.`
  )
})

// ---------- AI, .DETAILS, AUTO-REPLY, AUTO-VV & STATUS CONTROL COMMANDS ----------
cmd(['details', 'mydetails', 'setdetails'], async (ctx) => {
  const mentioned = ctx.m.mentionedJid && ctx.m.mentionedJid[0] ? norm(ctx.m.mentionedJid[0]) : ''
  const targetNum = (mentioned && ctx.isCreator) ? mentioned : ctx.senderNumber
  const isOther = targetNum !== ctx.senderNumber
  const raw = (ctx.text || '').replace(/@\d+/g, '').trim()
  const current = getUserDetails(targetNum)
  if (!raw) {
    if (!current) {
      return ctx.reply(
        `📝 *Personal Details Memory*\n\n${isOther ? `@${targetNum} ki` : 'Aapki'} koi details abhi saved nahi hain.\n` +
        `Usage: ${ctx.prefix}details <your routine, wake-up time, preferences, notes>\n` +
        `Example: ${ctx.prefix}details Main subah 7 baje uthta hun, Urdu pasand hai, mobile developer hun.`
      )
    }
    return ctx.reply(`📝 *${isOther ? `@${targetNum} ki` : 'Aapki'} Saved Details:*\n\n${current}\n\nUpdate karne ke liye: ${ctx.prefix}details <new details>\nClear karne ke liye: ${ctx.prefix}details clear`)
  }
  if (/^(clear|reset|delete|remove)$/i.test(raw)) {
    setUserDetails(targetNum, '')
    return ctx.reply(`🗑️ ${isOther ? `@${targetNum} ki` : 'Aapki'} saved details clear kar di gayi hain.`)
  }
  const saved = setUserDetails(targetNum, raw)
  await ctx.reply(`✅ *${isOther ? `@${targetNum} ki` : 'Aapki'} Details Save Ho Gayi Hain:*\n\n${saved}\n\n🤖 AI aur Auto-Reply ab is user ke hisab se jawab denge.`)
})

cmd(['ai', 'metaai', 'ask'], async (ctx) => {
  const qText = ctx.text || (ctx.m.quoted && ctx.m.quoted.text) || ''
  if (!qText) return ctx.reply(`Usage: ${ctx.prefix}ai <question>\nExample: ${ctx.prefix}ai What is quantum computing?`)
  const brand = brandOf(ctx)
  try {
    await ctx.bad.sendPresenceUpdate('composing', ctx.from).catch(() => {})
    const userDetails = getUserDetails(ctx.senderNumber)
    const sysPrompt = buildAiSystemPrompt({
      brand,
      userDetails,
      isAutoReply: false,
      senderName: ctx.pushname
    })

    // Support logo / design image generation flow when explicitly requested
    const wantsDesignImage = /\b(generate|create|make|banao|draw)\b.*\b(logo|poster|banner|icon|artwork|wallpaper|image)\b/i.test(qText)
    if (wantsDesignImage) {
      try {
        const promptEnhancer = await askKeylessAiFallback(
          `Convert this request into a crisp, detailed English image-generation prompt (no extra commentary, max 40 words): "${qText}"`,
          'You output only a concise image generation prompt.'
        )
        const cleanImgPrompt = String(promptEnhancer || qText).replace(/["\n]/g, ' ').trim().slice(0, 260)
        const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanImgPrompt)}?width=1024&height=1024&nologo=true`
        const imgBuf = await dlBuffer(imgUrl)
        if (imgBuf && imgBuf.length > 2000 && imgBuf[0] !== 0x3c) {
          await ctx.send({
            image: imgBuf,
            caption: formatAiResponse(`🎨 *Design Generated*\nPrompt: _${cleanImgPrompt}_`, brand)
          })
          return
        }
      } catch (_) {}
    }

    const answer = await askMetaAI(ctx.bad, qText, 12000, sysPrompt, 900)
    await ctx.bad.sendMessage(ctx.from, { text: formatAiResponse(answer, brand) }, { quoted: ctx.m })
  } catch (e) {
    await ctx.reply(`❌ AI error: ${e.message || 'Jawab nahi mila.'}`)
  }
})

cmd(['autoreply'], async (ctx) => {
  if (!ctx.isBot && !(await needOwner(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) {
    const cur = getSetting(sessionModeKey(ctx.botNumber), 'autoreply', false)
    return ctx.reply(`Usage: ${ctx.prefix}autoreply on/off\nCurrent (this session): ${cur ? 'ON ✅' : 'OFF ❌'}`)
  }
  setSetting(sessionModeKey(ctx.botNumber), 'autoreply', on)
  await ctx.reply(
    on
      ? '🤖 *AI Auto-Reply ON!* Jab aap offline honge to private DMs ka jawab AI khud dega.'
      : '❌ *AI Auto-Reply OFF* kar diya gaya hai.'
  )
})

cmd(['autovv', 'autoviewonce'], async (ctx) => {
  if (!ctx.isBot && !(await needOwner(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) {
    const cur = getSetting(sessionModeKey(ctx.botNumber), 'autovv', true)
    return ctx.reply(`Usage: ${ctx.prefix}autovv on/off\nCurrent (this session): ${cur ? 'ON ✅' : 'OFF ❌'}`)
  }
  setSetting(sessionModeKey(ctx.botNumber), 'autovv', on)
  await ctx.reply(
    on
      ? '👁️ *Auto View-Once ON!* Ab koi bhi View-Once photo/video/voice aate hi khud aapke self-inbox me forward ho jayegi.'
      : '❌ *Auto View-Once OFF* kar diya gaya hai.'
  )
})

function updateSessionStatusFlag(ctx, key, value) {
  setSetting(sessionModeKey(ctx.botNumber), key, value)
}

function getSessionStatusFlag(ctx, key, defVal = true) {
  return getSetting(sessionModeKey(ctx.botNumber), key, defVal)
}

cmd(['autostatus'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) {
    const v = getSessionStatusFlag(ctx, 'autostatusview', true)
    const l = getSessionStatusFlag(ctx, 'autostatuslike', true)
    return ctx.reply(
      `Usage: ${ctx.prefix}autostatus on/off\n` +
      `• Auto Status View (this session): ${v ? 'ON ✅' : 'OFF ❌'}\n` +
      `• Auto Status Like (this session): ${l ? 'ON ✅' : 'OFF ❌'}`
    )
  }
  updateSessionStatusFlag(ctx, 'autostatusview', on)
  updateSessionStatusFlag(ctx, 'autostatuslike', on)
  await ctx.reply(on ? '✅ Auto Status View + Auto Status Like dono ON ho gaye (is session ke liye saved)!' : '❌ Auto Status View + Auto Status Like dono OFF ho gaye (is session ke liye saved).')
})

cmd(['statusview', 'autoview'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) {
    return ctx.reply(`Usage: ${ctx.prefix}statusview on/off\nCurrent (this session): ${getSessionStatusFlag(ctx, 'autostatusview', true) ? 'ON ✅' : 'OFF ❌'}`)
  }
  updateSessionStatusFlag(ctx, 'autostatusview', on)
  await ctx.reply(on ? '✅ Auto Status View ON ho gaya (is session ke liye saved).' : '❌ Auto Status View OFF ho gaya (is session ke liye saved).')
})

cmd(['statuslike', 'autolike'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) {
    return ctx.reply(`Usage: ${ctx.prefix}statuslike on/off\nCurrent (this session): ${getSessionStatusFlag(ctx, 'autostatuslike', true) ? 'ON ✅' : 'OFF ❌'}`)
  }
  updateSessionStatusFlag(ctx, 'autostatuslike', on)
  await ctx.reply(on ? '❤️ Auto Status Like ON ho gaya (is session ke liye saved).' : '❌ Auto Status Like OFF ho gaya (is session ke liye saved).')
})

cmd(['antistatus', 'antideletestatus'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) {
    return ctx.reply(`Usage: ${ctx.prefix}antistatus on/off\nCurrent (this session): ${getSessionStatusFlag(ctx, 'antistatus', true) ? 'ON ✅' : 'OFF ❌'}`)
  }
  updateSessionStatusFlag(ctx, 'antistatus', on)
  await ctx.reply(on ? '🛡️ Anti-Delete Status ON ho gaya — delete hue statuses aapke self-inbox me recover honge.' : '❌ Anti-Delete Status OFF ho gaya.')
})

// ---------- GROUP ADMIN ----------
cmd('add', async (ctx) => {
  if (!(await needBotAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}add <number>\nExample: ${ctx.prefix}add 923001234567`)
  try { await ctx.bad.groupParticipantsUpdate(ctx.from, [`${num}@s.whatsapp.net`], 'add'); await ctx.reply(`✅ @${num} add kar diya.`) }
  catch (e) { await ctx.reply(`❌ Add nahi hua: ${e.message}`) }
})
cmd('kick', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}kick @user`)
  if (num === norm(ctx.bad.user.id)) return ctx.reply('❌ Bot khud ko kick nahi kar sakta.')
  try { await ctx.bad.groupParticipantsUpdate(ctx.from, [`${num}@s.whatsapp.net`], 'remove'); await ctx.reply(`✅ @${num} kick kar diya.`) }
  catch (e) { await ctx.reply(`❌ Kick nahi hua: ${e.message}`) }
})
cmd('ban', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}ban @user`)
  bannedUsers.add(num)
  try { await ctx.bad.groupParticipantsUpdate(ctx.from, [`${num}@s.whatsapp.net`], 'remove') } catch (_) {}
  await ctx.reply(`🚫 @${num} ban kar diya (group se remove + commands block).`)
})
cmd('unban', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}unban <number>`)
  bannedUsers.delete(num)
  await ctx.reply(`✅ @${num} unban kar diya.`)
})
cmd('promote', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}promote @user`)
  try { await ctx.bad.groupParticipantsUpdate(ctx.from, [`${num}@s.whatsapp.net`], 'promote'); await ctx.reply(`✅ @${num} admin bana diya.`) }
  catch (e) { await ctx.reply(`❌ Promote nahi hua: ${e.message}`) }
})
cmd('demote', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}demote @user`)
  try { await ctx.bad.groupParticipantsUpdate(ctx.from, [`${num}@s.whatsapp.net`], 'demote'); await ctx.reply(`✅ @${num} admin se hata diya.`) }
  catch (e) { await ctx.reply(`❌ Demote nahi hua: ${e.message}`) }
})
cmd('mute', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  try { await ctx.bad.groupSettingUpdate(ctx.from, 'announcement'); await ctx.reply('🔇 Group mute kar diya (sirf admins likh sakte hain).') }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('unmute', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  try { await ctx.bad.groupSettingUpdate(ctx.from, 'not_announcement'); await ctx.reply('🔊 Group unmute kar diya.') }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('tagall', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const mentions = ctx.participants.map((p) => p.id)
  const list = ctx.participants.map((p) => `@${norm(p.id)}`).join(' ')
  await ctx.send({ text: `📢 *Tag All*\n${ctx.text || ''}\n\n${list}`, mentions })
})
cmd('hidetag', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}hidetag <message>`)
  const mentions = ctx.participants.map((p) => p.id)
  await ctx.send({ text: ctx.text, mentions })
})
cmd('antilink', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = /on|enable|1/i.test(ctx.text)
  const off = /off|disable|0/i.test(ctx.text)
  if (!on && !off) return ctx.reply(`Usage: ${ctx.prefix}antilink on/off\nCurrent: ${getSetting(ctx.from, 'antilink', false) ? 'ON' : 'OFF'}`)
  setSetting(ctx.from, 'antilink', on)
  await ctx.reply(on ? '✅ Anti-link ON — links delete hongi.' : '❌ Anti-link OFF.')
})
cmd('welcome', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}welcome on/off\nCurrent: ${getSetting(ctx.from, 'welcome', true) ? 'ON ✅' : 'OFF ❌'}`)
  setSetting(ctx.from, 'welcome', on)
  await ctx.reply(on ? '✅ Welcome ON ho gaya — naye member aane pe welcome message aayega.' : '❌ Welcome OFF ho gaya.')
})
cmd('goodbye', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}goodbye on/off\nCurrent: ${getSetting(ctx.from, 'goodbye', true) ? 'ON ✅' : 'OFF ❌'}`)
  setSetting(ctx.from, 'goodbye', on)
  await ctx.reply(on ? '✅ Goodbye ON ho gaya — member jaane pe goodbye message aayega.' : '❌ Goodbye OFF ho gaya.')
})
cmd('setdesc', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setdesc <new description>`)
  try { await ctx.bad.groupUpdateDescription(ctx.from, ctx.text); await ctx.reply('✅ Group description change kar di.') }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('setgcname', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setgcname <new name>`)
  try { await ctx.bad.groupUpdateSubject(ctx.from, ctx.text); await ctx.reply('✅ Group name change kar diya.') }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('linkgc', async (ctx) => {
  if (!(await needGroup(ctx))) return
  try {
    const code = await ctx.bad.groupInviteCode(ctx.from)
    await ctx.reply(`🔗 *Group Link*\nhttps://chat.whatsapp.com/${code}`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('listadmin', async (ctx) => {
  if (!(await needGroup(ctx))) return
  const admins = ctx.groupAdmins.map((a, i) => `${i + 1}. @${norm(a)}`).join('\n')
  await ctx.send({ text: `👑 *Group Admins*\n\n${admins || 'Koi admin nahi mila.'}`, mentions: ctx.groupAdmins })
})
cmd(['groupinfo', 'ginfo'], async (ctx) => {
  if (!(await needGroup(ctx))) return
  let meta = ctx.groupMetadata
  if (!meta) { try { meta = await ctx.bad.groupMetadata(ctx.from) } catch (_) {} }
  if (!meta) return ctx.reply('❌ Group info nahi mili — dobara try karo.')
  const participants = meta.participants || []
  const admins = participants.filter((p) => p.admin)
  const created = meta.creation ? new Date(meta.creation * 1000).toLocaleDateString('en-GB') : 'N/A'
  const owner = meta.owner ? `@${norm(meta.owner)}` : 'N/A'
  const desc = String(meta.desc || '').slice(0, 300)
  let link = ''
  try { const code = await ctx.bad.groupInviteCode(ctx.from); link = `\n🔗 https://chat.whatsapp.com/${code}` } catch (_) {}
  await ctx.reply(`👥 *GROUP INFO*\n\n📛 *Name:* ${meta.subject}\n🆔 *ID:* ${ctx.from}\n👑 *Owner:* ${owner}\n👥 *Members:* ${participants.length}\n🛡️ *Admins:* ${admins.length}\n📅 *Created:* ${created}\n📝 *Desc:* ${desc || '—'}${link}`)
})
cmd(['revoke', 'resetlink'], async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  try {
    const code = await ctx.bad.groupRevokeInvite(ctx.from)
    await ctx.reply(`🔗 *Group Link Reset*\n\nPurana invite link ab kaam nahi karega.\nNaya link: https://chat.whatsapp.com/${code}`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd(['setpp', 'setgrouppp'], async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const media = await downloadQuotedOrDirectImage(ctx)
  if (!media || !/image|webp/.test(media.mimetype || '')) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}setpp likho.`)
  try {
    await ctx.bad.updateProfilePicture(ctx.from, media.buffer)
    await ctx.reply('✅ Group DP change kar di.')
  } catch (e) { await ctx.reply(`❌ DP change nahi hui: ${e.message}`) }
})
cmd(['del', 'delete'], async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const q = ctx.m.quoted
  if (!q) return ctx.reply(`Usage: kisi message ke reply me ${ctx.prefix}del likho.`)
  try {
    const key = q.key || { remoteJid: ctx.from, fromMe: !!q.fromMe, id: q.id, participant: q.sender }
    await ctx.bad.sendMessage(ctx.from, { delete: key })
  } catch (e) { await ctx.reply(`❌ Delete nahi hua: ${e.message}`) }
})
cmd('warn', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}warn @user`)
  warns[ctx.from] = warns[ctx.from] || {}
  warns[ctx.from][num] = (warns[ctx.from][num] || 0) + 1
  const count = warns[ctx.from][num]
  if (count >= 3) {
    warns[ctx.from][num] = 0
    if (ctx.isBotAdmin) { try { await ctx.bad.groupParticipantsUpdate(ctx.from, [`${num}@s.whatsapp.net`], 'remove') } catch (_) {} }
    await ctx.reply(`⚠️ @${num} ke 3 warns poore — kick kar diya.`)
  } else {
    await ctx.reply(`⚠️ @${num} ko warn ${count}/3.`)
  }
})
cmd('resetwarn', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}resetwarn @user`)
  if (warns[ctx.from]) warns[ctx.from][num] = 0
  await ctx.reply(`✅ @${num} ke warns reset kar diye.`)
})
cmd('demoteall', async (ctx) => {
  if (!(await needOwner(ctx)) || !(await needBotAdmin(ctx))) return
  const targets = ctx.groupAdmins.filter((a) => !sameUser(a, ctx.bad.user.id) && !isOwnerNumber(norm(a)))
  for (const t of targets) { try { await ctx.bad.groupParticipantsUpdate(ctx.from, [t], 'demote'); await sleep(500) } catch (_) {} }
  await ctx.reply(`✅ ${targets.length} admins demote kar diye.`)
})
cmd('kickall', async (ctx) => {
  if (!(await needOwner(ctx)) || !(await needBotAdmin(ctx))) return
  const targets = ctx.participants.map((p) => p.id).filter((id) => !sameUser(id, ctx.bad.user.id) && !isOwnerNumber(norm(id)))
  for (const t of targets) { try { await ctx.bad.groupParticipantsUpdate(ctx.from, [t], 'remove'); await sleep(500) } catch (_) {} }
  await ctx.reply(`✅ ${targets.length} members kick kar diye.`)
})

// =====================================================================
// DOWNLOADERS (RELIABLE STREAMING + NO 90-100% STALL)
// =====================================================================
const DL_TIMEOUT = 25000
const DL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const DL_TMP_DIR = path.join(os.tmpdir(), 'shadow-dl')
try { fs.mkdirSync(DL_TMP_DIR, { recursive: true }) } catch (_) {}
const DL_MAX_BYTES = 16 * 1024 * 1024
const DOC_MAX_BYTES = 60 * 1024 * 1024

function dlTmpPath(ext) {
  try { fs.mkdirSync(DL_TMP_DIR, { recursive: true }) } catch (_) {}
  return path.join(DL_TMP_DIR, `dl-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`)
}
function rmTmp(p) { try { if (p) fs.unlinkSync(p) } catch (_) {} }

async function dlJson(url, timeout = DL_TIMEOUT, extraHeaders = {}) {
  const res = await axios.get(url, {
    timeout,
    headers: { 'User-Agent': DL_UA, Accept: 'application/json, text/plain, */*', ...extraHeaders }
  })
  if (typeof res.data === 'string') {
    try { return JSON.parse(res.data) } catch (_) {
      throw new Error(`API ne JSON nahi diya (HTTP ${res.status}).`)
    }
  }
  return res.data
}

async function dlBuffer(url) {
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 45000, headers: { 'User-Agent': DL_UA } })
  return Buffer.from(res.data)
}

async function dlToFileOnce(url, ext, maxBytes = DL_MAX_BYTES, extraHeaders = {}) {
  const file = dlTmpPath(ext)
  const controller = new AbortController()
  const overallTimer = setTimeout(() => controller.abort(), 55000)
  let idleTimer = null
  const resetIdle = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => controller.abort(), 18000)
  }

  try {
    resetIdle()
    const res = await axios.get(url, {
      responseType: 'stream',
      timeout: 30000,
      maxRedirects: 8,
      signal: controller.signal,
      headers: { 'User-Agent': DL_UA, Accept: '*/*', ...extraHeaders }
    })

    const ct = String(res.headers?.['content-type'] || '').toLowerCase()
    if (ct.includes('text/html')) {
      try { res.data.destroy() } catch (_) {}
      throw new Error('HTML_RESPONSE')
    }
    const expectedLen = Number(res.headers?.['content-length'] || 0)
    if (expectedLen > maxBytes) {
      try { res.data.destroy() } catch (_) {}
      throw new Error('TOO_BIG')
    }

    const ws = fs.createWriteStream(file)
    let size = 0
    await new Promise((resolve, reject) => {
      let settled = false
      const doneErr = (err) => {
        if (settled) return
        settled = true
        try { res.data.destroy() } catch (_) {}
        try { ws.destroy() } catch (_) {}
        reject(err)
      }
      const doneOk = () => {
        if (settled) return
        settled = true
        resolve()
      }

      res.data.on('data', (c) => {
        resetIdle()
        size += c.length
        if (size > maxBytes) doneErr(new Error('TOO_BIG'))
      })
      res.data.on('aborted', () => doneErr(new Error('STREAM_ABORTED')))
      res.data.on('error', doneErr)
      ws.on('error', doneErr)
      ws.on('close', doneOk)
      ws.on('finish', () => {
        try { ws.close() } catch (_) { doneOk() }
      })
      res.data.pipe(ws)
    })

    const finalSize = fs.existsSync(file) ? fs.statSync(file).size : 0
    if (!finalSize || finalSize < 512) {
      throw new Error('EMPTY_FILE')
    }
    if (expectedLen > 0 && finalSize < expectedLen * 0.95) {
      throw new Error('TRUNCATED_FILE')
    }
    return { file, size: finalSize }
  } catch (e) {
    rmTmp(file)
    throw e
  } finally {
    clearTimeout(overallTimer)
    if (idleTimer) clearTimeout(idleTimer)
  }
}

async function dlToFile(url, ext, maxBytes = DL_MAX_BYTES, extraHeaders = {}) {
  try {
    return await dlToFileOnce(url, ext, maxBytes, extraHeaders)
  } catch (e) {
    if (e && (e.message === 'TOO_BIG' || e.message === 'HTML_RESPONSE')) throw e
    await sleep(600)
    return await dlToFileOnce(url, ext, maxBytes, extraHeaders)
  }
}

function assertRealMedia(file, size, url) {
  if (!size || size < 512) {
    throw new Error('Media file khaali aayi.')
  }
  const head = Buffer.alloc(12)
  let fd
  try { fd = fs.openSync(file, 'r') } catch (_) {
    throw new Error('Media file nahi mili.')
  }
  try { fs.readSync(fd, head, 0, 12, 0) } catch (_) {}
  fs.closeSync(fd)
  if (head[0] === 0x3c) {
    throw new Error('Media file kharab aayi (HTML/block).')
  }
  return head
}

function readDlBuffer(file) {
  try { return fs.readFileSync(file) } catch (_) {
    throw new Error('Media file nahi mili.')
  }
}

function extractYtId(url) {
  const m = String(url || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  return m ? m[1] : ''
}

async function cobaltDl(pageUrl, opts = {}) {
  const cobaltEndpoint = process.env.COBALT_URL || ''
  if (!cobaltEndpoint) return null
  try {
    const body = { url: pageUrl, filenameStyle: 'basic' }
    if (opts.audio) { body.downloadMode = 'audio'; body.audioFormat = 'mp3' }
    else { body.downloadMode = 'auto'; if (opts.quality) body.videoQuality = opts.quality }
    const res = await axios.post(cobaltEndpoint.replace(/\/$/, '') + '/', body, {
      timeout: opts.timeout || 15000,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' }
    })
    const d = res?.data
    if (!d || d.status === 'error' || !d.url) return null
    return { url: d.url, filename: d.filename || '' }
  } catch (_) { return null }
}

function execYtDlpFile(ytUrl, isAudio = true) {
  return new Promise((resolve, reject) => {
    const ext = isAudio ? 'mp3' : 'mp4'
    const outPath = dlTmpPath(ext)
    const args = isAudio
      ? ['--no-playlist', '--socket-timeout', '15', '-x', '--audio-format', 'mp3', '--audio-quality', '128K', '-o', outPath, ytUrl]
      : ['--no-playlist', '--socket-timeout', '15', '-f', 'best[ext=mp4][filesize<16M]/18/best[ext=mp4]/best', '-o', outPath, ytUrl]

    execFile('yt-dlp', args, { timeout: 45000 }, (err) => {
      if (err) {
        rmTmp(outPath)
        return reject(err)
      }
      if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1024) {
        rmTmp(outPath)
        return reject(new Error('yt-dlp output empty'))
      }
      resolve({ file: outPath, size: fs.statSync(outPath).size })
    })
  })
}

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.tokhmi.xyz',
  'https://pipedapi.moomoo.me',
  'https://api.piped.private.coffee'
]
const INVIDIOUS_INSTANCES = [
  'https://invidious.fdn.fr',
  'https://inv.tux.pizza',
  'https://vid.puffyan.us',
  'https://invidious.nerdvpn.de'
]

async function fetchPipedStreams(videoId) {
  if (!videoId) return null
  for (const base of PIPED_INSTANCES) {
    try {
      const d = await dlJson(`${base}/streams/${videoId}`, 7000)
      if (d && (Array.isArray(d.audioStreams) || Array.isArray(d.videoStreams))) {
        return {
          title: d.title || '',
          audioStreams: d.audioStreams || [],
          videoStreams: d.videoStreams || []
        }
      }
    } catch (_) {}
  }
  return null
}

async function fetchInvidiousStreams(videoId) {
  if (!videoId) return null
  for (const base of INVIDIOUS_INSTANCES) {
    try {
      const d = await dlJson(`${base}/api/v1/videos/${videoId}`, 7000)
      if (d && (Array.isArray(d.adaptiveFormats) || Array.isArray(d.formatStreams))) {
        return {
          title: d.title || '',
          adaptiveFormats: d.adaptiveFormats || [],
          formatStreams: d.formatStreams || []
        }
      }
    } catch (_) {}
  }
  return null
}

async function fetchLoaderTo(ytUrl, format = 'mp3') {
  try {
    const start = await dlJson(`https://ab.cococococ.com/ajax/download.php?copyright=0&format=${encodeURIComponent(format)}&url=${encodeURIComponent(ytUrl)}&api=dfcb6d76f2f6a9894gjkege8a4ab232222`, 9000)
    const id = start?.id
    if (!id) return null
    for (let i = 0; i < 8; i++) {
      await sleep(1500)
      const prog = await dlJson(`https://p.oceansaver.in/ajax/progress.php?id=${encodeURIComponent(id)}`, 7000)
      if (prog?.download_url && Number(prog.progress) >= 1000) {
        return { url: prog.download_url, title: start?.info?.title || '' }
      }
      if (prog?.success === 1 && prog?.download_url) {
        return { url: prog.download_url, title: start?.info?.title || '' }
      }
    }
  } catch (_) {}
  return null
}

async function fetchFabdlYt(ytUrl, isAudio = true) {
  try {
    const info = await dlJson(`https://api.fabdl.com/youtube/get?url=${encodeURIComponent(ytUrl)}`, 9000)
    const res = info?.result
    if (!res?.id || !res?.gid) return null
    const fmt = isAudio ? 'mp3' : 'mp4'
    const task = await dlJson(`https://api.fabdl.com/youtube/${fmt}/${res.gid}/${res.id}`, 9000)
    const dlUrl = task?.result?.download_url
    if (dlUrl) {
      return {
        url: dlUrl.startsWith('http') ? dlUrl : `https://api.fabdl.com${dlUrl}`,
        title: res.title || ''
      }
    }
  } catch (_) {}
  return null
}

async function fetchVeviozYt(videoId, isAudio = true) {
  if (!videoId) return null
  try {
    const endpoint = isAudio
      ? `https://api.vevioz.com/api/button/mp3/${videoId}`
      : `https://api.vevioz.com/api/button/videos/${videoId}`
    const res = await axios.get(endpoint, { timeout: 9000, headers: { 'User-Agent': DL_UA } })
    const html = String(res.data || '')
    const links = [...html.matchAll(/href="(https?:\/\/[^"]+)"/gi)].map((m) => m[1])
      .filter((u) => !/vevioz\.com/i.test(u) || /download|dl/i.test(u))
    if (links.length) return { url: links[0], title: '' }
  } catch (_) {}
  return null
}

async function ytSearchAll(query, limit = 5) {
  if (yts) {
    try {
      const res = await yts(query)
      if (res?.videos?.length) {
        return res.videos.slice(0, limit).map((v) => ({
          title: v.title, url: v.url, duration: v.timestamp || '',
          views: v.views || '', author: v.author?.name || '', thumbnail: v.thumbnail || ''
        }))
      }
    } catch (_) {}
  }
  for (const base of PIPED_INSTANCES) {
    try {
      const d = await dlJson(`${base}/search?q=${encodeURIComponent(query)}&filter=videos`, 7000)
      const items = (d?.items || []).filter((x) => x.url)
      if (items.length) {
        return items.slice(0, limit).map((v) => ({
          title: v.title || '',
          url: `https://www.youtube.com${v.url}`,
          duration: v.duration ? `${Math.floor(v.duration / 60)}:${String(v.duration % 60).padStart(2, '0')}` : '',
          views: v.views || '',
          author: v.uploaderName || '',
          thumbnail: v.thumbnail || ''
        }))
      }
    } catch (_) {}
  }
  return []
}

async function resolveYtUrl(input) {
  if (!input) return null
  if (/^https?:\/\//i.test(input)) return input
  const found = await ytSearchAll(input, 1)
  return found[0]?.url ? { url: found[0].url, meta: found[0] } : null
}

async function ytAudioLinks(ytUrl) {
  const videoId = extractYtId(ytUrl)
  const out = []

  const cob = await cobaltDl(ytUrl, { audio: true }).catch(() => null)
  if (cob?.url) out.push({ url: cob.url, title: '' })

  const [piped, inv, fab, loader, vev] = await Promise.allSettled([
    fetchPipedStreams(videoId),
    fetchInvidiousStreams(videoId),
    fetchFabdlYt(ytUrl, true),
    fetchLoaderTo(ytUrl, 'mp3'),
    fetchVeviozYt(videoId, true)
  ])

  if (piped.status === 'fulfilled' && piped.value) {
    const streams = (piped.value.audioStreams || [])
      .filter((s) => s.url)
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
    for (const s of streams.slice(0, 2)) {
      out.push({ url: s.url, title: piped.value.title })
    }
  }
  if (inv.status === 'fulfilled' && inv.value) {
    const audios = (inv.value.adaptiveFormats || [])
      .filter((f) => f.url && /^audio\//i.test(f.type || ''))
      .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0))
    for (const a of audios.slice(0, 2)) {
      out.push({ url: a.url, title: inv.value.title })
    }
  }
  if (fab.status === 'fulfilled' && fab.value?.url) out.push(fab.value)
  if (loader.status === 'fulfilled' && loader.value?.url) out.push(loader.value)
  if (vev.status === 'fulfilled' && vev.value?.url) out.push(vev.value)

  return out
}

async function ytVideoLinks(ytUrl) {
  const videoId = extractYtId(ytUrl)
  const out = []

  const cob = await cobaltDl(ytUrl, { quality: '720' }).catch(() => null)
  if (cob?.url) out.push({ url: cob.url, title: '' })

  const [piped, inv, fab, loader] = await Promise.allSettled([
    fetchPipedStreams(videoId),
    fetchInvidiousStreams(videoId),
    fetchFabdlYt(ytUrl, false),
    fetchLoaderTo(ytUrl, '720')
  ])

  if (inv.status === 'fulfilled' && inv.value) {
    const muxed = (inv.value.formatStreams || [])
      .filter((f) => f.url && /mp4/i.test(f.container || f.type || ''))
      .sort((a, b) => parseInt(b.qualityLabel || '0', 10) - parseInt(a.qualityLabel || '0', 10))
    for (const m of muxed.slice(0, 2)) {
      out.push({ url: m.url, title: inv.value.title })
    }
  }
  if (piped.status === 'fulfilled' && piped.value) {
    const muxed = (piped.value.videoStreams || [])
      .filter((s) => s.url && !s.videoOnly && /mp4/i.test(s.format || ''))
      .sort((a, b) => parseInt(b.quality || '0', 10) - parseInt(a.quality || '0', 10))
    for (const v of muxed.slice(0, 2)) {
      out.push({ url: v.url, title: piped.value.title })
    }
  }
  if (fab.status === 'fulfilled' && fab.value?.url) out.push(fab.value)
  if (loader.status === 'fulfilled' && loader.value?.url) out.push(loader.value)

  return out
}

async function ytAudioFile(url) {
  if (!ytdl) throw new Error('ytdl-core unavailable')
  const info = await Promise.race([
    ytdl.getInfo(url, { playerClients: ['IOS', 'ANDROID', 'WEB'] }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('ytdl timeout')), 12000))
  ])
  if (Number(info.videoDetails.lengthSeconds) > 900) throw new Error('Video 15 minute se lambi hai.')
  const file = dlTmpPath('mp3')
  let idleTimer = null
  try {
    const stream = ytdl.downloadFromInfo(info, { filter: 'audioonly', quality: 'highestaudio' })
    const ws = fs.createWriteStream(file)
    let size = 0
    await new Promise((resolve, reject) => {
      let settled = false
      const doneErr = (err) => {
        if (settled) return
        settled = true
        try { stream.destroy() } catch (_) {}
        try { ws.destroy() } catch (_) {}
        reject(err)
      }
      const resetIdle = () => {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => doneErr(new Error('ytdl stream idle timeout')), 18000)
      }
      resetIdle()
      stream.on('data', (c) => {
        resetIdle()
        size += c.length
        if (size > DL_MAX_BYTES) doneErr(new Error('TOO_BIG'))
      })
      stream.on('error', doneErr)
      ws.on('error', doneErr)
      ws.on('finish', () => {
        if (settled) return
        settled = true
        ws.close(() => resolve())
      })
      stream.pipe(ws)
    })
    return { file, size, title: info.videoDetails.title }
  } catch (e) { rmTmp(file); throw e } finally { if (idleTimer) clearTimeout(idleTimer) }
}

async function ytVideoFile(url) {
  if (!ytdl) throw new Error('ytdl-core unavailable')
  const info = await Promise.race([
    ytdl.getInfo(url, { playerClients: ['IOS', 'ANDROID', 'WEB'] }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('ytdl timeout')), 12000))
  ])
  if (Number(info.videoDetails.lengthSeconds) > 600) throw new Error('Video 10 minute se lambi hai.')
  const file = dlTmpPath('mp4')
  let idleTimer = null
  try {
    const stream = ytdl.downloadFromInfo(info, { filter: 'videoandaudio', quality: '18' })
    const ws = fs.createWriteStream(file)
    let size = 0
    await new Promise((resolve, reject) => {
      let settled = false
      const doneErr = (err) => {
        if (settled) return
        settled = true
        try { stream.destroy() } catch (_) {}
        try { ws.destroy() } catch (_) {}
        reject(err)
      }
      const resetIdle = () => {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => doneErr(new Error('ytdl stream idle timeout')), 18000)
      }
      resetIdle()
      stream.on('data', (c) => {
        resetIdle()
        size += c.length
        if (size > DL_MAX_BYTES) doneErr(new Error('TOO_BIG'))
      })
      stream.on('error', doneErr)
      ws.on('error', doneErr)
      ws.on('finish', () => {
        if (settled) return
        settled = true
        ws.close(() => resolve())
      })
      stream.pipe(ws)
    })
    return { file, size, title: info.videoDetails.title }
  } catch (e) { rmTmp(file); throw e } finally { if (idleTimer) clearTimeout(idleTimer) }
}

async function sendDlMedia(ctx, mediaUrl, caption) {
  const isVideoUrl = /\.(mp4|mov|webm)/i.test(mediaUrl.split('?')[0])
  let dl = null
  try {
    dl = await dlToFile(mediaUrl, isVideoUrl ? 'mp4' : 'bin', DOC_MAX_BYTES)
  } catch (e) {
    if (e && e.message === 'TOO_BIG') {
      await ctx.reply(`📦 File 60MB se bari hai, is liye direct link de raha hun:\n${mediaUrl}`)
      return
    }
    throw e
  }
  try {
    const head = assertRealMedia(dl.file, dl.size, mediaUrl)
    const isVideo = head.toString('ascii', 4, 8) === 'ftyp' || isVideoUrl
    const buf = readDlBuffer(dl.file)
    if (isVideo && dl.size <= DL_MAX_BYTES) await ctx.send({ video: buf, caption, mimetype: 'video/mp4' })
    else if (isVideo) await ctx.send({ document: buf, mimetype: 'video/mp4', fileName: 'video.mp4', caption })
    else await ctx.send({ image: buf, caption })
  } finally { rmTmp(dl.file) }
}

async function sendDlAudio(ctx, mediaUrl, title, asDocument) {
  let dl = null
  try {
    dl = await dlToFile(mediaUrl, 'bin')
  } catch (e) {
    if (e && e.message === 'TOO_BIG') {
      await ctx.reply(`📦 File 16MB se bari hai, is liye direct link de raha hun:\n${mediaUrl}`)
      return 'too_big'
    }
    throw e
  }
  try {
    const head = assertRealMedia(dl.file, dl.size, mediaUrl)
    const isMp4 = head.toString('ascii', 4, 8) === 'ftyp'
    const isWebm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
    const ext = isMp4 ? 'mp4' : (isWebm ? 'webm' : 'mp3')
    const mime = isMp4 ? 'audio/mp4' : (isWebm ? 'audio/webm' : 'audio/mpeg')
    const name = `${(title || 'audio').replace(/[\\/:*?"<>|]/g, '')}.${ext}`
    const buf = readDlBuffer(dl.file)
    if (asDocument) await ctx.send({ document: buf, mimetype: mime, fileName: name })
    else await ctx.send({ audio: buf, mimetype: mime, fileName: name })
  } finally { rmTmp(dl.file) }
  return 'sent'
}

cmd('yts', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}yts <search>`)
  const list = await ytSearchAll(ctx.text, 5)
  const text = list.map((v, i) => `${i + 1}. *${v.title}*\n   ⏱️ ${v.duration || '-'} • 👁️ ${v.views || '-'}${v.author ? ` • ${v.author}` : ''}\n   ${v.url}`).join('\n\n')
  await ctx.reply(`🔎 *YouTube Search:* ${ctx.text}\n\n${text || 'Kuch nahi mila.'}`)
})

async function sendYtBanner(ctx, url, kind, metaHint = null) {
  const label = kind === 'video' ? 'Video' : 'Audio'
  try {
    let title = metaHint?.title || ''
    let thumb = metaHint?.thumbnail || ''
    if (!title && ytdl) {
      try {
        const info = await Promise.race([
          ytdl.getInfo(url, { playerClients: ['IOS', 'ANDROID', 'WEB'] }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('BANNER_TIMEOUT')), 6000))
        ])
        const thumbs = info.videoDetails?.thumbnails || []
        thumb = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || ''
        title = info.videoDetails?.title || ''
      } catch (_) {}
    }
    if (!title) {
      const vid = extractYtId(url)
      if (vid) thumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`
    }
    const caption = `🎬 *${title || 'YouTube Media'}*\n⏳ *${label} download ho rahi hai...*\n👑 *${brandOf(ctx).name}*`
    if (thumb) {
      try {
        const buf = await dlBuffer(thumb)
        await ctx.send({ image: buf, caption })
        return true
      } catch (_) {}
    }
    await ctx.reply(caption)
    return true
  } catch (_) {
    await ctx.reply(kind === 'video' ? '⏳ MP4 download ho raha hai...' : '⏳ Audio download ho raha hai...')
    return false
  }
}

async function playAudio(ctx, asDocument) {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${asDocument ? 'mp3' : 'play'} <song name ya YouTube link>`)
  let stop = null
  let ok = false
  try {
    const resolved = await resolveYtUrl(ctx.text)
    const url = typeof resolved === 'string' ? resolved : resolved?.url
    const metaHint = typeof resolved === 'object' ? resolved?.meta : null
    if (!url) throw new Error('Song nahi mila.')

    await sendYtBanner(ctx, url, 'audio', metaHint)
    stop = await showProgress(ctx, 'YouTube Download')

    try {
      const yd = await execYtDlpFile(url, true)
      try {
        const buf = readDlBuffer(yd.file)
        const name = `${(metaHint?.title || 'audio').replace(/[\\/:*?"<>|]/g, '')}.mp3`
        if (asDocument) await ctx.send({ document: buf, mimetype: 'audio/mpeg', fileName: name })
        else await ctx.send({ audio: buf, mimetype: 'audio/mpeg', fileName: name })
        ok = true
        return
      } finally { rmTmp(yd.file) }
    } catch (_) {}

    try {
      const yf = await ytAudioFile(url)
      try {
        const name = `${(yf.title || metaHint?.title || 'audio').replace(/[\\/:*?"<>|]/g, '')}.mp3`
        const buf = readDlBuffer(yf.file)
        if (asDocument) await ctx.send({ document: buf, mimetype: 'audio/mpeg', fileName: name })
        else await ctx.send({ audio: buf, mimetype: 'audio/mpeg', fileName: name })
        ok = true
        return
      } finally { rmTmp(yf.file) }
    } catch (_) {}

    const links = await ytAudioLinks(url)
    let tooBigLink = null
    for (const link of links) {
      let dl = null
      try { dl = await dlToFile(link.url, 'bin') } catch (e) {
        if (e && e.message === 'TOO_BIG') { if (!tooBigLink) tooBigLink = link.url }
        continue
      }
      try {
        const head = assertRealMedia(dl.file, dl.size, link.url)
        const isMp4 = head.toString('ascii', 4, 8) === 'ftyp'
        const ext = isMp4 ? 'mp4' : 'mp3'
        const mime = isMp4 ? 'audio/mp4' : 'audio/mpeg'
        const name = `${(link.title || metaHint?.title || 'audio').replace(/[\\/:*?"<>|]/g, '')}.${ext}`
        const buf = readDlBuffer(dl.file)
        if (asDocument) await ctx.send({ document: buf, mimetype: mime, fileName: name })
        else await ctx.send({ audio: buf, mimetype: mime, fileName: name })
        ok = true
        return
      } catch (_) {} finally { rmTmp(dl.file) }
    }

    if (tooBigLink) {
      ok = true
      await ctx.reply(`📦 File 16MB se bari hai, direct link:\n${tooBigLink}`)
      return
    }
    throw new Error('Audio download nahi hua — sab sources busy hain, thodi der baad dobara try karo.')
  } catch (e) {
    await ctx.reply(`❌ ${e.message}`)
  } finally {
    if (stop) await stop(ok)
  }
}

cmd(['play', 'song'], async (ctx) => playAudio(ctx, false))
cmd(['mp3', 'ytmp3'], async (ctx) => playAudio(ctx, true))

cmd(['mp4', 'ytmp4'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}mp4 <YouTube link ya search>`)
  let stop = null
  let ok = false
  try {
    const resolved = await resolveYtUrl(ctx.text)
    const url = typeof resolved === 'string' ? resolved : resolved?.url
    const metaHint = typeof resolved === 'object' ? resolved?.meta : null
    if (!url) throw new Error('Video nahi mila.')

    await sendYtBanner(ctx, url, 'video', metaHint)
    stop = await showProgress(ctx, 'YouTube Download')

    try {
      const yd = await execYtDlpFile(url, false)
      try {
        const buf = readDlBuffer(yd.file)
        await ctx.send({ video: buf, caption: `🎬 ${metaHint?.title || 'YouTube Video'}`, mimetype: 'video/mp4' })
        ok = true
        return
      } finally { rmTmp(yd.file) }
    } catch (_) {}

    try {
      const vf = await ytVideoFile(url)
      try {
        const buf = readDlBuffer(vf.file)
        await ctx.send({ video: buf, caption: `🎬 ${vf.title || metaHint?.title || ''}`, mimetype: 'video/mp4' })
        ok = true
        return
      } finally { rmTmp(vf.file) }
    } catch (_) {}

    const links = await ytVideoLinks(url)
    let tooBigLink = null
    for (const link of links) {
      let dl = null
      try { dl = await dlToFile(link.url, 'mp4') } catch (e) {
        if (e && e.message === 'TOO_BIG') { if (!tooBigLink) tooBigLink = link.url }
        continue
      }
      try {
        assertRealMedia(dl.file, dl.size, link.url)
        const buf = readDlBuffer(dl.file)
        await ctx.send({ video: buf, caption: `🎬 ${link.title || metaHint?.title || ''}`, mimetype: 'video/mp4' })
        ok = true
        return
      } catch (_) {} finally { rmTmp(dl.file) }
    }

    if (tooBigLink) {
      ok = true
      await ctx.reply(`📦 File 16MB se bari hai, direct link:\n${tooBigLink}`)
      return
    }
    throw new Error('Video download nahi hua — sab sources busy hain, thodi der baad dobara try karo.')
  } catch (e) {
    await ctx.reply(`❌ ${e.message}`)
  } finally {
    if (stop) await stop(ok)
  }
})

function getDyluxFg() {
  try {
    const m = require('api-dylux')
    return m.fg || m.default || m
  } catch (_) { return null }
}

async function dyluxDl(kind, url) {
  const fg = getDyluxFg()
  if (!fg) throw new Error('api-dylux load nahi hua.')
  const fnName = { tiktokdl: 'tiktok', instagramdl: 'igdl', facebookdl: 'fbdl', twitterdl: 'twitter' }[kind]
  if (typeof fg[fnName] !== 'function') throw new Error(`api-dylux me ${fnName} nahi hai.`)
  const data = await fg[fnName](url)
  const mediaUrl = data?.play || data?.video || data?.url
    || data?.url_list?.[0]
    || data?.result?.play || data?.result?.hdplay || data?.result?.wmplay || data?.result?.video
    || data?.link?.[0]?.url
    || (typeof data?.dl_url === 'string' ? data.dl_url : null)
    || (Array.isArray(data?.dl_url) ? data.dl_url[0]?.url : null)
    || (Array.isArray(data) ? data[0]?.url : null)
  if (!mediaUrl) throw new Error('Download link nahi mila.')
  return { url: mediaUrl, isVideo: /\.(mp4|mov|webm)/i.test(mediaUrl.split('?')[0]) || kind !== 'instagramdl' }
}

cmd(['tt', 'tiktokdl'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}tt <TikTok link>`)
  await ctx.reply('⏳ TikTok download ho raha hai...')
  const errors = []
  try {
    const c = await cobaltDl(ctx.text, { quality: '720' })
    if (c?.url) { await sendDlMedia(ctx, c.url, `🎵 TikTok — ${brandOf(ctx).name}`); return }
  } catch (e) { errors.push('Cobalt: ' + e.message) }
  try {
    const d = await dlJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(ctx.text)}&hd=1`)
    const data = d?.data
    if (d?.code === 0 && data) {
      if (Array.isArray(data.images) && data.images.length) {
        for (const img of data.images.slice(0, 5)) {
          try { await ctx.send({ image: await dlBuffer(img), caption: `🎵 ${data.title || ''} — @${data.author?.unique_id || ''}` }) } catch (_) {}
        }
        if (data.music) await ctx.reply(`🎧 Music: ${data.music}`)
        return
      }
      const vUrl = data.hdplay || data.play || data.wmplay
      if (vUrl) { await sendDlMedia(ctx, vUrl, `🎵 ${data.title || ''} — @${data.author?.unique_id || ''}`); return }
    }
    throw new Error('TikWM: video nahi mila.')
  } catch (e) { errors.push('TikWM: ' + e.message) }
  try {
    const { url } = await dyluxDl('tiktokdl', ctx.text)
    await sendDlMedia(ctx, url, `🎵 TikTok — ${brandOf(ctx).name}`)
  } catch (e) { await ctx.reply(`❌ TikTok download fail.\n${errors.join('\n')}\napi-dylux: ${e.message}`) }
})

cmd(['ig', 'instagramdl'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}ig <Instagram reel/post link>`)
  await ctx.reply('⏳ Instagram download ho raha hai...')
  const errors = []

  try {
    const c = await cobaltDl(ctx.text, { quality: '720' })
    if (c?.url) { await sendDlMedia(ctx, c.url, `📸 Instagram — ${brandOf(ctx).name}`); return }
  } catch (e) { errors.push('Cobalt: ' + e.message) }

  try {
    const res = await axios.post(
      'https://v3.saveig.app/api/ajaxSearch',
      new URLSearchParams({ q: ctx.text, t: 'media', lang: 'en' }).toString(),
      {
        timeout: 15000,
        headers: {
          'User-Agent': DL_UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Origin: 'https://saveig.app',
          Referer: 'https://saveig.app/'
        }
      }
    )
    const html = String(res.data?.data || '')
    const matches = [...html.matchAll(/href="(https?:\/\/[^"]+)"[^>]*class="[^"]*abutton/gi)].map((m) => m[1].replace(/&amp;/g, '&'))
    const fallbackMatches = matches.length ? matches : [...html.matchAll(/href="(https?:\/\/(?:d\.rapidcdn\.app|scontent|cdninstagram)[^"]+)"/gi)].map((m) => m[1].replace(/&amp;/g, '&'))
    if (fallbackMatches.length) {
      for (const u of fallbackMatches.slice(0, 3)) {
        await sendDlMedia(ctx, u, `📸 Instagram — ${brandOf(ctx).name}`)
      }
      return
    }
  } catch (e) { errors.push('SaveIG: ' + e.message) }

  try {
    const d = await dlJson(`https://api-aswin-sparky.koyeb.app/api/downloader/igdl?url=${encodeURIComponent(ctx.text)}`)
    const items = d?.data?.data || d?.data || []
    if (Array.isArray(items) && items.length) {
      for (const it of items.slice(0, 3)) {
        if (it?.url) await sendDlMedia(ctx, it.url, `📸 Instagram — ${brandOf(ctx).name}`)
      }
      return
    }
  } catch (e) { errors.push('Aswin: ' + e.message) }

  try {
    const yd = await execYtDlpFile(ctx.text, false)
    try {
      const buf = readDlBuffer(yd.file)
      await ctx.send({ video: buf, caption: `📸 Instagram — ${brandOf(ctx).name}`, mimetype: 'video/mp4' })
      return
    } finally { rmTmp(yd.file) }
  } catch (e) { errors.push('yt-dlp: ' + e.message) }

  try {
    const { url } = await dyluxDl('instagramdl', ctx.text)
    await sendDlMedia(ctx, url, `📸 Instagram — ${brandOf(ctx).name}`)
  } catch (e) {
    await ctx.reply(`❌ Instagram download fail — post private ho sakti hai ya link galat hai.\n${errors.slice(0, 3).join('\n')}`)
  }
})

cmd(['fb', 'facebookdl'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}fb <Facebook video link>`)
  await ctx.reply('⏳ Facebook download ho raha hai...')
  const errors = []

  try {
    const c = await cobaltDl(ctx.text, { quality: '720' })
    if (c?.url) { await sendDlMedia(ctx, c.url, `📘 Facebook — ${brandOf(ctx).name}`); return }
  } catch (e) { errors.push('Cobalt: ' + e.message) }

  try {
    const res = await axios.post(
      'https://getmyfb.com/process',
      new URLSearchParams({ id: ctx.text, locale: 'en' }).toString(),
      {
        timeout: 15000,
        headers: {
          'User-Agent': DL_UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Origin: 'https://getmyfb.com',
          Referer: 'https://getmyfb.com/'
        }
      }
    )
    const html = String(res.data || '')
    const hd = html.match(/href="(https?:\/\/[^"]+)"[^>]*download/i)
    const mp4 = hd ? hd[1].replace(/&amp;/g, '&') : (html.match(/href="(https?:\/\/[^"]*fbcdn\.net[^"]+)"/i)?.[1]?.replace(/&amp;/g, '&') || '')
    if (mp4) {
      await sendDlMedia(ctx, mp4, `📘 Facebook — ${brandOf(ctx).name}`)
      return
    }
  } catch (e) { errors.push('GetMyFB: ' + e.message) }

  try {
    const yd = await execYtDlpFile(ctx.text, false)
    try {
      const buf = readDlBuffer(yd.file)
      await ctx.send({ video: buf, caption: `📘 Facebook — ${brandOf(ctx).name}`, mimetype: 'video/mp4' })
      return
    } finally { rmTmp(yd.file) }
  } catch (e) { errors.push('yt-dlp: ' + e.message) }

  try {
    const { url } = await dyluxDl('facebookdl', ctx.text)
    await sendDlMedia(ctx, url, `📘 Facebook — ${brandOf(ctx).name}`)
    return
  } catch (e) { errors.push('api-dylux: ' + e.message) }

  await ctx.reply(`❌ Facebook download fail — video private ho sakti hai ya link galat hai.\n${errors.slice(0, 3).join('\n')}`)
})

cmd(['x', 'twitterdl'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}x <X/Twitter post link>`)
  await ctx.reply('⏳ X download ho raha hai...')
  const errors = []
  const m = ctx.text.match(/(?:x\.com|twitter\.com)\/([^\/\s?]+)\/status\/(\d+)/i)
  try {
    if (!m) throw new Error('post link me status ID nahi mila.')
    const d = await dlJson(`https://api.vxtwitter.com/${m[1]}/status/${m[2]}`)
    const urls = Array.isArray(d?.mediaURLs) ? d.mediaURLs : []
    const media = urls.find((u) => /\.(mp4|jpg|jpeg|png)/i.test(String(u).split('?')[0]) && !/m3u8/i.test(String(u))) || urls[0]
    if (media) { await sendDlMedia(ctx, media, `𝕏 ${d?.text || ''}`.slice(0, 300)); return }
    throw new Error('is post me media nahi hai.')
  } catch (e) { errors.push('vxtwitter: ' + e.message) }
  try {
    if (!m) throw new Error('post link me status ID nahi mila.')
    const d = await dlJson(`https://api.fxtwitter.com/${m[1]}/status/${m[2]}`)
    const media = d?.tweet?.media
    const vid = media?.videos?.[0]?.url
    const photo = media?.photos?.[0]?.url
    if (vid) { await sendDlMedia(ctx, vid, `𝕏 ${d.tweet?.text || ''}`.slice(0, 300)); return }
    if (photo) { await sendDlMedia(ctx, photo, `𝕏 ${d.tweet?.text || ''}`.slice(0, 300)); return }
    throw new Error('is post me media nahi hai.')
  } catch (e) { errors.push('FixTweet: ' + e.message) }
  try {
    const { url } = await dyluxDl('twitterdl', ctx.text)
    await sendDlMedia(ctx, url, `𝕏 X — ${brandOf(ctx).name}`)
    return
  } catch (e) { errors.push('api-dylux: ' + e.message) }
  await ctx.reply(`❌ X download fail.\n${errors.join('\n')}`)
})

cmd(['sp', 'spotify'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}sp <Spotify track link ya gaane ka naam>`)
  await ctx.reply('⏳ Spotify track dhoond raha hun...')
  try {
    let query = ctx.text
    let title = ''
    if (/open\.spotify\.com\/track\//i.test(ctx.text)) {
      try {
        const o = await dlJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(ctx.text)}`)
        title = o?.title || ''
        const artist = o?.author_name || ''
        if (title) query = `${artist} ${title}`.trim()
      } catch (_) {}
    }
    const resolved = await resolveYtUrl(query)
    const url = typeof resolved === 'string' ? resolved : resolved?.url
    const metaHint = typeof resolved === 'object' ? resolved?.meta : null
    if (!url) throw new Error('Gaana nahi mila.')

    try {
      const yf = await ytAudioFile(url)
      try {
        const buf = readDlBuffer(yf.file)
        await ctx.send({ audio: buf, mimetype: 'audio/mpeg', fileName: `${(title || yf.title).replace(/[\\/:*?"<>|]/g, '')}.mp3` })
        await ctx.reply(`🎧 *Spotify:* ${title || yf.title}\n🔊 Audio — ${brandOf(ctx).name}`)
        return
      } finally { rmTmp(yf.file) }
    } catch (_) {}

    const links = await ytAudioLinks(url)
    for (const link of links) {
      try {
        const st = await sendDlAudio(ctx, link.url, title || link.title || metaHint?.title, false)
        if (st === 'too_big') return
        await ctx.reply(`🎧 *Spotify:* ${title || link.title || metaHint?.title || query}\n🔊 Audio — ${brandOf(ctx).name}`)
        return
      } catch (_) { continue }
    }
    throw new Error('Spotify audio download nahi ho saka.')
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// ---------- STALK ----------
cmd('ghstalk', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}ghstalk <github username>`)
  try {
    const u = await fetchJson(`https://api.github.com/users/${encodeURIComponent(ctx.text)}`)
    await ctx.reply(`🐙 *GitHub: ${u.login}*\n\n👤 Name: ${u.name || '-'}\n📝 Bio: ${u.bio || '-'}\n📦 Repos: ${u.public_repos} • 👥 Followers: ${u.followers}\n📍 ${u.location || '-'} • 📅 Joined: ${(u.created_at || '').slice(0, 10)}\n🔗 ${u.html_url}`)
  } catch (_) { await ctx.reply('❌ GitHub user nahi mila.') }
})
const fmtCount = (v) => (v === null || v === undefined || v === '' || (typeof v === 'number' && v < 0) ? '-' : v)
function findUserInfo(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return null
  if (obj.userInfo && obj.userInfo.user) return obj.userInfo
  for (const v of Object.values(obj)) {
    const found = findUserInfo(v, depth + 1)
    if (found) return found
  }
  return null
}
cmd('tiktokstalk', async (ctx) => {
  const user = (ctx.text || '').replace(/^@/, '').trim()
  if (!user) return ctx.reply(`Usage: ${ctx.prefix}tiktokstalk <username>`)
  const errors = []
  try {
    const res = await axios.get(`https://www.tiktok.com/@${encodeURIComponent(user)}`, {
      timeout: DL_TIMEOUT,
      headers: { 'User-Agent': DL_UA, 'Accept-Language': 'en-US,en;q=0.9' }
    })
    const html = String(res.data || '')
    let info = null
    const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">(.*?)<\/script>/s)
    if (m) { try { info = findUserInfo(JSON.parse(m[1])) } catch (_) {} }
    if (!info) {
      const m2 = html.match(/<script id="SIGI_STATE" type="application\/json">(.*?)<\/script>/s)
      if (m2) { try { const s = JSON.parse(m2[1]); info = s?.UserModule?.users?.[Object.keys(s.UserModule.users)[0]] ? { user: s.UserModule.users[Object.keys(s.UserModule.users)[0]], stats: s.UserModule.stats[Object.keys(s.UserModule.stats)[0]] } : null } catch (_) {} }
    }
    if (info?.user) {
      const u = info.user
      const st = info.stats || {}
      await ctx.reply(`🎵 *TikTok: @${u.uniqueId}*\n\n👤 ${u.nickname || '-'}\n✅ Verified: ${u.verified ? 'Yes' : 'No'}\n👥 Followers: ${fmtCount(st.followerCount)}\n➡️ Following: ${fmtCount(st.followingCount)}\n❤️ Likes: ${fmtCount(st.heartCount ?? st.heart)}\n🎬 Videos: ${fmtCount(st.videoCount)}\n📝 ${u.signature || ''}`)
      return
    }
    throw new Error('profile data nahi mila.')
  } catch (e) { errors.push('Scrape: ' + e.message) }
  try {
    const d = await dlJson(`https://www.tikwm.com/api/user/info?unique_id=${encodeURIComponent(user)}`)
    const data = d?.data
    if (d?.code === 0 && data?.user) {
      const u = data.user
      const st = data.stats || {}
      await ctx.reply(`🎵 *TikTok: @${u.unique_id}*\n\n👤 ${u.nickname || '-'}\n✅ Verified: ${u.verified ? 'Yes' : 'No'}\n👥 Followers: ${fmtCount(st.follower_count)}\n➡️ Following: ${fmtCount(st.following_count)}\n❤️ Likes: ${fmtCount(st.heart_count)}\n🎬 Videos: ${fmtCount(st.video_count)}\n📝 ${u.signature || ''}`)
      return
    }
    throw new Error('TikWM: user nahi mila.')
  } catch (e) { errors.push('TikWM: ' + e.message) }
  await ctx.reply(`❌ TikTok user nahi mila.\n${errors.join('\n')}`)
})
cmd('igstalk', async (ctx) => {
  const user = (ctx.text || '').replace(/^@/, '').trim()
  if (!user) return ctx.reply(`Usage: ${ctx.prefix}igstalk <username>`)
  if (process.env.NEXORACLE_API_KEY) {
    try {
      const d = await fetchJson(`https://api.nexoracle.com/stalking/instagram-user?apikey=${process.env.NEXORACLE_API_KEY}&user=${encodeURIComponent(user)}`)
      const r = d.result || d
      await ctx.reply(`📸 *Instagram: @${user}*\n\n👤 ${r.fullname || r.username || '-'}\n👥 Followers: ${r.followers || '-'}\n📝 ${r.bio || ''}`)
      return
    } catch (_) {}
  }
  await ctx.reply(`❌ Instagram user info is waqt available nahi hai.`)
})
cmd(['tginfo', 'telegraminfo'], async (ctx) => {
  const user = (ctx.text || '').replace(/^@/, '').trim()
  if (!user) return ctx.reply(`Usage: ${ctx.prefix}tginfo <username>\nExample: ${ctx.prefix}tginfo shadowhaccr`)
  try {
    const res = await axios.get(`https://t.me/${encodeURIComponent(user)}`, {
      timeout: DL_TIMEOUT,
      headers: { 'User-Agent': DL_UA }
    })
    const html = String(res.data || '')
    const meta = (prop) => {
      const m = html.match(new RegExp(`<meta property="${prop}" content="([^"]*)"`, 'i'))
      return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : ''
    }
    const title = meta('og:title')
    const desc = meta('og:description')
    const image = meta('og:image')
    if (!title || /Telegram: Contact/i.test(title)) { await ctx.reply('❌ Telegram user/channel nahi mila — username check karo.'); return }
    const text = `✈️ *Telegram: ${title}*\n\n${desc ? `📝 ${desc}\n\n` : ''}🔗 https://t.me/${user}`
    if (image) {
      let payload = { url: image }
      try { const b = await dlBuffer(image); if (isValidImageBuffer(b)) payload = b } catch (_) {}
      await ctx.send({ image: payload, caption: text })
    } else await ctx.reply(text)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// ---------- STICKERS (.st / .s / .sticker) ----------
function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function wrapQuoteText(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars) { lines.push(line.trim()); line = w }
    else line = (line + ' ' + w).trim()
  }
  if (line) lines.push(line)
  return lines
}

async function createTextOrAudioStickerPng(title, subtitle = '', accent = '#38bdf8') {
  const sharp = require('sharp')
  const lines = wrapQuoteText(title, 18).slice(0, 6)
  const lineH = 60
  const startY = 256 - ((lines.length - 1) * lineH) / 2
  const svgLines = lines.map((l, i) =>
    `<text x="256" y="${startY + i * lineH}" text-anchor="middle" fill="#f8fafc" font-family="Arial" font-size="44" font-weight="800">${escapeXml(l)}</text>`
  ).join('')
  const subSvg = subtitle
    ? `<text x="256" y="458" text-anchor="middle" fill="${accent}" font-family="Arial" font-size="24" font-weight="700">${escapeXml(subtitle)}</text>`
    : ''
  const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect width="512" height="512" rx="64" fill="#0f172a"/><rect x="16" y="16" width="480" height="480" rx="52" fill="none" stroke="${accent}" stroke-width="8"/>${svgLines}${subSvg}</svg>`
  return await sharp(Buffer.from(svg)).png().toBuffer()
}

async function bufferToImageStickerWebp(imgBuffer) {
  if (typeof imageToWebp === 'function') {
    try {
      const webpPath = await imageToWebp(imgBuffer)
      const buf = fs.readFileSync(webpPath)
      try { fs.unlinkSync(webpPath) } catch (_) {}
      if (buf && buf.length) return buf
    } catch (_) {}
  }
  const sharp = require('sharp')
  return await sharp(imgBuffer)
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 80 })
    .toBuffer()
}

async function bufferToVideoStickerWebp(vidBuffer) {
  if (typeof videoToWebp === 'function') {
    try {
      const webpPath = await videoToWebp(vidBuffer)
      const buf = fs.readFileSync(webpPath)
      try { fs.unlinkSync(webpPath) } catch (_) {}
      if (buf && buf.length) return buf
    } catch (_) {}
  }
  const inFile = dlTmpPath('mp4')
  const outFile = dlTmpPath('webp')
  try {
    fs.writeFileSync(inFile, vidBuffer)
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', [
        '-y', '-i', inFile,
        '-vcodec', 'libwebp',
        '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:-1:-1:color=white@0.0',
        '-loop', '0', '-ss', '00:00:00', '-t', '00:00:06',
        '-preset', 'default', '-an', '-vsync', '0',
        outFile
      ], { timeout: 30000 }, (err) => (err ? reject(err) : resolve()))
    })
    return fs.readFileSync(outFile)
  } finally {
    rmTmp(inFile)
    rmTmp(outFile)
  }
}

async function applyExifSafe(webpBuf, packName, authorName) {
  if (typeof addExif === 'function') {
    try {
      const res = await addExif(webpBuf, packName, authorName)
      if (Buffer.isBuffer(res) && res.length) return res
    } catch (_) {}
  }
  return webpBuf
}

async function handleStickerCmd(ctx) {
  const brand = brandOf(ctx)
  const packName = brand.name || 'AITMAD MD BOT'
  const authorName = brand.ownerName || 'اعتماد'

  let media = await downloadQuoted(ctx)
  if (!media && (ctx.m.mtype === 'imageMessage' || ctx.m.mtype === 'videoMessage')) {
    media = await downloadDirectMedia(ctx.m.message)
  }

  if (media && media.buffer?.length) {
    const mt = String(media.mimetype || '').toLowerCase()
    const mtype = String(media.mtype || '').toLowerCase()
    if (/audio/.test(mt) || mtype === 'audiomessage') {
      try {
        const png = await createTextOrAudioStickerPng('🎵 Voice / Sound', `${packName}`, '#34d399')
        const rawWebp = await bufferToImageStickerWebp(png)
        const stickerBuf = await applyExifSafe(rawWebp, packName, authorName)
        await ctx.send({ sticker: stickerBuf })
        await ctx.send({ audio: media.buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true })
      } catch (e) {
        await ctx.reply(`❌ Audio sticker fail: ${e.message}`)
      }
      return
    }

    try {
      const isVideo = /video|gif/.test(mt) || mtype === 'videomessage'
      const rawWebp = isVideo
        ? await bufferToVideoStickerWebp(media.buffer)
        : await bufferToImageStickerWebp(media.buffer)
      const stickerBuf = await applyExifSafe(rawWebp, packName, authorName)
      await ctx.send({ sticker: stickerBuf })
    } catch (e) {
      await ctx.reply(`❌ Sticker fail: ${e.message}`)
    }
    return
  }

  const txt = ctx.text || (ctx.m.quoted && ctx.m.quoted.text) || ''
  if (txt) {
    try {
      const png = await createTextOrAudioStickerPng(txt.slice(0, 140), packName)
      const rawWebp = await bufferToImageStickerWebp(png)
      const stickerBuf = await applyExifSafe(rawWebp, packName, authorName)
      await ctx.send({ sticker: stickerBuf })
    } catch (e) {
      await ctx.reply(`❌ Text sticker fail: ${e.message}`)
    }
    return
  }

  await ctx.reply(`Usage: image, video/GIF, audio ya text pe reply kar ke ${ctx.prefix}st likho (ya ${ctx.prefix}st <text>).`)
}

cmd(['st', 's', 'sticker'], handleStickerCmd)

cmd(['qc', 'quotely'], async (ctx) => {
  const q = ctx.m.quoted
  const rawText = (q && q.text) || ctx.text
  if (!rawText) return ctx.reply(`Usage: kisi ke message ke reply me ${ctx.prefix}qc likho.`)
  const text = rawText.slice(0, 300)
  const name = (q && q.pushName) || ctx.pushname || norm((q && q.sender) || ctx.senderJid)
  const initial = (String(name).trim()[0] || 'S').toUpperCase()
  const lines = wrapQuoteText(text, 34).slice(0, 10)
  const W = 800
  const lineH = 46
  const H = 130 + lines.length * lineH + 70
  const color = pick(['#7c3aed', '#dc2626', '#059669', '#2563eb', '#d97706'])
  const svgLines = lines.map((l, i) => `<text x="70" y="${150 + i * lineH}" fill="#f3f4f6" font-family="Arial" font-size="32">${escapeXml(l)}</text>`).join('')
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#111827"/><stop offset="1" stop-color="#4c1d95"/></linearGradient></defs><rect width="${W}" height="${H}" rx="36" fill="url(#g)"/><circle cx="70" cy="70" r="34" fill="${color}"/><text x="70" y="82" text-anchor="middle" fill="#fff" font-family="Arial" font-size="36" font-weight="700">${escapeXml(initial)}</text><text x="120" y="66" fill="#fff" font-family="Arial" font-size="32" font-weight="700">${escapeXml(String(name).slice(0, 28))}</text><text x="120" y="96" fill="#a78bfa" font-family="Arial" font-size="22">${escapeXml(brandOf(ctx).name)}</text>${svgLines}<text x="${W - 40}" y="${H - 24}" text-anchor="end" fill="#9ca3af" font-family="Arial" font-size="20">${escapeXml(brandOf(ctx).name)}</text></svg>`
  try {
    const sharp = require('sharp')
    const png = await sharp(Buffer.from(svg)).png().toBuffer()
    const rawWebp = await bufferToImageStickerWebp(png)
    const stickerBuf = await applyExifSafe(rawWebp, brandOf(ctx).name, brandOf(ctx).name)
    await ctx.send({ sticker: stickerBuf })
  } catch (e) { await ctx.reply(`❌ Quote sticker fail: ${e.message}`) }
})
cmd('toimg', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: sticker pe reply kar ke ${ctx.prefix}toimg likho.`)
  try {
    const sharp = safeReq('sharp', null)
    if (!sharp) return ctx.reply('❌ sharp library install nahi hai — sticker convert nahi ho saka.')
    const png = await sharp(media.buffer).png().toBuffer()
    await ctx.send({ image: png, mimetype: 'image/png', caption: `🖼️ Sticker → Image — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('tourl', async (ctx) => {
  let media = await downloadQuoted(ctx)
  if (!media && ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage'].includes(ctx.m.mtype)) {
    media = await downloadDirectMedia(ctx.m.message)
  }
  if (!media) return ctx.reply(`Usage: image/video pe reply kar ke ${ctx.prefix}tourl likho.`)
  try {
    const ext = /video/.test(media.mimetype) ? 'mp4' : /png/.test(media.mimetype) ? 'png' : /audio/.test(media.mimetype) ? 'mp3' : 'jpg'
    const link = await catboxUpload(media.buffer, `aitmad.${ext}`)
    await ctx.reply(`🔗 *Direct Link*\n${link}`)
  } catch (e) { await ctx.reply(`❌ Upload fail: ${e.message}`) }
})
cmd('tovn', async (ctx) => {
  let media = await downloadQuoted(ctx)
  if (!media && ['audioMessage', 'videoMessage'].includes(ctx.m.mtype)) {
    media = await downloadDirectMedia(ctx.m.message)
  }
  if (!media) return ctx.reply(`Usage: audio/video pe reply kar ke ${ctx.prefix}tovn likho.`)
  try {
    const ext = /video/.test(media.mimetype || '') ? 'mp4' : (/ogg|opus/.test(media.mimetype || '') ? 'ogg' : 'mp3')
    const out = await convertAudioToOpusPtt(media.buffer, ext)
    await ctx.send({ audio: out.buffer, mimetype: out.mimetype, ptt: true })
  } catch (_) {
    await ctx.send({ audio: media.buffer, mimetype: 'audio/mpeg', ptt: true })
  }
})
cmd('tomp3', async (ctx) => {
  let media = await downloadQuoted(ctx)
  if (!media && ['videoMessage', 'audioMessage'].includes(ctx.m.mtype)) {
    media = await downloadDirectMedia(ctx.m.message)
  }
  if (!media) return ctx.reply(`Usage: video pe reply kar ke ${ctx.prefix}tomp3 likho.`)
  await ctx.send({ audio: media.buffer, mimetype: 'audio/mpeg', fileName: 'aitmad-audio.mp3' })
})
cmd(['qr', 'qrcode'], async (ctx) => {
  const qrText = (ctx.text || ctx.m.quoted?.text || '').trim()
  if (!qrText) return ctx.reply(`Usage: ${ctx.prefix}qr <text ya link> (ya kisi message ke reply me ${ctx.prefix}qr likho)`)
  if (qrText.length > 1500) return ctx.reply('❌ Text bohot lamba hai — 1500 characters se kam rakhein.')
  let buf = null
  const QRCode = safeReq('qrcode', null)
  if (QRCode && typeof QRCode.toBuffer === 'function') {
    try {
      const candidate = await QRCode.toBuffer(qrText, {
        type: 'png',
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M'
      })
      if (isValidImageBuffer(candidate)) buf = candidate
    } catch (_) {}
  }
  if (!buf) {
    const qrApis = [
      `https://api.qrserver.com/v1/create-qr-code/?size=512x512&format=png&data=${encodeURIComponent(qrText)}`,
      `https://quickchart.io/qr?size=512&margin=2&text=${encodeURIComponent(qrText)}`
    ]
    for (const apiUrl of qrApis) {
      try {
        const res = await axios.get(apiUrl, {
          responseType: 'arraybuffer',
          timeout: 15000,
          headers: { 'User-Agent': DL_UA }
        })
        const candidate = Buffer.from(res.data)
        if (isValidImageBuffer(candidate)) {
          buf = candidate
          break
        }
      } catch (_) {}
    }
  }
  if (!buf) return ctx.reply('❌ QR code generate nahi ho saka — thodi der baad dobara try karo.')
  await ctx.send({
    image: buf,
    mimetype: 'image/png',
    caption: `🔳 *QR Code:* ${qrText.slice(0, 200)}\n— ${brandOf(ctx).name}`
  })
})
cmd('readqr', async (ctx) => {
  const media = await downloadQuotedOrDirectImage(ctx)
  if (!media) return ctx.reply(`Usage: QR image pe reply kar ke ${ctx.prefix}readqr likho.`)
  try {
    const link = await catboxUpload(media.buffer, 'qr.jpg')
    const d = await fetchJson(`https://api.qrserver.com/v1/read-qr-code/?fileurl=${encodeURIComponent(link)}`)
    const data = d?.[0]?.symbol?.[0]?.data
    await ctx.reply(data ? `🔳 *QR Result*\n${data}` : '❌ QR read nahi hua.')
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd(['wallpaper', 'setwallpaper', 'setbotpp'], async (ctx) => {
  if (!ctx.isBot && !(await needOwner(ctx))) return
  const media = await downloadQuotedOrDirectImage(ctx)
  if (!media || !media.buffer?.length) {
    return ctx.reply(`Usage: kisi image pe reply kar ke ${ctx.prefix}wallpaper likho (ya image ke caption me ${ctx.prefix}wallpaper likho).`)
  }
  const mt = String(media.mimetype || '').toLowerCase()
  const mtype = String(media.mtype || '').toLowerCase()
  if (!/image|webp/.test(mt) && !['imagemessage', 'stickermessage'].includes(mtype)) {
    return ctx.reply(`❌ Sirf image ya sticker pe ${ctx.prefix}wallpaper use karein.`)
  }
  try {
    let finalBuf = media.buffer
    const sharp = safeReq('sharp', null)
    if (sharp) {
      try {
        finalBuf = await sharp(media.buffer)
          .rotate()
          .resize(640, 640, { fit: 'cover', position: 'center' })
          .jpeg({ quality: 92 })
          .toBuffer()
      } catch (_) {}
    }
    const rawJid = ctx.bad.user?.id || (ctx.botNumber ? `${ctx.botNumber}@s.whatsapp.net` : '')
    const targetJid = typeof jidNormalizedUser === 'function' && rawJid
      ? jidNormalizedUser(rawJid)
      : (norm(rawJid) ? `${norm(rawJid)}@s.whatsapp.net` : rawJid)
    if (!targetJid) return ctx.reply('❌ Bot session JID nahi mili.')
    await ctx.bad.updateProfilePicture(targetJid, finalBuf)
    setSetting(sessionModeKey(ctx.botNumber || norm(targetJid)), 'wallpaperUpdatedAt', Date.now())
    await ctx.reply(`✅ *Wallpaper / Bot Profile Picture update ho gayi!*\n🤖 *${brandOf(ctx).name}*`)
  } catch (e) {
    await ctx.reply(`❌ Wallpaper apply nahi ho saki: ${e.message || 'unknown error'}`)
  }
})

// ---------- NATURAL, CLEAR TTS (NEURAL EDGE TTS + TIKTOK NEURAL + POLLY + GOOGLE + OPUS PTT) ----------
const TTS_EDGE_VOICES = {
  en: 'en-US-JennyNeural', 'en-us': 'en-US-AriaNeural', 'en-gb': 'en-GB-SoniaNeural', 'en-au': 'en-AU-NatashaNeural',
  'en-male': 'en-US-GuyNeural',
  ur: 'ur-PK-UzmaNeural', 'ur-pk': 'ur-PK-UzmaNeural', 'ur-in': 'ur-IN-GulNeural', 'ur-male': 'ur-PK-AsadNeural',
  sd: 'ur-PK-UzmaNeural',
  hi: 'hi-IN-SwaraNeural', 'hi-in': 'hi-IN-SwaraNeural', 'hi-male': 'hi-IN-MadhurNeural',
  ar: 'ar-SA-ZariyahNeural', 'ar-sa': 'ar-SA-ZariyahNeural', 'ar-male': 'ar-SA-HamedNeural',
  es: 'es-ES-ElviraNeural', fr: 'fr-FR-DeniseNeural', de: 'de-DE-KatjaNeural', tr: 'tr-TR-EmelNeural',
  id: 'id-ID-GadisNeural', pt: 'pt-BR-FranciscaNeural', ru: 'ru-RU-SvetlanaNeural', ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural', zh: 'zh-CN-XiaoxiaoNeural', 'zh-cn': 'zh-CN-XiaoxiaoNeural',
  bn: 'bn-BD-NabanitaNeural', pa: 'pa-IN-GurpreetNeural', ta: 'ta-IN-PallaviNeural', te: 'te-IN-ShrutiNeural',
  it: 'it-IT-ElsaNeural', nl: 'nl-NL-ColetteNeural', pl: 'pl-PL-ZofiaNeural', vi: 'vi-VN-HoaiMyNeural',
  th: 'th-TH-PremwadeeNeural', fa: 'fa-IR-DilaraNeural', uk: 'uk-UA-PolinaNeural', ms: 'ms-MY-YasminNeural'
}
const TTS_LANG_CODES = new Set(Object.keys(TTS_EDGE_VOICES))
const TTS_TIKTOK_VOICES = {
  en: 'en_us_006', 'en-us': 'en_us_006', 'en-gb': 'en_uk_001', 'en-au': 'en_au_001', 'en-male': 'en_us_007',
  es: 'es_002', fr: 'fr_001', de: 'de_001', id: 'id_001', pt: 'br_005', ja: 'jp_001', ko: 'kr_002'
}
const TTS_SE_VOICES = {
  en: 'Matthew', 'en-us': 'Matthew', 'en-gb': 'Brian', 'en-au': 'Russell', 'en-male': 'Joey',
  es: 'Conchita', fr: 'Celine', de: 'Marlene', it: 'Carla', pt: 'Vitoria',
  ru: 'Tatyana', ja: 'Mizuki', ko: 'Seoyeon', tr: 'Filiz', ar: 'Zeina',
  hi: 'Aditi', nl: 'Lotte', pl: 'Ewa', zh: 'Zhiyu'
}
function cleanTtsText(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/gi, 'link')
    .replace(/[*_~`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function splitTtsChunks(text, maxLen = 180) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= maxLen) return [clean]
  const chunks = []
  let rest = clean
  while (rest.length > maxLen) {
    let cut = -1
    for (const sep of ['. ', '। ', '۔ ', '? ', '! ', ', ', '; ', ' ']) {
      const idx = rest.lastIndexOf(sep, maxLen)
      if (idx > 0) { cut = idx + (sep === ' ' ? 0 : 1); break }
    }
    if (cut <= 0) cut = maxLen
    chunks.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) chunks.push(rest)
  return chunks.filter(Boolean)
}

async function fetchDirectGoogleTts(speechText, gLang) {
  const chunks = splitTtsChunks(speechText, 180)
  if (!chunks.length) return null
  const endpoints = [
    (q) => `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(q)}&tl=${encodeURIComponent(gLang)}&client=tw-ob`,
    (q) => `https://translate.googleapis.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(q)}&tl=${encodeURIComponent(gLang)}&client=gtx`,
    (q) => `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(q)}&tl=${encodeURIComponent(gLang)}&client=dict-chrome-ex`
  ]
  for (const buildUrl of endpoints) {
    try {
      const parts = []
      for (const chunk of chunks) {
        const res = await axios.get(buildUrl(chunk), {
          responseType: 'arraybuffer',
          timeout: 15000,
          headers: { 'User-Agent': DL_UA, Referer: 'https://translate.google.com/', Accept: 'audio/mpeg, audio/*;q=0.9, */*;q=0.8' }
        })
        const b = Buffer.from(res.data)
        if (!b || b.length <= 100 || b[0] === 0x3c) throw new Error('invalid tts audio')
        parts.push(b)
      }
      if (parts.length) return Buffer.concat(parts)
    } catch (_) {}
  }
  return null
}

async function convertAudioToOpusPtt(inputBuf, inputExt = 'mp3') {
  const inFile = dlTmpPath(inputExt)
  const outFile = dlTmpPath('ogg')
  try {
    fs.writeFileSync(inFile, inputBuf)
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', [
        '-y', '-i', inFile, '-vn',
        '-ar', '48000', '-ac', '1',
        '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-application', 'voip',
        outFile
      ], { timeout: 25000 }, (err) => (err ? reject(err) : resolve()))
    })
    const oggBuf = fs.readFileSync(outFile)
    if (oggBuf && oggBuf.length > 100) {
      return { buffer: oggBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true }
    }
  } catch (_) {} finally {
    rmTmp(inFile)
    rmTmp(outFile)
  }
  return { buffer: inputBuf, mimetype: 'audio/mpeg', ptt: false }
}

async function synthesizeTtsAudio(speechText, lang) {
  const runCmd = (bin, args, timeout = 35000) => new Promise((resolve, reject) => {
    execFile(bin, args, { timeout }, (err) => (err ? reject(err) : resolve()))
  })

  const cleanedText = cleanTtsText(speechText) || String(speechText || '').trim()
  const normLang = String(lang || 'en').toLowerCase()
  const gLang = normLang.startsWith('zh') ? 'zh-CN' : normLang.split('-')[0] || 'en'
  const edgeVoice = TTS_EDGE_VOICES[normLang] || TTS_EDGE_VOICES[gLang] || 'en-US-JennyNeural'

  let rawAudio = null
  let rawExt = 'mp3'

  // 1) msedge-tts (npm) — neural voices with clean chunking
  const msedge = safeReq('msedge-tts', null)
  if (msedge && msedge.MsEdgeTTS) {
    const chunks = splitTtsChunks(cleanedText, 450)
    const parts = []
    try {
      for (const chunk of chunks) {
        const tmpDir = dlTmpPath('dir')
        try {
          fs.mkdirSync(tmpDir, { recursive: true })
          const tts = new msedge.MsEdgeTTS()
          const format = msedge.OUTPUT_FORMAT?.AUDIO_24KHZ_96KBITRATE_MONO_MP3
            || msedge.OUTPUT_FORMAT?.AUDIO_24KHZ_48KBITRATE_MONO_MP3
            || 'audio-24khz-48kbitrate-mono-mp3'
          const buf = await Promise.race([
            (async () => {
              await tts.setMetadata(edgeVoice, format)
              if (typeof tts.toStream === 'function') {
                const streamRes = tts.toStream(chunk)
                const audioStream = streamRes?.audioStream || streamRes
                if (!audioStream || typeof audioStream.on !== 'function') throw new Error('Invalid msedge stream')
                const cList = []
                await new Promise((resolve, reject) => {
                  audioStream.on('data', (c) => cList.push(c))
                  audioStream.on('end', resolve)
                  audioStream.on('close', resolve)
                  audioStream.on('error', reject)
                })
                return Buffer.concat(cList)
              }
              if (typeof tts.toFile === 'function') {
                const out = await tts.toFile(tmpDir, chunk)
                const filePath = typeof out === 'string' ? out : (out?.audioFilePath || path.join(tmpDir, 'audio.mp3'))
                if (fs.existsSync(filePath)) return fs.readFileSync(filePath)
              }
              return null
            })(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('msedge timeout')), 18000))
          ])
          if (!buf || buf.length <= 100) throw new Error('empty msedge chunk')
          parts.push(buf)
        } finally {
          try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch (_) {}
        }
      }
      if (parts.length === chunks.length && parts.length > 0) {
        rawAudio = Buffer.concat(parts)
      }
    } catch (_) {}
  }

  // 2) edge-tts CLI or python3 -m edge_tts (neural voices)
  if (!rawAudio) {
    const chunks = splitTtsChunks(cleanedText, 600)
    for (const runner of [
      (txt, out) => runCmd('edge-tts', ['--voice', edgeVoice, '--text', txt, '--write-media', out]),
      (txt, out) => runCmd('python3', ['-m', 'edge_tts', '--voice', edgeVoice, '--text', txt, '--write-media', out])
    ]) {
      const parts = []
      try {
        for (const chunk of chunks) {
          const edgeTmp = dlTmpPath('mp3')
          try {
            await runner(chunk, edgeTmp)
            const buf = fs.existsSync(edgeTmp) ? fs.readFileSync(edgeTmp) : null
            if (!buf || buf.length <= 100) throw new Error('empty edge-tts chunk')
            parts.push(buf)
          } finally { rmTmp(edgeTmp) }
        }
        if (parts.length === chunks.length && parts.length > 0) {
          rawAudio = Buffer.concat(parts)
          break
        }
      } catch (_) {}
    }
  }

  // 3) TikTok Neural TTS (natural neural voices for supported languages)
  const ttVoice = TTS_TIKTOK_VOICES[normLang] || TTS_TIKTOK_VOICES[gLang]
  if (!rawAudio && ttVoice) {
    try {
      const chunks = splitTtsChunks(cleanedText, 280)
      const parts = []
      for (const chunk of chunks) {
        const res = await axios.post(
          'https://tiktok-tts.weilnet.workers.dev/api/generation',
          { text: chunk, voice: ttVoice },
          { timeout: 14000, headers: { 'Content-Type': 'application/json', 'User-Agent': DL_UA } }
        )
        const b = res.data?.data ? Buffer.from(res.data.data, 'base64') : null
        if (!b || b.length <= 100) throw new Error('invalid tiktok tts chunk')
        parts.push(b)
      }
      if (parts.length === chunks.length && parts.length > 0) rawAudio = Buffer.concat(parts)
    } catch (_) {}
  }

  // 4) StreamElements Polly TTS (natural voices)
  const seVoice = TTS_SE_VOICES[normLang] || TTS_SE_VOICES[gLang]
  if (!rawAudio && seVoice) {
    try {
      const chunks = splitTtsChunks(cleanedText, 450)
      const parts = []
      for (const chunk of chunks) {
        const res = await axios.get(
          `https://api.streamelements.com/kappa/v2/speech?voice=${encodeURIComponent(seVoice)}&text=${encodeURIComponent(chunk)}`,
          { responseType: 'arraybuffer', timeout: 15000, headers: { 'User-Agent': DL_UA } }
        )
        const b = Buffer.from(res.data)
        if (!b || b.length <= 100 || b[0] === 0x3c) throw new Error('invalid se audio')
        parts.push(b)
      }
      if (parts.length === chunks.length && parts.length > 0) rawAudio = Buffer.concat(parts)
    } catch (_) {}
  }

  // 5) Direct Google Translate TTS (clean chunking fallback)
  if (!rawAudio) {
    try {
      const directBuf = await fetchDirectGoogleTts(cleanedText, gLang)
      if (directBuf && directBuf.length > 100) rawAudio = directBuf
    } catch (_) {}
  }

  // 6) google-tts-api fallback
  if (!rawAudio && googleTTS) {
    try {
      const opts = { lang: gLang, slow: false, host: 'https://translate.google.com', timeout: 15000 }
      let buf = null
      if (typeof googleTTS === 'function') {
        const chunks = splitTtsChunks(cleanedText, 180)
        const parts = []
        for (const chunk of chunks) {
          const url = await googleTTS(chunk, gLang, 1)
          const b = await dlBuffer(url)
          if (b && b.length > 100 && b[0] !== 0x3c) parts.push(b)
        }
        if (parts.length) buf = Buffer.concat(parts)
      } else if (cleanedText.length <= 200 && typeof googleTTS.getAudioBase64 === 'function') {
        const b64 = await googleTTS.getAudioBase64(cleanedText, opts)
        if (b64) buf = Buffer.from(b64, 'base64')
      } else if (typeof googleTTS.getAllAudioBase64 === 'function') {
        const parts = await googleTTS.getAllAudioBase64(cleanedText, { ...opts, splitPunct: ',.?!;\n' })
        if (Array.isArray(parts) && parts.length) {
          buf = Buffer.concat(parts.map((p) => Buffer.from(p.base64, 'base64')))
        }
      }
      if (buf && buf.length > 100) rawAudio = buf
    } catch (_) {}
  }

  // 7) Local espeak-ng / espeak last-resort fallback
  if (!rawAudio) {
    const wavTmp = dlTmpPath('wav')
    try {
      for (const bin of ['espeak-ng', 'espeak']) {
        try {
          await runCmd(bin, ['-v', gLang, '-w', wavTmp, cleanedText])
          if (fs.existsSync(wavTmp) && fs.statSync(wavTmp).size > 100) {
            rawAudio = fs.readFileSync(wavTmp)
            rawExt = 'wav'
            break
          }
        } catch (_) {}
      }
    } finally { rmTmp(wavTmp) }
  }

  if (!rawAudio || rawAudio.length <= 100) {
    throw new Error('TTS audio generate nahi ho saka — dobara try karo.')
  }

  return await convertAudioToOpusPtt(rawAudio, rawExt)
}

cmd(['tts', 'say', 'speak'], async (ctx) => {
  const usage = `Usage: ${ctx.prefix}tts [lang] <text>\nExample: ${ctx.prefix}tts ur Assalam o Alaikum`
  const quotedText = (ctx.m.quoted && ctx.m.quoted.text) ? String(ctx.m.quoted.text).trim() : ''
  const raw = (ctx.text || '').trim()
  if (!raw && !quotedText) return ctx.reply(usage)

  let lang = 'en'
  let speechText = raw
  if (raw) {
    const parts = raw.split(/\s+/)
    const first = parts[0].toLowerCase()
    if (TTS_LANG_CODES.has(first)) {
      if (parts.length > 1) {
        lang = first
        speechText = raw.slice(parts[0].length).trim()
      } else if (quotedText) {
        lang = first
        speechText = quotedText
      }
    }
  } else {
    speechText = quotedText
  }

  if (!speechText) return ctx.reply(usage)
  if (speechText.length > 1000) speechText = speechText.slice(0, 1000)

  try {
    const { buffer, mimetype, ptt } = await synthesizeTtsAudio(speechText, lang)
    await ctx.send({ audio: buffer, mimetype, ptt })
  } catch (e) {
    await ctx.reply(`❌ TTS fail: ${e.message || 'audio generate nahi hua.'}`)
  }
})

cmd('translate', async (ctx) => {
  const parts = (ctx.text || '').trim().split(/\s+/).filter(Boolean)
  const lang = parts[0] || ''
  const input = parts.slice(1).join(' ') || (ctx.m.quoted?.text || '').trim()
  if (!lang || !input) return ctx.reply(`Usage: ${ctx.prefix}translate <lang> <text>\nExample: ${ctx.prefix}translate ur Hello world`)
  const translatePkg = safeReq('translate-google-api', null)
  if (translatePkg) {
    try {
      const res = await translatePkg(input, { to: lang })
      const out = Array.isArray(res) ? res[0] : res
      if (out) { await ctx.reply(`🌐 *Translate (${lang})*\n\n${out}`); return }
    } catch (_) {}
  }
  try {
    const res = await axios.get(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(input)}`,
      { timeout: 15000, headers: { 'User-Agent': DL_UA } }
    )
    const translated = Array.isArray(res.data?.[0]) ? res.data[0].map((s) => s?.[0] || '').join('') : ''
    if (!translated) throw new Error('Translation nahi mili.')
    await ctx.reply(`🌐 *Translate (${lang})*\n\n${translated}`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('weather', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}weather <city>`)
  try {
    const d = await fetchJson(`https://wttr.in/${encodeURIComponent(ctx.text)}?format=j1`)
    const c = d.current_condition[0]
    const a = d.nearest_area[0]
    await ctx.reply(`🌤️ *Weather: ${a.areaName[0].value}, ${a.country[0].value}*\n\n🌡️ Temp: ${c.temp_C}°C (feels ${c.FeelsLikeC}°C)\n☁️ ${c.weatherDesc[0].value}\n💧 Humidity: ${c.humidity}% • 💨 Wind: ${c.windspeedKmph} km/h`)
  } catch (_) { await ctx.reply('❌ Weather nahi mila. City ka naam check karo.') }
})
cmd('define', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}define <word>`)
  try {
    const d = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(ctx.text)}`)
    const entry = d[0]
    const def = entry.meanings[0]?.definitions[0]?.definition || '-'
    const ex = entry.meanings[0]?.definitions[0]?.example || ''
    await ctx.reply(`📖 *${entry.word}* (${entry.meanings[0]?.partOfSpeech || ''})\n\n${def}${ex ? `\n\n💬 Example: ${ex}` : ''}`)
  } catch (_) { await ctx.reply('❌ Word nahi mila.') }
})
cmd('calc', async (ctx) => {
  const expr = (ctx.text || ctx.m.quoted?.text || '').trim()
  if (!expr) return ctx.reply(`Usage: ${ctx.prefix}calc <expression>\nExample: ${ctx.prefix}calc 12*8+5`)
  const math = safeReq('mathjs', null)
  if (math && typeof math.evaluate === 'function') {
    try {
      await ctx.reply(`🧮 *${expr} = ${math.evaluate(expr)}*`)
      return
    } catch (_) {}
  }
  try {
    const sanitized = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/\^/g, '**')
    if (!/^[0-9+\-*/().%\s]+$/.test(sanitized)) throw new Error('invalid')
    const result = Function(`"use strict"; return (${sanitized})`)()
    if (typeof result !== 'number' || !Number.isFinite(result)) throw new Error('invalid')
    await ctx.reply(`🧮 *${expr} = ${result}*`)
  } catch (_) { await ctx.reply('❌ Galat expression.') }
})
cmd('shorturl', async (ctx) => {
  const rawUrl = (ctx.text || ctx.m.quoted?.text || '').trim().split(/\s+/)[0]
  if (!rawUrl) return ctx.reply(`Usage: ${ctx.prefix}shorturl <link>`)
  try {
    const d = await fetchJson(`https://is.gd/create.php?format=json&url=${encodeURIComponent(rawUrl)}`)
    if (d?.shorturl) { await ctx.reply(`🔗 *Short Link*\n${d.shorturl}`); return }
  } catch (_) {}
  try {
    const res = await axios.get(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(rawUrl)}`, { timeout: 12000, headers: { 'User-Agent': DL_UA } })
    const out = String(res.data || '').trim()
    if (out.startsWith('http')) { await ctx.reply(`🔗 *Short Link*\n${out}`); return }
  } catch (_) {}
  await ctx.reply('❌ Short link nahi bana.')
})
cmd('ssweb', async (ctx) => {
  const rawInput = (ctx.text || ctx.m.quoted?.text || '').trim().split(/\s+/)[0]
  if (!rawInput) return ctx.reply(`Usage: ${ctx.prefix}ssweb <website link>`)
  let targetUrl = /^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`
  try {
    const parsed = new URL(targetUrl)
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) {
      return ctx.reply('❌ Valid website URL likhein (example: https://google.com).')
    }
    targetUrl = parsed.toString()
  } catch (_) {
    return ctx.reply('❌ Invalid URL — sahi website link likhein (example: https://google.com).')
  }

  const endpoints = [
    `https://image.thum.io/get/width/1280/crop/800/noanimate/${targetUrl}`,
    `https://s0.wp.com/mshots/v1/${encodeURIComponent(targetUrl)}?w=1280&h=800`,
    `https://api.microlink.io/?url=${encodeURIComponent(targetUrl)}&screenshot=true&meta=false&embed=screenshot.url`,
    `https://mini.s-shot.ru/1280x800/PNG/1280/Z100/?${targetUrl}`
  ]

  let imgBuf = null
  for (const endpoint of endpoints) {
    try {
      const res = await axios.get(endpoint, {
        responseType: 'arraybuffer',
        timeout: 25000,
        maxRedirects: 5,
        headers: { 'User-Agent': DL_UA, Accept: 'image/*,*/*;q=0.8' }
      })
      const ct = String(res.headers?.['content-type'] || '').toLowerCase()
      if (ct.includes('text/html') || ct.includes('application/json')) continue
      const buf = Buffer.from(res.data)
      if (buf.length > 2048 && isValidImageBuffer(buf)) {
        imgBuf = buf
        break
      }
    } catch (_) {}
  }

  if (!imgBuf) {
    return ctx.reply('❌ Screenshot fail — website block kar rahi hai ya screenshot servers busy hain.')
  }
  const isJpg = imgBuf[0] === 0xff && imgBuf[1] === 0xd8
  await ctx.send({
    image: imgBuf,
    mimetype: isJpg ? 'image/jpeg' : 'image/png',
    caption: `🌐 *Screenshot:* ${targetUrl}\n— ${brandOf(ctx).name}`
  })
})
cmd('nobg', async (ctx) => {
  const key = process.env.REMOVEBG_API_KEY
  if (!key) return ctx.reply(needKey('REMOVEBG_API_KEY'))
  const media = await downloadQuotedOrDirectImage(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}nobg likho.`)
  try {
    const FormDataPkg = safeReq('form-data', null)
    let form
    let headers = { 'X-Api-Key': key }
    if (FormDataPkg) {
      form = new FormDataPkg()
      form.append('image_file', media.buffer, 'image.png')
      form.append('size', 'auto')
      headers = { ...headers, ...form.getHeaders() }
    } else if (typeof globalThis.FormData === 'function' && typeof globalThis.Blob === 'function') {
      form = new globalThis.FormData()
      form.append('image_file', new globalThis.Blob([media.buffer]), 'image.png')
      form.append('size', 'auto')
    } else {
      throw new Error('FormData unavailable')
    }
    const res = await axios.post('https://api.remove.bg/v1.0/removebg', form, {
      headers, responseType: 'arraybuffer', timeout: 60000
    })
    await ctx.send({ image: Buffer.from(res.data), caption: `✨ Background removed — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ remove.bg fail: ${e.response?.status === 402 ? 'credits khatam' : e.message}`) }
})
cmd('remini', async (ctx) => {
  const media = await downloadQuotedOrDirectImage(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}remini likho.`)
  try {
    const sharp = safeReq('sharp', null)
    if (!sharp) return ctx.reply('❌ sharp library install nahi hai.')
    const out = await sharp(media.buffer).sharpen({ sigma: 1.5 }).normalize().modulate({ brightness: 1.05, saturation: 1.1 }).jpeg({ quality: 92 }).toBuffer()
    await ctx.send({ image: out, caption: `✨ Enhanced — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('upscale', async (ctx) => {
  const media = await downloadQuotedOrDirectImage(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}upscale likho.`)
  try {
    const sharp = safeReq('sharp', null)
    if (!sharp) return ctx.reply('❌ sharp library install nahi hai.')
    const meta = await sharp(media.buffer).metadata()
    const out = await sharp(media.buffer).resize((meta.width || 512) * 2, (meta.height || 512) * 2, { kernel: 'lanczos3' }).sharpen().jpeg({ quality: 92 }).toBuffer()
    await ctx.send({ image: out, caption: `🔍 Upscaled 2x — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('emojimix', async (ctx) => {
  const key = process.env.TENOR_API_KEY
  if (!key) return ctx.reply(needKey('TENOR_API_KEY'))
  const [e1, e2] = ctx.text.split('+').map((s) => s.trim())
  if (!e1 || !e2) return ctx.reply(`Usage: ${ctx.prefix}emojimix 😂+😭`)
  try {
    const d = await fetchJson(`https://tenor.googleapis.com/v2/featured?key=${key}&contentfilter=high&component=proactive&collection=emoji_kitchen_v6&q=${encodeURIComponent(e1)}_${encodeURIComponent(e2)}`)
    const url = d.results?.[0]?.media_formats?.png?.url
    if (!url) throw new Error('Mix nahi bana.')
    await ctx.send({ sticker: await getBuffer(url) })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('toanime', async (ctx) => {
  const media = await downloadQuotedOrDirectImage(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}toanime likho.`)
  try {
    const sharp = safeReq('sharp', null)
    if (!sharp) return ctx.reply('❌ sharp library install nahi hai.')
    const out = await sharp(media.buffer).modulate({ saturation: 1.6, brightness: 1.08 }).median(2).sharpen({ sigma: 1 }).jpeg({ quality: 90 }).toBuffer()
    await ctx.send({ image: out, caption: `🎨 Anime-style filter — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// ---------- VIEW-ONCE REVEAL (.vv) — powered by ./vv.js ----------
cmd('vv', async (ctx) => {
  if (!ctx.isBot) return
  await vvCommand({
    sock: ctx.bad,
    m: ctx.m,
    reply: ctx.reply,
    send: ctx.send,
    prefix: ctx.prefix || '.'
  })
})

// ---------- SESSION MANAGER INTEGRATION (.pair, .sessions, .arc, .follow, .unfollow, .restart) ----------
function splitEmojis(str) {
  try {
    const seg = new Intl.Segmenter('en', { granularity: 'grapheme' })
    return [...seg.segment(str)].map((s) => s.segment).filter((g) => /\p{Emoji}/u.test(g))
  } catch (_) {
    return (str.match(/\p{Extended_Pictographic}(?:\u200d\p{Extended_Pictographic})*|\u2764\uFE0F?/gu) || [])
  }
}

function getActiveSessions(ctx) {
  const map = new Map()
  if (global.SessionManager && typeof global.SessionManager.getAllSessions === 'function') {
    for (const s of global.SessionManager.getAllSessions()) {
      if (s?.sock && s.connectionStatus === 'open') {
        const key = norm(s.sock.user?.id || s.phone || s.id)
        if (key) map.set(key, s.sock)
      }
    }
  }
  const reg = global.shadowSessions
  if (reg instanceof Map) {
    for (const [k, s] of reg) {
      if (s && (!s.ws || wsIsOpen(s.ws))) map.set(norm(k), s)
    }
  }
  if (ctx.bad) {
    let already = false
    for (const s of map.values()) if (s === ctx.bad) { already = true; break }
    if (!already) {
      const key = norm(ctx.bad?.user?.id) || 'current'
      map.set(key, ctx.bad)
    }
  }
  return [...map.entries()]
    .filter(([, s]) => Boolean(s && (!s.ws || wsIsOpen(s.ws))))
    .map(([key, s]) => {
      const id = (s.user && s.user.id) || (s.authState && s.authState.creds && s.authState.creds.me && s.authState.creds.me.id) || key
      return { number: norm(id), sock: s }
    })
}

function countPairedSessions(ctx) {
  if (global.SessionManager && typeof global.SessionManager.getAllSessions === 'function') {
    return global.SessionManager.getAllSessions().filter((s) =>
      global.SessionManager.isSessionRegistered(null, s.authDir)
    ).length
  }
  return ctx.bad?.user?.id ? 1 : 0
}

function noSessionReply(ctx) {
  const n = countPairedSessions(ctx)
  if (n > 0) return `⚠️ *${n} session${n > 1 ? 's' : ''} pair ${n > 1 ? 'hain' : 'hai'} lekin abhi connected nahi* — thoda wait karo, phir dobara try karo.`
  return '❌ Koi active session nahi mila. Pehle bot pair karo.'
}

function withTimeout(promise, ms = 20000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Request timeout')), ms))
  ])
}

const POLL_CACHE_FILE = path.join(__dirname, 'database', 'poll-cache.json')
let pollCache = null
function loadPollCache() {
  if (pollCache) return pollCache
  try { fs.mkdirSync(path.dirname(POLL_CACHE_FILE), { recursive: true }); pollCache = JSON.parse(fs.readFileSync(POLL_CACHE_FILE, 'utf8')) } catch (_) { pollCache = {} }
  return pollCache
}
function savePollCache() {
  try { fs.mkdirSync(path.dirname(POLL_CACHE_FILE), { recursive: true }); fs.writeFileSync(POLL_CACHE_FILE, JSON.stringify(pollCache || {}, null, 2)) } catch (_) {}
}
global.voteDiag = global.voteDiag || { lastSubscribe: null, lastCache: null, lastNoSecret: null }
function cachePoll(channelJid, postId, options, pollEncKey) {
  const c = loadPollCache()
  c[`${channelJid}|${postId}`] = { options, pollEncKey: Buffer.from(pollEncKey).toString('base64'), at: Date.now() }
  const keys = Object.keys(c)
  if (keys.length > 200) {
    keys.sort((a, b) => (c[a].at || 0) - (c[b].at || 0))
    for (const k of keys.slice(0, keys.length - 200)) delete c[k]
  }
  savePollCache()
}

function isAntideleteOn() { return getSetting('global', 'antidelete', true) }

const ANTIDELETE_MEDIA_DIR = path.join(__dirname, 'database', 'antidelete-media')
const ANTIDELETE_MEDIA_MAX_FILE = 16 * 1024 * 1024
let antideleteDlActive = 0
const ANTIDELETE_DL_MAX_CONCURRENT = 2
const ANTIDELETE_MEDIA_MAX_TOTAL = 300 * 1024 * 1024
const ANTIDELETE_MEDIA_TTL_MS = 24 * 60 * 60 * 1000

function isViewOnceMessage(message) {
  try {
    const raw = message || {}
    if (raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension
      || raw.ephemeralMessage?.message?.viewOnceMessage
      || raw.ephemeralMessage?.message?.viewOnceMessageV2
      || raw.ephemeralMessage?.message?.viewOnceMessageV2Extension) return true
    const inner = raw.ephemeralMessage?.message || raw
    const media = inner.imageMessage || inner.videoMessage || inner.ptvMessage || inner.audioMessage
      || inner.documentMessage || inner.stickerMessage
    if (media && media.viewOnce === true) return true
    return false
  } catch (_) { return false }
}

function unwrapAntideleteMessage(message) {
  try {
    let content = message || null
    if (typeof extractMessageContent === 'function') {
      try { content = extractMessageContent(content) || content } catch (_) {}
    }
    let guard = 0
    while (content && typeof content === 'object' && guard < 5) {
      guard++
      if (content.ephemeralMessage?.message) { content = content.ephemeralMessage.message; continue }
      if (content.viewOnceMessage?.message) { content = content.viewOnceMessage.message; continue }
      if (content.viewOnceMessageV2?.message) { content = content.viewOnceMessageV2.message; continue }
      if (content.documentWithCaptionMessage?.message) {
        const inner = content.documentWithCaptionMessage.message
        if (inner.documentMessage && content.documentWithCaptionMessage.caption) {
          inner.documentMessage.caption = inner.documentMessage.caption || content.documentWithCaptionMessage.caption
        }
        content = inner
        continue
      }
      break
    }
    const mtype = content ? getContentType(content) : null
    return { content, mtype }
  } catch (_) {
    return { content: null, mtype: null }
  }
}

function antideleteMediaKind(mtype) {
  if (mtype === 'imageMessage') return 'image'
  if (mtype === 'videoMessage') return 'video'
  if (mtype === 'audioMessage') return 'audio'
  if (mtype === 'stickerMessage') return 'sticker'
  if (mtype === 'documentMessage') return 'document'
  return null
}

function antideleteMediaExt(kind, content) {
  const mt = String(content?.mimetype || '').toLowerCase()
  if (mt.includes('jpeg') || mt.includes('jpg')) return '.jpg'
  if (mt.includes('png')) return '.png'
  if (mt.includes('webp')) return '.webp'
  if (mt.includes('mp4')) return '.mp4'
  if (mt.includes('ogg') || mt.includes('opus')) return '.ogg'
  if (mt.includes('mp3') || mt.includes('mpeg')) return '.mp3'
  if (mt.includes('pdf')) return '.pdf'
  if (mt.includes('gif')) return '.gif'
  if (kind === 'image') return '.jpg'
  if (kind === 'video') return '.mp4'
  if (kind === 'audio') return '.ogg'
  if (kind === 'sticker') return '.webp'
  return '.bin'
}

function antideleteMediaPath(chat, id, ext) {
  const safe = String(chat).replace(/[^A-Za-z0-9@._-]/g, '_') + '_' + String(id).replace(/[^A-Za-z0-9._-]/g, '_')
  return path.join(ANTIDELETE_MEDIA_DIR, safe + ext)
}

function pruneAntideleteMedia() {
  try {
    if (!fs.existsSync(ANTIDELETE_MEDIA_DIR)) return
    const now = Date.now()
    const list = () => fs.readdirSync(ANTIDELETE_MEDIA_DIR)
      .map((f) => {
        try {
          const p = path.join(ANTIDELETE_MEDIA_DIR, f)
          const st = fs.statSync(p)
          return { p, mtime: st.mtimeMs, size: st.size }
        } catch (_) { return null }
      })
      .filter(Boolean)
      .sort((a, b) => a.mtime - b.mtime)
    for (const f of list()) {
      if (now - f.mtime > ANTIDELETE_MEDIA_TTL_MS) { try { fs.unlinkSync(f.p) } catch (_) {} }
    }
    const remaining = list()
    let total = remaining.reduce((s, f) => s + f.size, 0)
    for (const f of remaining) {
      if (total <= ANTIDELETE_MEDIA_MAX_TOTAL) break
      try { fs.unlinkSync(f.p); total -= f.size } catch (_) {}
    }
  } catch (_) {}
}

async function cacheAntideleteMedia(chat, id, content, mtype) {
  if (antideleteDlActive >= ANTIDELETE_DL_MAX_CONCURRENT) return null
  try {
    const kind = antideleteMediaKind(mtype)
    if (!kind || !content) return null
    const media = content[mtype] || content
    const ext = antideleteMediaExt(kind, media)
    const filePath = antideleteMediaPath(chat, id, ext)
    if (fs.existsSync(filePath)) return filePath
    const hinted = Number(media.fileLength || 0)
    if (hinted > ANTIDELETE_MEDIA_MAX_FILE) return null
    antideleteDlActive += 1
    try {
      const stream = await downloadContentFromMessage(media, kind)
      fs.mkdirSync(ANTIDELETE_MEDIA_DIR, { recursive: true })
      const ws = fs.createWriteStream(filePath)
      let total = 0
      let tooBig = false
      await new Promise((resolve, reject) => {
        stream.on('data', (c) => {
          total += c.length
          if (total > ANTIDELETE_MEDIA_MAX_FILE) { tooBig = true; try { stream.destroy() } catch (_) {}; reject(new Error('TOO_BIG')) }
        })
        stream.on('error', reject)
        ws.on('error', reject)
        ws.on('finish', resolve)
        stream.pipe(ws)
      })
      if (tooBig || total === 0) { try { fs.unlinkSync(filePath) } catch (_) {}; return null }
      pruneAntideleteMedia()
      return filePath
    } finally { antideleteDlActive -= 1 }
  } catch (_) {
    return null
  }
}

async function downloadAntideleteMedia(content, mtype) {
  try {
    const kind = antideleteMediaKind(mtype)
    if (!kind || !content) return null
    const media = content[mtype] || content
    const stream = await downloadContentFromMessage(media, kind)
    const chunks = []
    let total = 0
    for await (const c of stream) {
      chunks.push(c)
      total += c.length
      if (total > ANTIDELETE_MEDIA_MAX_FILE) return null
    }
    const buf = Buffer.concat(chunks)
    return buf && buf.length ? buf : null
  } catch (_) {
    return null
  }
}

function antideleteSummary(content, mtype) {
  try {
    if (!content) return null
    if (mtype === 'contactMessage') {
      const c = content.contactMessage
      return `👤 Deleted contact: ${c?.displayName || 'unknown'}`
    }
    if (mtype === 'locationMessage') {
      const l = content.locationMessage
      return `📍 Deleted location: ${l?.degreesLatitude ?? ''}, ${l?.degreesLongitude ?? ''}${l?.name ? ' (' + l.name + ')' : ''}`
    }
    if (mtype === 'liveLocationMessage') return '📍 Deleted live location.'
    if (mtype === 'pollCreationMessage') {
      const p = content.pollCreationMessage
      const opts = (p?.options || []).map((o) => o?.optionName).filter(Boolean).join(' / ')
      return `📊 Deleted poll: ${p?.name || ''}${opts ? ' — ' + opts : ''}`
    }
    if (mtype === 'reactionMessage') return '❤️ Deleted reaction.'
    return `⚠️ Deleted message (${mtype || 'unknown type'}) recover nahi ho saka.`
  } catch (_) { return null }
}

function sessionModeKey(botNumber) { return `session:${norm(botNumber)}` }
function getSessionMode(botNumber) { return getSetting(sessionModeKey(botNumber), 'mode', 'public') }
function setSessionMode(botNumber, mode) { return setSetting(sessionModeKey(botNumber), 'mode', mode) }

function parseOnOff(text) {
  const w = String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean)[0] || ''
  if (['on', 'enable', 'enabled', '1', 'true'].includes(w)) return true
  if (['off', 'disable', 'disabled', '0', 'false'].includes(w)) return false
  return null
}

async function resolveChannelJid(sessions, inviteCode) {
  for (const { sock } of sessions) {
    try {
      if (typeof sock.newsletterMetadata !== 'function') continue
      const info = await withTimeout(sock.newsletterMetadata('invite', inviteCode))
      if (info?.id) return { jid: info.id, name: info.name || info.thread_metadata?.name?.text || info.thread_metadata?.name || '' }
    } catch (_) {}
  }
  return null
}

// ---------- PAIR (via global.SessionManager) ----------
const pairInProgress = new Set()
const MAX_PAIR_SESSIONS = 50

cmd('pair', async (ctx) => {
  const usage = `Usage: ${ctx.prefix}pair <number>\nExample: ${ctx.prefix}pair 923001234567`
  const raw = (ctx.text || '').split(/\s+/).filter(Boolean)[0] || ''
  const number = raw.replace(/[^0-9]/g, '')
  if (!number) return ctx.reply(usage)
  if (/^0/.test(number)) return ctx.reply(`❌ Number country code ke saath likho (0 se shuru mat karo).\n\n${usage}`)
  if (number.length < 10 || number.length > 15) return ctx.reply(`❌ Number galat hai — country code ke saath 10–15 digits likho.\n\n${usage}`)
  if (pairInProgress.has(number)) return ctx.reply('⏳ Is number ki pairing chal rahi hai — thodi der baad dobara try karo.')

  const sm = global.SessionManager
  if (!sm || typeof sm.requestOnDemandPairingCode !== 'function') {
    return ctx.reply('❌ SessionManager available nahi hai.')
  }

  const allSessions = sm.getAllSessions ? sm.getAllSessions() : []
  if (allSessions.length >= MAX_PAIR_SESSIONS) {
    return ctx.reply(`❌ Session limit full hai (${MAX_PAIR_SESSIONS}/${MAX_PAIR_SESSIONS}).`)
  }
  const existing = sm.getSession ? sm.getSession(number) : null
  if (existing && existing.connectionStatus === 'open') {
    return ctx.reply(`✅ +${number} pehle se connected hai — dobara pair karne ki zaroorat nahi.`)
  }

  pairInProgress.add(number)
  try {
    await ctx.reply(`⏳ *+${number}* ke liye pairing code bana raha hun — thoda wait karo...`)
    const info = await sm.requestOnDemandPairingCode(number)
    if (!info?.code) {
      return ctx.reply(`❌ Pairing code generate nahi hua — dobara try karo.`)
    }
    await ctx.reply(
      `🔗 *${brandOf(ctx).name} — Pairing Code*\n\n` +
      `Number: +${info.phone}\n` +
      `Code: \`\`\`${info.code}\`\`\`\n\n` +
      `📱 *Connect karne ka tareeqa:*\n` +
      `1️⃣ WhatsApp kholo → Settings\n` +
      `2️⃣ Linked Devices → Link a Device\n` +
      `3️⃣ *"Link with phone number instead"* pe tap karo\n` +
      `4️⃣ Upar wala code daalo\n\n` +
      `⏰ Code 2 minute me expire ho jayega.`
    )
  } catch (e) {
    await ctx.reply(`❌ Pairing fail ho gaya: ${e.message || 'unknown error'}`)
  } finally {
    pairInProgress.delete(number)
  }
})

cmd('arc', async (ctx) => {
  const tokens = (ctx.text || '').split(/\s+/).filter(Boolean)
  const link = tokens[0] || ''
  const rest = tokens.slice(1)
  const usage = `Usage: ${ctx.prefix}arc <channel post link> [emojis]\nExample: ${ctx.prefix}arc https://whatsapp.com/channel/0029Vb8rXu8GufIzCWxRZB02/1234567890 ❤️🔥👍`
  if (!link) return ctx.reply(usage)
  const m = link.match(/whatsapp\.com\/channel\/([^\s\/]+)(?:\/([^\s\/]+))?/i)
  if (!m) return ctx.reply(`❌ Ye channel post link nahi hai.\n\n${usage}`)
  const inviteCode = m[1]
  let postId = m[2] || ''
  if (!postId && rest.length) {
    if (/^[A-Za-z0-9_-]{4,}$/.test(rest[0]) && !/\p{Emoji}/u.test(rest[0])) postId = rest.shift()
  }
  if (!postId) return ctx.reply(`❌ Post link me post ID nahi hai — poora post link do.\n\n${usage}`)
  let emojis = splitEmojis(rest.join(' '))
  if (!emojis.length) emojis = ['❤️']
  const sessions = getActiveSessions(ctx)
  if (!sessions.length) return ctx.reply(noSessionReply(ctx))
  let channelJid = null
  for (const { sock } of sessions) {
    try {
      if (typeof sock.newsletterMetadata !== 'function') continue
      const info = await withTimeout(sock.newsletterMetadata('invite', inviteCode))
      if (info?.id) { channelJid = info.id; break }
    } catch (_) {}
  }
  if (!channelJid) return ctx.reply('❌ Channel nahi mila — link check karo.')
  await ctx.reply(`⏳ ${sessions.length} session${sessions.length > 1 ? 's' : ''} se react kar raha hun...`)
  let ok = 0
  const failed = []
  for (let i = 0; i < sessions.length; i++) {
    const { number, sock } = sessions[i]
    const emoji = emojis[i % emojis.length]
    try {
      if (typeof sock.newsletterReactMessage !== 'function') throw new Error('react support nahi hai')
      await withTimeout(sock.newsletterReactMessage(channelJid, postId, emoji))
      ok++
    } catch (e) { failed.push(`${number} (${emoji}): ${e.message || 'fail'}`) }
    await sleep(400)
  }
  const lines = [`✅ *ARC done* — ${ok}/${sessions.length} session${sessions.length > 1 ? 's' : ''} ne react kiya ${emojis.join(' ')}`]
  if (failed.length) lines.push(`❌ Fail: ${failed.join(' | ')}`)
  await ctx.reply(lines.join('\n'))
})

cmd('follow', async (ctx) => {
  if (!(await needGlobalOwner(ctx))) return
  const link = (ctx.text || '').split(/\s+/).filter(Boolean)[0] || ''
  const usage = `Usage: ${ctx.prefix}follow <channel link>`
  if (!link) return ctx.reply(usage)
  const m = link.match(/whatsapp\.com\/channel\/([^\s\/]+)/i)
  if (!m) return ctx.reply(`❌ Ye WhatsApp channel link nahi hai.\n\n${usage}`)
  const inviteCode = m[1]
  const sessions = getActiveSessions(ctx)
  if (!sessions.length) return ctx.reply(noSessionReply(ctx))
  const resolved = await resolveChannelJid(sessions, inviteCode)
  if (!resolved) return ctx.reply('❌ Channel nahi mila — link check karo.')
  await ctx.reply(`⏳ ${sessions.length} session${sessions.length > 1 ? 's' : ''} se channel follow kar raha hun...`)
  let ok = 0
  const failed = []
  for (let i = 0; i < sessions.length; i++) {
    const { number, sock } = sessions[i]
    try {
      if (typeof sock.newsletterFollow !== 'function') throw new Error('follow support nahi hai')
      await withTimeout(sock.newsletterFollow(resolved.jid))
      ok++
    } catch (e) { failed.push(`${number}: ${e.message || 'fail'}`) }
    await sleep(400)
  }
  const lines = [`✅ *FOLLOW done* — ${ok}/${sessions.length} session${sessions.length > 1 ? 's' : ''} ne channel follow kiya${resolved.name ? ` — *${resolved.name}*` : ''}`]
  if (failed.length) lines.push(`❌ Fail: ${failed.join(' | ')}`)
  await ctx.reply(lines.join('\n'))
})

cmd('sessions', async (ctx) => {
  const sessions = getActiveSessions(ctx)
  if (!sessions.length) return ctx.reply(noSessionReply(ctx))
  const lines = [`📱 *${brandOf(ctx).name} — Active Sessions (${sessions.length})*\n`]
  sessions.forEach(({ sock }, i) => {
    const name = sock.user?.name || sock.user?.verifiedName || sock.user?.notify || ''
    const label = name ? String(name) : `Session ${i + 1}`
    const state = (!sock.ws || wsIsOpen(sock.ws)) ? '🟢 Online' : '🟡 Connecting'
    lines.push(`${i + 1}. 👤 ${label} — ${state}`)
  })
  lines.push('\n_Numbers privacy ki wajah se nahi dikhaye jate._')
  await ctx.reply(lines.join('\n'))
})

cmd('unfollow', async (ctx) => {
  if (!(await needGlobalOwner(ctx))) return
  const link = (ctx.text || '').split(/\s+/).filter(Boolean)[0] || ''
  const usage = `Usage: ${ctx.prefix}unfollow <channel link>`
  if (!link) return ctx.reply(usage)
  const m = link.match(/whatsapp\.com\/channel\/([^\s\/]+)/i)
  if (!m) return ctx.reply(`❌ Ye WhatsApp channel link nahi hai.\n\n${usage}`)
  const sessions = getActiveSessions(ctx)
  if (!sessions.length) return ctx.reply(noSessionReply(ctx))
  const resolved = await resolveChannelJid(sessions, m[1])
  if (!resolved) return ctx.reply('❌ Channel nahi mila — link check karo.')
  await ctx.reply(`⏳ ${sessions.length} session${sessions.length > 1 ? 's' : ''} se channel unfollow kar raha hun...`)
  let ok = 0
  const failed = []
  for (let i = 0; i < sessions.length; i++) {
    const { sock } = sessions[i]
    try {
      if (typeof sock.newsletterUnfollow !== 'function') throw new Error('unfollow support nahi hai')
      await withTimeout(sock.newsletterUnfollow(resolved.jid))
      ok++
    } catch (e) { failed.push(`Session ${i + 1}: ${e.message || 'fail'}`) }
    await sleep(400)
  }
  const lines = [`✅ *UNFOLLOW done* — ${ok}/${sessions.length} session${sessions.length > 1 ? 's' : ''} ne channel unfollow kiya${resolved.name ? ` — *${resolved.name}*` : ''}`]
  if (failed.length) lines.push(`❌ Fail: ${failed.join(' | ')}`)
  await ctx.reply(lines.join('\n'))
})

cmd('status', async (ctx) => {
  const q = ctx.m.quoted
  const usage = `Usage: kisi ke status ke REPLY me ${ctx.prefix}status likho — wo wala status yahi download ho jayega.`
  if (!q) return ctx.reply(`❌ Koi status reply nahi mila.\n\n${usage}`)
  const isStatusChat = q.chat === 'status@broadcast'
  const mtype = q.mtype || ''
  const mediaKind = mtype === 'imageMessage' ? 'image' : mtype === 'videoMessage' ? 'video' : mtype === 'audioMessage' ? 'audio' : null
  const textStatus = (mtype === 'extendedTextMessage' || mtype === 'conversation') && (q.text || '')
  if (!isStatusChat && !mediaKind && !textStatus) {
    return ctx.reply(`❌ Ye status nahi lag raha — status ke reply me likho.\n\n${usage}`)
  }
  try {
    if (textStatus) {
      await ctx.reply(`📝 *Status*\n\n${q.text}\n\n— ${brandOf(ctx).name}`)
      return
    }
    const dl = await downloadQuoted(ctx)
    if (!dl || !dl.buffer?.length) return ctx.reply('❌ Status download nahi hua — dobara try karo.')
    const mt = (dl.mimetype || '').toLowerCase()
    const cap = `📥 *Status* — ${brandOf(ctx).name}`
    if (mt.startsWith('video/')) await ctx.send({ video: dl.buffer, caption: cap })
    else if (mt.startsWith('audio/')) await ctx.send({ audio: dl.buffer, mimetype: 'audio/mp4', ptt: false })
    else await ctx.send({ image: dl.buffer, caption: cap })
  } catch (e) { await ctx.reply(`❌ Status download fail: ${e.message || 'dobara try karo.'}`) }
})

async function fetchProfilePicUrl(bad, jid) {
  try {
    const u = await bad.profilePictureUrl(jid, 'image')
    if (u) return u
  } catch (_) {}
  try {
    const u = await bad.profilePictureUrl(jid, 'preview')
    if (u) return u
  } catch (_) {}
  return null
}

cmd('dp', async (ctx) => {
  const hasMention = Boolean(ctx.m.mentionedJid && ctx.m.mentionedJid.length)
  const hasQuoted = Boolean(ctx.m.quoted && ctx.m.quoted.sender)
  const num = (!hasMention && !hasQuoted) ? (ctx.text || '').replace(/[^0-9]/g, '') : ''

  if (num) {
    if (num.length < 7 || num.length > 15) {
      return ctx.reply(`❌ Sahi phone number likho (country code ke saath).\nUsage: ${ctx.prefix}dp 923001234567`)
    }
    const jid = `${num}@s.whatsapp.net`
    try {
      const url = await fetchProfilePicUrl(ctx.bad, jid)
      if (!url) throw new Error('no dp')
      let imgPayload = { url }
      try {
        const buf = await dlBuffer(url)
        if (buf && buf.length > 100) imgPayload = buf
      } catch (_) {}
      await ctx.send({
        image: imgPayload,
        caption: `🖼️ *Profile Picture* (+${num}) — ${brandOf(ctx).name}`
      })
    } catch (_) {
      await ctx.reply(`❌ *+${num}* ki DP nahi mili — DP private ho sakti hai ya user ne DP lagayi hi nahi.`)
    }
    return
  }

  let jid = null
  if (hasMention) jid = ctx.m.mentionedJid[0]
  else if (hasQuoted) jid = ctx.m.quoted.sender
  else jid = ctx.senderJid
  try {
    const url = await fetchProfilePicUrl(ctx.bad, jid)
    if (!url) throw new Error('no dp')
    let imgPayload = { url }
    try {
      const buf = await dlBuffer(url)
      if (buf && buf.length > 100) imgPayload = buf
    } catch (_) {}
    await ctx.send({ image: imgPayload, caption: `🖼️ *Profile Picture* — ${brandOf(ctx).name}` })
  } catch (_) {
    await ctx.reply('❌ Is user ki DP nahi mili — DP private ho sakti hai ya user ne DP lagayi hi nahi.')
  }
})

// ---------- FREE FIRE UID LOOKUP ----------
const FF_API_URL = process.env.FF_API_URL || 'https://ff-uid-stats.vercel.app/api/player'
const FF_WZ_URL = process.env.FF_WZ_URL || 'https://wzapi.vercel.app/get'
const FF_COMMUNITY_URL = 'https://developers.freefirecommunity.com/api/v1/info'
const FF_COMMUNITY_KEY = process.env.FF_API_KEY || ''
const FF_GSK_URL = 'https://gameskinbo.com/api/ff_id_checker'
const FF_GSK_SECRET = 'GAMESKINBOFFIDCHECKERSECURITYPROTOCOL'
const FF_WLX_URL = 'https://wlx-demon-info.vercel.app/profile_info'
const FF_MIRROR_URL = 'https://free-ff-api-src-5plp.onrender.com/api/v1/account'
const FF_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const FF_SERVERS = ['pk', 'sg', 'ind', 'bd', 'br', 'vn', 'th', 'me', 'tw', 'us', 'id', 'ru', 'cis', 'na']
const FF_QUICK_SERVERS = ['pk', 'sg', 'ind', 'bd', 'br']
const ffCache = new Map()
function ffBrRank(p) {
  p = +p || 0
  const T = [[1300, 'BRONZE', 'SILVER I'], [1400, 'SILVER I', 'SILVER II'], [1500, 'SILVER II', 'SILVER III'], [1600, 'SILVER III', 'GOLD I'], [1725, 'GOLD I', 'GOLD II'], [1850, 'GOLD II', 'GOLD III'], [1975, 'GOLD III', 'GOLD IV'], [2100, 'GOLD IV', 'PLATINUM I'], [2225, 'PLATINUM I', 'PLATINUM II'], [2350, 'PLATINUM II', 'PLATINUM III'], [2474, 'PLATINUM III', 'PLATINUM IV'], [2599, 'PLATINUM IV', 'PLATINUM V'], [2749, 'PLATINUM V', 'DIAMOND I'], [2899, 'DIAMOND I', 'DIAMOND II'], [3049, 'DIAMOND II', 'DIAMOND III'], [3199, 'DIAMOND III', 'DIAMOND IV'], [3349, 'DIAMOND IV', 'DIAMOND V'], [3499, 'DIAMOND V', 'HEROIC'], [3799, 'HEROIC', 'ELITE HEROIC'], [4299, 'HEROIC+', 'ELITE HEROIC'], [4899, 'ELITE HEROIC', 'MASTER'], [5499, 'ELITE HEROIC', 'MASTER'], [6299, 'ELITE HEROIC', 'MASTER'], [7099, 'MASTER', 'ELITE MASTER'], [7999, 'MASTER', 'ELITE MASTER'], [8999, 'ELITE MASTER', 'GRANDMASTER'], [9999, 'ELITE MASTER', 'GRANDMASTER']]
  for (const [b, n, nx] of T) if (p < b) return { n, nx, b }
  return { n: 'GRANDMASTER', nx: 'MAX', b: 9999 }
}
function ffCsRank(s) {
  s = +s || 0
  const T = [[3, 'BRONZE 1', 0, 3], [6, 'BRONZE 2', 3, 3], [9, 'BRONZE 3', 6, 3], [13, 'SILVER 1', 9, 4], [17, 'SILVER 2', 13, 4], [21, 'SILVER 3', 17, 4], [25, 'GOLD 1', 21, 4], [29, 'GOLD 2', 25, 4], [33, 'GOLD 3', 29, 4], [37, 'GOLD 4', 33, 4], [42, 'PLATINUM 1', 37, 5], [47, 'PLATINUM 2', 42, 5], [52, 'PLATINUM 3', 47, 5], [57, 'PLATINUM 4', 52, 5], [62, 'PLATINUM 5', 57, 5], [67, 'DIAMOND 1', 62, 5], [72, 'DIAMOND 2', 67, 5], [77, 'DIAMOND 3', 72, 5], [82, 'DIAMOND 4', 77, 5], [87, 'DIAMOND 5', 82, 5], [112, 'HEROIC', 87, 25], [136, 'ELITE HEROIC', 87, 49], [186, 'MASTER', 87, 99], [286, 'ELITE MASTER', 87, 199]]
  for (const [lim, n, base, of] of T) if (s <= lim) return { n, st: s - base, of }
  return { n: 'GRANDMASTER', st: Math.min(s - 287, 99), of: 100 }
}
function ffDate(ts) {
  if (!ts) return '--'
  const d = new Date(ts * 1000)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}
function ffNum(n) { return Number(n || 0).toLocaleString('en-US') }
function ffNumField(v) { const n = Number(v); return Number.isFinite(n) ? n : 0 }
function ffTs(v) {
  if (!v) return 0
  if (typeof v === 'string' && /[^0-9]/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? Math.floor(t / 1000) : 0 }
  const n = Number(v)
  if (!Number.isFinite(n) || !n) return 0
  return n > 1e12 ? Math.floor(n / 1000) : n
}
function ffNormCommunity(d, srv, uid) {
  const b = d?.basicInfo || d?.AccountInfo || null
  if (!b || (!b.nickname && !b.AccountName)) return null
  const clan = d?.clanBasicInfo || d?.clanInfo || d?.GuildInfo || {}
  return {
    success: true, server: (b.region || srv || '').toLowerCase() || srv,
    nickname: b.nickname || b.AccountName, uid: String(b.accountId || b.account_id || uid || ''),
    level: ffNumField(b.level ?? b.AccountLevel), likes: ffNumField(b.liked ?? b.likes ?? b.AccountLikes),
    region: (b.region || srv || '').toUpperCase(),
    br_points: ffNumField(b.rankingPoints ?? b.BrRankPoint),
    cs_points: ffNumField(b.csRankingPoints ?? b.CsRankPoint),
    clan_name: clan.clanName || clan.GuildName || '',
    clan_level: ffNumField(clan.clanLevel ?? clan.GuildLevel),
    created_at: ffTs(b.createAt ?? b.AccountCreateTime),
    last_login: ffTs(b.lastLoginAt ?? b.AccountLastLogin),
    prime_level: ffNumField(b.prime_level ?? b.prime_privilege_detail?.prime_level),
    diamond_cost: ffNumField(d.diamond_cost_res?.diamond_cost ?? d.diamondCostRes?.diamondCost),
    credit_score: ffNumField(d.credit_score_info?.credit_score ?? d.creditScoreInfo?.creditScore ?? b.honorScore),
    badge_count: ffNumField(b.badgeCnt ?? b.AccountBPBadges)
  }
}
function ffNormGameSkinbo(d, srv, uid) {
  if (!d || !d.name) return null
  return {
    success: true, server: srv, nickname: d.name, uid: String(uid || ''),
    level: ffNumField(d.level), likes: ffNumField(d.likes),
    region: (d.region || srv).toUpperCase(),
    br_points: ffNumField(d.br_rank_point), cs_points: ffNumField(d.cs_rank_point),
    clan_name: d.guild_name || '', clan_level: ffNumField(d.guild_level),
    created_at: ffTs(d.created_at), last_login: ffTs(d.last_login),
    prime_level: ffNumField(d.prime_level), diamond_cost: 0,
    credit_score: ffNumField(d.credit_score), badge_count: ffNumField(d.equipped_bp_badges)
  }
}
function ffNormWlx(d, srv, uid) {
  const a = d?.AccountInfo || {}
  const cap = d?.captainBasicInfo || {}
  const nick = a.AccountName || cap.nickname
  if (!nick) return null
  const g = d?.GuildInfo || {}
  return {
    success: true, server: srv, nickname: nick,
    uid: String(cap.accountId || uid || ''),
    level: ffNumField(a.AccountLevel ?? cap.level), likes: ffNumField(a.AccountLikes ?? cap.liked),
    region: (a.AccountRegion || cap.region || srv).toUpperCase(),
    br_points: ffNumField(a.BrRankPoint ?? cap.rankingPoints),
    cs_points: ffNumField(a.CsRankPoint ?? cap.csRankingPoints),
    clan_name: g.GuildName || '', clan_level: ffNumField(g.GuildLevel),
    created_at: ffTs(a.AccountCreateTime ?? cap.createAt),
    last_login: ffTs(a.AccountLastLogin ?? cap.lastLoginAt),
    prime_level: 0, diamond_cost: 0,
    credit_score: ffNumField(d.creditScoreInfo?.creditScore),
    badge_count: ffNumField(a.AccountBPBadges ?? cap.badgeCnt)
  }
}
function ffGskToken(uid) {
  const ts = Date.now()
  const block = Math.floor(ts / 30000)
  const nonce = crypto.createHmac('sha256', FF_GSK_SECRET).update(String(block)).digest('hex').slice(0, 32)
  const sig = crypto.createHmac('sha256', nonce).update(`${uid}|${ts}`).digest('hex')
  return Buffer.from(`${uid}|${ts}|${sig}`).toString('base64')
}
async function ffLookup(uid) {
  const cached = ffCache.get(uid)
  if (cached && Date.now() - cached.at < 300000) return cached.data
  const done = (d) => { if (d) { ffCache.set(uid, { data: d, at: Date.now() }); return d } return null }
  try {
    const d = await fetchJson(`${FF_API_URL}?uid=${uid}`, { timeout: 12000 })
    if (d && d.success && d.nickname) return done(d)
  } catch (_) {}
  if (FF_COMMUNITY_KEY) {
    for (const region of ['', 'pk', 'sg', 'ind', 'bd', 'br']) {
      try {
        const q = region ? `?region=${region}&uid=${uid}` : `?uid=${uid}`
        const d = await fetchJson(`${FF_COMMUNITY_URL}${q}`, { timeout: 8000, headers: { 'User-Agent': FF_UA, Accept: 'application/json', 'x-api-key': FF_COMMUNITY_KEY } })
        const normed = ffNormCommunity(d, region || 'pk', uid)
        if (normed) return done(normed)
      } catch (_) {}
      await sleep(200)
    }
  }
  for (const srv of FF_SERVERS) {
    try {
      const d = await fetchJson(`${FF_WZ_URL}?uid=${uid}&server=${srv}`, { timeout: 8000 })
      const bi = d?.basic_info
      if (bi?.nickname) {
        const normed = {
          success: true, server: srv, nickname: bi.nickname, uid: bi.account_id || uid,
          level: bi.level || 0, likes: bi.liked || 0, region: (bi.region || srv).toUpperCase(),
          br_points: bi.ranking_points || 0, cs_points: bi.cs_ranking_points || 0,
          clan_name: (d.clan_basic_info?.clan_name || bi.clan_name || ''),
          clan_level: d.clan_basic_info?.clan_level || 0,
          created_at: bi.create_at || 0, last_login: bi.last_login_at || 0,
          prime_level: bi.prime_privilege_detail?.prime_level || 0,
          diamond_cost: d.diamond_cost_res?.diamond_cost || 0,
          credit_score: d.credit_score_info?.credit_score || 0,
          badge_count: bi.badge_cnt || 0
        }
        return done(normed)
      }
    } catch (_) {}
    await sleep(250)
  }
  for (const srv of FF_QUICK_SERVERS) {
    try {
      const d = await fetchJson(`${FF_GSK_URL}?uid=${uid}&token=${encodeURIComponent(ffGskToken(uid))}&region=${srv}`, { timeout: 10000, headers: { 'User-Agent': FF_UA, Accept: '*/*', 'x-api-client': 'gameskinbo-web', Referer: 'https://gameskinbo.com/free_fire_id_checker' } })
      const normed = ffNormGameSkinbo(d, srv, uid)
      if (normed) return done(normed)
    } catch (_) {}
    await sleep(200)
  }
  for (const srv of FF_QUICK_SERVERS) {
    try {
      const d = await fetchJson(`${FF_WLX_URL}?uid=${uid}&region=${srv}&key=FFwlx`, { timeout: 10000 })
      const normed = ffNormWlx(d, srv, uid)
      if (normed) return done(normed)
    } catch (_) {}
    await sleep(200)
  }
  for (const srv of FF_QUICK_SERVERS) {
    try {
      const d = await fetchJson(`${FF_MIRROR_URL}?region=${srv.toUpperCase()}&uid=${uid}`, { timeout: 15000 })
      const normed = ffNormCommunity(d, srv, uid)
      if (normed) return done(normed)
    } catch (_) {}
    await sleep(200)
  }
  return null
}
cmd('ff', async (ctx) => {
  const uid = (ctx.text || '').split(/\s+/).filter(Boolean)[0] || ''
  if (!/^\d{5,12}$/.test(uid)) return ctx.reply(`Usage: ${ctx.prefix}ff <Free Fire UID>\nExample: ${ctx.prefix}ff 123456789`)
  await ctx.reply('🔍 *FF Player* dhoond raha hun...')
  const d = await ffLookup(uid)
  if (!d) return ctx.reply('❌ Player nahi mila — UID check karo ya thodi der baad dobara try karo.')
  const br = ffBrRank(d.br_points)
  const cs = ffCsRank(d.cs_points)
  const card = [
    `╭━━━〔 🎮 *FREE FIRE* 〕━━━┈⊷`,
    `┃ 👤 *${d.nickname}*`,
    `┃ 🆔 UID: ${d.uid}`,
    `┃ 📶 Level: ${d.level}  •  ❤️ Likes: ${ffNum(d.likes)}`,
    `┃ 🌍 Server: ${(d.server || d.region || '?').toUpperCase()}`,
    `╰━━━━━━━━━━━━━━━━━━┈⊷`,
    ``,
    `🏆 *BR Rank:* ${br.n} (${ffNum(d.br_points)} pts)`,
    `⚔️ *CS Rank:* ${cs.n}${cs.of ? ` (${cs.st}/${cs.of} ⭐)` : ''}`,
    `👥 *Clan:* ${d.clan_name ? `${d.clan_name} (Lv ${d.clan_level || 0})` : 'No Clan'}`,
    `💎 *Diamonds Spent:* ${ffNum(d.diamond_cost)}`,
    `👑 *Prime:* ${d.prime_level > 0 ? 'LEVEL ' + d.prime_level : 'NONE'}`,
    `🎖️ *Credit Score:* ${d.credit_score || 0}  •  🏅 *Badges:* ${d.badge_count || 0}`,
    `📅 *Account Created:* ${ffDate(d.created_at)}`,
    `🕐 *Last Login:* ${ffDate(d.last_login)}`,
    ``,
    `_— ${brandOf(ctx).name}_`
  ].join('\n')
  await ctx.reply(card)
})

// ---------- FUN ----------
cmd('joke', async (ctx) => {
  try {
    const d = await fetchJson('https://official-joke-api.appspot.com/random_joke')
    await ctx.reply(`😂 *JOKE*\n\n${d.setup}\n${d.punchline}`)
  } catch (_) { await ctx.reply('😂 Why did the developer go broke? Because he used up all his cache!') }
})
cmd('trivia', async (ctx) => {
  try {
    const d = await fetchJson('https://opentdb.com/api.php?amount=1&type=multiple')
    const q = d.results[0]
    const opts = [...q.incorrect_answers, q.correct_answer].sort(() => Math.random() - 0.5)
    await ctx.reply(`🧠 *TRIVIA*\n\n${q.question}\n\n${opts.map((o, i) => `${'ABCD'[i]}. ${o}`).join('\n')}\n\n||Answer: ${q.correct_answer}||`)
  } catch (_) { await ctx.reply('❌ Trivia nahi mila, dobara try karo.') }
})
const TRUTHS = ['Apni sab se sharmnaak baat batao.', 'Kis se secret crush hai?', 'Aakhri jhooth kab bola tha?', 'Phone ka sab se ajeeb search kya hai?', 'Kis cheez se sab se zyada dar lagta hai?']
const DARES = ['Apni DP 1 ghante ke liye badlo.', 'Group me 3 baar "main gadha hun" likho.', 'Apne crush ko hi bhejo.', 'Aakhri photo jo li thi wo yahan bhejo.', '5 minute tak sirf stickers se baat karo.']
const ROASTS = ['Teri shakal dekh ke lagta hai WiFi bhi disconnect ho jata hoga.', 'Tu itna slow hai ke turtle bhi tujhe overtake kar de.', 'Tera dimag to airplane mode pe hai — kuch aata hi nahi.', 'Tu wo update hai jo koi install nahi karna chahta.']
cmd('truth', async (ctx) => { await ctx.reply(`😇 *TRUTH*\n\n${pick(TRUTHS)}`) })
cmd('dare', async (ctx) => { await ctx.reply(`😈 *DARE*\n\n${pick(DARES)}`) })
cmd('roast', async (ctx) => {
  const target = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || null
  const targetName = ctx.m.quoted?.pushName || ctx.text || ''
  if (targetHasProtectedName(ctx.text, target ? [target] : [], targetName)) {
    await ctx.reply('😇 Owner ko roast nahi karte — kisi aur ko tag karo.')
    return
  }
  await ctx.reply(`🔥 *ROAST*\n\n${pick(ROASTS)}`)
})
cmd('ship', async (ctx) => {
  const a = ctx.m.mentionedJid?.[0] ? norm(ctx.m.mentionedJid[0]) : ctx.pushname
  const b = ctx.m.mentionedJid?.[1] ? norm(ctx.m.mentionedJid[1]) : (ctx.m.quoted?.sender ? norm(ctx.m.quoted.sender) : brandOf(ctx).ownerName)
  const pct = Math.floor(Math.random() * 101)
  await ctx.reply(`💘 *SHIP*\n\n${a} ❤️ ${b}\nMatch: ${pct}%\n${pct > 70 ? '🔥 Perfect match!' : pct > 40 ? '🙂 Theek hai.' : '💔 Bilkul nahi.'}`)
})
cmd('coinflip', async (ctx) => { await ctx.reply(`🪙 *Coinflip:* ${pick(['Heads 👑', 'Tails 🪙'])}`) })
cmd('dice', async (ctx) => { await ctx.reply(`🎲 *Dice:* ${1 + Math.floor(Math.random() * 6)}`) })
const RIDDLES = [
  ['Main bolta nahi, lekin har baat ka jawab deta hun. Main kya hun?', 'Aaina (Mirror)'],
  ['Jitna lo ge utna bada hota hun. Main kya hun?', 'Gaddha (Hole)'],
  ['Mere paas chabi hai lekin koi taala nahi kholta. Main kya hun?', 'Keyboard']
]
cmd('riddle', async (ctx) => {
  const [q, a] = pick(RIDDLES)
  await ctx.reply(`🧩 *RIDDLE*\n\n${q}\n\n||Answer: ${a}||`)
})
cmd('8ball', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}8ball <sawal>`)
  await ctx.reply(`🎱 *8-Ball*\n\n❓ ${ctx.text}\n🎯 ${pick(['Bilkul haan!', 'Haan, lagta to hai.', 'Shayad...', 'Mushkil hai.', 'Bilkul nahi.', 'Dobara pucho.'])}`)
})

// ---------- ANIME ----------
cmd('anime', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}anime <name>`)
  try {
    const d = await fetchJson(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(ctx.text)}&limit=1`)
    const a = d.data?.[0]
    if (!a) throw new Error('not found')
    await ctx.reply(`🎌 *${a.title}*\n\n⭐ Score: ${a.score || '-'} • 📺 ${a.type || '-'} • 🎬 Episodes: ${a.episodes || '-'}\n📅 ${a.aired?.string || ''}\n\n${(a.synopsis || '').slice(0, 400)}`)
  } catch (_) { await ctx.reply('❌ Anime nahi mila.') }
})
cmd('animeinfo', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}animeinfo <name>`)
  try {
    const d = await fetchJson(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(ctx.text)}&limit=1`)
    const a = d.data?.[0]
    if (!a) throw new Error('not found')
    const img = a.images?.jpg?.image_url
    const text = `🎌 *${a.title}*\n\n⭐ ${a.score || '-'} • Rank #${a.rank || '-'}\n🎭 ${a.genres?.map((g) => g.name).join(', ') || '-'}\n🏢 ${a.studios?.map((s) => s.name).join(', ') || '-'}\n\n${(a.synopsis || '').slice(0, 300)}`
    if (img) await ctx.send({ image: { url: img }, caption: text })
    else await ctx.reply(text)
  } catch (_) { await ctx.reply('❌ Anime nahi mila.') }
})
cmd('waifu', async (ctx) => {
  try {
    const d = await fetchJson('https://api.waifu.pics/sfw/waifu')
    let payload = { url: d.url }
    try { const b = await dlBuffer(d.url); if (isValidImageBuffer(b)) payload = b } catch (_) {}
    await ctx.send({ image: payload, caption: `🌸 Waifu — ${brandOf(ctx).name}` })
  } catch (_) { await ctx.reply('❌ Waifu nahi mili.') }
})
cmd('neko', async (ctx) => {
  try {
    const d = await fetchJson('https://api.waifu.pics/sfw/neko')
    let payload = { url: d.url }
    try { const b = await dlBuffer(d.url); if (isValidImageBuffer(b)) payload = b } catch (_) {}
    await ctx.send({ image: payload, caption: `🐱 Neko — ${brandOf(ctx).name}` })
  } catch (_) { await ctx.reply('❌ Neko nahi mili.') }
})

// ---------- PROTECTION ----------
cmd('antidelete', async (ctx) => {
  if (ctx.isGroup && !(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}antidelete on/off\nCurrent (GLOBAL): ${isAntideleteOn() ? 'ON ✅' : 'OFF ❌'}`)
  setSetting('global', 'antidelete', on)
  await ctx.reply(on ? '✅ Anti-delete GLOBAL ON ho gaya — HAR chat me delete hui messages wapas bheji jayengi.' : '❌ Anti-delete GLOBAL OFF ho gaya.')
})
cmd('antibot', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}antibot on/off\nCurrent: ${getSetting(ctx.from, 'antibot', false) ? 'ON ✅' : 'OFF ❌'}`)
  setSetting(ctx.from, 'antibot', on)
  await ctx.reply(on ? '✅ Anti-bot ON ho gaya — bot-like numbers remove hongi.' : '❌ Anti-bot OFF ho gaya.')
})
cmd('antihijack', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}antihijack on/off\nCurrent: ${getSetting(ctx.from, 'antihijack', false) ? 'ON ✅' : 'OFF ❌'}`)
  setSetting(ctx.from, 'antihijack', on)
  await ctx.reply(on ? '✅ Anti-hijack ON ho gaya — admin demote hone par wapas promote hoga.' : '❌ Anti-hijack OFF ho gaya.')
})

// ---------- OWNER ----------
cmd('broadcast', async (ctx) => {
  if (!(await needOwner(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}broadcast <message>`)
  let groups
  try {
    groups = await ctx.bad.groupFetchAllParticipating()
  } catch (e) { await ctx.reply(`❌ *Broadcast fail!*\nGroups ki list nahi mili: ${e.message}`); return }
  const ids = Object.keys(groups || {})
  if (!ids.length) { await ctx.reply('❌ *Broadcast fail!*\nBot kisi group me nahi hai.'); return }
  await ctx.reply(`📢 *Broadcast shuru!*\n\n👥 *Groups:* ${ids.length}\n⏳ Har group me bheja ja raha hai...`)
  let sent = 0
  let failed = 0
  for (const id of ids) {
    try { await ctx.bad.sendMessage(id, { text: `📢 *${brandOf(ctx).name} Broadcast*\n\n${ctx.text}` }); sent++ } catch (_) { failed++ }
    if (sent > 0 && sent % 10 === 0) { try { await ctx.reply(`📢 *Progress:* ${sent}/${ids.length} groups...`) } catch (_) {} }
    await sleep(800)
  }
  await ctx.reply(`✅ *Broadcast complete!*\n\n📤 *Bheja gaya:* ${sent} groups\n❌ *Fail:* ${failed} groups`)
})
cmd('restart', async (ctx) => {
  if (!ctx.isBot) return ctx.reply('🔒 .restart sirf wohi chala sakta hai jis number ne pair kiya hai.')
  await ctx.reply('🔄 Session restart ho raha hai...')
  try {
    if (global.SessionManager && typeof global.SessionManager.reconnectSession === 'function') {
      await global.SessionManager.reconnectSession(ctx.botNumber)
      await ctx.reply('✅ Restart shuru ho gaya.')
      return
    }
    await ctx.reply('❌ SessionManager reconnect unavailable.')
  } catch (e) { await ctx.reply(`❌ Restart fail: ${e.message}`) }
})
cmd(['premium', 'addprem'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}premium <number>`)
  if (!premiumList.includes(num)) { premiumList.push(num); saveJson('./allfunc/premium.json', premiumList); shadowStore.savePremium(premiumList) }
  let dmOk = true
  try {
    await ctx.bad.sendMessage(`${num}@s.whatsapp.net`, { text: `🎉 *${brandOf(ctx).name} — Premium Activated!*\n\nAap premium user ban gaye hain.\n\n— ${brandOf(ctx).name}` })
  } catch (_) { dmOk = false }
  await ctx.reply(`✅ @${num} premium add kar diya.${dmOk ? '' : '\n⚠️ Us user ko DM nahi gaya.'}`)
})
cmd('delprem', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}delprem <number>`)
  premiumList = premiumList.filter((p) => norm(p) !== num)
  saveJson('./allfunc/premium.json', premiumList); shadowStore.savePremium(premiumList)
  await ctx.reply(`✅ @${num} premium se hata diya.`)
})
cmd('addowner', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}addowner <number>`)
  if (!ownerList.includes(`${num}@s.whatsapp.net`)) {
    ownerList.push(`${num}@s.whatsapp.net`)
    saveJson('./allfunc/owner.json', ownerList); shadowStore.saveOwners(ownerList)
  }
  let dmOk = true
  try {
    await ctx.bad.sendMessage(`${num}@s.whatsapp.net`, { text: `👑 *${brandOf(ctx).name} — Owner Bana Diya Gaya!*\n\nAap ab ${brandOf(ctx).name} ke owner hain.\n\n— ${brandOf(ctx).name}` })
  } catch (_) { dmOk = false }
  await ctx.reply(`✅ @${num} owner add kar diya.${dmOk ? '' : '\n⚠️ Us user ko DM nahi gaya.'}`)
})
cmd('delowner', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}delowner <number>`)
  ownerList = ownerList.filter((o) => norm(o) !== num)
  saveJson('./allfunc/owner.json', ownerList); shadowStore.saveOwners(ownerList)
  await ctx.reply(`✅ @${num} owner se hata diya.`)
})
cmd('prefix', async (ctx) => {
  if (!(await needOwner(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}prefix <new prefix>\nCurrent: ${PREFIXES.join(' ')}`)
  global.prefa = [ctx.text[0], ...PREFIXES.filter((p) => p !== ctx.text[0])]
  await ctx.reply(`✅ Prefix ab *${ctx.text[0]}* hai.`)
})
cmd('public', async (ctx) => {
  if (!ctx.isBot) return ctx.reply('🔒 .public sirf wohi chala sakta hai jis number ne pair kiya hai.')
  setSessionMode(ctx.botNumber, 'public')
  try { ctx.bad.public = true } catch (_) {}
  await ctx.reply('🌍 PUBLIC mode ON ho gaya.')
})
cmd('self', async (ctx) => {
  if (!ctx.isBot) return ctx.reply('🔒 .self sirf wohi chala sakta hai jis number ne pair kiya hai.')
  setSessionMode(ctx.botNumber, 'self')
  try { ctx.bad.public = false } catch (_) {}
  await ctx.reply('🔒 SELF mode ON ho gaya.')
})
cmd('mode', async (ctx) => {
  const mode = getSessionMode(ctx.botNumber)
  await ctx.reply(mode === 'self' ? '🔒 Mode: SELF' : '🌍 Mode: PUBLIC')
})
cmd('autoread', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const key = sessionModeKey(ctx.botNumber)
  const parsed = parseOnOff(ctx.text)
  const cur = Boolean(getSetting(key, 'autoread', false))
  const next = parsed !== null ? parsed : !cur
  setSetting(key, 'autoread', next)
  await ctx.reply(`✅ Auto-read ${next ? 'ON' : 'OFF'} ho gaya (is session ke liye saved).`)
})
cmd('autotyping', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const key = sessionModeKey(ctx.botNumber)
  const parsed = parseOnOff(ctx.text)
  const cur = Boolean(getSetting(key, 'autotyping', false))
  const next = parsed !== null ? parsed : !cur
  setSetting(key, 'autotyping', next)
  await ctx.reply(`✅ Auto-typing ${next ? 'ON' : 'OFF'} ho gaya (is session ke liye saved).`)
})
cmd('autoreact', async (ctx) => {
  if (!ctx.isBot && !(await needOwner(ctx))) return
  const parsed = parseOnOff(ctx.text)
  const key = sessionModeKey(ctx.botNumber)
  const cur = Boolean(getSetting(key, 'autoreact', false))
  const next = parsed !== null ? parsed : !cur
  setSetting(key, 'autoreact', next)
  await ctx.reply(next ? '✅ Auto-react ON ho gaya (is session ke liye saved).' : '❌ Auto-react OFF ho gaya (is session ke liye saved).')
})
cmd(['setbio', 'bio'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setbio <text>\nExample: ${ctx.prefix}setbio ${brandOf(ctx).name} — online 24/7`)
  try {
    const bio = ctx.text.slice(0, 139)
    await ctx.bad.updateProfileStatus(bio)
    await ctx.reply(`✅ Bot bio set kar di:\n${bio}`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// ---------- AFK, GROUP OPEN/CLOSE, JOIN REQUESTS, DISAPPEARING, GETPP, LYRICS, CURRENCY, BLOCK, GITDL ----------
cmd(['afk'], async (ctx) => {
  const reason = ctx.text || ''
  afkUsers.set(ctx.senderNumber, { reason, since: Date.now() })
  await ctx.reply(`😴 *AFK ON*\n\n@${ctx.senderNumber} ab AFK hai${reason ? ` — ${reason}` : ''}.\nKoi mention kare to bot bata dega.`)
})

cmd(['open'], async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  try { await ctx.bad.groupSettingUpdate(ctx.from, 'not_announcement'); await ctx.reply('🔓 *Group OPEN kar diya* — ab sab members likh sakte hain.') }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd(['close'], async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  try { await ctx.bad.groupSettingUpdate(ctx.from, 'announcement'); await ctx.reply('🔒 *Group CLOSE kar diya* — ab sirf admins likh sakte hain.') }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

cmd(['approveall'], async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  let list = []
  try { list = await ctx.bad.groupRequestParticipantsList(ctx.from) || [] } catch (e) { return ctx.reply(`❌ ${e.message}`) }
  if (!list.length) return ctx.reply('📭 *Join requests:* koi pending request nahi hai.')
  const jids = list.map((p) => (typeof p === 'string' ? p : p.jid)).filter(Boolean)
  try {
    await ctx.bad.groupRequestParticipantsUpdate(ctx.from, jids, 'approve')
    await ctx.reply(`✅ *${jids.length} join requests approve kar diye.*`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd(['declineall'], async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  let list = []
  try { list = await ctx.bad.groupRequestParticipantsList(ctx.from) || [] } catch (e) { return ctx.reply(`❌ ${e.message}`) }
  if (!list.length) return ctx.reply('📭 *Join requests:* koi pending request nahi hai.')
  const jids = list.map((p) => (typeof p === 'string' ? p : p.jid)).filter(Boolean)
  try {
    await ctx.bad.groupRequestParticipantsUpdate(ctx.from, jids, 'reject')
    await ctx.reply(`❌ *${jids.length} join requests reject kar diye.*`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

const DISAPPEAR_MAP = { off: 0, '24h': 86400, 24: 86400, '7d': 604800, 7: 604800, '90d': 7776000, 90: 7776000 }
cmd(['disappearing'], async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const key = (ctx.text || '').toLowerCase()
  if (!Object.prototype.hasOwnProperty.call(DISAPPEAR_MAP, key)) {
    return ctx.reply(`Usage: ${ctx.prefix}disappearing off|24h|7d|90d\nExample: ${ctx.prefix}disappearing 7d`)
  }
  try {
    await ctx.bad.groupToggleEphemeral(ctx.from, DISAPPEAR_MAP[key])
    await ctx.reply(key === 'off'
      ? '✅ *Disappearing messages OFF* — messages ab delete nahi honge.'
      : `✅ *Disappearing messages ON (${key})* — naye messages ${key} baad khud delete honge.`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

cmd(['getpp'], async (ctx) => {
  let jid = null
  if (ctx.m.mentionedJid && ctx.m.mentionedJid.length) jid = ctx.m.mentionedJid[0]
  else if (ctx.m.quoted && ctx.m.quoted.sender) jid = ctx.m.quoted.sender
  else jid = ctx.senderJid
  try {
    const url = await ctx.bad.profilePictureUrl(jid, 'image')
    if (!url) throw new Error('no dp')
    const buf = await getBuffer(url)
    await ctx.send({ document: buf, fileName: `dp-${norm(jid)}.jpg`, mimetype: 'image/jpeg', caption: `🖼️ *Profile Picture* — @${norm(jid)}\n🔗 ${url}`, mentions: [jid] })
  } catch (_) {
    await ctx.reply('❌ Is user ki DP nahi mili — DP private ho sakti hai ya user ne DP lagayi hi nahi.')
  }
})

cmd(['lyrics'], async (ctx) => {
  const sep = ctx.text.includes(' - ') ? ' - ' : (ctx.text.includes('|') ? '|' : null)
  if (!sep) return ctx.reply(`Usage: ${ctx.prefix}lyrics <artist> - <song>\nExample: ${ctx.prefix}lyrics Atif Aslam - Tere Sang Yaara`)
  const [artist, title] = ctx.text.split(sep).map((s) => s.trim())
  if (!artist || !title) return ctx.reply(`Usage: ${ctx.prefix}lyrics <artist> - <song>`)
  let lyrics = ''
  try {
    const d = await fetchJson(`https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`)
    lyrics = d?.lyrics || ''
  } catch (_) {}
  if (!lyrics) {
    try {
      const d = await fetchJson(`https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`)
      lyrics = d?.plainLyrics || ''
    } catch (_) {}
  }
  if (!lyrics) return ctx.reply('❌ Lyrics nahi mile — artist/song ka naam check kar ke dobara try karo.')
  await ctx.reply(`🎵 *Lyrics — ${title} (${artist})*\n\n${lyrics.slice(0, 3500)}${lyrics.length > 3500 ? '\n\n…(lyrics lambi thi, pehle 3500 chars)' : ''}`)
})

cmd(['currency'], async (ctx) => {
  const parts = ctx.text.replace(/\bto\b/i, ' ').split(/\s+/).filter(Boolean)
  let amount = 1
  let fromCur = ''
  let toCur = ''
  if (parts.length === 3) { amount = parseFloat(parts[0]); fromCur = parts[1]; toCur = parts[2] }
  else if (parts.length === 2) { fromCur = parts[0]; toCur = parts[1] }
  else return ctx.reply(`Usage: ${ctx.prefix}currency <amount> <FROM> <TO>\nExample: ${ctx.prefix}currency 100 USD PKR`)
  if (!isFinite(amount) || amount <= 0) return ctx.reply('❌ Amount galat hai — number likho (example: 100).')
  fromCur = fromCur.toUpperCase(); toCur = toCur.toUpperCase()
  if (!/^[A-Z]{3}$/.test(fromCur) || !/^[A-Z]{3}$/.test(toCur)) return ctx.reply('❌ Currency code 3 letters ka hota hai (USD, PKR, EUR…).')
  try {
    let cached = currencyCache.get(fromCur)
    if (!cached || Date.now() - cached.at > 3600000) {
      const d = await fetchJson(`https://open.er-api.com/v6/latest/${fromCur}`)
      if (!d?.rates) throw new Error('rate nahi mila')
      cached = { rates: d.rates, at: Date.now() }
      currencyCache.set(fromCur, cached)
    }
    const rate = cached.rates[toCur]
    if (!rate) return ctx.reply(`❌ ${toCur} ka rate nahi mila — code check karo.`)
    const converted = (amount * rate).toLocaleString('en-US', { maximumFractionDigits: 2 })
    await ctx.reply(`💱 *Currency*\n\n*${amount} ${fromCur}* = *${converted} ${toCur}*\nRate: 1 ${fromCur} = ${rate} ${toCur}`)
  } catch (e) { await ctx.reply(`❌ Currency rate nahi mila: ${e.message}`) }
})

cmd(['block'], async (ctx) => {
  if (!ctx.isBot) return ctx.reply('🔒 .block sirf wohi chala sakta hai jis number ne pair kiya hai.')
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}block @user`)
  if (num === norm(ctx.bad.user.id)) return ctx.reply('❌ Bot khud ko block nahi kar sakta.')
  try { await ctx.bad.updateBlockStatus(`${num}@s.whatsapp.net`, 'block'); await ctx.reply(`🚫 @${num} block kar diya.`) }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd(['unblock'], async (ctx) => {
  if (!ctx.isBot) return ctx.reply('🔒 .unblock sirf wohi chala sakta hai jis number ne pair kiya hai.')
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}unblock @user`)
  try { await ctx.bad.updateBlockStatus(`${num}@s.whatsapp.net`, 'unblock'); await ctx.reply(`✅ @${num} unblock kar diya.`) }
  catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd(['blocklist'], async (ctx) => {
  if (!ctx.isBot) return ctx.reply('🔒 .blocklist sirf wohi dekh sakta hai jis number ne pair kiya hai.')
  try {
    if (typeof ctx.bad.fetchBlocklist !== 'function') return ctx.reply('❌ Blocklist is session pe available nahi hai.')
    const list = await ctx.bad.fetchBlocklist()
    if (!list || !list.length) return ctx.reply('📭 *Blocklist khaali hai* — koi blocked user nahi.')
    await ctx.reply(`🚫 *Blocklist (${list.length})*\n\n${list.map((j, i) => `${i + 1}. @${norm(j)}`).join('\n')}`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

cmd(['gitdl'], async (ctx) => {
  const input = (ctx.text || '').replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\/$/, '')
  const [repoPart, branchArg] = input.split(/\s+/)
  const m = /^([\w.-]+)\/([\w.-]+)$/.exec(repoPart || '')
  if (!m) return ctx.reply(`Usage: ${ctx.prefix}gitdl <owner>/<repo> [branch]\nExample: ${ctx.prefix}gitdl WhiskeySockets/Baileys`)
  const [, owner, repo] = m
  const branches = branchArg ? [branchArg] : ['main', 'master']
  for (const branch of branches) {
    try {
      const buf = await getBuffer(`https://codeload.github.com/${owner}/${repo}/zip/refs/heads/${branch}`)
      if (!buf || buf.length < 100) continue
      await ctx.send({ document: buf, fileName: `${repo}-${branch}.zip`, mimetype: 'application/zip', caption: `📦 *GitHub Repo*\n\n*${owner}/${repo}* (${branch})\n${buf.length} bytes` })
      return
    } catch (_) {}
  }
  await ctx.reply('❌ Repo download nahi hua — owner/repo ya branch check karo (public repo hona chahiye).')
})

const COMPLIMENTS = [
  'tumhari mehnat dekh ke lagta hai tum kuch bada karoge.',
  'tumhara style hi alag hai — copy karna mushkil hai.',
  'tum jahan hote ho, wahan vibe hi badal jati hai.',
  'tumhari soch badi hai, is liye tum aage jaoge.',
  'tumhare jaisa loyal dost milna mushkil hai.',
  'tumhari smile sab se best hai.',
  'tum jo kaam haath me lete ho, poora kar ke chorte ho.',
  'tumhari baaton me dum hai — log sunte hain.'
]
const MOTIVATES = [
  'Haar wohi manta hai jo koshish karna chor de — tumne abhi chorna nahi hai.',
  'Chhota kadam bhi kadam hai — roz ek kadam, manzil qareeb hai.',
  'Log kya kehte hain, us se farq nahi parta — tum kya karte ho, us se parta hai.',
  'Aaj ki mehnat, kal ki pehchan banegi.',
  'Mushkil waqt guzar jata hai — himmat nahi haarni.',
  'Tumne zero se shuru kiya tha — yaad rakho, tum already jeet rahe ho.',
  'Sapna bada rakho, mehnat us se badi.',
  'Jo aaj thak ke bhi laga rehta hai, wahi kal chamakta hai.'
]
const SHAYARIS = [
  'Chandni raat me chand ko dekh ke socha,\ntera chehra bhi to chand se kam nahi hota.',
  'Log kehte hain waqt sab kuch bhula deta hai,\npar kuch yaadein waqt se bhi gehri hoti hain.',
  'Manzil mile na mile, safar to apna hai,\nhaar ke bhi jeetne ka hunar to apna hai.',
  'Tanhai me bhi jo muskuraye, wahi to asli yaar hai,\nduniya ke shor me bhi jo yaad aaye, wahi to pyaar hai.',
  'Raaton ko jaag ke sapne sajaye hain,\nsubah hote hi unhe poora karne nikal aaye hain.',
  'Zindagi ek kitaab hai, har safha naya hai,\njo guzar gaya use bhool ja, jo aaya hai use jee le.',
  'Dost wo nahi jo saath chale, dost wo hai jo mushkil me pehchane,\nwaqt aane pe jo kaam aaye, wahi to apna kehlaye.',
  'Dil me jo baat hai, labon pe aane do,\nkhamoshi bhi kabhi kabhi shor macha deti hai.'
]
const GOODNIGHTS = [
  'Good night! Aaj ki mehnat khatam — ab araam karo, kal phir jeetna hai. 🌙',
  'Shab bakhair! Khawab achhe dekho, subah nayi umeed ke saath uthna. 😴',
  'Good night! Phone side pe rakh do, neend poori karo — kal ka din tumhara hai. 🌙',
  'Allah Hafiz! Raat ko sukoon se so jao, kal phir se shuru karenge. ✨',
  'Good night! Aaj tumne acha kaam kiya — ab araam ka haq banta hai. 💤',
  'Shab bakhair! Neend me bhi sapne bade dekho, subah unhe poora karne nikalna. 🌙'
]
cmd(['compliment'], async (ctx) => {
  const who = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || null
  const name = who ? `@${norm(who)}` : 'Tum'
  const mentions = who ? [who] : []
  await ctx.send({ text: `💛 *Compliment*\n\n${name} — ${pick(COMPLIMENTS)}`, mentions })
})
cmd(['motivate'], async (ctx) => { await ctx.reply(`🔥 *Motivation*\n\n${pick(MOTIVATES)}`) })
cmd(['shayari'], async (ctx) => { await ctx.reply(`✒️ *Shayari*\n\n${pick(SHAYARIS)}`) })
cmd(['goodnight'], async (ctx) => { await ctx.reply(`🌙 *Good Night*\n\n${pick(GOODNIGHTS)}`) })

cmd(['antibadword', 'wordlock'], async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}antibadword on/off\nCurrent: ${getSetting(ctx.from, 'antibadword', false) ? 'ON ✅' : 'OFF ❌'}`)
  setSetting(ctx.from, 'antibadword', on)
  await ctx.reply(on ? '✅ Anti-badword ON — gaali wale messages delete honge.' : '❌ Anti-badword OFF.')
})