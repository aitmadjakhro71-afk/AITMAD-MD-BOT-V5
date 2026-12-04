'use strict'
// =====================================================================
// SHADOW MD — commands.js (clean rewrite)
// Replaces the old drenox.js (530 mixed commands, hardcoded keys,
// missing Settings.js, undefined ownerNumber). Clean registry, one
// implementation per feature, all keys from process.env only.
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
const chalk = safeReq('chalk', null)
const moment = safeReq('moment-timezone', null)
const googleTTS = safeReq('google-tts-api', null)
const yts = safeReq('yt-search', null)
const ytdl = safeReq('@distube/ytdl-core', null)
const { writeExifImg, writeExifVid, imageToWebp, videoToWebp, addExif } = safeReq('./allfunc/exif', {
  writeExifImg: async (b) => b,
  writeExifVid: async (b) => b,
  imageToWebp: async (b) => { throw new Error('exif module not available') },
  videoToWebp: async (b) => { throw new Error('exif module not available') },
  addExif: async (b) => b
})
const { vvCommand } = require('./vv.js')

const _settingsFallback = (() => {
  const mem = new Map()
  return {
    getSetting: (scope, key, def) => (mem.has(`${scope}:${key}`) ? mem.get(`${scope}:${key}`) : def),
    setSetting: (scope, key, val) => { mem.set(`${scope}:${key}`, val); return val }
  }
})()
const { getSetting, setSetting } = safeReq('./Settings', _settingsFallback)
const shadowStore = safeReq('./lib/shadowStore', { savePremium: () => {}, saveOwners: () => {} })
const DEFAULT_BRAND_FALLBACK = {
  name: global.BOT_NAME || 'AITMAD MD',
  ownerName: global.OWNER_NAME || 'اعتماد',
  owner: global.owner || '923213512243',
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

// FIX (old bug): ownerNumber was used by the antibot check but never defined.
const ownerNumber = global.owner
const BOT_NAME = global.BOT_NAME || 'SHADOW MD'
const CHANNEL_LINK = global.link || 'https://whatsapp.com/channel/0029Vb8rXu8GufIzCWxRZB02'
const PREFIXES = global.prefa || ['.', '!', '#', '/', '@']

const AXIOS_TIMEOUT = 20000
const http = axios.create({ timeout: AXIOS_TIMEOUT, headers: { 'User-Agent': 'Mozilla/5.0 (SHADOW-MD/1.0)' } })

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

// ---------- ROUND 2 state (2026-11-10, no-API ported commands) ----------
const afkUsers = new Map() // number -> { reason, since } (memory only — restart pe clear)
const BAD_WORDS = [
  'fuck', 'fucker', 'motherfucker', 'shit', 'bitch', 'bastard', 'dick',
  'pussy', 'whore', 'slut', 'asshole', 'cunt',
  'chutiya', 'madarchod', 'behenchod', 'bhenchod', 'randi', 'harami',
  'haramzada', 'gandu', 'lodu', 'lund', 'bakchod', 'chut', 'gaand', 'bc', 'mc'
]
const BAD_WORD_RE = new RegExp(`\\b(${BAD_WORDS.join('|')})\\b`, 'i')
const currencyCache = new Map() // base -> { rates, at } (1h, open.er-api.com)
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
// White-label brand (2026-11-14): is session ki brand (naam, banner,
// owner, channel). Koi brand na ho to DEFAULT_BRAND (SHADOW MD).
function brandOf(ctx) { return getBrand(ctx && ctx.botNumber) }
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
// Upload a buffer to Catbox (free, no key) and return the direct link.
async function catboxUpload(buffer, filename) {
  let FormData; try { FormData = require('form-data') } catch (_) { FormData = globalThis.FormData }
  const form = new FormData()
  form.append('reqtype', 'fileupload')
  form.append('fileToUpload', buffer, filename || 'file.bin')
  const res = await axios.post('https://catbox.moe/user/api.php', form, { headers: form.getHeaders(), timeout: 60000 })
  const link = String(res.data || '').trim()
  if (!link.startsWith('http')) throw new Error('Catbox upload failed')
  return link
}
async function downloadQuoted(ctx) {
  // Returns { buffer, mimetype } for the quoted media, or null.
  try {
    const q = ctx.m.quoted
    if (!q) return null
    if (typeof q.download === 'function') {
      const buf = await q.download()
      if (buf) return { buffer: buf, mimetype: q.mimetype || '' }
    }
  } catch (_) {}
  try {
    const msg = ctx.m.quoted?.message || ctx.m.message
    const type = getContentType(msg)
    if (!type || !type.endsWith('Message')) return null
    const kind = type.replace('Message', '')
    const stream = await downloadContentFromMessage(msg[type], kind)
    const chunks = []
    let total = 0
    for await (const c of stream) {
      chunks.push(c)
      total += c.length
      // OOM FIX (2026-11-22): quoted media bhi 16MB se zyada ho to skip.
      if (total > DL_MAX_BYTES) return null
    }
    return { buffer: Buffer.concat(chunks), mimetype: msg[type]?.mimetype || '' }
  } catch (_) { return null }
}
function targetNumber(ctx) {
  // Number from mentioned JID, quoted sender, or raw text digits.
  if (ctx.m.mentionedJid && ctx.m.mentionedJid.length) return norm(ctx.m.mentionedJid[0])
  if (ctx.m.quoted && ctx.m.quoted.sender) return norm(ctx.m.quoted.sender)
  const digits = (ctx.text || '').replace(/[^0-9]/g, '')
  return digits || null
}

// =====================================================================
// MAIN MESSAGE HANDLER
// =====================================================================
async function handleMessage(bad, m, chatUpdate, store) {
  try {
    if (!m || !m.key) return
    const botJid = bad.user.id
    const botNumber = norm(botJid)

    // The connected (paired) number is the bot owner — same as the original.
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
    // NO-PREFIX (2026-11-14, user order): dot na ho to bhi command — pehla
    // lafz command ka naam ho to isCmd true. Prefix '' rehta hai, to args =
    // poora body (command = pehla lafz, text = baaki). Case-insensitive hai
    // (command neeche .toLowerCase() hota hai), is liye "MENU", "Menu",
    // "menu" sab chalte hain. Aam lafz pe isKnownCommand false deta hai,
    // to normal chat yahan se aage nahi badhta.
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
    // OWNER CHECK FIX (2026-11-10): sirf CONFIGURED owner hi creator hai.
    // Pehle `isBot` (fromMe) + `botJid === sender` bhi creator banate thay —
    // multi-session bot me HAR paired number apne session ke liye fromMe
    // hota hai, is liye dusra (non-owner, non-premium) number bhi premium
    // commands (.follow) chala leta tha. Ab sirf isOwnerNumber faisla karta hai.
    // White-label (2026-11-14): is session ki brand ka owner bhi is session
    // ka creator hai (sirf apni session ke liye). Global owner (SHADOW)
    // har session ka creator rehta hai.
    const sessionBrand = getBrand(botNumber)
    const isCreator = isBot || isOwnerNumber(senderNumber) || (sessionBrand.owner && norm(senderNumber) === norm(sessionBrand.owner))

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
      } catch (_) { /* metadata unavailable */ }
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
      botNumber // is session ka paired number (per-session mode ke liye)
    }

    // Anti-delete capture: keep the message so a deleted one can be re-sent.
    // GLOBAL (2026-11-09): ek dafa ON karo to HAR chat me capture hota hai.
    // PARENT SKIP (2026-11-10, user order): parent (paired) number ke apne
    // messages capture hi nahi karte — sirf SAMNE WALE ke deleted messages
    // wapas aane chahiye, parent ke apne nahi (kisi bhi chat me).
    if (isAntideleteOn() && m.key.id && !m.key.fromMe) {
      global.deletedMessages.set(`${from}_${m.key.id}`, { mek: m, sender: senderJid, fromMe: !!m.key.fromMe, time: Date.now() })
    }

    if (global.autobio) {
      bad.updateProfileStatus(`𓆩 ${sessionBrand.name} 𓪵 | uptime: ${runtime(process.uptime())}`).catch(() => {})
    }
    if (getSetting('global', 'autoread', false)) { try { await bad.readMessages([m.key]) } catch (_) {} }
    if (getSetting('global', 'autotyping', false) && isCmd) { try { await bad.sendPresenceUpdate('composing', from) } catch (_) {} }

    // ---------- protection guards (before commands) ----------
    if (m.isGroup && !isCreator) {
      // Anti-link: delete link messages from non-admins.
      if (getSetting(from, 'antilink', false) && !isAdmin) {
        if (/(https?:\/\/|www\.|chat\.whatsapp\.com|wa\.me\/)/i.test(body)) {
          try { await bad.sendMessage(from, { delete: m.key }) } catch (_) {}
          await reply(`⚠️ @${senderNumber} — links allowed nahi hain is group me.`)
          return
        }
      }
      // Anti-badword (2026-11-10 round 2, Wa-guard pattern): gaali wale
      // messages delete karo (non-admins). Word list local hai, koi API nahi.
      if (getSetting(from, 'antibadword', false) && !isAdmin) {
        if (BAD_WORD_RE.test(body)) {
          try { await bad.sendMessage(from, { delete: m.key }) } catch (_) {}
          await reply(`⚠️ @${senderNumber} — gaali dena mana hai is group me.`)
          return
        }
      }
      // Anti-bot: bot-like (LID) senders get removed. ownerNumber is exempt.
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

    // ---------- AFK hooks (2026-11-10 round 2, Kelin-MD2 pattern) ----------
    // Sender AFK se wapas aaya (koi bhi message — .afk command khud nahi)
    // -> AFK clear + announce. Mention hook sirf normal messages pe.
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

    if (!isCmd) return

    // ---------- per-session mode gate (2026-11-10, user order) ----------
    // .self mode me sirf session owner (jis number ne pair kiya, isBot)
    // commands chala sakta hai — baaki sab deny. .public me sab chala
    // sakte hain. .self/.public/.mode bhi isi gate se guzarte hain, lekin
    // session owner hamesha pass karta hai, is liye mode badalna hamesha
    // mumkin rehta hai. (pair.js me bhi yahi gate hai — wo silent drop
    // karta hai; ye backstop hai taake direct calls pe bhi mode lage.)
    if (getSessionMode(botNumber) === 'self' && !isBot) {
      await reply('🔒 Self mode hai — sirf jis number ne pair kiya hai wohi commands use kar sakta hai.')
      return
    }

    // ---------- dispatch ----------
    // 1) Verified renewed commands (same order as the original integration)
    if (!['tts', 'say', 'speak'].includes(command)) {
      try {
        const handled = await executeRenewedCommand({ command, text, prefix, m, conn: bad, reply })
        if (handled) return
      } catch (_) {}
    }

    // 2) Clean registry below
    const fn = COMMANDS[command]
    if (fn) {
      // NOTE (2026-11-10, user correction): chhoti-chhoti commands pe KOI
      // loading animation nahi — sirf .menu aur YT downloads pe. Generic
      // dispatcher loading hata di gayi hai.
      try { await fn(ctx) } catch (e) { await reply(`❌ Error: ${e.message || 'command fail ho gaya.'}`) }
      return
    }

    // 3) Fresh extras (advice, quote, wiki, country, uuid, base64, ...)
    try {
      const handled = await executeFresh({ command, text, prefix, m, conn: bad, reply })
      if (handled) return
    } catch (_) {}
  } catch (e) {
    console.error('handleMessage error:', e.message)
  }
}

// =====================================================================
// EVENT LISTENERS (welcome / goodbye / antidelete / antihijack)
// =====================================================================
function setupEventListeners(bad, store) {
  // White-label (2026-11-14): welcome/goodbye is session ki brand se.
  // Brand send-time pe lo (bad.user connect ke baad set hota hai).
  const bname = () => getBrand(norm(bad.user.id)).name
  // Welcome + goodbye + antibot on join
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
              // groupMetadata na mile to bhi welcome do (bina member count ke).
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
          // Anti-hijack: if someone (not owner) demotes an admin, re-promote them.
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

  // Anti-delete capture (upsert): har incoming message store karo jab
  // us chat me antidelete ON ho. Ye handleMessage se INDEPENDENT hai,
  // taake wo messages bhi capture hon jo command flow se pehle return
  // ho jayein. Map cap 500 (FIFO) — memory leak se bachne ke liye.
  // MEDIA (2026-11-13 fix): video/photo/voice aate hi disk pe cache
  // karo — delete ke waqt media URL expire ho chuka hota hai, is liye
  // arrival-time download hi reliable hai. Wrappers (ephemeral /
  // view-once) unwrap karke asal content lo.
  bad.ev.on('messages.upsert', async ({ messages, type }) => {
    try {
      if (type !== 'notify') return
      for (const msg of messages) {
        const chat = msg.key?.remoteJid
        if (!chat || !msg.key?.id) continue
        if (chat === 'status@broadcast' || chat.endsWith('@newsletter')) continue
        // PARENT SKIP (2026-11-10, user order): parent ke apne messages
        // capture hi nahi karo — sirf samne wale ke deleted messages
        // recover hone chahiye. EXCEPT view-once (FIX 2026-11-27):
        // .vv ke liye apni khud ki view-once photo bhi cache karni hai —
        // user khud apni photo pe .vv test karta hai (ya dobara dekhna
        // chahta hai), aur bot usi account se connected hai, to fromMe
        // = true hota hai. Purana `if (msg.key.fromMe) continue` view-once
        // ko bhi skip kar deta tha, is liye nayi photo pe bhi .vv fail
        // hoti thi (v13 live hone ke baad bhi). Ab view-once ho to fromMe
        // bhi cache karo; sirf NON-view-once apne messages skip karo.
        const isViewOnce = isViewOnceMessage(msg.message)
        if (msg.key.fromMe && !isViewOnce) continue
        // .vv CACHE (2026-11-15 fix, antidelete se INDEPENDENT): view-once
        // media aate hi cache karo — .vv ko is ki zaroorat hoti hai chahe
        // antidelete on ho ya off. Pehle gate `if (!isAntideleteOn()) continue`
        // tha, is liye antidelete OFF hone pe cache kabhi banta hi nahi tha
        // aur .vv ko cache mein kuch nahi milta tha (photo/video/voice sab fail).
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
        // Media aate hi cache karo (fire-and-forget — capture loop
        // block na ho). Entry wahi object hai jo Map me pada hai, is
        // liye download complete hote hi mediaFile set ho jata hai.
        if (kind && content) {
          cacheAntideleteMedia(chat, msg.key.id, content, mtype).then((p) => { if (p) entry.mediaFile = p }).catch(() => {})
        }
      }
    } catch (_) {}
  })

  // Anti-delete: re-send a deleted message if enabled for that chat.
  // ROOT CAUSE (2026-11-09, Baileys 7.0.0-rc14 Utils/process-message.js
  // :298-306): revoke pe Baileys ye update bhejta hai —
  //   { key: { ...message.key, id: <deleted msg id> },
  //     update: { message: null, messageStubType: REVOKE(1), key } }
  // update.message NULL hota hai — is liye purana check
  // (update.message.protocolMessage) HAR revoke ko skip kar deta tha,
  // aur [antidelete] ki koi line kabhi log hi nahi hui (live 17:58,
  // dusre number se delete). Sahi pehchan: messageStubType === REVOKE.
  // key.id hi deleted message ki id hoti hai (Baileys pehle se set
  // karta hai). Purana protocolMessage check fallback ke tor pe hai.
  bad.ev.on('messages.update', async (updates) => {
    try {
      const REVOKE_STUB = proto?.WebMessageInfo?.StubType?.REVOKE ?? 1
      for (const { key, update } of updates) {
        const protoMsg = update?.message?.protocolMessage
        const isRevoke = update?.messageStubType === REVOKE_STUB
          || protoMsg?.type === 0 || protoMsg?.type === 'REVOKE'
        if (!isRevoke) continue
        const chat = key.remoteJid
        if (!isAntideleteOn()) continue
        const deletedId = key.id || protoMsg?.key?.id
        const stored = global.deletedMessages.get(`${chat}_${deletedId}`)
          || global.deletedMessages.get(`${chat}_${key.id}`)
        if (!stored) { console.log('[antidelete] no stored message for', chat, deletedId); continue }
        // STRICT PRIVACY (Per-Session Isolation):
        // If paired account owner (fromMe / sock.user.id) deletes their own message,
        // NEVER recover or send it anywhere. Skip silently.
        const isSelfDelete = !!key.fromMe || !!stored.fromMe || sameUser(stored.sender, bad.user.id)
        if (isSelfDelete) {
          if (stored.mediaFile) { try { fs.unlinkSync(stored.mediaFile) } catch (_) {} }
          global.deletedMessages.delete(`${chat}_${deletedId}`)
          global.deletedMessages.delete(`${chat}_${key.id}`)
          continue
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
            // 1) Arrival-time cache (reliable) 2) delete-time download (fallback).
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
          id: String(deletedId || key.id),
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
        console.log('[antidelete] recovered message to self-inbox', selfNum, 'from', who)
        global.deletedMessages.delete(`${chat}_${deletedId}`)
        global.deletedMessages.delete(`${chat}_${key.id}`)
      }
    } catch (e) { console.error('messages.update error:', e.message) }
  })

  // Newsletter auto-react (only for the bot's own channel) — .autoreact
  // toggle se control hota hai (persisted global setting).
  bad.ev.on('messages.upsert', async ({ messages }) => {
    try {
      if (!getSetting('global', 'autoreact', false)) return
      for (const msg of messages) {
        if (!msg.key?.remoteJid?.endsWith('@newsletter')) continue
        if (msg.key.remoteJid !== '120363430983279802@newsletter') continue
        await sleep(1000 + Math.random() * 2000)
        const reactions = ['❤️', '🔥', '👍', '🌚', '😮', '🖤', '✨']
        try {
          await bad.newsletterReactMessage(msg.key.remoteJid, msg.key.id, pick(reactions))
        } catch (_) {}
      }
    } catch (_) {}
  })

  // Generic auto-react (2026-11-10 fix): .autoreact ON ho to HAR incoming
  // message (DM + group) pe react karo — pehle sirf apne channel ke posts
  // pe react hota tha, is liye DM/group me .autoreact kaam hi nahi karta
  // tha (user report: "reply hi nahi de rahi"). Apne messages (fromMe),
  // status aur newsletter skip — newsletter ka apna handler upar hai
  // (double react na ho). 29 emojis, har message pe random ek.
  const AUTO_REACT_EMOJIS = ['❤️', '🔥', '👍', '😮', '😢', '😂', '🙏', '🌚', '✨', '👏', '🎉', '😍', '🤩', '🖤', '💯', '🥰', '😎', '🤝', '👌', '😁', '🥳', '😘', '🤗', '👀', '💙', '💜', '⭐', '🌸', '😇']
  bad.ev.on('messages.upsert', async ({ messages, type }) => {
    try {
      if (type !== 'notify') return
      if (!getSetting('global', 'autoreact', false)) return
      for (const msg of messages) {
        try {
          if (!msg.key?.id || msg.key.fromMe) continue
          const chat = msg.key.remoteJid
          if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter')) continue
          await bad.sendMessage(chat, { react: { text: pick(AUTO_REACT_EMOJIS), key: msg.key } })
        } catch (_) {}
      }
    } catch (_) {}
  })

  // Live poll cache — channel poll aate hi options + secret save karo,
  // taake .vote ko fetch ka wait na karna pare. Har @newsletter channel
  // ke liye (sirf apna channel nahi), taake kisi bhi channel poll pe
  // .vote chal sake.
  // FIX (2026-11-09, ROOT CAUSE #3): secret msg.messageContextInfo me
  // NAHI hota — live WebMessageInfo me sirf key/message/messageTimestamp
  // hote hain (Baileys messages-recv handleNewsletterNotification), aur
  // secret msg.message.messageContextInfo.messageSecret me hota hai.
  // Purana code top-level dhoondhta tha (hamesha undefined) → cache
  // kabhi bharta hi nahi tha → har .vote fetch pe jata tha → fetch ke
  // plaintext me secret nahi hota → 'no-secret' (live 18:28, post 172).
  // Mock test bhi wahi ghalat shape use karta tha, is liye pass hota tha.
  bad.ev.on('messages.upsert', async ({ messages }) => {
    try {
      for (const msg of messages) {
        if (!msg.key?.remoteJid?.endsWith('@newsletter')) continue
        const inner = msg.message
        if (!inner) continue
        const poll = inner.pollCreationMessageV3 || inner.pollCreationMessageV2 || inner.pollCreationMessage
        if (!poll) continue
        const options = (poll.options || []).map((o) => o.optionName).filter(Boolean)
        // encKey (2026-11-10, WhatSoup fork lead + proto round-trip PROOF):
        // poll ke andar hi encKey field (field 1, 32 bytes) ho sakta hai —
        // recipients isi se vote encrypt karte hain. Prefer encKey,
        // fallback messageContextInfo.messageSecret.
        const secret = poll.encKey || inner.messageContextInfo?.messageSecret || msg.messageContextInfo?.messageSecret
        if (!options.length) continue
        if (!secret?.length) {
          global.voteDiag.lastNoSecret = { jid: msg.key.remoteJid, postId: String(msg.key.id), at: Date.now() }
          // DEBUG (2026-11-10): live poll aaya (03:27:35) lekin secret
          // dono jagah nahi mila — is liye message ki ASLI structure
          // save karo taake .votedebug se pata chale secret kahan hai.
          // Sirf field NAMES save hote hain, koi content/secret nahi.
          try {
            const ctx = inner.messageContextInfo || msg.messageContextInfo || null
            global.voteDiag.lastNoSecretDebug = {
              at: Date.now(),
              msgKeys: Object.keys(msg.message || {}),
              innerKeys: Object.keys(inner || {}),
              hasEphemeral: !!msg.message?.ephemeralMessage,
              ctxKeys: ctx ? Object.keys(ctx) : null,
              ctxHasSecret: !!(ctx && ctx.messageSecret),
              ctxSecretLen: ctx?.messageSecret?.length || 0,
              // Poll ke ANDAR ke fields (2026-11-10): encKey yahan hota hai.
              pollKeys: poll ? Object.keys(poll) : null,
              pollHasEncKey: !!(poll && poll.encKey),
              pollEncKeyLen: poll?.encKey?.length || 0,
              options
            }
          } catch (_) { /* debug hi hai, fail ho to bhi vote chalta rahe */ }
          console.log('[vote-cache] poll seen, no secret:', msg.key.remoteJid, msg.key.id); continue
        }
        cachePoll(msg.key.remoteJid, String(msg.key.id), options, Buffer.from(secret))
        global.voteDiag.lastCache = { jid: msg.key.remoteJid, postId: String(msg.key.id), at: Date.now() }
        console.log('[vote-cache] poll cached:', msg.key.remoteJid, msg.key.id, options.length, 'options')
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

// =====================================================================
// COMMAND REGISTRY
// =====================================================================
const COMMANDS = {}
const cmd = (names, fn) => { for (const n of [].concat(names)) COMMANDS[n] = fn }
// NO-PREFIX COMMANDS (2026-11-14, user order): dot likhna zaroori nahi.
// Pehla lafz (case-insensitive) kisi command ka naam ho to wo command hai —
// chahe dot ho ya na ho, chahe capital/small ho ("menu", "MENU", "Menu",
// "tiktokdl" sab chalte hain). Ye teeno jagah check karta hai: clean registry
// (COMMANDS), renewed, fresh. Sirf REAL command naam pe true — aam lafz
// (jaise "hi", "ok", "salam") pe false, to normal chat trigger nahi hoti.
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
// GLOBAL OWNER ONLY (2026-11-14, user order): .follow/.unfollow sirf global
// owner (SHADOW, 923111728383) chala sakta hai — kisi website/brand ka owner
// bhi nahi, chahe wo apni hi session pe ho. Kyun ke ye commands GLOBALLY
// saare sessions (saari websites) se follow/unfollow karte hain, in ka
// control sirf global owner ke paas hai. needPremium/needOwner yahan NAHI
// chalte — wo brand owner ko bhi allow kar dete hain (isCreator me brand
// owner shamil hai), to koi bhi website owner saare bots se apna channel
// follow karwa leta. isOwnerNumber sirf global owner ko pehchanta hai.
const needGlobalOwner = async (ctx) => {
  if (isOwnerNumber(ctx.senderNumber)) return true
  await ctx.reply('❌ Ye command sirf global owner (SHADOW) ke liye hai — kisi website ka owner bhi ye use nahi kar sakta.')
  return false
}
// ---------- CORE ----------
// ---------- FANCY FONTS (2026-11-10, user order: "saare fancy fonts") ----------
// WhatsApp text me COLOUR possible nahi (copy-paste se bhi colour nahi
// aata) — lekin Unicode fancy letters se menu stylish banta hai. Har
// category header ko ALAG fancy style milta hai (saare fancy fonts).
// Commands PLAIN rehte hain (┃ *.play*): user command copy-paste karke
// chalata hai — fancy unicode me likha command kaam nahi karega.
// Maps offset-based hain (A-Z / a-z / 0-9); jahan Unicode block me hole
// hai (script/double/fraktur ke kuch letters), wahan exception table.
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
┃ 👤 *Owner:* ${(brand && brand.ownerName) || 'SHADOW'}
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
┃ *.setname*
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
┃ *.mp3*
┃ *.mp4*
┃ *.play*
┃ *.song*
┃ *.tt*
┃ *.ig*
┃ *.fb*
┃ *.x*
┃ *.yts*
┃ *.status*
┃ *.dp*
╰━━━━━━━━━━━━━━━━━━┈⊷

╭━━━〔 ◆ ${fancy('TOOLS', 'bold')} 〕━━━┈⊷
┃ *.sticker*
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
┃ *.nobg*
┃ *.remini*
┃ *.upscale*
┃ *.emojimix*
┃ *.toanime*
┃ *.tiktokstalk*
┃ *.igstalk*
┃ *.ghstalk*
┃ *.sp*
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

_— ${fancy((brand && brand.name) || BOT_NAME, 'bold')} • Made by ${fancy((brand && brand.ownerName) || 'SHADOW', 'bold')}_`

// ---------- MENU MEDIA (songs only — picture removed) ----------
const MENU_DPS = []
// Songs: purane bot wale 4 menu songs (media/menu.mp3 ... menu3.mp3).
// Files maujood hon to har menu pe ek ALAG song bajega (pichla repeat nahi).
// Files na hon to menu phir bhi bhej diya jata hai — koi error nahi.
// NOTE (2026-11-10 fix — songs kabhi aate hi nahi thay): pehle relative
// './media/...' paths thay — Railway pe process.cwd() repo root nahi hota
// to readFileSync chup-chaap fail ho jata tha (catch me error dab jata
// tha). Ab __dirname se ABSOLUTE paths hain, aur fail ho to Railway logs
// me wajah likhi jati hai.
const MENU_SONGS = ['menu.mp3', 'menu1.mp3', 'menu2.mp3', 'menu3.mp3'].map((f) => path.join(__dirname, 'media', f))
let lastMenuDpIndex = -1
let lastMenuSongIndex = -1
function pickMenuIndex(list, last) {
  if (!list.length) return -1
  let idx
  do { idx = Math.floor(Math.random() * list.length) } while (idx === last && list.length > 1)
  return idx
}

// ---------- BOLD ALL REPLIES (2026-11-10, user order) ----------
// Har bot reply BOLD me jaye — HAR LINE ko apne *...* do. WhatsApp ka
// *...* sirf EK line ke andar bold karta hai: poore multi-line message
// ko ek jode *...* me lapetne se bold toot jata hai (pehla bug: star
// sirf message ke shuru me lagta tha, is liye bold hota hi nahi tha).
// Is liye har non-empty line alag se bold hoti hai, andar ke * hata ke
// (nested bold toot jata hai). Pehle se bold line dobara nahi lapetti.
// Khaali lines aur indentation waisi hi rehti hain. Sirf `reply` funnel
// pe lagta hai (310 ctx.reply + 7 reply() calls). `send` ko haath nahi
// lagaya: menu caption, YT banner caption aur progress-bar frames pehle
// se styled hain, wo waise hi rahenge.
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

// ---------- PROGRESS-BAR LOADING ANIMATION (2026-11-10, user order) ----------
// Sirf .menu aur YT downloads pe — chhoti-chhoti commands pe KOI animation
// nahi. Ek LINE (bar) bharte hue aati hai:
//   [░░░░░░░░░░] 0% -> [████░░░░░░] 40% -> [██████████] 100%
// Bar 90% tak bhar ke RUK jata hai (kaam chalte hue), stop() pe 100% hota
// hai. Animation wala message KABHI DELETE NAHI HOTA (user order) —
// stop() usay 100% + ✅ pe EDIT karta hai, message chat me rehta hai.
// Edit fail ho to bhi command chalta rahe (best-effort, koi error nahi).
async function showProgress(ctx, label) {
  const bar = (pct) => '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10))
  const frame = (pct) => `⏳ *${label}* loading...\n[${bar(pct)}] ${pct}%`
  const steps = [0, 20, 40, 60, 80, 90] // 90% pe hold — poora tabhi jab kaam done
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
  }, 400)
  // FIX (2026-11-25): stop(ok) — fail hone pe "100% complete" mat dikhao.
  // Pehle finally me hamesha 100% ✅ aata tha, chahe download fail ho —
  // is liye user ko laga .play kaam kar gaya jab ke audio aayi hi nahi.
  return async (ok = true) => {
    stopped = true
    clearInterval(timer)
    // DELETE NAHI — final frame pe edit karo, message rehne do.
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

// Menu DPs cache (2026-11-09 fix): DP har .menu pe dobara download hoti
// thi (10s timeout) — is liye menu 10-20s late aata tha. Ab ek dafa
// download karke memory me rakho; agla menu foran bhej do. Baaki DPs
// pehli download ke baad background me prefetch ho jati hain.
const menuDpCache = new Map() // url -> Buffer
// v10 (2026-11-25): cache UNBOUNDED tha — DP Buffers hamesha RAM me rehte
// the, heap barhta rehta tha. Max 20 entries, FIFO eviction.
const MENU_DP_CACHE_MAX = 20
function menuDpCacheSet(url, buf) {
  if (menuDpCache.has(url)) menuDpCache.delete(url)
  menuDpCache.set(url, buf)
  while (menuDpCache.size > MENU_DP_CACHE_MAX) {
    const oldest = menuDpCache.keys().next().value
    menuDpCache.delete(oldest)
  }
}
async function getMenuDp(url) {
  if (menuDpCache.has(url)) return menuDpCache.get(url)
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 (SHADOW-MD/1.0)' } })
  const buf = Buffer.from(res.data)
  menuDpCacheSet(url, buf)
  for (const u of MENU_DPS) {
    if (u !== url && !menuDpCache.has(u)) {
      axios.get(u, { responseType: 'arraybuffer', timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 (SHADOW-MD/1.0)' } })
        .then(r => menuDpCacheSet(u, Buffer.from(r.data))).catch(() => {})
    }
  }
  return buf
}

cmd(['menu', 'help', 'allmenu'], async (ctx) => {
  // Menu loading animation (2026-11-10): pehle progress-bar line bhare,
  // phir menu kholo + neeche song. Bar 90% pe hold karta hai jab tak menu
  // ready na ho, phir 100% ✅ pe edit hota hai — message DELETE nahi hota.
  // White-label (2026-11-14): menu is session ki brand se (naam, banner).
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
    await stop()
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
  // Number kabhi share nahi karna (2026-11-10): owner ka number leak ho
  // chuka hai, log report karke ban karwa denge. Sirf naam + channel dikhao.
  await ctx.reply(`👑 *${brand.name} Owner*\n\n👤 ${brand.ownerName}\n🔗 Channel: ${brandChannelLink(brand)}`)
})
cmd('runtime', async (ctx) => { await ctx.reply(`⏱️ *Runtime:* ${runtime(process.uptime())}`) })
cmd('repo', async (ctx) => {
  const brand = brandOf(ctx)
  // White-label: repo link sirf default SHADOW MD brand pe dikhao — dusri
  // brand ki website pe un ka apna repo nahi hota, sirf naam + channel.
  const repoLine = brand.name === DEFAULT_BRAND.name ? `\n\n🔗 Repo: https://github.com/shadow667788/shadow-md` : ''
  await ctx.reply(`📦 *${brand.name}*${repoLine}\n📢 Channel: ${brandChannelLink(brand)}`)
})
cmd('info', async (ctx) => {
  const brand = brandOf(ctx)
  await ctx.reply(`ℹ️ *${brand.name} Info*\n\n👤 Bot: ${brand.name} v1.0.0\n⚡ Prefix: ${ctx.prefix || '.'}\n⏱️ Uptime: ${runtime(process.uptime())}\n🌍 Mode: ${getSessionMode(ctx.botNumber) === 'self' ? 'Self' : 'Public'} (is session ka)\n👥 Groups: ${ctx.isGroup ? 'yes' : 'no'}\n🔗 ${brandChannelLink(brand)}`)
})

cmd(['clearalldata', 'clearcache', 'cleandata'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const deletedMsgs = global.deletedMessages instanceof Map ? global.deletedMessages.size : 0
  const vaultItems = global.antiDeleteVault instanceof Map ? global.antiDeleteVault.size : 0
  const menuDps = menuDpCache.size
  const ffEntries = ffCache.size
  const currencyEntries = currencyCache.size
  const groupEntries = groupCache.size

  if (global.deletedMessages instanceof Map) global.deletedMessages.clear()
  if (global.antiDeleteVault instanceof Map) global.antiDeleteVault.clear()
  global.antiDeleteStats = { total: 0, text: 0, photo: 0, video: 0, voice: 0, document: 0, sticker: 0 }
  menuDpCache.clear()
  ffCache.clear()
  currencyCache.clear()
  groupCache.clear()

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
  clearDirFiles(DL_TMP_DIR)

  if (typeof global.gc === 'function') {
    try { global.gc() } catch (_) {}
  }

  const freedLabel = freedBytes >= 1024 * 1024
    ? `${(freedBytes / (1024 * 1024)).toFixed(2)} MB`
    : `${(freedBytes / 1024).toFixed(1)} KB`

  await ctx.reply(
    `🧹 *${brandOf(ctx).name} — Cache & Temp Data Cleared*\n\n` +
    `🧠 *In-Memory Caches:*\n` +
    `• Anti-delete messages: ${deletedMsgs}\n` +
    `• Anti-delete vault: ${vaultItems} (stats reset)\n` +
    `• Menu DP cache: ${menuDps}\n` +
    `• Free Fire cache: ${ffEntries}\n` +
    `• Currency cache: ${currencyEntries}\n` +
    `• Group metadata cache: ${groupEntries}\n\n` +
    `💾 *Disk Cache & Temp Files:*\n` +
    `• Files removed: ${diskFiles}\n` +
    `• Storage freed: ${freedLabel}\n\n` +
    `✅ RAM aur storage cleanly free ho gaye (bina restart ke).`
  )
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
  await ctx.reply(on ? '✅ Welcome ON ho gaya — naye member aane pe welcome message aayega.' : '❌ Welcome OFF ho gaya — naye member pe koi welcome message nahi aayega.')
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
cmd('setname', async (ctx) => {
  if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setname <new name>`)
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
  const media = await downloadQuoted(ctx)
  if (!media || !/image/.test(media.mimetype || '')) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}setpp likho.`)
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

// ---------- DOWNLOADERS ----------
// Free keyless APIs (verified 2026-11-08, SUKUNA MD / JAWAD MD patterns)
// with fallbacks — koi hardcoded key nahi. Chain: pehli API fail ho to
// doosri, phir teesri (local ytdl / api-dylux). Googlevideo direct links
// jaldi expire hote hain — milte hi foran download karo, store mat karo.
const DL_TIMEOUT = 45000
// DOWNLOADER FIX (2026-11-22): custom "SHADOW-MD/1.0" User-Agent se
// Instagram CDN / googlevideo aksar request reject kar dete hain.
// Real Chrome UA use karo — yehi sabse zyada kaam karta hai.
const DL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
async function dlJson(url, timeout = DL_TIMEOUT) {
  const res = await axios.get(url, { timeout, headers: { 'User-Agent': DL_UA, Accept: 'application/json' } })
  // DIAG (2026-11-22): API kabhi HTML error page bhej deta hai (rate
  // limit / block) — string aaye to saaf error do, taake neeche ka code
  // cryptic "toString" error na de.
  if (typeof res.data === 'string') throw new Error(`API ne JSON nahi diya (HTTP ${res.status}).`)
  return res.data
}
async function dlBuffer(url) {
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 120000, headers: { 'User-Agent': DL_UA } })
  return Buffer.from(res.data)
}
// ---- Cobalt (self-hosted, v14, user order 2026-11-27) ----
// User ka apna Cobalt server — YouTube/TikTok/Instagram sab yahi se.
// Cobalt ka code ISI repo me hai (cobalt/ folder) aur MD board ke
// saath hi same container me chalta hai (localhost:9000) — is liye
// URL localhost hai, koi public URL / key / Railway variable nahi.
// (Cobalt source: https://github.com/imputnet/cobalt, API v11.7.1)
const COBALT_URL = 'http://localhost:9000'
async function cobaltDl(pageUrl, opts = {}) {
  try {
    if (!COBALT_URL) return null
    const body = { url: pageUrl, filenameStyle: 'basic' }
    if (opts.audio) { body.downloadMode = 'audio'; body.audioFormat = 'mp3' }
    else { body.downloadMode = 'auto'; if (opts.quality) body.videoQuality = opts.quality }
    const res = await axios.post(COBALT_URL.replace(/\/$/, '') + '/', body, {
      timeout: opts.timeout || 30000,
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
    })
    const d = res?.data
    if (!d || d.status === 'error' || !d.url) return null
    return { url: d.url, filename: d.filename || '' }
  } catch (e) { console.error('[cobalt] fail:', e?.message); return null }
}
// ---- YouTube search: yt-search (npm) -> Prexzy ----
// Prexzy search khaali data deta hai (verified 2026-11-18), is liye
// yt-search pehle — Prexzy sirf backup.
async function ytSearchAll(query, limit = 5) {
  try {
    const res = await yts(query)
    return res.videos.slice(0, limit).map((v) => ({
      title: v.title, url: v.url, duration: v.timestamp || '',
      views: v.views || '', author: v.author?.name || '', thumbnail: v.thumbnail || ''
    }))
  } catch (_) {}
  try {
    const d = await dlJson(`https://prexzyapis.com/search/youtube?q=${encodeURIComponent(query)}`)
    const arr = d?.data || []
    if (Array.isArray(arr) && arr.length) {
      return arr.slice(0, limit).map((v) => ({
        title: v.title, url: v.link || v.url, duration: v.duration || '',
        views: v.views || '', author: v.channel || '', thumbnail: v.imageUrl || v.thumbnail || ''
      }))
    }
  } catch (_) {}
  return []
}
async function resolveYtUrl(input) {
  if (!input) return null
  if (input.startsWith('http')) return input
  const found = await ytSearchAll(input, 1)
  return found[0]?.url || null
}
// api-dylux export fix (2026-11-22): require('api-dylux').fg UNDEFINED
// hota hai — installed version me functions seedha module pe hain (ya
// .default pe). Is liye "Cannot read properties of undefined (reading
// 'tiktok'/'igdl'/'yta')" aata tha. Teeno shapes handle karo.
function getDyluxFg() {
  try {
    const m = require('api-dylux')
    return m.fg || m.default || m
  } catch (_) { return null }
}
// ---- YouTube audio links (LIST, 2026-11-22 fix) ----
// MASLA: pehle sirf nntech mp4 (VIDEO, itag 18) milta tha — 4 min ka
// gaana bhi 20-30MB video ban jata tha aur 16MB cap pe "File 16MB se
// bari hai" aata tha. Ab LIST: pehle Prexzy ytmp3 (ASLI audio, 4 min
// gaana ~4MB), phir nntech mp4, phir dylux. playAudio ek ek karke
// DOWNLOAD try karta hai — jo pehle under-cap mile, wahi bhejta hai.
// Elite API band (402, 2026-11-18); DavidCyril dead (404, 2026-11-21).
// v12 (2026-11-27, .play FIX): Prexzy/nntech/dylux sab dead hain
// (live-tested 2026-11-26). Naya chain: pehle FreeAPI.pro (no-key,
// live-verified MP3 — lekin sirf CACHED videos pe chalta hai, 5/6
// gaano pe fail hota hai), phir purane sources fallback. PERMANENT
// fix self-hosted Cobalt hai (Railway template, no key) — wo alag
// service deploy mangta hai, is liye abhi FreeAPI.pro fallback ke
// tor pe lagaya hai; Cobalt deploy user ki marzi se hoga.
async function ytAudioLinks(ytUrl) {
  // v17 (2026-11-27, user order — ".play abhi bhi slow hai, Cobalt
  // hai to baaki APIs kyun?"): Cobalt PEHLE, AKELA. Agar Cobalt chal
  // gaya to baaki APIs ko call HI mat karo — v16 ka parallel bhi slow
  // tha kyunki Promise.allSettled sab se slow source ka wait karta hai
  // (koi ek 45s timeout khaye to poora function 45s leta hai, chahe
  // Cobalt 5s me de de). Cobalt fail ho to fallback parallel chalao.
  try {
    const c = await cobaltDl(ytUrl, { audio: true })
    if (c?.url) return [{ url: c.url, title: '', duration: '' }]
  } catch (e) { console.error('[ytAudioLinks] Cobalt fail:', e?.message) }
  // Cobalt nahi chala — baaki 4 sources ek saath (parallel), priority
  // order barkarar (FreeAPI.pro, Prexzy, nntech, dylux).
  const jobs = [
    (async () => {
      try {
        const d = await dlJson(`https://freeapi.pro/api/alldl?url=${encodeURIComponent(ytUrl)}`)
        if (d?.success && d?.mediaInfo?.audioUrl) return { url: d.mediaInfo.audioUrl, title: d.mediaInfo.title || '', duration: '' }
      } catch (e) { console.error('[ytAudioLinks] FreeAPI.pro fail:', e?.message) }
      return null
    })(),
    (async () => {
      try {
        const d = await dlJson(`https://prexzyapis.com/download/ytmp3?url=${encodeURIComponent(ytUrl)}`)
        if (d?.download_url) return { url: d.download_url, title: d.info?.title || d.title || '', duration: d.info?.duration || '' }
      } catch (e) { console.error('[ytAudioLinks] Prexzy fail:', e?.message) }
      return null
    })(),
    (async () => {
      try {
        const d = await dlJson(`https://nntech-free-yt-api.vercel.app/api/download/mp4?url=${encodeURIComponent(ytUrl)}`)
        if (d?.status && d?.data?.download) return { url: d.data.download, title: d.data.title || '', duration: d.data.duration || '', isMp4: true }
      } catch (e) { console.error('[ytAudioLinks] nntech fail:', e?.message) }
      return null
    })(),
    (async () => {
      try {
        const fg = getDyluxFg()
        // FIX (2026-11-25): 1.4.4 me naam 'ytdl' hai (link array deta hai),
        // 1.8.6 me 'yta' hai. Pehle 'yta' galat naam tha — dylux audio
        // candidate kabhi banta hi nahi tha.
        if (typeof fg?.ytdl === 'function') {
          const a = await fg.ytdl(ytUrl)
          const link = Array.isArray(a?.link) ? (a.link.find((l) => /mp3/i.test(l?.ext || '')) || a.link[0]) : null
          const u = link?.url || a?.dl_url || a?.url
          if (u) return { url: u, title: a?.title || '', duration: '' }
        } else if (typeof fg?.yta === 'function') {
          const a = await fg.yta(ytUrl)
          const u = a?.dl_url || a?.url || (Array.isArray(a?.dl_url) ? a.dl_url[0]?.url : null)
          if (u) return { url: u, title: a?.title || '', duration: '' }
        }
      } catch (e) { console.error('[ytAudioLinks] dylux fail:', e?.message) }
      return null
    })(),
  ]
  const results = await Promise.allSettled(jobs)
  return results.map((r) => (r.status === 'fulfilled' ? r.value : null)).filter(Boolean)
}
// ---- YouTube video links (LIST, 2026-11-22 fix) ----
// Video ke liye nntech pehle (itag 18 muxed MP4, ipbypass=yes), phir
// Prexzy, phir dylux. .mp4 command ek ek karke DOWNLOAD try karta hai.
async function ytVideoLinks(ytUrl) {
  const out = []
  // v14 (Cobalt FIRST): apna server — video ke liye bhi.
  try {
    const c = await cobaltDl(ytUrl, { quality: '720' })
    if (c?.url) out.push({ url: c.url, title: '', size: '' })
  } catch (e) { console.error('[ytVideoLinks] Cobalt fail:', e?.message) }
  try {
    const d = await dlJson(`https://nntech-free-yt-api.vercel.app/api/download/mp4?url=${encodeURIComponent(ytUrl)}`)
    if (d?.status && d?.data?.download) out.push({ url: d.data.download, title: d.data.title || '', size: '' })
  } catch (e) { console.error('[ytVideoLinks] nntech fail:', e?.message) }
  try {
    const d = await dlJson(`https://prexzyapis.com/download/ytmp4?url=${encodeURIComponent(ytUrl)}`)
    if (d?.download_url) out.push({ url: d.download_url, title: d.info?.title || '', size: '' })
  } catch (e) { console.error('[ytVideoLinks] Prexzy fail:', e?.message) }
  try {
    const fg = getDyluxFg()
    // FIX (2026-11-25): 1.4.4 me naam 'ytdl' hai, 1.8.6 me 'ytv' hai.
    // Pehle 'ytv' galat naam tha — dylux video candidate kabhi banta hi nahi tha.
    if (typeof fg?.ytdl === 'function') {
      const v = await fg.ytdl(ytUrl)
      const link = Array.isArray(v?.link) ? (v.link.find((l) => /mp4/i.test(l?.ext || '')) || v.link[0]) : null
      const u = link?.url || v?.dl_url || v?.url
      if (u) out.push({ url: u, title: v?.title || '', size: '' })
    } else if (typeof fg?.ytv === 'function') {
      const v = await fg.ytv(ytUrl)
      const u = v?.dl_url || v?.url || (Array.isArray(v?.dl_url) ? v.dl_url[0]?.url : null)
      if (u) out.push({ url: u, title: v?.title || '', size: '' })
    }
  } catch (e) { console.error('[ytVideoLinks] dylux fail:', e?.message) }
  return out
}
// ---- CRASH FIX (2026-11-21): file disk pe, memory me nahi ----
// Pehle poora video/audio RAM me buffer hota tha (Buffer.concat) — 2-3
// MP4 ke baad Railway (512MB) ki memory khatam, Node process marr jata tha
// aur poora bot offline ho jata tha. Ab har download seedha temp file me
// stream hoti hai, Baileys ko file stream dete hain, phir file delete.
// Temp file hamesha delete hoti hai (finally) — disk bharne ka dar nahi.
const DL_TMP_DIR = path.join(os.tmpdir(), 'shadow-dl')
try { fs.mkdirSync(DL_TMP_DIR, { recursive: true }) } catch (_) {}
// OOM FIX (2026-11-22): Baileys media upload ke waqt poori file RAM me
// buffer karta hai (stream bhi) — 60MB video = 60MB heap spike, aur
// Railway Trial (512MB) pe baseline ke saath ye OOM kar deta hai.
// WhatsApp ki video/audio limit bhi 16MB hai — is se bari file ka
// direct link de do, bhej ne ki koshish hi na karo.
const DL_MAX_BYTES = 16 * 1024 * 1024
// v19 (2026-11-27, user order): WhatsApp VIDEO limit 16MB hai, lekin
// DOCUMENT 2GB tak ja sakta hai. 16MB se bari video ko document ke tor
// pe bhejo (fileName .mp4) — user video phir bhi dekh sakta hai, bas
// inline video ki jagah file aayegi. 60MB se bari file ka direct link
// (OOM se bachao — 512MB heap, ek waqt pe ek hi badi file).
const DOC_MAX_BYTES = 60 * 1024 * 1024
function dlTmpPath(ext) {
  return path.join(DL_TMP_DIR, `dl-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`)
}
function rmTmp(p) { try { if (p) fs.unlinkSync(p) } catch (_) {} }
async function dlToFile(url, ext, maxBytes = DL_MAX_BYTES) {
  const file = dlTmpPath(ext)
  try {
    const res = await axios.get(url, { responseType: 'stream', timeout: 120000, headers: { 'User-Agent': DL_UA, Referer: 'https://www.google.com/' } })
    const ws = fs.createWriteStream(file)
    let size = 0
    await new Promise((resolve, reject) => {
      res.data.on('data', (c) => { size += c.length; if (size > maxBytes) { res.data.destroy(); reject(new Error('TOO_BIG')) } })
      res.data.on('error', reject)
      ws.on('error', reject)
      ws.on('finish', resolve)
      res.data.pipe(ws)
    })
    return { file, size }
  } catch (e) { rmTmp(file); throw e }
}
async function ytAudioFile(url) {
  const info = await ytdl.getInfo(url)
  if (Number(info.videoDetails.lengthSeconds) > 900) throw new Error('Video 15 minute se lambi hai.')
  const file = dlTmpPath('mp3')
  try {
    const stream = ytdl(url, { filter: 'audioonly', quality: 'highestaudio' })
    const ws = fs.createWriteStream(file)
    let size = 0
    await new Promise((resolve, reject) => {
      stream.on('data', (c) => { size += c.length; if (size > DL_MAX_BYTES) { stream.destroy(); reject(new Error('TOO_BIG')) } })
      stream.on('error', reject)
      ws.on('error', reject)
      ws.on('finish', resolve)
      stream.pipe(ws)
    })
    return { file, size, title: info.videoDetails.title }
  } catch (e) { rmTmp(file); throw e }
}
async function ytVideoFile(url) {
  const info = await ytdl.getInfo(url)
  if (Number(info.videoDetails.lengthSeconds) > 600) throw new Error('Video 10 minute se lambi hai.')
  const file = dlTmpPath('mp4')
  try {
    const stream = ytdl(url, { filter: 'videoandaudio', quality: '18' })
    const ws = fs.createWriteStream(file)
    let size = 0
    await new Promise((resolve, reject) => {
      stream.on('data', (c) => { size += c.length; if (size > DL_MAX_BYTES) { stream.destroy(); reject(new Error('TOO_BIG')) } })
      stream.on('error', reject)
      ws.on('error', reject)
      ws.on('finish', resolve)
      stream.pipe(ws)
    })
    return { file, size, title: info.videoDetails.title }
  } catch (e) { rmTmp(file); throw e }
}
// FIX (2026-11-25): CDN kabhi HTML error page / khaali file bhej deta hai
// (Railway IP block). Aisi file Baileys ko do to cryptic "toString" error
// aata hai. Pehle check karo — kharab file ho to saaf error do, aur
// Railway logs me asal wajah likho. Head wapas karta hai (ftyp check ke liye).
function assertRealMedia(file, size, url) {
  if (!size || size < 512) {
    console.error('[dl] khaali file:', url, 'size=', size)
    throw new Error('Media file khaali aayi — dobara try karo.')
  }
  const head = Buffer.alloc(12)
  let fd
  try { fd = fs.openSync(file, 'r') } catch (_) {
    console.error('[dl] file nahi mili (ENOENT):', url, 'file=', file)
    throw new Error('Media file nahi mili — download fail hua, dobara try karo.')
  }
  try { fs.readSync(fd, head, 0, 12, 0) } catch (_) {}
  fs.closeSync(fd)
  if (head[0] === 0x3c) { // '<' = HTML error page, media nahi
    console.error('[dl] HTML mili (CDN block?):', url, 'head=', JSON.stringify(head.toString('ascii', 0, 12)))
    throw new Error('Media file kharab aayi (CDN ne block kiya?) — dobara try karo.')
  }
  return head
}
// FIX (2026-11-25 v9): Baileys ko ReadStream mat do — Railway logs me
// "Uncaught Exception: ENOENT ... open '/app/shadow-dl/dl-....bin'" aa
// raha tha, aur user ko cryptic "toString" error. Wajah: ctx.send ka
// await resolve hone se pehle Baileys stream poora read nahi karta, aur
// finally { rmTmp } file delete kar deta hai — Baileys khaali/miti hui
// file kholne ki koshish karta hai. Buffer me read karo (bytes memory
// me hain), phir bhejo — file delete hona ab koi farq nahi dalta.
function readDlBuffer(file) {
  try { return fs.readFileSync(file) } catch (_) {
    throw new Error('Media file nahi mili — download fail hua, dobara try karo.')
  }
}
// 60MB se bara media bhej na — seedha download link de do.
// v19: 16MB se neeche video/image (inline), 16-60MB video ko DOCUMENT
// ke tor pe bhejo (WhatsApp video limit 16MB, document limit 2GB).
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
    try {
      if (isVideo && dl.size <= DL_MAX_BYTES) await ctx.send({ video: buf, caption, mimetype: 'video/mp4' })
      else if (isVideo) await ctx.send({ document: buf, mimetype: 'video/mp4', fileName: 'video.mp4', caption })
      else await ctx.send({ image: buf, caption })
    } catch (e) { console.error('[dl] send fail:', mediaUrl, e?.message); throw e }
  } finally { rmTmp(dl.file) }
}
async function sendDlAudio(ctx, mediaUrl, title, asDocument) {
  // Returns 'sent' ya 'too_big' (direct link reply kar ke). Doosri
  // galti pe throw karta hai. Spotify loop is status ko dekhta hai.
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
    // nntech mp4 (itag 18, muxed video+audio) audio ke tor pe aata hai —
    // MP4 container hai, is liye audio/mp4 + .mp4; asli MP3 pe audio/mpeg.
    const head = assertRealMedia(dl.file, dl.size, mediaUrl)
    const isMp4 = head.toString('ascii', 4, 8) === 'ftyp'
    const ext = isMp4 ? 'mp4' : 'mp3'
    const mime = isMp4 ? 'audio/mp4' : 'audio/mpeg'
    const name = `${(title || 'audio').replace(/[\\/:*?"<>|]/g, '')}.${ext}`
    const buf = readDlBuffer(dl.file)
    try {
      if (asDocument) await ctx.send({ document: buf, mimetype: mime, fileName: name })
      else await ctx.send({ audio: buf, mimetype: mime, fileName: name })
    } catch (e) { console.error('[dl] send fail:', mediaUrl, e?.message); throw e }
  } finally { rmTmp(dl.file) }
  return 'sent'
}
cmd('yts', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}yts <search>`)
  const list = await ytSearchAll(ctx.text, 5)
  const text = list.map((v, i) => `${i + 1}. *${v.title}*\n   ⏱️ ${v.duration || '-'} • 👁️ ${v.views || '-'}${v.author ? ` • ${v.author}` : ''}\n   ${v.url}`).join('\n\n')
  await ctx.reply(`🔎 *YouTube Search:* ${ctx.text}\n\n${text || 'Kuch nahi mila.'}`)
})
// ---- YT banner-first (2026-11-10, user order) ----
// YT download (ytmp3/ytmp4/.play) se pehle video ka BANNER (thumbnail) +
// styled "downloading" message bhejo. Sirf YT — TikTok/Instagram downloaders
// ko ye nahi lagta. Banner fail ho to plain message — download phir bhi chalega.
async function sendYtBanner(ctx, url, kind) {
  const label = kind === 'video' ? 'Video' : 'Audio'
  try {
    // DOWNLOADER FIX (2026-11-22): ytdl.getInfo YouTube se seedha baat
    // karta hai — Railway ke datacenter IP pe YouTube aksar hang karta hai
    // (block), aur bina timeout ke poora command wahin atak jata tha.
    // 10s me jawab na aaye to banner skip karo, download phir bhi chalega.
    const info = await Promise.race([
      ytdl.getInfo(url),
      new Promise((_, reject) => setTimeout(() => reject(new Error('BANNER_TIMEOUT')), 10000))
    ])
    const thumbs = info.videoDetails?.thumbnails || []
    const thumb = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url
    const title = info.videoDetails?.title || ''
    // Banner SIMPLE rakho (user order): title + "download ho rahi hai" +
    // brand line — "please wait" / duration jaisi extra lines nahi.
    const caption = `🎬 *${title}*\n⏳ *${label} download ho rahi hai...*\n👑 *${brandOf(ctx).name}*`
    if (thumb) {
      const buf = await dlBuffer(thumb)
      await ctx.send({ image: buf, caption })
    } else {
      await ctx.reply(caption)
    }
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
    const url = await resolveYtUrl(ctx.text)
    if (!url) throw new Error('Song nahi mila.')
    await sendYtBanner(ctx, url, 'audio')
    // YT download animation (2026-11-10): banner ke baad progress-bar line
    // bhare, download complete pe 100% — message DELETE nahi hota.
    stop = await showProgress(ctx, 'YouTube Download')
    // AUDIO FIX (2026-11-22): candidates ek ek karke DOWNLOAD try karo.
    // Pehla jo under-cap download ho, wahi bhejo. TOO_BIG ho to agli
    // candidate try karo (chhoti audio mil sakti hai) — direct link sirf
    // tab do jab koi candidate kaam na aaye.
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
        const name = `${(link.title || 'audio').replace(/[\\/:*?"<>|]/g, '')}.${ext}`
        const buf = readDlBuffer(dl.file)
        if (asDocument) await ctx.send({ document: buf, mimetype: mime, fileName: name })
        else await ctx.send({ audio: buf, mimetype: mime, fileName: name })
        ok = true
        return
      } finally { rmTmp(dl.file) }
    }
    // Koi candidate kaam nahi aaya — local ytdl.
    try {
      const yf = await ytAudioFile(url)
      try {
        const name = `${yf.title.replace(/[\\/:*?"<>|]/g, '')}.mp3`
        const buf = readDlBuffer(yf.file)
        if (asDocument) await ctx.send({ document: buf, mimetype: 'audio/mpeg', fileName: name })
        else await ctx.send({ audio: buf, mimetype: 'audio/mpeg', fileName: name })
      } finally { rmTmp(yf.file) }
      ok = true
      return
    } catch (_) { /* local ytdl bhi fail — neeche direct link */ }
    if (tooBigLink) { ok = true; await ctx.reply(`📦 File 16MB se bari hai, is liye direct link de raha hun:\n${tooBigLink}`); return }
    throw new Error('Audio download nahi hua — dobara try karo.')
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
  finally { if (stop) await stop(ok) }
}
cmd(['play', 'song'], async (ctx) => playAudio(ctx, false))
cmd(['mp3', 'ytmp3'], async (ctx) => playAudio(ctx, true))
cmd(['mp4', 'ytmp4'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}mp4 <YouTube link ya search>`)
  let stop = null
  let ok = false
  try {
    const url = await resolveYtUrl(ctx.text)
    if (!url) throw new Error('Video nahi mila.')
    await sendYtBanner(ctx, url, 'video')
    // YT download animation (2026-11-10): banner ke baad progress-bar line
    // bhare, download complete pe 100% — message DELETE nahi hota.
    stop = await showProgress(ctx, 'YouTube Download')
    // VIDEO FIX (2026-11-22): candidates ek ek karke DOWNLOAD try karo.
    const links = await ytVideoLinks(url)
    let tooBigLink = null
    for (const link of links) {
      let dl = null
      try { dl = await dlToFile(link.url, 'mp4') } catch (e) {
        if (e && e.message === 'TOO_BIG') { if (!tooBigLink) tooBigLink = link.url }
        continue
      }
      try {
        const buf = readDlBuffer(dl.file)
        await ctx.send({ video: buf, caption: `🎬 ${link.title || ''}`, mimetype: 'video/mp4' })
        ok = true
        return
      } finally { rmTmp(dl.file) }
    }
    try {
      const vf = await ytVideoFile(url)
      try {
        const buf = readDlBuffer(vf.file)
        await ctx.send({ video: buf, caption: `🎬 ${vf.title}`, mimetype: 'video/mp4' })
      } finally { rmTmp(vf.file) }
      ok = true
      return
    } catch (_) { /* local ytdl bhi fail — neeche direct link */ }
    if (tooBigLink) { ok = true; await ctx.reply(`📦 File 16MB se bari hai, is liye direct link de raha hun:\n${tooBigLink}`); return }
    throw new Error('Video download nahi hua — dobara try karo.')
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
  finally { if (stop) await stop(ok) }
})
// ---- api-dylux: aakhri fallback (apne scrapers se) ----
async function dyluxDl(kind, url) {
  const fg = getDyluxFg()
  if (!fg) throw new Error('api-dylux load nahi hua.')
  // FIX (2026-11-25): function ka naam version ke hisaab se badalta hai —
  // 1.8.6 me igdl hai hi nahi (is liye "fg.igdl is not a function" aata tha).
  // Pehle typeof check karo, taake saaf error aaye.
  const fnName = { tiktokdl: 'tiktok', instagramdl: 'igdl', facebookdl: 'fbdl', twitterdl: 'twitter' }[kind]
  if (typeof fg[fnName] !== 'function') throw new Error(`api-dylux me ${fnName} nahi hai (version mismatch).`)
  const data = await fg[fnName](url)
  // FIX (2026-11-25): shapes version ke hisaab se badalte hain —
  // 1.4.4 igdl -> {url_list: [...]}, 1.8.6 tiktok -> {result: {...}},
  // 1.4.4 ytdl -> {link: [{url}]}. Sab shapes check karo.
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
  // 0) Cobalt (apna server, v14) — FIRST
  try {
    const c = await cobaltDl(ctx.text, { quality: '720' })
    if (c?.url) { await sendDlMedia(ctx, c.url, `🎵 TikTok — ${brandOf(ctx).name}`); return }
    throw new Error('video nahi mila.')
  } catch (e) { errors.push('Cobalt: ' + e.message) }
  // 1) TikWM (keyless, no watermark)
  try {
    const d = await dlJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(ctx.text)}&hd=1`)
    const data = d?.data
    if (d?.code === 0 && data) {
      if (Array.isArray(data.images) && data.images.length) {
        // Slideshow — images bhejo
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
  // 2) nntech (free, no key) — verified 2026-11-18
  try {
    const d = await dlJson(`https://nntech-free-tt-api.vercel.app/api/tiktok/mp4?url=${encodeURIComponent(ctx.text)}`)
    const vUrl = d?.download || d?.data?.download
    if (d?.status && vUrl) { await sendDlMedia(ctx, vUrl, `🎵 ${d.title || ''}`); return }
    throw new Error('video nahi mila.')
  } catch (e) { errors.push('nntech: ' + e.message) }
  // 3) downbloder (free, no key) — verified 2026-11-18
  try {
    const d = await dlJson(`https://tiktok-downbloder.vercel.app/?url=${encodeURIComponent(ctx.text)}`)
    const vUrl = d?.result?.raw?.result?.video || d?.result?.video
    if (d?.success && vUrl) { await sendDlMedia(ctx, vUrl, `🎵 ${d?.result?.raw?.result?.desc || ''}`); return }
    throw new Error('video nahi mila.')
  } catch (e) { errors.push('downbloder: ' + e.message) }
  // 4) api-dylux
  try {
    const { url } = await dyluxDl('tiktokdl', ctx.text)
    await sendDlMedia(ctx, url, `🎵 TikTok — ${brandOf(ctx).name}`)
  } catch (e) { await ctx.reply(`❌ TikTok download fail.\n${errors.join('\n')}\napi-dylux: ${e.message}`) }
})
cmd(['ig', 'instagramdl'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}ig <Instagram reel/post link>`)
  await ctx.reply('⏳ Instagram download ho raha hai...')
  const errors = []
  // 0) Cobalt (apna server, v14) — FIRST
  try {
    const c = await cobaltDl(ctx.text, { quality: '720' })
    if (c?.url) { await sendDlMedia(ctx, c.url, `📸 Instagram — ${brandOf(ctx).name}`); return }
    throw new Error('media nahi mila.')
  } catch (e) { errors.push('Cobalt: ' + e.message) }
  // 1) Aswin IGDL (JAWAD MD pattern)
  try {
    const d = await dlJson(`https://api-aswin-sparky.koyeb.app/api/downloader/igdl?url=${encodeURIComponent(ctx.text)}`)
    const items = d?.data?.data || d?.data || []
    if (Array.isArray(items) && items.length) {
      for (const it of items.slice(0, 3)) {
        const u = it?.url
        if (!u) continue
        await sendDlMedia(ctx, u, `📸 Instagram — ${brandOf(ctx).name}`)
      }
      return
    }
    throw new Error(d?.msg || 'media nahi mila.')
  } catch (e) { errors.push('Aswin: ' + e.message) }
  // 2) api-dylux
  try {
    const { url } = await dyluxDl('instagramdl', ctx.text)
    await sendDlMedia(ctx, url, `📸 Instagram — ${brandOf(ctx).name}`)
  } catch (e) { await ctx.reply(`❌ Instagram download fail — ho sakta hai post private ho ya link galat ho.\n${errors.join('\n')}\napi-dylux: ${e.message}`) }
})
cmd(['fb', 'facebookdl'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}fb <Facebook video link>`)
  await ctx.reply('⏳ Facebook download ho raha hai...')
  const errors = []
  // 1) api-dylux
  try {
    const { url } = await dyluxDl('facebookdl', ctx.text)
    await sendDlMedia(ctx, url, `📘 Facebook — ${brandOf(ctx).name}`)
    return
  } catch (e) { errors.push('api-dylux: ' + e.message) }
  // 2) Prexzy (route live hai — dummy URL pe proper API error aata hai)
  try {
    const d = await dlJson(`https://prexzyapis.com/download/facebook?url=${encodeURIComponent(ctx.text)}`)
    const vUrl = d?.download_url || d?.data?.url || d?.url
    if (vUrl) { await sendDlMedia(ctx, vUrl, `📘 Facebook — ${brandOf(ctx).name}`); return }
    throw new Error(d?.error || 'video nahi mila.')
  } catch (e) { errors.push('Prexzy: ' + e.message) }
  await ctx.reply(`❌ Facebook download fail — ho sakta hai video private ho ya link galat ho.\n${errors.join('\n')}`)
})
cmd(['x', 'twitterdl'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}x <X/Twitter post link>`)
  await ctx.reply('⏳ X download ho raha hai...')
  const errors = []
  const m = ctx.text.match(/(?:x\.com|twitter\.com)\/([^\/\s?]+)\/status\/(\d+)/i)
  // 1) vxtwitter (free, no key) — verified 2026-11-18
  try {
    if (!m) throw new Error('post link me status ID nahi mila.')
    const d = await dlJson(`https://api.vxtwitter.com/${m[1]}/status/${m[2]}`)
    const urls = Array.isArray(d?.mediaURLs) ? d.mediaURLs : []
    const media = urls.find((u) => /\.(mp4|jpg|jpeg|png)/i.test(String(u).split('?')[0]) && !/m3u8/i.test(String(u))) || urls[0]
    if (media) { await sendDlMedia(ctx, media, `𝕏 ${d?.text || ''}`.slice(0, 300)); return }
    throw new Error('is post me media nahi hai.')
  } catch (e) { errors.push('vxtwitter: ' + e.message) }
  // 2) FixTweet public API (keyless): api.fxtwitter.com/<user>/status/<id>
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
  // 3) api-dylux
  try {
    const { url } = await dyluxDl('twitterdl', ctx.text)
    await sendDlMedia(ctx, url, `𝕏 X — ${brandOf(ctx).name}`)
    return
  } catch (e) { errors.push('api-dylux: ' + e.message) }
  await ctx.reply(`❌ X download fail.\n${errors.join('\n')}`)
})
// ---- Spotify: oEmbed (title/artist) -> YouTube audio chain ----
// Spotify ka free keyless audio endpoint verified nahi hua — is liye
// gaana YouTube se lata hai (title/artist Spotify se). RapidAPI key
// ho to .env me SPOTIFY_RAPIDAPI_KEY se real MP3 bhi try hota hai.
cmd(['sp', 'spotify'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}sp <Spotify track link ya gaane ka naam>`)
  await ctx.reply('⏳ Spotify track dhoond raha hun...')
  try {
    let query = ctx.text
    let title = ''
    if (/open\.spotify\.com\/track\//i.test(ctx.text)) {
      const o = await dlJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(ctx.text)}`)
      title = o?.title || ''
      const artist = o?.author_name || ''
      if (title) query = `${artist} ${title}`.trim()
    }
    const url = await resolveYtUrl(query)
    if (!url) throw new Error('Gaana nahi mila.')
    // AUDIO FIX (2026-11-22): candidates loop (Prexzy audio pehle).
    const links = await ytAudioLinks(url)
    for (const link of links) {
      try {
        const st = await sendDlAudio(ctx, link.url, title || link.title, false)
        if (st === 'too_big') return // direct link already sent
        await ctx.reply(`🎧 *Spotify:* ${title || link.title}\n🔊 Audio YouTube se — ${brandOf(ctx).name}`)
        return
      } catch (_) { continue }
    }
    const yf = await ytAudioFile(url)
    try {
      const buf = readDlBuffer(yf.file)
      await ctx.send({ audio: buf, mimetype: 'audio/mpeg', fileName: `${(title || yf.title).replace(/[\\/:*?"<>|]/g, '')}.mp3` })
    } finally { rmTmp(yf.file) }
    await ctx.reply(`🎧 *Spotify:* ${title || yf.title}\n🔊 Audio YouTube se — ${brandOf(ctx).name}`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// ---------- STALK (one each — no SIM/CNIC lookup, ever) ----------
cmd('ghstalk', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}ghstalk <github username>`)
  try {
    const u = await fetchJson(`https://api.github.com/users/${encodeURIComponent(ctx.text)}`)
    await ctx.reply(`🐙 *GitHub: ${u.login}*\n\n👤 Name: ${u.name || '-'}\n📝 Bio: ${u.bio || '-'}\n📦 Repos: ${u.public_repos} • 👥 Followers: ${u.followers}\n📍 ${u.location || '-'} • 📅 Joined: ${(u.created_at || '').slice(0, 10)}\n🔗 ${u.html_url}`)
  } catch (_) { await ctx.reply('❌ GitHub user nahi mila.') }
})
const fmtCount = (v) => (v === null || v === undefined || v === '' || (typeof v === 'number' && v < 0) ? '-' : v)
function findUserInfo(obj, depth = 0) {
  // __UNIVERSAL_DATA_FOR_REHYDRATION__ JSON me userInfo kahin bhi ho sakta hai.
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
  // 1) TikTok page scrape (SUKUNA MD pattern — keyless)
  try {
    const res = await axios.get(`https://www.tiktok.com/@${encodeURIComponent(user)}`, {
      timeout: DL_TIMEOUT,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' }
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
  // 2) TikWM user info (kabhi kabhi Cloudflare 403 deta hai)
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
  // 3) NEXORACLE (sirf agar .env key ho)
  if (process.env.NEXORACLE_API_KEY) {
    try {
      const d = await fetchJson(`https://api.nexoracle.com/stalking/tiktok-user2?apikey=${process.env.NEXORACLE_API_KEY}&user=${encodeURIComponent(user)}`)
      const r = d.result || d
      await ctx.reply(`🎵 *TikTok: @${user}*\n\n👤 ${r.nickname || r.username || '-'}\n👥 Followers: ${r.follower || r.followers || '-'}\n❤️ Likes: ${r.likes || '-'}\n📝 ${r.bio || r.signature || ''}`)
      return
    } catch (e) { errors.push('NEXORACLE: ' + e.message) }
  }
  await ctx.reply(`❌ TikTok user nahi mila.\n${errors.join('\n')}`)
})
cmd('igstalk', async (ctx) => {
  const user = (ctx.text || '').replace(/^@/, '').trim()
  if (!user) return ctx.reply(`Usage: ${ctx.prefix}igstalk <username>`)
  const errors = []
  // 1) Prexzy igstalkV2 (keyless — followers kabhi kabhi khaali aate hain)
  try {
    const d = await dlJson(`https://prexzyapis.com/stalk/igstalkV2?user=${encodeURIComponent(user)}`)
    const data = d?.data
    if (d?.status && data?.username) {
      data.username = String(data.username).replace(/^@/, '')
      const followers = data.followers ?? data.followerCount ?? ''
      await ctx.reply(`📸 *Instagram: @${data.username}*\n\n👤 ${data.name || data.fullname || '-'}\n👥 Followers: ${followers === '' ? '(n/a)' : followers}\n📝 ${data.bio || ''}\n🔗 https://instagram.com/${data.username}${followers === '' ? '\n\n⚠️ Followers count is waqt API se nahi mila — baaki info upar hai.' : ''}`)
      return
    }
    throw new Error('user nahi mila.')
  } catch (e) { errors.push('Prexzy: ' + e.message) }
  // 2) NEXORACLE (sirf agar .env key ho)
  if (process.env.NEXORACLE_API_KEY) {
    try {
      const d = await fetchJson(`https://api.nexoracle.com/stalking/instagram-user?apikey=${process.env.NEXORACLE_API_KEY}&user=${encodeURIComponent(user)}`)
      const r = d.result || d
      await ctx.reply(`📸 *Instagram: @${user}*\n\n👤 ${r.fullname || r.username || '-'}\n👥 Followers: ${r.followers || '-'}\n📝 ${r.bio || ''}`)
      return
    } catch (e) { errors.push('NEXORACLE: ' + e.message) }
  }
  await ctx.reply(`❌ Instagram user nahi mila — ho sakta hai username galat ho ya account private ho.\n${errors.join('\n')}`)
})
cmd(['tginfo', 'telegraminfo'], async (ctx) => {
  // Telegram user/channel info — keyless, t.me page ke og tags se.
  const user = (ctx.text || '').replace(/^@/, '').trim()
  if (!user) return ctx.reply(`Usage: ${ctx.prefix}tginfo <username>\nExample: ${ctx.prefix}tginfo shadowhaccr`)
  try {
    const res = await axios.get(`https://t.me/${encodeURIComponent(user)}`, {
      timeout: DL_TIMEOUT,
      headers: { 'User-Agent': 'Mozilla/5.0 (SHADOW-MD/1.0)' }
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
    if (image) await ctx.send({ image: { url: image }, caption: text })
    else await ctx.reply(text)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// ---------- TOOLS ----------
cmd('sticker', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: image/video pe reply kar ke ${ctx.prefix}sticker likho.`)
  try {
    const isVideo = /video/.test(media.mimetype)
    const webpPath = isVideo ? await videoToWebp(media.buffer) : await imageToWebp(media.buffer)
    const buf = fs.readFileSync(webpPath)
    const stickerBuf = await addExif(buf, brandOf(ctx).name, brandOf(ctx).name)
    await ctx.send({ sticker: stickerBuf })
    try { fs.unlinkSync(webpPath) } catch (_) {}
  } catch (e) { await ctx.reply(`❌ Sticker fail: ${e.message}`) }
})
// ---------- QUOTE STICKER (FREE, local render — koi API nahi) ----------
// Kisi ke message ke reply me .qc → us message ka quote card sticker.
// Text + naam SVG me render karke sharp se PNG → sticker (logo command
// wala pattern).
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
    const webpPath = await imageToWebp(png)
    const buf = fs.readFileSync(webpPath)
    const stickerBuf = await addExif(buf, brandOf(ctx).name, brandOf(ctx).name)
    await ctx.send({ sticker: stickerBuf })
    try { fs.unlinkSync(webpPath) } catch (_) {}
  } catch (e) { await ctx.reply(`❌ Quote sticker fail: ${e.message}`) }
})
cmd('toimg', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: sticker pe reply kar ke ${ctx.prefix}toimg likho.`)
  try {
    const sharp = require('sharp')
    const png = await sharp(media.buffer).png().toBuffer()
    await ctx.send({ image: png, caption: '🖼️ Sticker → Image' })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('tourl', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: image/video pe reply kar ke ${ctx.prefix}tourl likho.`)
  try {
    const ext = /video/.test(media.mimetype) ? 'mp4' : /png/.test(media.mimetype) ? 'png' : 'jpg'
    const link = await catboxUpload(media.buffer, `shadowmd.${ext}`)
    await ctx.reply(`🔗 *Direct Link*\n${link}`)
  } catch (e) { await ctx.reply(`❌ Upload fail: ${e.message}`) }
})
cmd('tovn', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: audio/video pe reply kar ke ${ctx.prefix}tovn likho.`)
  await ctx.send({ audio: media.buffer, mimetype: 'audio/mpeg', ptt: true })
})
cmd('tomp3', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: video pe reply kar ke ${ctx.prefix}tomp3 likho.`)
  await ctx.send({ audio: media.buffer, mimetype: 'audio/mpeg', fileName: 'shadow-md-audio.mp3' })
})
cmd(['qr', 'qrcode'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}qr <text ya link>`)
  try {
    const QRCode = require('qrcode')
    const buf = await QRCode.toBuffer(ctx.text, { width: 512 })
    await ctx.send({ image: buf, caption: `🔳 QR: ${ctx.text}` })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('readqr', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: QR image pe reply kar ke ${ctx.prefix}readqr likho.`)
  try {
    const link = await catboxUpload(media.buffer, 'qr.jpg')
    const d = await fetchJson(`https://api.qrserver.com/v1/read-qr-code/?fileurl=${encodeURIComponent(link)}`)
    const data = d?.[0]?.symbol?.[0]?.data
    await ctx.reply(data ? `🔳 *QR Result*\n${data}` : '❌ QR read nahi hua.')
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
// ---------- REALISTIC TTS (no external third-party wrapper APIs) ----------
const TTS_EDGE_VOICES = {
  en: 'en-US-AriaNeural',
  'en-us': 'en-US-AriaNeural',
  'en-gb': 'en-GB-SoniaNeural',
  'en-au': 'en-AU-NatashaNeural',
  ur: 'ur-PK-UzmaNeural',
  'ur-pk': 'ur-PK-UzmaNeural',
  'ur-in': 'ur-IN-GulNeural',
  hi: 'hi-IN-SwaraNeural',
  'hi-in': 'hi-IN-SwaraNeural',
  ar: 'ar-SA-ZariyahNeural',
  'ar-sa': 'ar-SA-ZariyahNeural',
  es: 'es-ES-ElviraNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  tr: 'tr-TR-EmelNeural',
  id: 'id-ID-GadisNeural',
  pt: 'pt-BR-FranciscaNeural',
  ru: 'ru-RU-SvetlanaNeural',
  ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  'zh-cn': 'zh-CN-XiaoxiaoNeural',
  bn: 'bn-BD-NabanitaNeural',
  pa: 'pa-IN-GurpreetNeural',
  ta: 'ta-IN-PallaviNeural',
  te: 'te-IN-ShrutiNeural',
  it: 'it-IT-ElsaNeural',
  nl: 'nl-NL-ColetteNeural',
  pl: 'pl-PL-ZofiaNeural',
  vi: 'vi-VN-HoaiMyNeural',
  th: 'th-TH-PremwadeeNeural',
  fa: 'fa-IR-DilaraNeural',
  uk: 'uk-UA-PolinaNeural',
  ms: 'ms-MY-YasminNeural'
}
const TTS_LANG_CODES = new Set(Object.keys(TTS_EDGE_VOICES))
const TTS_SE_VOICES = {
  en: 'Brian', 'en-us': 'Matthew', 'en-gb': 'Brian', 'en-au': 'Russell',
  es: 'Conchita', fr: 'Celine', de: 'Marlene', it: 'Carla', pt: 'Vitoria',
  ru: 'Tatyana', ja: 'Mizuki', ko: 'Seoyeon', tr: 'Filiz', ar: 'Zeina',
  hi: 'Aditi', nl: 'Lotte', pl: 'Ewa', zh: 'Zhiyu'
}

function splitTtsChunks(text, maxLen = 190) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= maxLen) return [clean]
  const chunks = []
  let rest = clean
  while (rest.length > maxLen) {
    let cut = -1
    for (const sep of ['. ', '? ', '! ', ', ', '; ', ' ']) {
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
  const chunks = splitTtsChunks(speechText, 190)
  if (!chunks.length) return null
  const endpoints = [
    (q) => `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(q)}&tl=${encodeURIComponent(gLang)}&client=tw-ob`,
    (q) => `https://translate.googleapis.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(q)}&tl=${encodeURIComponent(gLang)}&client=gtx`
  ]
  for (const buildUrl of endpoints) {
    try {
      const parts = []
      for (const chunk of chunks) {
        const res = await axios.get(buildUrl(chunk), {
          responseType: 'arraybuffer',
          timeout: 15000,
          headers: {
            'User-Agent': DL_UA,
            Referer: 'https://translate.google.com/',
            Accept: 'audio/mpeg, audio/*;q=0.9, */*;q=0.8'
          }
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

async function synthesizeTtsAudio(speechText, lang) {
  const { execFile } = require('child_process')
  const runCmd = (bin, args, timeout = 30000) => new Promise((resolve, reject) => {
    execFile(bin, args, { timeout }, (err) => (err ? reject(err) : resolve()))
  })

  const normLang = String(lang || 'en').toLowerCase()
  const gLang = normLang.startsWith('zh') ? 'zh-CN' : normLang.split('-')[0] || 'en'
  const edgeVoice = TTS_EDGE_VOICES[normLang] || TTS_EDGE_VOICES[gLang] || 'en-US-AriaNeural'

  // 1) msedge-tts (npm, if installed) — neural realistic voice
  const msedge = safeReq('msedge-tts', null)
  if (msedge && msedge.MsEdgeTTS) {
    const tmpFile = dlTmpPath('mp3')
    try {
      const tts = new msedge.MsEdgeTTS()
      await tts.setMetadata(edgeVoice, msedge.OUTPUT_FORMAT?.AUDIO_24KHZ_48KBITRATE_MONO_MP3 || 'audio-24khz-48kbitrate-mono-mp3')
      await tts.toFile(tmpFile, speechText)
      const buf = fs.readFileSync(tmpFile)
      if (buf && buf.length > 100) return { buffer: buf, mimetype: 'audio/mpeg' }
    } catch (_) {} finally { rmTmp(tmpFile) }
  }

  // 2) edge-tts CLI (if installed in environment) — neural realistic voice
  const edgeTmp = dlTmpPath('mp3')
  try {
    await runCmd('edge-tts', ['--voice', edgeVoice, '--text', speechText, '--write-media', edgeTmp])
    const buf = fs.readFileSync(edgeTmp)
    if (buf && buf.length > 100) return { buffer: buf, mimetype: 'audio/mpeg' }
  } catch (_) {} finally { rmTmp(edgeTmp) }

  // 3) Direct Google Translate TTS HTTP endpoint (reliable, no package version issues)
  try {
    const directBuf = await fetchDirectGoogleTts(speechText, gLang)
    if (directBuf && directBuf.length > 100) return { buffer: directBuf, mimetype: 'audio/mpeg' }
  } catch (_) {}

  // 4) google-tts-api (v2 getAudioBase64/getAllAudioBase64 OR v0.0.x function)
  if (googleTTS) {
    try {
      const opts = { lang: gLang, slow: false, host: 'https://translate.google.com', timeout: 15000 }
      let buf = null
      if (typeof googleTTS === 'function') {
        const chunks = splitTtsChunks(speechText, 190)
        const parts = []
        for (const chunk of chunks) {
          const url = await googleTTS(chunk, gLang, 1)
          const b = await dlBuffer(url)
          if (b && b.length > 100 && b[0] !== 0x3c) parts.push(b)
        }
        if (parts.length) buf = Buffer.concat(parts)
      } else if (speechText.length <= 200 && typeof googleTTS.getAudioBase64 === 'function') {
        const b64 = await googleTTS.getAudioBase64(speechText, opts)
        if (b64) buf = Buffer.from(b64, 'base64')
      } else if (typeof googleTTS.getAllAudioBase64 === 'function') {
        const parts = await googleTTS.getAllAudioBase64(speechText, { ...opts, splitPunct: ',.?!;\n' })
        if (Array.isArray(parts) && parts.length) {
          buf = Buffer.concat(parts.map((p) => Buffer.from(p.base64, 'base64')))
        }
      }
      if (buf && buf.length > 100) return { buffer: buf, mimetype: 'audio/mpeg' }
    } catch (_) {}
  }

  // 5) StreamElements TTS fallback (free, keyless) for supported languages
  const seVoice = TTS_SE_VOICES[normLang] || TTS_SE_VOICES[gLang]
  if (seVoice) {
    try {
      const chunks = splitTtsChunks(speechText, 450)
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
      if (parts.length) return { buffer: Buffer.concat(parts), mimetype: 'audio/mpeg' }
    } catch (_) {}
  }

  // 6) Local synthesis fallback (espeak-ng / espeak / say)
  const wavTmp = dlTmpPath('wav')
  const mp3Tmp = dlTmpPath('mp3')
  try {
    let generated = false
    for (const bin of ['espeak-ng', 'espeak']) {
      try {
        await runCmd(bin, ['-v', gLang, '-w', wavTmp, speechText])
        if (fs.existsSync(wavTmp) && fs.statSync(wavTmp).size > 100) { generated = true; break }
      } catch (_) {}
    }
    if (!generated && process.platform === 'darwin') {
      try {
        await runCmd('say', ['-o', wavTmp, '--data-format=LEI16@22050', speechText])
        if (fs.existsSync(wavTmp) && fs.statSync(wavTmp).size > 100) generated = true
      } catch (_) {}
    }
    if (generated) {
      try {
        await runCmd('ffmpeg', ['-y', '-i', wavTmp, '-codec:a', 'libmp3lame', '-b:a', '64k', mp3Tmp])
        if (fs.existsSync(mp3Tmp) && fs.statSync(mp3Tmp).size > 100) {
          return { buffer: fs.readFileSync(mp3Tmp), mimetype: 'audio/mpeg' }
        }
      } catch (_) {}
      return { buffer: fs.readFileSync(wavTmp), mimetype: 'audio/wav' }
    }
  } finally {
    rmTmp(wavTmp)
    rmTmp(mp3Tmp)
  }

  throw new Error('TTS audio generate nahi ho saka — language code ya text check kar ke dobara try karo.')
}

cmd(['tts', 'say', 'speak'], async (ctx) => {
  const usage = `Usage: ${ctx.prefix}tts [lang] <text>\nExamples:\n• ${ctx.prefix}tts Hello, how are you?\n• ${ctx.prefix}tts ur Assalam o Alaikum\n• ${ctx.prefix}tts en-gb Good morning!\n(Ya kisi text message pe reply kar ke ${ctx.prefix}tts [lang] likho.)`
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
    const { buffer, mimetype } = await synthesizeTtsAudio(speechText, lang)
    await ctx.send({ audio: buffer, mimetype, ptt: true })
  } catch (e) {
    await ctx.reply(`❌ TTS fail: ${e.message || 'audio generate nahi hua.'}`)
  }
})

cmd('translate', async (ctx) => {
  const [lang, ...rest] = ctx.text.split(' ')
  const input = rest.join(' ')
  if (!lang || !input) return ctx.reply(`Usage: ${ctx.prefix}translate <lang> <text>\nExample: ${ctx.prefix}translate ur Hello world`)
  try {
    const translate = require('translate-google-api')
    const res = await translate(input, { to: lang })
    await ctx.reply(`🌐 *Translate (${lang})*\n\n${Array.isArray(res) ? res[0] : res}`)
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
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}calc <expression>\nExample: ${ctx.prefix}calc 12*8+5`)
  try {
    const math = require('mathjs')
    await ctx.reply(`🧮 *${ctx.text} = ${math.evaluate(ctx.text)}*`)
  } catch (_) { await ctx.reply('❌ Galat expression.') }
})
cmd('shorturl', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}shorturl <link>`)
  try {
    const d = await fetchJson(`https://is.gd/create.php?format=json&url=${encodeURIComponent(ctx.text)}`)
    await ctx.reply(`🔗 *Short Link*\n${d.shorturl || 'Fail ho gaya.'}`)
  } catch (_) { await ctx.reply('❌ Short link nahi bana.') }
})
cmd('ssweb', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}ssweb <website link>`)
  try {
    const url = ctx.text.startsWith('http') ? ctx.text : `https://${ctx.text}`
    const buf = await getBuffer(`https://image.thum.io/get/width/1200/${encodeURIComponent(url)}`)
    await ctx.send({ image: buf, caption: `🌐 ${url}` })
  } catch (e) { await ctx.reply(`❌ Screenshot fail: ${e.message}`) }
})
cmd('nobg', async (ctx) => {
  const key = process.env.REMOVEBG_API_KEY
  if (!key) return ctx.reply(needKey('REMOVEBG_API_KEY'))
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}nobg likho.`)
  try {
    let FormData; try { FormData = require('form-data') } catch (_) { FormData = globalThis.FormData }
    const form = new FormData()
    form.append('image_file', media.buffer, 'image.png')
    form.append('size', 'auto')
    const res = await axios.post('https://api.remove.bg/v1.0/removebg', form, {
      headers: { ...form.getHeaders(), 'X-Api-Key': key }, responseType: 'arraybuffer', timeout: 60000
    })
    await ctx.send({ image: Buffer.from(res.data), caption: `✨ Background removed — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ remove.bg fail: ${e.response?.status === 402 ? 'credits khatam' : e.message}`) }
})
cmd('remini', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}remini likho.`)
  try {
    const sharp = require('sharp')
    const out = await sharp(media.buffer).sharpen({ sigma: 1.5 }).normalize().modulate({ brightness: 1.05, saturation: 1.1 }).jpeg({ quality: 92 }).toBuffer()
    await ctx.send({ image: out, caption: `✨ Enhanced — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})
cmd('upscale', async (ctx) => {
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}upscale likho.`)
  try {
    const sharp = require('sharp')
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
  const media = await downloadQuoted(ctx)
  if (!media) return ctx.reply(`Usage: image pe reply kar ke ${ctx.prefix}toanime likho.`)
  try {
    const sharp = require('sharp')
    const out = await sharp(media.buffer).modulate({ saturation: 1.6, brightness: 1.08 }).median(2).sharpen({ sigma: 1 }).jpeg({ quality: 90 }).toBuffer()
    await ctx.send({ image: out, caption: `🎨 Anime-style filter — ${brandOf(ctx).name}` })
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// .vv CACHE LOOKUP: (chat, messageId) se arrival-time antidelete cache
// dhoondo. Returns { buf, kind } ya null. Entry (mediaKind) pehle, phir disk.
// smsg quoted mein id `.id` aur chat `.chat` pe hoti hai (`.key` pe NAHI).
function findCachedMedia(chat, id) {
  try {
    if (!chat || !id) return null
    const entry = global.deletedMessages?.get(`${chat}_${id}`)
    if (entry?.mediaFile && entry?.mediaKind && fs.existsSync(entry.mediaFile)) {
      const b = fs.readFileSync(entry.mediaFile)
      if (b && b.length) return { buf: b, kind: entry.mediaKind }
    }
    const extKind = { '.jpg': 'image', '.png': 'image', '.gif': 'image', '.mp4': 'video', '.ogg': 'audio', '.mp3': 'audio', '.webp': 'sticker', '.pdf': 'document', '.bin': 'document' }
    for (const [ext, kind] of Object.entries(extKind)) {
      const p = antideleteMediaPath(chat, id, ext)
      if (fs.existsSync(p)) {
        const b = fs.readFileSync(p)
        if (b && b.length) return { buf: b, kind }
      }
    }
  } catch (_) {}
  return null
}

// .vv CACHE FALLBACK: view-once photo pehle khul chuka ho to WhatsApp
// server se media delete ho jata hai — live download fail hota hai
// (voice is liye chalti hai ke wo pehle kholi nahi hoti). Lekin bot ne
// media aate hi antidelete cache me save kar liya hota hai — wahan se do.
// Returns Buffer ya null. NEVER throws.
function readCachedViewOnceMedia(ctx, q, kind) {
  try {
    const chat = q?.chat || q?.key?.remoteJid || ctx?.m?.key?.remoteJid
    const id = q?.id || q?.key?.id
    if (!chat || !id) return null
    const c = findCachedMedia(chat, id)
    if (c?.buf?.length) return c.buf
    // kind pata ho to us kind ki extensions bhi try karo.
    const exts = kind === 'image' ? ['.jpg', '.png', '.webp', '.gif']
      : kind === 'video' ? ['.mp4']
      : kind === 'audio' ? ['.ogg', '.mp3']
      : kind === 'sticker' ? ['.webp']
      : kind === 'document' ? ['.pdf', '.bin']
      : ['.bin']
    for (const ext of exts) {
      const p = antideleteMediaPath(chat, id, ext)
      if (fs.existsSync(p)) {
        const b = fs.readFileSync(p)
        if (b && b.length) return b
      }
    }
  } catch (_) {}
  return null
}

// .vv DEEP SEARCH: quoted structure kuch bhi ho, poore tree mein media
// dhoondo. Media = mimetype image/video/audio/* ho AUR url/mediaKey/
// directPath ho (thumbnail-only object nahi). Returns { media, kind, ... }.
function findMediaDeep(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const f = findMediaDeep(item, depth + 1)
      if (f) return f
    }
    return null
  }
  const mt = String(node.mimetype || '')
  const isMediaMime = /^(image|video|audio)\//.test(mt) || mt === 'application/pdf'
  const hasDl = !!(node.url || node.mediaKey || node.directPath)
  if (isMediaMime && hasDl) {
    const kind = node.mtype === 'stickerMessage' ? 'sticker'
      : mt.startsWith('image/') ? 'image'
      : mt.startsWith('video/') ? 'video'
      : mt.startsWith('audio/') ? 'audio'
      : 'document'
    return { media: node, kind, caption: node.caption || '', fileName: node.fileName || '', mimetype: mt, ptt: !!node.ptt }
  }
  for (const key of Object.keys(node)) {
    if (key === 'jpegThumbnail' || key === 'thumbnail' || key === 'thumbnailDirectPath') continue
    const f = findMediaDeep(node[key], depth + 1)
    if (f) return f
  }
  return null
}

// .vv SEND: buffer ko sahi type se bhejo.
async function sendViewOnceMedia(ctx, buf, kind, caption, fileName, mimetype, ptt) {
  const brandCaption = `👁️ View-once revealed — ${brandOf(ctx).name}`
  if (kind === 'image') await ctx.send({ image: buf, caption: caption || brandCaption })
  else if (kind === 'video') await ctx.send({ video: buf, caption: caption || brandCaption })
  else if (kind === 'audio') await ctx.send({ audio: buf, mimetype: mimetype || 'audio/mp4', ptt: !!ptt })
  else if (kind === 'sticker') await ctx.send({ sticker: buf })
  else if (kind === 'document') await ctx.send({ document: buf, fileName: fileName || 'viewonce', mimetype: mimetype || undefined, caption: caption || brandCaption })
  else await ctx.send({ document: buf, fileName: fileName || 'viewonce.bin', caption: caption || brandCaption })
  return true
}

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

// ---------- CHANNEL REACT (.arc) — sab users, sab sessions ----------
// Usage: .arc <channel post link> [emojis]
// Sirf us post pe react karta hai — follow/unfollow/join/leave kuch nahi.
// Har session ko round-robin ek alag emoji milta hai (ek emoji di to sab wahi).
function splitEmojis(str) {
  // Grapheme-aware split taake ❤️ 🔥 👍 jaise emoji poore rahen.
  try {
    const seg = new Intl.Segmenter('en', { granularity: 'grapheme' })
    return [...seg.segment(str)].map((s) => s.segment).filter((g) => /\p{Emoji}/u.test(g))
  } catch (_) {
    return (str.match(/\p{Extended_Pictographic}(?:\u200d\p{Extended_Pictographic})*|\u2764\uFE0F?/gu) || [])
  }
}
// Disk creds se check: number pair hai ya nahi (socket object pe
// bharosa nahi — Baileys socket pe authState/creds hamesha nahi milta,
// is liye .arc "pair hai lekin connected nahi" kehta tha jabke socket
// live hota tha). Folder naam bare digits ya JID dono ho sakta hai.
function diskSessionRegistered(key) {
  try {
    const bare = norm(key)
    if (!bare) return false
    for (const folder of [bare, bare + '@s.whatsapp.net']) {
      try {
        const c = JSON.parse(fs.readFileSync(`./kingbadboitimewisher/pairing/${folder}/creds.json`, 'utf8'))
        if (c && c.registered && c.me && c.me.id) return true
      } catch (_) { /* is folder me nahi — dusra try karo */ }
    }
    return false
  } catch (_) { return false }
}
function getActiveSessions(ctx) {
  // pair.js har live socket ko global.shadowSessions me register karta hai.
  // NOTE (2026-11-09 fix): pairing wale socket ka sock.user kabhi set nahi
  // hota (socket unregistered creds ke saath bana tha) — is liye sirf
  // s.user pe bharosa nahi. Registered creds + open ws = active. Aur jo
  // socket ye command receive kar raha hai (ctx.bad) wo live hi hai —
  // usko hamesha gino, chahe uska user abhi set na hua ho.
  const map = new Map()
  const reg = global.shadowSessions
  if (reg instanceof Map) for (const [k, s] of reg) map.set(norm(k), s) // key normalize taake current session duplicate na ho
  if (ctx.bad) {
    // Live receiving socket — hamesha active. Agar yehi socket map me
    // pehle se hai to dobara add nahi karna (warna .arc do dafa react karega).
    let already = false
    for (const s of map.values()) if (s === ctx.bad) { already = true; break }
    if (!already) {
      const key = norm(ctx.bad?.user?.id) || 'current'
      map.set(key, ctx.bad)
    }
  }
  return [...map.entries()]
    .filter(([key, s]) => {
      if (!s) return false
      if (s.ws && !wsIsOpen(s.ws)) return false
      if (s === ctx.bad) return true // ye command receive ki — live hai
      if ((s.authState && s.authState.creds && s.authState.creds.registered) || s.user) return true
      return diskSessionRegistered(key) // socket pe flags na hon to disk dekho
    })
    .map(([key, s]) => {
      const id = (s.user && s.user.id) || (s.authState && s.authState.creds && s.authState.creds.me && s.authState.creds.me.id) || key
      return { number: norm(id), sock: s }
    })
    .filter((x) => x.sock)
}
// Pair ho chuke sessions (registered creds) — chahe ws abhi open ho ya na ho.
// Ye batata hai ke session EXIST karta hai ya bilkul hi nahi — taake
// "koi active session nahi" ka jawab sahi wajah ke saath aaye.
function countPairedSessions(ctx) {
  const seen = new Set()
  const reg = global.shadowSessions
  if (reg instanceof Map) for (const [k, s] of reg) {
    let ok = false
    try { ok = !!(s && s.authState && s.authState.creds && s.authState.creds.registered) } catch (_) {}
    if (!ok && s && s.user) ok = true
    if (!ok) ok = diskSessionRegistered(norm(k)) // socket flags na hon to disk dekho
    if (ok) seen.add(norm(k))
  }
  if (ctx.bad?.user?.id) seen.add(norm(ctx.bad.user.id))
  return seen.size
}
function noSessionReply(ctx) {
  const n = countPairedSessions(ctx)
  if (n > 0) return `⚠️ *${n} session${n > 1 ? 's' : ''} pair ${n > 1 ? 'hain' : 'hai'} lekin abhi connected nahi* — thoda wait karo, phir dobara try karo. Agar phir bhi na ho to dobara pair karo.`
  return '❌ Koi active session nahi mila. Pehle bot pair karo.'
}
function withTimeout(promise, ms = 20000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Request timeout')), ms))
  ])
}
// ---------- LIVE POLL CACHE (2026-11-09) ----------
// Channel polls live aate hi cache karo (messages.upsert, setupEventListeners
// me). .vote pehle cache dekhta hai, IQ fetch sirf fallback hai. Fresh
// polls (171/172/173...) isi liye vote hote hain — fetch pe depend nahi.
// Wajah: newsletterFetchMessages IQ live socket pe jawab nahi de raha
// (45s x 3 timeout, jab ke metadata + react usi socket pe chalte hain).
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
// Vote diagnostics (2026-11-10): .votestatus ke liye — taake WhatsApp se
// hi pata chale cache me kya hai aur subscribe hua ya nahi (Railway logs
// ke baghair). Panel wale bhi live message se vote karte hain — link se
// secret nahi milta, is liye cache + subscribe hi rasta hai.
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
function getCachedPoll(channelJid, postId) {
  const hit = loadPollCache()[`${channelJid}|${postId}`]
  if (!hit || !hit.options?.length || !hit.pollEncKey) return null
  return { options: hit.options, pollEncKey: Buffer.from(hit.pollEncKey, 'base64') }
}

// GLOBAL antidelete (2026-11-09 — user order): ek dafa ON karo to HAR
// chat (DM/group/nayi chat — sab) me delete hui messages recover hoti
// hain, sirf us chat me nahi jahan command likhi thi. Legacy per-chat
// antidelete ko Settings.js load() global me migrate karta hai.
// v16 (2026-11-27, user order): DEFAULT ON — fresh session pe bhi ON.
function isAntideleteOn() { return getSetting('global', 'antidelete', true) }

// ---------- ANTIDELETE MEDIA CACHE (2026-11-13 fix) ----------
// ROOT CAUSE (user report): video delete hui to wapas nahi aayi, jabke
// usi waqt ka text message recover ho gaya. Text stored message me
// inline hota hai (download nahi chahiye); video ke liye recovery
// DELETE ke waqt download karti thi — tab tak WhatsApp media URL
// expire ho chuka hota hai (ya revoke ke baad media fetch nahi hota),
// download fail → buf null → caption na ho to KUCH bhi nahi bheja jata
// (silent drop). FIX: media AATE HI download karke disk pe cache karo
// (URL taaza hota hai), delete pe cached file bhejo; cache na mile to
// delete-time download fallback. Bounds: per-file 50MB, total cache
// 300MB (FIFO evict), 24h TTL. Sirf doosron ke messages cache hote
// hain (fromMe capture hi nahi hota — owner ke apne deleted messages
// kabhi recover nahi hote).
const ANTIDELETE_MEDIA_DIR = path.join(__dirname, 'database', 'antidelete-media')
// OOM FIX (2026-11-22): 50MB tha — har incoming media (har group me)
// RAM me buffer hota tha, aur fire-and-forget hone ki wajah se kai
// downloads ek saath pile ho jate the. Railway Trial (512MB) pe "Killed".
// Ab 16MB cap + disk stream + max 2 concurrent.
const ANTIDELETE_MEDIA_MAX_FILE = 16 * 1024 * 1024
let antideleteDlActive = 0
const ANTIDELETE_DL_MAX_CONCURRENT = 2
const ANTIDELETE_MEDIA_MAX_TOTAL = 300 * 1024 * 1024
const ANTIDELETE_MEDIA_TTL_MS = 24 * 60 * 60 * 1000

// Baileys wrappers (ephemeral / view-once / document-with-caption) ke
// andar ka asal content nikalo. extractMessageContent mile to wahi,
// warna manual unwrap. Returns { content, mtype }.
// View-once pehchano (raw message se, unwrap se PEHLE — unwrap ke baad
// mtype sirf 'imageMessage'/'videoMessage' rehta hai). .vv cache ke liye.
function isViewOnceMessage(message) {
  try {
    const raw = message || {}
    // Wrapper forms (viewOnceMessage / viewOnceMessageV2, incl. inside ephemeral).
    if (raw.viewOnceMessage || raw.viewOnceMessageV2
      || raw.ephemeralMessage?.message?.viewOnceMessage
      || raw.ephemeralMessage?.message?.viewOnceMessageV2) return true
    // Flag form (2026-11-27 fix): WhatsApp/Baileys kabhi view-once media ko
    // wrapper ke bajaye seedha image/video/audioMessage me `viewOnce: true`
    // flag ke saath bhejta hai. Log me quoted mtype 'imageMessage' aata hai
    // (wrapper nahi), is liye purana check false deta tha aur cache nahi
    // banta tha — .vv "no media found" deti thi (apni photo pe bhi).
    const inner = raw.ephemeralMessage?.message || raw
    const media = inner.imageMessage || inner.videoMessage || inner.audioMessage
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
    // Manual unwrap (fallback + double safety).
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

// Cache prune: 24h se purani files + total 300MB se zyada ho to sab se
// purani files hatao (FIFO). NEVER throws.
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

// Media aate hi download karke disk pe cache karo. Returns file path
// ya null (fail / too big). NEVER throws. Fire-and-forget se call karo
// (capture loop block na ho).
async function cacheAntideleteMedia(chat, id, content, mtype) {
  // OOM FIX (2026-11-22): pehle poori file RAM me buffer hoti thi
  // (Buffer.concat, 50MB tak) aur har incoming media pe fire-and-forget
  // chalta tha — busy group me kai downloads ek saath RAM kha jate the
  // aur Railway container "Killed" ho jata tha. Ab seedha disk pe stream
  // hoti hai, 16MB cap, aur ek waqt me max 2 downloads — zyada aaye to
  // skip (message text phir bhi capture hota hai, sirf media nahi).
  if (antideleteDlActive >= ANTIDELETE_DL_MAX_CONCURRENT) return null
  try {
    const kind = antideleteMediaKind(mtype)
    if (!kind || !content) return null
    // BUGFIX (2026-11-13, live report): content yahan WRAPPER hota hai
    // ({ videoMessage: {...} }), media object nahi. downloadContentFromMessage
    // ko media object chahiye (url/directPath/mediaKey usi me hote hain) —
    // wrapper dene se download hamesha fail hota tha, is liye cache kabhi
    // nahi banti thi aur video recover nahi hoti thi.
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

// Delete-time download (fallback jab cache na ho): unwrapped content
// se seedha download karo. Returns Buffer ya null. NEVER throws.
async function downloadAntideleteMedia(content, mtype) {
  try {
    const kind = antideleteMediaKind(mtype)
    if (!kind || !content) return null
    // BUGFIX (2026-11-13): wrapper nahi, media object do (cache wali wajah upar dekho).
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

// Non-text/non-media types (contact, location, poll, ...) ka ek line summary.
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

// ---------- PER-SESSION MODE: .self / .public (2026-11-10, user order) ----------
// Har paired session ka apna mode hota hai — GLOBAL nahi. Scope:
// 'session:<paired-number>', key 'mode', values 'self' | 'public'.
// Default 'public' (live behavior ab tak hamesha public raha hai — pair.js
// me bad.public = true hardcoded tha). Mode Settings.js me persist hota hai
// (local JSON only), redeploy pe bhi rehta hai.
// .self: sirf jis number ne pair kiya (session owner) commands use kar
//   sakta hai. .public: us session ke DM/group me koi bhi use kar sakta hai.
// ROOT CAUSE (kyun .self kabhi kaam hi nahi karta tha): .self/.public sirf
// global.status badalte thay jise dispatch me KOI parhta hi nahi tha, aur
// pair.js ka gate bad.public pe tha jo hardcoded true tha. Ab dono jagah
// yahi per-session setting parhi jati hai.
function sessionModeKey(botNumber) { return `session:${norm(botNumber)}` }
function getSessionMode(botNumber) { return getSetting(sessionModeKey(botNumber), 'mode', 'public') }
function setSessionMode(botNumber, mode) { return setSetting(sessionModeKey(botNumber), 'mode', mode) }
// ---------- SHARED HELPERS (batch 2026-11-08) ----------
// on/off parsing — EXACT word match, taake "on" aur "off" kabhi mix na hon.
// (Purana /on|enable|1/ regex substring match karta tha.)
function parseOnOff(text) {
  const w = String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean)[0] || ''
  if (['on', 'enable', 'enabled', '1', 'true'].includes(w)) return true
  if (['off', 'disable', 'disabled', '0', 'false'].includes(w)) return false
  return null
}
// Channel JID resolve (invite code se) — .follow wala hi tareeqa.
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
// ---------- PAIR (in-chat pairing code) — FREE, sab users ----------
// Usage: .pair <number> — number likhte hi usi WhatsApp chat me 8-char
// pairing code aa jata hai (wahi requestPairingCode flow jo pair.js /
// web /api/pair use karte hain). Dost code copy kar ke WhatsApp →
// Linked Devices → "Link with phone number instead" me daal ke connect
// kar le. Website dene ki zaroorat nahi.
const PAIRING_DIR = path.join(__dirname, 'kingbadboitimewisher', 'pairing')
// CONCURRENT PAIRING (2026-11-14): code file per-number hai
// (pairing/<digits>.json, pair.js likhta hai), lock bhi per-number (Set)
// — alag numbers ek saath pair kar sakte hain; sirf wahi number block
// hota hai jis ki pairing chal rahi ho (pehle ek global boolean lock tha).
const pairingFileFor = (number) => path.join(PAIRING_DIR, `${String(number || '').replace(/[^0-9]/g, '')}.json`)
const pairInProgress = new Set()
const MAX_PAIR_SESSIONS = 50

function countPairSessions() {
  try {
    if (!fs.existsSync(PAIRING_DIR)) return 0
    return fs.readdirSync(PAIRING_DIR)
      .filter((f) => f !== 'pairing.json' && fs.lstatSync(path.join(PAIRING_DIR, f)).isDirectory())
      .length
  } catch (_) { return 0 }
}

async function isNumberAlreadyPaired(number) {
  const jid = `${number}@s.whatsapp.net`
  // 1) Live session?
  if (global.shadowSessions instanceof Map) {
    for (const [k, s] of global.shadowSessions) {
      if (norm(k) === number && s && s.user) return true
    }
  }
  // 2) Disk creds (registered)? — disk is the ONLY session source now.
  try {
    const credsPath = path.join(PAIRING_DIR, jid, 'creds.json')
    if (fs.existsSync(credsPath)) {
      const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'))
      if (creds && creds.registered && creds.me && creds.me.id) return true
    }
  } catch (_) {}
  return false
}

async function waitForPairingCode(number, startedAt, ms = 60000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    try {
      const data = JSON.parse(fs.readFileSync(pairingFileFor(number), 'utf8'))
      const codeNumber = String(data.number || '').replace(/[^0-9]/g, '')
      const ts = new Date(data.timestamp).getTime()
      if (data.code && codeNumber === number && ts >= startedAt - 5000 && Date.now() - ts < 120000) {
        return data.code
      }
    } catch (_) {}
    await sleep(500)
  }
  return null
}

cmd('pair', async (ctx) => {
  const usage = `Usage: ${ctx.prefix}pair <number>\nExample: ${ctx.prefix}pair 923001234567`
  const raw = (ctx.text || '').split(/\s+/).filter(Boolean)[0] || ''
  const number = raw.replace(/[^0-9]/g, '')
  if (!number) return ctx.reply(usage)
  if (/^0/.test(number)) return ctx.reply(`❌ Number country code ke saath likho (0 se shuru mat karo).\n\n${usage}`)
  if (number.length < 10 || number.length > 15) return ctx.reply(`❌ Number galat hai — country code ke saath 10–15 digits likho.\n\n${usage}`)
  if (pairInProgress.has(number)) return ctx.reply('⏳ Is number ki pairing chal rahi hai — thodi der baad dobara try karo.')
  // Session limit (50) — pair.js MAX_CONCURRENT_CONNECTIONS jaisi hi had.
  const existing = countPairSessions()
  if (existing >= MAX_PAIR_SESSIONS) return ctx.reply(`❌ Session limit full hai (${MAX_PAIR_SESSIONS}/${MAX_PAIR_SESSIONS}) — pehle koi purani session hatao, phir dobara try karo.`)
  // Pehle se connected?
  if (await isNumberAlreadyPaired(number)) return ctx.reply(`✅ +${number} pehle se connected hai — dobara pair karne ki zaroorat nahi.`)
  // Lazy require: pair.js commands.js ko require karta hai (circular) —
  // is liye top-level require nahi, handler ke andar require karo.
  let startpairing
  try { startpairing = require('./pair') } catch (e) { return ctx.reply(`❌ Pairing start nahi hui: ${e.message}`) }
  pairInProgress.add(number)
  const startedAt = Date.now()
  try {
    await ctx.reply(`⏳ *+${number}* ke liye pairing code bana raha hun — thoda wait karo...`)
    await startpairing(`${number}@s.whatsapp.net`)
    const code = await waitForPairingCode(number, startedAt, 60000)
    if (!code) {
      return ctx.reply(`❌ Pairing code generate nahi hua.\n\nDobara try karo ya website se pair karo. (Number sahi hai na? WhatsApp us number pe active hona chahiye.)`)
    }
    await ctx.reply(
      `🔗 *${brandOf(ctx).name} — Pairing Code*\n\n` +
      `Number: +${number}\n` +
      `Code: \`\`\`${code}\`\`\`\n\n` +
      `📱 *Connect karne ka tareeqa:*\n` +
      `1️⃣ WhatsApp kholo → Settings\n` +
      `2️⃣ Linked Devices → Link a Device\n` +
      `3️⃣ *"Link with phone number instead"* pe tap karo\n` +
      `4️⃣ Upar wala code daalo\n\n` +
      `⏰ Code 2 minute me expire ho jayega.`
    )
  } catch (e) {
    await ctx.reply(`❌ Pairing fail ho gaya: ${e.message || 'unknown error'}\nDobara try karo.`)
  } finally {
    pairInProgress.delete(number)
  }
})

// ---------- CHANNEL REACT (.arc) — FREE, sab users, GLOBALLY saare sessions ----------
// Koi bhi use kar sakta hai (koi gate nahi). React GLOBALLY saare sessions
// (saari websites/brands) se hota hai — getActiveSessions() poora global map
// deta hai, sirf is website/session ka nahi. Ye design hai, bug nahi:
// .arc free boost hai, is liye har website ka bot react karta hai.
cmd('arc', async (ctx) => {
  const tokens = (ctx.text || '').split(/\s+/).filter(Boolean)
  const link = tokens[0] || ''
  const rest = tokens.slice(1)
  const usage = `Usage: ${ctx.prefix}arc <channel post link> [emojis]\nExample: ${ctx.prefix}arc https://whatsapp.com/channel/0029Vb8rXu8GufIzCWxRZB02/1234567890 ❤️🔥👍`
  if (!link) return ctx.reply(usage)
  // Link parse: whatsapp.com/channel/<invite>/<postId>
  const m = link.match(/whatsapp\.com\/channel\/([^\s\/]+)(?:\/([^\s\/]+))?/i)
  if (!m) return ctx.reply(`❌ Ye channel post link nahi hai.\n\n${usage}`)
  const inviteCode = m[1]
  let postId = m[2] || ''
  if (!postId && rest.length) {
    // .arc <channel-link> <postId> [emojis] — channelreact style bhi chalega
    if (/^[A-Za-z0-9_-]{4,}$/.test(rest[0]) && !/\p{Emoji}/u.test(rest[0])) postId = rest.shift()
  }
  if (!postId) return ctx.reply(`❌ Post link me post ID nahi hai — poora post link do.\n\n${usage}`)
  let emojis = splitEmojis(rest.join(' '))
  if (!emojis.length) emojis = ['❤️']
  const sessions = getActiveSessions(ctx)
  if (!sessions.length) return ctx.reply(noSessionReply(ctx))
  // Channel JID ek dafa resolve karo (pehli working session se), phir sab se react.
  let channelJid = null
  for (const { sock } of sessions) {
    try {
      if (typeof sock.newsletterMetadata !== 'function') continue
      const info = await withTimeout(sock.newsletterMetadata('invite', inviteCode))
      if (info?.id) { channelJid = info.id; break }
    } catch (_) {}
  }
  if (!channelJid) return ctx.reply('❌ Channel nahi mila — link check karo (invite code galat ho sakta hai).')
  await ctx.reply(`⏳ ${sessions.length} session${sessions.length > 1 ? 's' : ''} se react kar raha hun...`)
  let ok = 0
  const failed = []
  for (let i = 0; i < sessions.length; i++) {
    const { number, sock } = sessions[i]
    const emoji = emojis[i % emojis.length] // har session ko alag emoji (round-robin)
    try {
      if (typeof sock.newsletterReactMessage !== 'function') throw new Error('react support nahi hai')
      await withTimeout(sock.newsletterReactMessage(channelJid, postId, emoji))
      ok++
    } catch (e) { failed.push(`${number} (${emoji}): ${e.message || 'fail'}`) }
    await sleep(400) // rate-limit se bachne ke liye halka gap
  }
  const lines = [`✅ *ARC done* — ${ok}/${sessions.length} session${sessions.length > 1 ? 's' : ''} ne react kiya ${emojis.join(' ')}`]
  if (failed.length) lines.push(`❌ Fail: ${failed.join(' | ')}`)
  lines.push('📌 Sirf post pe react hua — follow/unfollow kuch nahi.')
  await ctx.reply(lines.join('\n'))
})

// ---------- CHANNEL POLL VOTE (.vote) — sab users, sab sessions ----------
// Usage: .vote <channel poll post link> <A ya B ya 1 ya 2>
// Sirf CHANNEL poll — group poll nahi. Channel follow kiye baghair, link se vote.
// Mechanism — Baileys ke decryptPollVote ka ulta (khud verify kiya, round-trip PASS):
//  1) newsletterMetadata('invite', code) se channel JID.
//  2) newsletterFetchMessages se poll post nikalo — har message node ke `plaintext`
//     child me proto.Message protobuf hota hai, us me pollCreationMessageV3/V2/V1
//     (options) aur messageContextInfo.messageSecret (pollEncKey) hota hai.
//     Purana poll ho to `after` cursor se peeche paging karo (max 500 posts).
//  3) Vote encrypt karo: optionHash = sha256(optionName);
//     sign = pollMsgId + pollCreatorJid + voterJid + 'Poll Vote' + 0x01;
//     key0 = HMAC-SHA256(pollEncKey, 32 zero bytes); encKey = HMAC-SHA256(sign, key0);
//     aad = pollMsgId + \0 + voterJid; encPayload = AES-256-GCM(PollVoteMessage).
//     pollCreatorJid = channel JID (Baileys getKeyAuthor jaisa), voterJid = apna JID.
//  4) Har session se relayMessage(channelJid, { pollUpdateMessage }) —
//     generateWAMessageContent me pollUpdate ka branch nahi hai, is liye
//     sendMessage nahi, seedha relayMessage (newsletter plaintext path) use hota hai.
// Har session alag vote karta hai (WhatsApp ke liye har session ek user hai).
function collectNewsletterPlaintexts(result) {
  // newsletterFetchMessages ka IQ result: message_updates -> message nodes,
  // har message node ke `plaintext` child me proto.Message bytes hote hain.
  // Structure har fork me thoda alag ho sakta hai, is liye poora tree scan karo.
  // `node` bhi wapas karo — plaintext me secret na mile to decryptMessageNode
  // (kiuur fork wala tareeqa) se poora message nikaalne ke liye.
  const out = []
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (node.tag === 'message' && node.attrs) {
      const pt = typeof getBinaryNodeChild === 'function' ? getBinaryNodeChild(node, 'plaintext') : null
      const raw = pt?.content
      if (raw) {
        const buf = typeof raw === 'string' ? Buffer.from(raw, 'binary') : Buffer.from(raw)
        out.push({ serverId: String(node.attrs.server_id || node.attrs.message_id || ''), buf, node })
      }
      return
    }
    const children = Array.isArray(node.content) ? node.content : []
    for (const c of children) walk(c)
  }
  walk(result)
  return out
}
// Fetch kiye hue message node ko Baileys ke decryptMessageNode se poora
// message banao (kiuur fork ka tareeqa). Panel wale bhi link se vote is
// liye kar lete hain ke unko poll message secret ke saath mil jata hai —
// plaintext child me secret NAHI hota (live 172/173/174 pe prove), lekin
// node ka `enc` child decrypt karne pe poora message (secret ke saath)
// mil sakta hai. `from` attr fetched node me nahi hota, is liye channel
// JID se set karo (kiuur fork bhi yahi karta hai). Koi bhi step fail ho
// to null — caller plaintext fallback pe jayega.
async function decryptFetchedPollNode(sock, channelJid, node) {
  try {
    if (typeof decryptMessageNode !== 'function') return null
    const me = sock?.authState?.creds?.me
    const repo = sock?.signalRepository
    if (!me?.id || !repo) return null
    const childTags = Array.isArray(node.content) ? node.content.map((c) => c.tag).join(',') : ''
    console.log('[vote-fetch] decrypt try, node children:', childTags || '(none)')
    const n = { ...node, attrs: { ...(node.attrs || {}), from: channelJid } }
    const { fullMessage, decrypt } = decryptMessageNode(n, me.id, me.lid || '', repo, console)
    await decrypt()
    const msg = fullMessage?.message
    if (!msg) return null
    const poll = msg.pollCreationMessage || msg.pollCreationMessageV2 || msg.pollCreationMessageV3
    if (!poll) return null
    const options = (poll.options || []).map((o) => o.optionName).filter(Boolean)
    const secret = poll.encKey || msg.messageContextInfo?.messageSecret
    if (!options.length || !secret?.length) return null
    console.log('[vote-fetch] decrypt OK — secret mila,', options.length, 'options')
    return { options, pollEncKey: Buffer.from(secret) }
  } catch (e) {
    console.log('[vote-fetch] decrypt fail:', e.message)
    return null
  }
}
function encryptPollVote({ pollMsgId, pollCreatorJid, voterJid, pollEncKey, optionName }) {
  const optionHash = crypto.createHash('sha256').update(Buffer.from(optionName, 'utf8')).digest()
  const votePayload = proto.Message.PollVoteMessage.encode({ selectedOptions: [optionHash] }).finish()
  const sign = Buffer.concat([
    Buffer.from(pollMsgId), Buffer.from(pollCreatorJid), Buffer.from(voterJid),
    Buffer.from('Poll Vote'), Buffer.from([1])
  ])
  const key0 = hmacSign(pollEncKey, new Uint8Array(32), 'sha256')
  const encKey = hmacSign(sign, key0, 'sha256')
  const encIv = crypto.randomBytes(12)
  const aad = Buffer.from(`${pollMsgId}\u0000${voterJid}`)
  const encPayload = aesEncryptGCM(votePayload, encKey, encIv, aad)
  return { encPayload: Buffer.from(encPayload), encIv: Buffer.from(encIv) }
}
async function fetchChannelPoll(sock, channelJid, postId) {
  // ROOT CAUSE (deep research 2026-11-09, Baileys issue #2555 + PR #2620):
  // Baileys 7.0.0-rc14 ka newsletterFetchMessages GALAT IQ bhejta hai —
  // <message_updates> channel JID ko — WhatsApp server iska jawab hi
  // nahi deta, is liye har dafa timeout (na count ka masla, na subscribe
  // ka, na pagination ka). Sahi shape WA-Web wali hai: <messages
  // type='jid'> s.whatsapp.net ko, seedha sock.query() se. Baaki sab
  // (scan/decode/encrypt) same rehta hai. Link se seedha vote possible
  // NAHI hai (vote ko option ka exact text + messageSecret chahiye, jo
  // sirf poll message me hota hai) — is liye sahi fetch hi rasta hai.
  if (typeof sock.query !== 'function' || typeof sock.generateMessageTag !== 'function') return { error: 'fetch support nahi hai' }
  console.log('[vote-fetch] start:', channelJid, 'post', postId, '| socket open:', wsIsOpen(sock.ws))
  let after = null
  let searched = 0
  for (let batch = 0; batch < 5; batch++) {
    let result
    let lastErr = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const t0 = Date.now()
      try {
        result = await withTimeout(sock.query({
          tag: 'iq',
          attrs: { id: sock.generateMessageTag(), type: 'get', to: 's.whatsapp.net', xmlns: 'newsletter' },
          // count STRING hona LAZMI hai ('100' — number 100 NAHI). Baileys
          // 7.0.0-rc14 ka binary encoder (lib/WABinary/encode.js:189-193)
          // header me HAR non-null attr gin leta hai, lekin writer loop
          // sirf string attrs likhta hai (typeof === 'string' guard) —
          // number attr likha hi nahi jata, stanza corrupt ho jata hai,
          // WhatsApp stream band kar deta hai (reason 500 badSession) aur
          // pair.js session wipe kar deta hai. 2026-11-09 17:50 + 17:54:
          // count: 100 (number) ne .vote chalatay hi number do dafa
          // force-clean karwaya — encode/decode proof: number -> CORRUPT
          // "end of stream", string -> clean round-trip. PR #2620 bhi
          // count.toString() karta hai; purana code bhi string bhejta tha.
          content: [{ tag: 'messages', attrs: { type: 'jid', jid: channelJid, count: '100', ...(after ? { after: String(after) } : {}) } }]
        }), 45000)
        // Baileys master timeout pe undefined resolve karta hai (purane
        // builds Boom 408 throw karte hain) — undefined ko bhi timeout mano.
        if (!result) throw new Error('Request timeout')
        console.log(`[vote-fetch] batch ${batch + 1} attempt ${attempt + 1} OK in ${Date.now() - t0}ms`)
        lastErr = null
        break
      } catch (e) {
        console.log(`[vote-fetch] batch ${batch + 1} attempt ${attempt + 1} FAIL in ${Date.now() - t0}ms: ${e.message}`)
        lastErr = e
        // Timeout ho to wahi batch dobara try karo (slow socket aksar
        // dusri koshish me jawab de deta hai). Timeout ke ilawa koi
        // error ho to foran wapas — retry bekaar hai.
        if (!/timeout/i.test(e.message || '')) return { error: e.message || 'fetch fail' }
        if (attempt < 2) await sleep(2000)
      }
    }
    if (lastErr) return { error: 'fetch-timeout' }
    const texts = collectNewsletterPlaintexts(result)
    searched += texts.length
    for (const { serverId, buf, node } of texts) {
      if (serverId !== postId) continue
      let decoded
      try { decoded = proto.Message.decode(buf) } catch (_) { continue }
      const poll = decoded.pollCreationMessage || decoded.pollCreationMessageV2 || decoded.pollCreationMessageV3
      if (!poll) return { error: 'not-poll' } // post mila lekin poll nahi hai
      const options = (poll.options || []).map((o) => o.optionName).filter(Boolean)
      if (!options.length) return { error: 'not-poll' }
      const secret = poll.encKey || decoded.messageContextInfo?.messageSecret
      if (secret?.length) return { options, pollEncKey: Buffer.from(secret) }
      // Plaintext me secret nahi hai (live 172/173/174 pe prove) — ab
      // node ko decryptMessageNode se poora message banao. Panel wale bhi
      // link se isi tarah vote karte hain: unko poll message secret ke
      // saath mil jata hai, live nazar rakhne ki zaroorat nahi hoti.
      const viaDecrypt = await decryptFetchedPollNode(sock, channelJid, node)
      if (viaDecrypt) return viaDecrypt
      return { error: 'no-secret' } // vote encrypt nahi ho sakta
    }
    // Agla batch: sab se purani (chhoti) server_id ko cursor banao.
    const ids = texts.map((t) => t.serverId).filter((id) => /^\d+$/.test(id)).map(Number)
    if (!texts.length || !ids.length) break // aur purane posts nahi hain
    const oldest = Math.min(...ids)
    if (after !== null && oldest >= Number(after)) break // cursor aage nahi badha — loop se bacho
    after = String(oldest)
    if (texts.length < 100) break // aakhri batch — is se peeche kuch nahi
  }
  return { error: 'not-found', searched }
}
// Live-updates subscribe (2026-11-09, ROOT CAUSE #4): bot ko channel ki
// live notifications tabhi milti hain jab wo subscribeNewsletterUpdates
// kare — sirf follow karna kaafi nahi. Bina subscribe ke naya poll banne
// ki khabar bot tak aati hi nahi → cache kabhi nahi bharta → har .vote
// fetch pe girta hai → fetch ke plaintext me secret nahi hota → 'no-secret'
// (live 19:11, post 173, deploy ke BAAD bhi). Is liye .vote pe channel
// resolve karte hi subscribe karo (best-effort), taake AGLA poll live
// aaye aur cache ho jaye. Subscription ki duration hoti hai, is liye
// har .vote + har reconnect pe dobara subscribe karo.
async function subscribeChannelLive(sock, channelJid) {
  try {
    if (typeof sock.subscribeNewsletterUpdates !== 'function') return null
    const r = await withTimeout(sock.subscribeNewsletterUpdates(channelJid), 15000)
    global.voteDiag.lastSubscribe = { jid: channelJid, at: Date.now(), result: r ? JSON.stringify(r) : 'ok' }
    console.log('[vote] live-updates subscribed:', channelJid, r ? JSON.stringify(r) : 'ok')
    return r
  } catch (e) {
    global.voteDiag.lastSubscribe = { jid: channelJid, at: Date.now(), error: e.message }
    console.log('[vote] live-updates subscribe failed:', channelJid, e.message)
    return null
  }
}
// .votestatus — owner-only diagnostic: cache me kitne polls hain, last
// subscribe kab hua (OK/FAIL), last cached poll kab aaya, last poll bina
// secret kab dekha. Is se pata chalta hai .vote kyun fail ho raha hai.
// .vote / .pool / .pollvote + .votestatus + .votedebug — PARKED 2026-11-10 (owner order).
// Baileys se link-only channel poll vote possible nahi hai (secret follower
// ko milta hi nahi — live/fetch/decrypt/encKey sab prove). Commands hata
// diye gaye hain; helper functions (fetchChannelPoll, encryptPollVote,
// poll cache + live listener) maujood hain taake .vote wapas aaye to dobara use ho sakein.
// ---------- CHANNEL FOLLOW (.follow) — GLOBAL OWNER ONLY, sab sessions ----------
// Usage: .follow <channel link>
// Link wale channel ko SAARE connected sessions (saari websites) se follow karwaye.
// Sirf global owner (SHADOW) — koi website/brand owner NAHI, chahe wo apni hi
// session pe ho. (needPremium yahan nahi chalta — wo brand owner ko bhi allow karta hai.)
// Follow ka tareeqa: Baileys newsletterFollow(jid) — WMex query
// xwa2_newsletter_join_v2 (shadow-bailiffs -> @whiskeysockets/baileys
// 7.0.0-rc14, lib/Socket/newsletter.js me maujood, verify kiya gaya).
// Channel JID wahi newsletterMetadata('invite', code) se — .arc/.vote wala tareeqa.
cmd('follow', async (ctx) => {
  if (!(await needGlobalOwner(ctx))) return
  const link = (ctx.text || '').split(/\s+/).filter(Boolean)[0] || ''
  const usage = `Usage: ${ctx.prefix}follow <channel link>\nExample: ${ctx.prefix}follow https://whatsapp.com/channel/0029Vb8rXu8GufIzCWxRZB02`
  if (!link) return ctx.reply(usage)
  // Link parse: whatsapp.com/channel/<invite> (post ID ki zaroorat nahi)
  const m = link.match(/whatsapp\.com\/channel\/([^\s\/]+)/i)
  if (!m) return ctx.reply(`❌ Ye WhatsApp channel link nahi hai.\n\n${usage}`)
  const inviteCode = m[1]
  const sessions = getActiveSessions(ctx)
  if (!sessions.length) return ctx.reply(noSessionReply(ctx))
  // Channel JID ek dafa resolve karo (pehli working session se).
  let channelJid = null
  let channelName = ''
  for (const { sock } of sessions) {
    try {
      if (typeof sock.newsletterMetadata !== 'function') continue
      const info = await withTimeout(sock.newsletterMetadata('invite', inviteCode))
      if (info?.id) {
        channelJid = info.id
        channelName = info.name || info.thread_metadata?.name?.text || info.thread_metadata?.name || ''
        break
      }
    } catch (_) {}
  }
  if (!channelJid) return ctx.reply('❌ Channel nahi mila — link check karo (invite code galat ho sakta hai).')
  await ctx.reply(`⏳ ${sessions.length} session${sessions.length > 1 ? 's' : ''} se channel follow kar raha hun...`)
  let ok = 0
  const failed = []
  for (let i = 0; i < sessions.length; i++) {
    const { number, sock } = sessions[i]
    try {
      if (typeof sock.newsletterFollow !== 'function') throw new Error('follow support nahi hai')
      await withTimeout(sock.newsletterFollow(channelJid))
      ok++
    } catch (e) { failed.push(`${number}: ${e.message || 'fail'}`) }
    await sleep(400) // rate-limit se bachne ke liye halka gap
  }
  const lines = [`✅ *FOLLOW done* — ${ok}/${sessions.length} session${sessions.length > 1 ? 's' : ''} ne channel follow kiya${channelName ? ` — *${channelName}*` : ''}`]
  if (failed.length) lines.push(`❌ Fail: ${failed.join(' | ')}`)
  await ctx.reply(lines.join('\n'))
})

// ---------- SESSIONS (FREE) — sirf NAMES, numbers KABHI nahi ----------
// Har session ke owner ka WhatsApp NAME dikhta hai (jo naam unhone apne
// WhatsApp pe rakha hai). Number list me kahin nahi aata — privacy.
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

// ---------- UNFOLLOW (.follow ka ulta) — GLOBAL OWNER ONLY, sab sessions ----------
// Sirf global owner (SHADOW) — koi website/brand owner NAHI. Unfollow GLOBALLY
// saare sessions (saari websites) se hota hai.
cmd('unfollow', async (ctx) => {
  if (!(await needGlobalOwner(ctx))) return
  const link = (ctx.text || '').split(/\s+/).filter(Boolean)[0] || ''
  const usage = `Usage: ${ctx.prefix}unfollow <channel link>\nExample: ${ctx.prefix}unfollow https://whatsapp.com/channel/0029Vb8rXu8GufIzCWxRZB02`
  if (!link) return ctx.reply(usage)
  const m = link.match(/whatsapp\.com\/channel\/([^\s\/]+)/i)
  if (!m) return ctx.reply(`❌ Ye WhatsApp channel link nahi hai.\n\n${usage}`)
  const sessions = getActiveSessions(ctx)
  if (!sessions.length) return ctx.reply(noSessionReply(ctx))
  const resolved = await resolveChannelJid(sessions, m[1])
  if (!resolved) return ctx.reply('❌ Channel nahi mila — link check karo (invite code galat ho sakta hai).')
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
    await sleep(400) // rate-limit se bachne ke liye halka gap
  }
  const lines = [`✅ *UNFOLLOW done* — ${ok}/${sessions.length} session${sessions.length > 1 ? 's' : ''} ne channel unfollow kiya${resolved.name ? ` — *${resolved.name}*` : ''}`]
  if (failed.length) lines.push(`❌ Fail: ${failed.join(' | ')}`)
  await ctx.reply(lines.join('\n'))
})

// ---------- STATUS DOWNLOAD (FREE) — sirf QUOTED status, bulk NAHI ----------
// Flow: WhatsApp pe kisi ka status dekho, us status ke REPLY me .status
// likho → WO WALA status (sirf wahi ek) usi chat me download ho jayega.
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

// ---------- DP DOWNLOAD (FREE) ----------
// .dp <number> / @mention / reply / self → DP fetch karke seedha isi chat me bhejta hai.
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

// ---------- FREE FIRE UID LOOKUP (FREE) ----------
// WalkerZ (wzapi + apni site API) DOWN hai — 2026-11-10 live check: wzapi
// 402 DEPLOYMENT_DISABLED. Is liye chain hai, jo pehle mile wahi:
//  1) Free Fire Community API (developers.freefirecommunity.com) — LIVE,
//     lekin FREE API key chahiye (FF_API_KEY). Key ke baghair 401 aata hai.
//     Key free me banti hai: developers.freefirecommunity.com pe register.
//  2) Apni site API (ff-uid-stats) — WalkerZ proxy, abhi dead.
//  3) Direct WalkerZ — dead, chain me rakha hai (wapas aye to khud chal jaye).
//  4) GameSkinbo (gameskinbo.com) — keyless, HMAC token client-side banta hai.
//  5) WLX DEMON (wlx-demon-info.vercel.app) — keyless (key FFwlx public hai).
//  6) jinix6 mirror (free-ff-api-src-5plp.onrender.com) — keyless.
// (2026-11-10 live test: keyless 4/5/6 teeno dead mile — WLX 500, mirror 404,
// GameSkinbo 405/timeout — is liye key wala #1 hi reliable hai.)
// NOTE: message me API ka owner/dev ka naam KAHIN nahi aata — sirf
// SHADOW MD branding aur player ka data.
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
const ffCache = new Map() // uid -> { data, at } (5 min)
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
// seconds | ms | ISO date string -> unix seconds (ffDate ko seconds chahiye)
function ffTs(v) {
  if (!v) return 0
  if (typeof v === 'string' && /[^0-9]/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? Math.floor(t / 1000) : 0 }
  const n = Number(v)
  if (!Number.isFinite(n) || !n) return 0
  return n > 1e12 ? Math.floor(n / 1000) : n
}
// Community API + jinix6 mirror shape: basicInfo | AccountInfo + clanBasicInfo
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
// GameSkinbo flat shape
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
// WLX DEMON shape: AccountInfo + captainBasicInfo + GuildInfo + creditScoreInfo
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
// GameSkinbo HMAC token (unka public script jaisa): 30s window, base64(uid|ts|sig)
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
  // 1) Apni site API (normalized shape — nickname, level, br_points, ...)
  try {
    const d = await fetchJson(`${FF_API_URL}?uid=${uid}`, { timeout: 12000 })
    if (d && d.success && d.nickname) return done(d)
  } catch (_) {}
  // 2) Free Fire Community API — FREE key chahiye (FF_API_KEY env)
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
  // 3) Direct WalkerZ (raw shape) — server auto-detect, PK pehle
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
  // 4) GameSkinbo — keyless HMAC token
  for (const srv of FF_QUICK_SERVERS) {
    try {
      const d = await fetchJson(`${FF_GSK_URL}?uid=${uid}&token=${encodeURIComponent(ffGskToken(uid))}&region=${srv}`, { timeout: 10000, headers: { 'User-Agent': FF_UA, Accept: '*/*', 'x-api-client': 'gameskinbo-web', Referer: 'https://gameskinbo.com/free_fire_id_checker' } })
      const normed = ffNormGameSkinbo(d, srv, uid)
      if (normed) return done(normed)
    } catch (_) {}
    await sleep(200)
  }
  // 5) WLX DEMON — keyless (public key FFwlx)
  for (const srv of FF_QUICK_SERVERS) {
    try {
      const d = await fetchJson(`${FF_WLX_URL}?uid=${uid}&region=${srv}&key=FFwlx`, { timeout: 10000 })
      const normed = ffNormWlx(d, srv, uid)
      if (normed) return done(normed)
    } catch (_) {}
    await sleep(200)
  }
  // 6) jinix6 mirror — keyless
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
  if (!d) return ctx.reply('❌ Player nahi mila — UID check karo ya thodi der baad dobara try karo.\n(API down bhi ho sakti hai.)')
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

// ---------- FUN (small set only) ----------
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

// ---------- ANIME (small set only) ----------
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
    await ctx.send({ image: { url: d.url }, caption: `🌸 Waifu — ${brandOf(ctx).name}` })
  } catch (_) { await ctx.reply('❌ Waifu nahi mili.') }
})
cmd('neko', async (ctx) => {
  try {
    const d = await fetchJson('https://api.waifu.pics/sfw/neko')
    await ctx.send({ image: { url: d.url }, caption: `🐱 Neko — ${brandOf(ctx).name}` })
  } catch (_) { await ctx.reply('❌ Neko nahi mili.') }
})

// ---------- PROTECTION ----------
// antidelete: delete hui message wapas bhejta hai (setupEventListeners me).
// FIX (2026-11-08): "on/off ek hi reply" ki wajah — DM ya non-admin group me
// needAdmin guard dono baar same reply deta tha. Ab: exact-word parsing,
// on/off ke bilkul alag replies, aur DM me bhi chalta hai (group me admin).
cmd('antidelete', async (ctx) => {
  if (ctx.isGroup && !(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}antidelete on/off\nCurrent (GLOBAL): ${isAntideleteOn() ? 'ON ✅' : 'OFF ❌'}`)
  setSetting('global', 'antidelete', on)
  await ctx.reply(on ? '✅ Anti-delete GLOBAL ON ho gaya — HAR chat (DM/group/nayi chat — sab) me delete hui messages wapas bheji jayengi.' : '❌ Anti-delete GLOBAL OFF ho gaya — delete hui messages wapas nahi aayengi.')
})
cmd('antibot', async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}antibot on/off\nCurrent: ${getSetting(ctx.from, 'antibot', false) ? 'ON ✅' : 'OFF ❌'}`)
  setSetting(ctx.from, 'antibot', on)
  await ctx.reply(on ? '✅ Anti-bot ON ho gaya — bot-like numbers remove hongi. (Owner exempt hai.)' : '❌ Anti-bot OFF ho gaya.')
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
  // LOGIC: .broadcast sirf un GROUPS me bhejta hai jinme bot (ye session)
  // member hai — DMs me NAHI. Har group me 0.8s gap (spam-ban se bachne
  // ke liye). Pehle bina kisi update ke chup-chaap chalta tha, is liye
  // "atak gaya" lagta tha — ab shuru me total batata hai, har 10 groups
  // pe progress deta hai, aur end pe sent/failed count deta hai.
  let groups
  try {
    groups = await ctx.bad.groupFetchAllParticipating()
  } catch (e) { await ctx.reply(`❌ *Broadcast fail!*\nGroups ki list nahi mili: ${e.message}`); return }
  const ids = Object.keys(groups || {})
  if (!ids.length) { await ctx.reply('❌ *Broadcast fail!*\nBot kisi group me nahi hai — broadcast karne ke liye pehle bot ko kisi group me add karo.'); return }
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
  // PER-SESSION restart (2026-11-10, user order): har paired number apna
  // session restart kar sakta hai (isBot) — config owner-only NAHI.
  // Sirf IS session ki socket restart hoti hai (pair.js restartSession);
  // baaki sessions + website chalte rehte hain. process.exit KABHI NAHI —
  // purana code process.exit(0) karta tha jo POORA bot (saare sessions)
  // maar deta tha, aur exit(0) clean exit hai is liye Railway dobara
  // start bhi nahi karta tha.
  if (!ctx.isBot) return ctx.reply('🔒 .restart sirf wohi chala sakta hai jis number ne pair kiya hai.')
  // Status replies SIMPLE rakho (user order): ek line, koi detailing nahi.
  await ctx.reply('🔄 Session restart ho raha hai...')
  try {
    // Lazy require: pair.js commands.js ko require karta hai (circular),
    // is liye top pe require karne se restartSession undefined milta.
    const pair = require('./pair')
    const restartSession = pair && pair.restartSession
    if (typeof restartSession !== 'function') { await ctx.reply('❌ Restart helper nahi mila — Railway se redeploy karo.'); return }
    const res = restartSession(ctx.botNumber)
    if (res === 'nosession') await ctx.reply('❌ Session live nahi mila — dobara pair karo.')
    else if (res === 'pending') await ctx.reply('⏳ Session pehle se restart ho raha hai.')
    else await ctx.reply('✅ Restart shuru ho gaya.')
  } catch (e) { await ctx.reply(`❌ Restart fail: ${e.message}`) }
})
cmd(['premium', 'addprem'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const num = targetNumber(ctx)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}premium <number>`)
  if (!premiumList.includes(num)) { premiumList.push(num); saveJson('./allfunc/premium.json', premiumList); shadowStore.savePremium(premiumList) }
  // Target user ko uske APNE chat me batayo — owner ke number se nahi,
  // seedha us user ke JID pe DM jata hai.
  let dmOk = true
  try {
    await ctx.bad.sendMessage(`${num}@s.whatsapp.net`, { text: `🎉 *${brandOf(ctx).name} — Premium Activated!*\n\nAap premium user ban gaye hain.\nAb aap ${brandOf(ctx).name} ki premium commands use kar sakte hain.\n\n— ${brandOf(ctx).name}` })
  } catch (_) { dmOk = false }
  await ctx.reply(`✅ @${num} premium add kar diya.${dmOk ? '' : '\n⚠️ Us user ko DM nahi gaya (number galat ho sakta hai ya usne bot se kabhi baat nahi ki).'}`)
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
  // Target user ko uske APNE chat me batayo — seedha us user ke JID pe DM.
  let dmOk = true
  try {
    await ctx.bad.sendMessage(`${num}@s.whatsapp.net`, { text: `👑 *${brandOf(ctx).name} — Owner Bana Diya Gaya!*\n\nAap ab ${brandOf(ctx).name} ke owner hain.\nAb aap owner commands use kar sakte hain.\n\n— ${brandOf(ctx).name}` })
  } catch (_) { dmOk = false }
  await ctx.reply(`✅ @${num} owner add kar diya.${dmOk ? '' : '\n⚠️ Us user ko DM nahi gaya (number galat ho sakta hai ya usne bot se kabhi baat nahi ki).'}`)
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
  // Sirf session owner (jis number ne pair kiya, isBot) — owner-only NAHI
  // (2026-11-10 fix: pehle needOwner tha, is liye paired numbers chala hi
  // nahi sakte thay). Mode per-session save hota hai + bad.public bhi turant sync.
  if (!ctx.isBot) return ctx.reply('🔒 .public sirf wohi chala sakta hai jis number ne pair kiya hai.')
  setSessionMode(ctx.botNumber, 'public')
  try { ctx.bad.public = true } catch (_) {}
  await ctx.reply('🌍 PUBLIC mode ON ho gaya.')
})
cmd('self', async (ctx) => {
  // Sirf session owner (jis number ne pair kiya, isBot) — owner-only NAHI.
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
  const next = !getSetting('global', 'autoread', false)
  setSetting('global', 'autoread', next)
  await ctx.reply(`✅ Auto-read ${next ? 'ON' : 'OFF'} ho gaya.`)
})
cmd('autotyping', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const next = !getSetting('global', 'autotyping', false)
  setSetting('global', 'autotyping', next)
  await ctx.reply(`✅ Auto-typing ${next ? 'ON' : 'OFF'} ho gaya.`)
})
cmd('autoreact', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const next = !getSetting('global', 'autoreact', false)
  setSetting('global', 'autoreact', next)
  // Status reply SIMPLE: ek line — koi detailing / "(Saved — redeploy
  // pe bhi rahega)" wali lines nahi (user order).
  await ctx.reply(next ? '✅ Auto-react ON ho gaya.' : '❌ Auto-react OFF ho gaya.')
})
cmd(['setbio', 'bio'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setbio <text>\nExample: ${ctx.prefix}setbio ${brandOf(ctx).name} — online 24/7`)
  try {
    const bio = ctx.text.slice(0, 139) // WhatsApp status max 139 chars
    await ctx.bad.updateProfileStatus(bio)
    await ctx.reply(`✅ Bot bio set kar di:\n${bio}`)
  } catch (e) { await ctx.reply(`❌ ${e.message}`) }
})

// =====================================================================
// ROUND 2 — PORTED COMMANDS (2026-11-10)
// No-API / keyless only — Optimus, al-jin, Kelin-MD2, Wa-guard patterns.
// Koi AI command, lookup, bomber ya key wala command nahi.
// =====================================================================

// ---------- AFK (Kelin-MD2 pattern: in-memory Map + handleMessage hooks) ----------
cmd(['afk'], async (ctx) => {
  const reason = ctx.text || ''
  afkUsers.set(ctx.senderNumber, { reason, since: Date.now() })
  await ctx.reply(`😴 *AFK ON*\n\n@${ctx.senderNumber} ab AFK hai${reason ? ` — ${reason}` : ''}.\nKoi mention kare to bot bata dega. Wapas aate hi koi bhi message bhej do, AFK khatam.`)
})

// ---------- GROUP OPEN / CLOSE (al-jin pattern: groupSettingUpdate) ----------
// 'not_announcement' = sab likh sakte hain, 'announcement' = sirf admins.
// (Flash-MD / Baileys docs se verified — .mute/.unmute bhi yahi use karte hain.)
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

// ---------- JOIN REQUESTS (Baileys: groupRequestParticipantsList/Update) ----------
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

// ---------- DISAPPEARING MESSAGES (Baileys: groupToggleEphemeral) ----------
// Durations WhatsApp ke official options hain: 24h / 7d / 90d / off
// (seconds: 86400 / 604800 / 7776000 / 0 — Flash-MD Group.js se verified).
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

// ---------- GETPP — DP downloadable file + direct link ----------
// .dp image bhejta hai; .getpp DOCUMENT bhejta hai taake save/share ho sake.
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

// ---------- LYRICS (keyless: lyrics.ovh -> lrclib.net fallback) ----------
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

// ---------- CURRENCY (keyless: open.er-api.com, 1h cache) ----------
cmd(['currency'], async (ctx) => {
  const parts = ctx.text.replace(/\bto\b/i, ' ').split(/\s+/).filter(Boolean)
  // Forms: .currency 100 USD PKR | .currency 100 USD to PKR | .currency USD PKR (amount 1)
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

// ---------- BLOCK / UNBLOCK / BLOCKLIST (session owner only — apni WhatsApp) ----------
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

// ---------- GITDL (keyless: codeload.github.com zip, main -> master fallback) ----------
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
    } catch (_) { /* agla branch try karo */ }
  }
  await ctx.reply('❌ Repo download nahi hua — owner/repo ya branch check karo (public repo hona chahiye).')
})

// ---------- FUN TEXT (local lists — koi API nahi) ----------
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

// ---------- ANTI-BADWORD TOGGLE (Wa-guard pattern: per-group setting) ----------
cmd(['antibadword', 'wordlock'], async (ctx) => {
  if (!(await needAdmin(ctx))) return
  const on = parseOnOff(ctx.text)
  if (on === null) return ctx.reply(`Usage: ${ctx.prefix}antibadword on/off\nCurrent: ${getSetting(ctx.from, 'antibadword', false) ? 'ON ✅' : 'OFF ❌'}`)
  setSetting(ctx.from, 'antibadword', on)
  await ctx.reply(on ? '✅ Anti-badword ON — gaali wale messages delete honge.' : '❌ Anti-badword OFF.')
})