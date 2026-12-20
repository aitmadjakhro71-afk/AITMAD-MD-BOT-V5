'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { execFile } = require('child_process')
const axios = require('axios')

function safeReq(name, fallback = null) {
  try { return require(name) } catch (_) { return fallback }
}

const BAILEYS_CANDIDATES = [
  process.env.BAILEYS_PKG,
  'shadow-bailys',
  'shadow-bailiffs',
  'baileys',
  '@whiskeysockets/baileys'
].filter(Boolean)

function getBaileys() {
  if (global.__BAILEYS_MOD__) return global.__BAILEYS_MOD__
  for (const pkg of BAILEYS_CANDIDATES) {
    const mod = safeReq(pkg, null)
    if (mod) return mod.default && !mod.downloadContentFromMessage ? mod.default : mod
  }
  return {}
}

const DL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
const BOT_START_TIME = Date.now()

// ==================== PERSISTENT SETTINGS ====================
const DATA_DIR = path.join(__dirname, '..', 'data')
const SETTINGS_FILE = path.join(DATA_DIR, 'bot_settings.json')
let settingsCache = {}

function loadSettings() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    if (fs.existsSync(SETTINGS_FILE)) {
      const raw = fs.readFileSync(SETTINGS_FILE, 'utf8')
      settingsCache = JSON.parse(raw) || {}
    }
  } catch (_) {
    settingsCache = {}
  }
}
loadSettings()

function saveSettings() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settingsCache, null, 2))
  } catch (_) {}
}

function getSetting(scope, key, defVal = undefined) {
  const s = String(scope || 'global')
  if (settingsCache[s] && Object.prototype.hasOwnProperty.call(settingsCache[s], key)) {
    return settingsCache[s][key]
  }
  return defVal
}

function setSetting(scope, key, value) {
  const s = String(scope || 'global')
  if (!settingsCache[s] || typeof settingsCache[s] !== 'object') settingsCache[s] = {}
  settingsCache[s][key] = value
  saveSettings()
  return value
}

function deleteSetting(scope, key) {
  const s = String(scope || 'global')
  if (settingsCache[s]) {
    delete settingsCache[s][key]
    saveSettings()
  }
}

function sessionModeKey(botNumber) {
  const clean = norm(botNumber || '')
  return `session:${clean || 'default'}`
}

// ==================== JID, SESSION BRAND & PERMISSION HELPERS ====================
function norm(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '')
}

function toJid(num) {
  const clean = norm(num)
  return clean ? `${clean}@s.whatsapp.net` : ''
}

function isGroupJid(jid) {
  return String(jid || '').endsWith('@g.us')
}

function getBotNumber(sock) {
  return norm(sock?.user?.id || sock?.user?.jid || sock?.__aitmadSessionId || '')
}

function getSessionBrand(botNumber) {
  const key = norm(botNumber)
  if (global.sessionBrands && typeof global.sessionBrands === 'object') {
    const b = global.sessionBrands[key] || global.sessionBrands[botNumber]
    if (b && (b.name || b.ownerName)) return b
  }
  try {
    const sbFile = path.join(DATA_DIR, 'session_brands.json')
    if (fs.existsSync(sbFile)) {
      const sb = JSON.parse(fs.readFileSync(sbFile, 'utf8')) || {}
      const found = sb[key] || sb[botNumber]
      if (found && (found.name || found.ownerName)) return found
    }
  } catch (_) {}
  const saved = getSetting(sessionModeKey(key), 'brand', null)
  return saved || { name: 'AITMAD-MD BOT', ownerName: global.OWNER_NAME || 'Owner', owner: key }
}

function setSessionBrand(botNumber, patch = {}) {
  const key = norm(botNumber)
  const cur = getSessionBrand(key)
  const next = { ...cur, ...patch }
  setSetting(sessionModeKey(key), 'brand', next)
  if (global.sessionBrands && typeof global.sessionBrands === 'object') {
    global.sessionBrands[key] = next
  }
  return next
}

function getOwnerNumbers(botNumber) {
  const owners = new Set()
  if (botNumber) owners.add(norm(botNumber))
  const brand = getSessionBrand(botNumber)
  if (brand?.owner) {
    const bo = norm(brand.owner)
    if (bo) owners.add(bo)
  }
  if (global.owner) {
    const go = norm(global.owner)
    if (go) owners.add(go)
  }
  const envOwners = String(process.env.OWNER_NUMBER || process.env.OWNER || '').split(',')
  for (const o of envOwners) {
    const c = norm(o)
    if (c) owners.add(c)
  }
  const cfgOwners = getSetting('global', 'owners', [])
  if (Array.isArray(cfgOwners)) {
    for (const o of cfgOwners) {
      const c = norm(o)
      if (c) owners.add(c)
    }
  }
  const sudoList = getSetting('global', 'sudo', [])
  if (Array.isArray(sudoList)) {
    for (const s of sudoList) {
      const c = norm(s)
      if (c) owners.add(c)
    }
  }
  return owners
}

function getPersonalInboxTargets(sock, botNumber) {
  const targets = new Set()
  const paired = norm(botNumber || getBotNumber(sock))
  if (paired) targets.add(toJid(paired))
  const customOwner = norm(getSetting(sessionModeKey(paired), 'ownerJid', ''))
  if (customOwner) targets.add(toJid(customOwner))
  const brand = getSessionBrand(paired)
  if (brand?.owner) {
    const bo = norm(brand.owner)
    if (bo) targets.add(toJid(bo))
  }
  return [...targets].filter(Boolean)
}

function isOwnerUser(senderJid, botNumber) {
  const s = norm(senderJid)
  if (!s) return false
  return getOwnerNumbers(botNumber).has(s)
}

async function safeSend(sock, jid, payload, quotedMsg = null, opts = {}) {
  if (!sock || !jid) return null
  if (quotedMsg?.key && quotedMsg?.message) {
    try {
      return await sock.sendMessage(jid, payload, {
        quoted: { key: quotedMsg.key, message: quotedMsg.message },
        ...opts
      })
    } catch (_) {
      // Fallback without quoted if Baileys rejects quoted payload
    }
  }
  return await sock.sendMessage(jid, payload, opts)
}

const groupMetaCache = new Map()
async function getGroupMeta(sock, jid, force = false) {
  if (!isGroupJid(jid)) return null
  const cached = groupMetaCache.get(jid)
  if (!force && cached && Date.now() - cached.ts < 60000) return cached.data
  try {
    const meta = await sock.groupMetadata(jid)
    groupMetaCache.set(jid, { ts: Date.now(), data: meta })
    return meta
  } catch (_) {
    return cached?.data || null
  }
}

async function isGroupAdmin(sock, groupJid, userJid) {
  if (!isGroupJid(groupJid)) return false
  const meta = await getGroupMeta(sock, groupJid)
  if (!meta || !Array.isArray(meta.participants)) return false
  const targets = new Set()
  const addTarget = (val) => {
    const n = norm(val)
    if (n) targets.add(n)
  }
  addTarget(userJid)
  const botIdNorm = norm(sock?.user?.id || '')
  if (botIdNorm && targets.has(botIdNorm)) {
    addTarget(sock?.user?.lid)
  }
  return meta.participants.some((p) => {
    if (p.admin !== 'admin' && p.admin !== 'superadmin') return false
    const candidates = [p.id, p.jid, p.lid, p.phoneNumber].map(norm).filter(Boolean)
    return candidates.some((c) => targets.has(c))
  })
}

async function needOwner(ctx) {
  if (ctx.isBot || ctx.isOwner) return true
  await ctx.reply('🔒 Yeh command sirf *Bot Owner / Sudo* ke liye hai.')
  return false
}

async function needGroup(ctx) {
  if (ctx.isGroup) return true
  await ctx.reply('👥 Yeh command sirf *Groups* me kaam karti hai.')
  return false
}

async function needAdmin(ctx) {
  if (!ctx.isGroup) {
    await ctx.reply('👥 Yeh command sirf *Groups* me kaam karti hai.')
    return false
  }
  if (ctx.isBot || ctx.isOwner || ctx.isAdmin) return true
  await ctx.reply('🛡️ Is command ke liye *Group Admin* hona zaroori hai.')
  return false
}

async function needBotAdmin(ctx) {
  if (!ctx.isGroup) {
    await ctx.reply('👥 Yeh command sirf *Groups* me kaam karti hai.')
    return false
  }
  if (ctx.isBotAdmin) return true
  await ctx.reply('🤖 Mujhe is group me pehle *Admin* banao!')
  return false
}

function parseOnOff(text) {
  const t = String(text || '').trim().toLowerCase()
  if (['on', 'enable', 'true', '1', 'yes', 'start', 'active'].includes(t)) return true
  if (['off', 'disable', 'false', '0', 'no', 'stop', 'inactive'].includes(t)) return false
  return null
}

function pick(arr) {
  if (!Array.isArray(arr) || !arr.length) return null
  return arr[Math.floor(Math.random() * arr.length)]
}

// ==================== TEMP FILES & COMMAND EXECUTION ====================
function dlTmpPath(ext = 'bin') {
  const id = crypto.randomBytes(6).toString('hex')
  return path.join(os.tmpdir(), `aitmad_${Date.now()}_${id}.${ext}`)
}

function rmTmp(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.rmSync(filePath, { recursive: true, force: true })
  } catch (_) {}
}

function runCmd(bin, args = [], timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 25 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message))
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

async function fetchJson(url, opts = {}) {
  const res = await axios.get(url, {
    timeout: opts.timeout || 15000,
    maxRedirects: 5,
    headers: {
      'User-Agent': DL_UA,
      Accept: 'application/json, text/plain, */*',
      ...(opts.headers || {})
    },
    params: opts.params
  })
  return res.data
}

async function fetchBuffer(url, opts = {}) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: opts.timeout || 30000,
    maxRedirects: 5,
    maxContentLength: 90 * 1024 * 1024,
    maxBodyLength: 90 * 1024 * 1024,
    headers: {
      'User-Agent': DL_UA,
      Accept: '*/*',
      ...(opts.headers || {})
    }
  })
  return Buffer.from(res.data)
}

// ==================== MEDIA DOWNLOAD & CONVERSION ====================
async function downloadMediaFromMessage(msgObj, mediaTypeHint = null) {
  const baileys = getBaileys()
  const dlFn = baileys.downloadContentFromMessage
  if (typeof dlFn !== 'function') {
    throw new Error('Baileys downloadContentFromMessage unavailable')
  }
  const rawInput = (msgObj && typeof msgObj === 'object')
    ? (msgObj.message || msgObj.msg || msgObj)
    : null
  const unwrapped = unwrapMessageLayers(rawInput)
  if (!unwrapped) throw new Error('Empty message')

  const candidates = [
    ['stickerMessage', 'sticker'],
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['documentMessage', 'document'],
    ['ptvMessage', 'video']
  ]
  for (const [key, type] of candidates) {
    if (unwrapped[key]) {
      const media = unwrapped[key]
      const stream = await dlFn(media, mediaTypeHint || type)
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      return {
        buffer: Buffer.concat(chunks),
        mediaType: type,
        msgKey: key,
        mimetype: media.mimetype || '',
        caption: media.caption || '',
        fileName: media.fileName || '',
        ptt: Boolean(media.ptt),
        isPtv: key === 'ptvMessage'
      }
    }
  }
  throw new Error('Koi media nahi mili.')
}

function isValidOggOpus(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 100 &&
    buf.subarray(0, 4).toString('ascii') === 'OggS' &&
    buf.includes(Buffer.from('OpusHead'))
  )
}

function isValidAudioHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length <= 100) return false
  if (isValidOggOpus(buf)) return true
  const head3 = buf.subarray(0, 3).toString('ascii')
  const head4 = buf.subarray(0, 4).toString('ascii')
  if (head3 === 'ID3' || head4 === 'RIFF' || head4 === 'fLaC' || head4 === 'OggS') return true
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true // MP3 ADTS/MPEG frame sync
  return false
}

function getFfmpegBins() {
  const bins = []
  const staticBin = safeReq('ffmpeg-static', null)
  if (typeof staticBin === 'string' && staticBin && fs.existsSync(staticBin)) bins.push(staticBin)
  bins.push('ffmpeg')
  return [...new Set(bins)]
}

// Always output valid WhatsApp Voice Note (OGG Opus + ptt: true)
async function convertAudioToOpusPtt(inputBuf, inputExt = 'mp3', rateFactor = null) {
  if (!Buffer.isBuffer(inputBuf) || inputBuf.length <= 100) {
    throw new Error('Input audio buffer is empty or invalid.')
  }
  if (isValidOggOpus(inputBuf) && (!rateFactor || Number(rateFactor) === 1)) {
    return {
      buffer: inputBuf,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true
    }
  }
  const inPath = dlTmpPath(inputExt)
  const outPath = dlTmpPath('ogg')
  try {
    fs.writeFileSync(inPath, inputBuf)
    const argVariants = []
    if (rateFactor && Number(rateFactor) !== 1) {
      const factor = Math.max(0.5, Math.min(2.0, Number(rateFactor)))
      argVariants.push(['-y', '-i', inPath, '-filter:a', `atempo=${factor}`, '-vn', '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-ar', '48000', '-application', 'voip', '-f', 'ogg', outPath])
    }
    argVariants.push(['-y', '-i', inPath, '-vn', '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-ar', '48000', '-application', 'voip', '-f', 'ogg', outPath])
    argVariants.push(['-y', '-i', inPath, '-vn', '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-f', 'ogg', outPath])

    for (const bin of getFfmpegBins()) {
      for (const args of argVariants) {
        try {
          rmTmp(outPath)
          await runCmd(bin, args, 30000)
          if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
            const outBuf = fs.readFileSync(outPath)
            if (isValidOggOpus(outBuf)) {
              return {
                buffer: outBuf,
                mimetype: 'audio/ogg; codecs=opus',
                ptt: true
              }
            }
          }
        } catch (_) {}
      }
    }
  } finally {
    rmTmp(inPath)
    rmTmp(outPath)
  }

  // Only return inputBuf as PTT if it is ALREADY a valid OGG/Opus stream
  if (isValidOggOpus(inputBuf)) {
    return {
      buffer: inputBuf,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true
    }
  }
  throw new Error('PTT OGG/Opus conversion failed (ffmpeg/libopus required to encode voice note).')
}

async function applyAudioFilter(inputBuf, filterExpr, inputExt = 'ogg') {
  const inPath = dlTmpPath(inputExt)
  const outPath = dlTmpPath('ogg')
  try {
    fs.writeFileSync(inPath, inputBuf)
    await runCmd(safeReq('ffmpeg-static', 'ffmpeg') || 'ffmpeg', ['-y', '-i', inPath, '-vn', '-af', filterExpr, '-c:a', 'libopus', '-b:a', '64k', outPath])
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
      return fs.readFileSync(outPath)
    }
    throw new Error('Audio filter output empty')
  } finally {
    rmTmp(inPath)
    rmTmp(outPath)
  }
}

async function convertToStickerBuffer(inputBuf, isVideo = false) {
  const vid = isVideo === true || isVideo === 'mp4' || isVideo === 'video'
  const ext = vid ? 'mp4' : 'png'
  const inPath = dlTmpPath(ext)
  const outPath = dlTmpPath('webp')
  try {
    fs.writeFileSync(inPath, inputBuf)
    const vf = vid
      ? 'scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:-1:-1:color=white@0.0'
      : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=white@0.0'
    const args = vid
      ? ['-y', '-i', inPath, '-vcodec', 'libwebp', '-vf', vf, '-loop', '0', '-ss', '00:00:00', '-t', '00:00:06', '-preset', 'default', '-an', '-vsync', '0', outPath]
      : ['-y', '-i', inPath, '-vcodec', 'libwebp', '-vf', vf, '-preset', 'default', outPath]
    let lastErr = null
    for (const bin of getFfmpegBins()) {
      try {
        rmTmp(outPath)
        await runCmd(bin, args, 35000)
        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
          return fs.readFileSync(outPath)
        }
      } catch (e) {
        lastErr = e
      }
    }
    throw lastErr || new Error('Sticker conversion failed')
  } finally {
    rmTmp(inPath)
    rmTmp(outPath)
  }
}

// ==================== VIEW-ONCE (TEXT + MEDIA) ENGINE ====================
function unwrapMessageLayers(message, maxDepth = 10) {
  let cur = message
  for (let i = 0; i < maxDepth && cur && typeof cur === 'object'; i++) {
    if (cur.ephemeralMessage?.message) { cur = cur.ephemeralMessage.message; continue }
    if (cur.viewOnceMessage?.message) { cur = cur.viewOnceMessage.message; continue }
    if (cur.viewOnceMessageV2?.message) { cur = cur.viewOnceMessageV2.message; continue }
    if (cur.viewOnceMessageV2Extension?.message) { cur = cur.viewOnceMessageV2Extension.message; continue }
    if (cur.deviceSentMessage?.message) { cur = cur.deviceSentMessage.message; continue }
    if (cur.editedMessage?.message?.protocolMessage?.editedMessage) { cur = cur.editedMessage.message.protocolMessage.editedMessage; continue }
    if (cur.editedMessage?.message) { cur = cur.editedMessage.message; continue }
    if (cur.documentWithCaptionMessage?.message) { cur = cur.documentWithCaptionMessage.message; continue }
    break
  }
  return cur
}

function isViewOnceMessage(message, depth = 0) {
  if (!message || typeof message !== 'object' || depth > 8) return false
  if (message.viewOnceMessage || message.viewOnceMessageV2 || message.viewOnceMessageV2Extension) return true
  if (message.viewOnce === true) return true

  const mediaKeys = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'ptvMessage', 'extendedTextMessage']
  for (const k of mediaKeys) {
    const sub = message[k]
    if (sub && typeof sub === 'object') {
      if (sub.viewOnce === true) return true
      if (sub.contextInfo?.isViewOnce === true) return true
    }
  }

  const wrappers = ['ephemeralMessage', 'deviceSentMessage', 'editedMessage', 'documentWithCaptionMessage']
  for (const w of wrappers) {
    if (message[w]?.message && isViewOnceMessage(message[w].message, depth + 1)) return true
  }
  return false
}

function extractViewOnceText(inner) {
  if (!inner || typeof inner !== 'object') return ''
  if (typeof inner.conversation === 'string' && inner.conversation.trim()) {
    return inner.conversation.trim()
  }
  if (inner.extendedTextMessage?.text) {
    return String(inner.extendedTextMessage.text).trim()
  }
  if (inner.imageMessage?.caption) return String(inner.imageMessage.caption).trim()
  if (inner.videoMessage?.caption) return String(inner.videoMessage.caption).trim()
  if (inner.documentMessage?.caption) return String(inner.documentMessage.caption).trim()
  return ''
}

async function extractViewOncePayload(rawMessage) {
  if (!isViewOnceMessage(rawMessage)) return null
  const inner = unwrapMessageLayers(rawMessage)
  if (!inner) return null

  const hasMedia = Boolean(
    inner.imageMessage ||
    inner.videoMessage ||
    inner.audioMessage ||
    inner.ptvMessage ||
    inner.documentMessage
  )

  if (hasMedia) {
    const dl = await downloadMediaFromMessage(inner)
    return {
      kind: dl.isPtv ? 'ptv' : dl.mediaType,
      isText: false,
      buffer: dl.buffer,
      mimetype: dl.mimetype,
      caption: dl.caption || '',
      fileName: dl.fileName || '',
      ptt: dl.ptt
    }
  }

  const textContent = extractViewOnceText(inner)
  if (textContent) {
    return {
      kind: 'text',
      isText: true,
      text: textContent
    }
  }

  return null
}

const processedAutoVvIds = new Set()

async function handleAutoViewOnce(sock, m, botNumber) {
  try {
    if (!m?.message || m.key?.fromMe) return
    if (!getSetting(sessionModeKey(botNumber), 'autovv', true)) return
    if (!isViewOnceMessage(m.message)) return

    const msgId = m.key?.id || ''
    if (msgId && processedAutoVvIds.has(msgId)) return
    if (msgId) {
      processedAutoVvIds.add(msgId)
      if (processedAutoVvIds.size > 200) {
        const first = processedAutoVvIds.values().next().value
        processedAutoVvIds.delete(first)
      }
    }

    const payload = await extractViewOncePayload(m.message)
    if (!payload) return

    const senderJid = m.sender || m.key?.participant || m.key?.remoteJid || ''
    const senderNum = norm(senderJid) || 'Unknown'
    const senderName = m.pushName || senderNum
    const chatJid = m.chat || m.key?.remoteJid || ''
    let chatLabel = 'Private Chat'
    if (isGroupJid(chatJid)) {
      const meta = await getGroupMeta(sock, chatJid)
      chatLabel = meta?.subject ? `${meta.subject} (Group)` : `Group (${norm(chatJid)})`
    }
    const timestamp = new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })

    const targets = getPersonalInboxTargets(sock, botNumber)
    if (!targets.length) return

    const header =
      `👁️ *AUTO VIEW-ONCE CAPTURED*\n` +
      `• *Type:* ${payload.isText ? 'View-Once Text 📝' : `View-Once ${payload.kind.toUpperCase()}`}\n` +
      `• *Sender:* ${senderName} (+${senderNum})\n` +
      `• *Chat:* ${chatLabel}\n` +
      `• *Time:* ${timestamp}`

    for (const targetJid of targets) {
      try {
        if (payload.isText) {
          await sock.sendMessage(targetJid, {
            text: `${header}\n\n💬 *Decrypted Text:*\n${payload.text}`
          })
          continue
        }

        const caption = payload.caption ? `${header}\n\n📝 *Caption:* ${payload.caption}` : header
        if (payload.kind === 'image') {
          await sock.sendMessage(targetJid, { image: payload.buffer, caption })
        } else if (payload.kind === 'video' || payload.kind === 'ptv') {
          await sock.sendMessage(targetJid, { video: payload.buffer, caption, ptv: payload.kind === 'ptv' })
        } else if (payload.kind === 'audio') {
          await sock.sendMessage(targetJid, { text: header })
          await sock.sendMessage(targetJid, {
            audio: payload.buffer,
            mimetype: payload.mimetype || 'audio/ogg; codecs=opus',
            ptt: true
          })
        } else {
          await sock.sendMessage(targetJid, {
            document: payload.buffer,
            mimetype: payload.mimetype || 'application/octet-stream',
            fileName: payload.fileName || 'viewonce_file',
            caption
          })
        }
      } catch (_) {}
    }
  } catch (err) {
    console.error('[autovv] error:', err?.message || err)
  }
}

// ==================== NATURAL NORMAL-SPEED FEMALE URDU/ENGLISH TTS ENGINE ====================
const ROMAN_URDU_HINT_RE = /\b(assalam|alaikum|salam|kya|kaise|kaisa|kaisi|hai|hain|nahi|nhi|haan|han|mein|main|tum|aap|hum|woh|yeh|karo|karna|karti|karta|acha|accha|theek|thik|shukriya|mehrbani|yaar|bhai|jaan|pyaar|mohabbat|dil|zindagi|khuda|allah|hafiz|subah|raat|waqt|samajh|batao|bolo|sunao|chalo|abhi|phir|lekin|magar|kyun|kab|kahan|kaun|kitna|bohot|bahut)\b/i

function detectFemaleVoiceConfig(text, requestedLang = 'auto') {
  const hasUrduScript = /[\u0600-\u06FF]/.test(text)
  const isRomanUrdu = !hasUrduScript && ROMAN_URDU_HINT_RE.test(text)
  const req = String(requestedLang || 'auto').toLowerCase()

  if (hasUrduScript) {
    return { edgeVoice: 'ur-PK-UzmaNeural', gLang: 'ur', rate: '+0%' }
  }
  if (req === 'ur' || req === 'urdu' || req === 'hi' || isRomanUrdu) {
    return { edgeVoice: 'hi-IN-SwaraNeural', gLang: 'ur', rate: '+0%' }
  }
  return { edgeVoice: 'en-US-JennyNeural', gLang: req === 'auto' ? 'en' : req, rate: '+0%' }
}

const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY || 'sk_e7f5c1b6fc3489674127b8f9ce94775a03e3f691fd6e4e65'
const ELEVENLABS_VOICES = [
  '21m00Tcm4TlvDq8ikWAM', // 1: Rachel (Natural everyday female)
  'EXAVITQu4vr4xnSDxMaL', // 2: Bella (Soft normal female)
  'MF3mGyEYCl7XYWbV9V6O', // 3: Elli (Clear normal female)
  '21m00Tcm4TlvDq8ikWAM',
  'EXAVITQu4vr4xnSDxMaL',
  'MF3mGyEYCl7XYWbV9V6O',
  '21m00Tcm4TlvDq8ikWAM',
  'EXAVITQu4vr4xnSDxMaL'
]

async function synthesizeElevenLabsTts(text, voiceIndex = 0) {
  const apiKey = String(process.env.ELEVENLABS_API_KEY || ELEVENLABS_API_KEY || '').trim()
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY set nahi hai.')
  const idx = Math.max(0, Math.min(ELEVENLABS_VOICES.length - 1, Number(voiceIndex) || 0))
  const voiceId = ELEVENLABS_VOICES[idx]

  // Request native OGG/Opus directly from ElevenLabs so WhatsApp PTT works with NO ffmpeg needed!
  const opusFormats = ['opus_48000_64', 'opus_48000_32', 'opus_48000_96', 'opus_48000_128']
  let lastErr = null

  for (const fmt of opusFormats) {
    try {
      const res = await axios.post(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=${fmt}`,
        {
          text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: 0.42,
            similarity_boost: 0.72,
            style: 0.15,
            use_speaker_boost: true
          }
        },
        {
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/ogg, application/ogg, */*'
          },
          responseType: 'arraybuffer',
          timeout: 30000
        }
      )
      const buf = Buffer.from(res.data)
      if (buf.length > 200) return { buffer: buf, isOgg: isValidOggOpus(buf), format: fmt }
    } catch (err) {
      let msg = err?.message || 'ElevenLabs request failed'
      try {
        if (err?.response?.data) {
          const parsed = JSON.parse(Buffer.from(err.response.data).toString('utf8'))
          if (parsed?.detail?.message) msg = parsed.detail.message
          else if (typeof parsed?.detail === 'string') msg = parsed.detail
        }
      } catch (_) {}
      lastErr = new Error(msg)
      // Stop retrying formats if auth/quota error
      const status = err?.response?.status
      if (status === 401 || status === 402 || status === 403) throw lastErr
    }
  }
  throw lastErr || new Error('ElevenLabs Opus PTT generate nahi ho saka.')
}

async function synthesizeTtsAudio(text, lang = 'auto', opts = {}) {
  let cleanedText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1000)
  if (!cleanedText) throw new Error('Text empty hai.')

  let voiceIdx = Number(opts.voiceIndex || 0)
  const numPrefix = cleanedText.match(/^([1-8])\s+([\s\S]+)$/)
  if (numPrefix) {
    voiceIdx = Number(numPrefix[1]) - 1
    cleanedText = numPrefix[2].trim()
  }

  // Strictly ElevenLabs ONLY -> ALWAYS OGG/Opus PTT voice note (never MP3)
  const el = await synthesizeElevenLabsTts(cleanedText, voiceIdx)
  if (el?.isOgg) {
    return {
      buffer: el.buffer,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true
    }
  }
  // If ElevenLabs returned non-OGG container bytes, convert to OGG/Opus PTT
  if (el?.buffer && el.buffer.length > 200) {
    try {
      return await convertAudioToOpusPtt(el.buffer, 'ogg', null)
    } catch (_) {
      // Return ElevenLabs Opus bytes as voice note (no MP3 fallback)
      return {
        buffer: el.buffer,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: true
      }
    }
  }
  throw new Error('ElevenLabs se PTT voice note generate nahi ho saka.')
}

// ==================== META AI BRIDGE (NO API KEY NEEDED) ====================
const META_AI_JID = '13135550002@s.whatsapp.net'
const metaAiQueues = new WeakMap()

function isMetaAiJid(jid) {
  const clean = norm(jid)
  return clean === '13135550002' || String(jid || '').toLowerCase() === META_AI_JID
}

function isMetaAiMessage(msg) {
  if (!msg?.key) return false
  return (
    isMetaAiJid(msg.key.remoteJid) ||
    isMetaAiJid(msg.key.remoteJidAlt) ||
    isMetaAiJid(msg.key.participant)
  )
}

function extractPlainMessageText(rawMessage) {
  const inner = unwrapMessageLayers(rawMessage)
  if (!inner || typeof inner !== 'object') return ''
  return String(
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.imageMessage?.caption ||
    inner.videoMessage?.caption ||
    inner.documentMessage?.caption ||
    inner.botInvokeMessage?.message?.extendedTextMessage?.text ||
    ''
  ).trim()
}

function setupMetaAiBridge(sock) {
  if (!sock || sock.__metaAiBridgeInstalled) return
  sock.__metaAiBridgeInstalled = true
  if (!metaAiQueues.has(sock)) metaAiQueues.set(sock, [])

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const queue = metaAiQueues.get(sock)
    if (!queue || !queue.length) return
    for (const msg of messages || []) {
      if (!msg?.key || msg.key.fromMe) continue
      if (!isMetaAiMessage(msg)) continue
      const txt = extractPlainMessageText(msg.message)
      if (!txt) continue
      const waiter = queue.shift()
      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.resolve(txt)
      }
    }
  })
}

async function askMetaAiFallback(prompt, persona = '') {
  const enc = encodeURIComponent(prompt)
  const endpoints = [
    // New Pollinations OpenAI-compatible gateway (only if key is configured)
    async () => {
      const key = String(process.env.POLLINATIONS_API_KEY || '').trim()
      if (!key) return ''
      const res = await axios.post(
        'https://gen.pollinations.ai/v1/chat/completions',
        {
          model: 'openai',
          messages: [
            { role: 'system', content: `You are ${persona || 'Meta AI'}, a helpful WhatsApp assistant.` },
            { role: 'user', content: prompt }
          ]
        },
        { timeout: 18000, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } }
      )
      return res.data?.choices?.[0]?.message?.content || ''
    },
    // Keyless public Meta AI / GPT / Chat APIs
    async () => {
      const d = await fetchJson(`https://api.siputzx.my.id/api/ai/metaai?query=${enc}`, { timeout: 15000 })
      return d?.data || d?.result || d?.response || ''
    },
    async () => {
      const d = await fetchJson(`https://apis.davidcyriltech.my.id/ai/gpt4?text=${enc}`, { timeout: 15000 })
      return d?.message || d?.result || d?.response || ''
    },
    async () => {
      const d = await fetchJson(`https://api.giftedtech.web.id/api/ai/gpt4?apikey=gifted&q=${enc}`, { timeout: 15000 })
      return d?.result || d?.data || d?.message || ''
    },
    async () => {
      const d = await fetchJson(`https://bk9.fun/ai/chatgpt?q=${enc}`, { timeout: 15000 })
      return d?.BK9 || d?.result || ''
    },
    async () => {
      const d = await fetchJson(`https://api.ryzendesu.vip/api/ai/chatgpt?text=${enc}`, { timeout: 15000 })
      return d?.response || d?.result || ''
    },
    async () => {
      const d = await fetchJson(`https://api.agatz.xyz/api/gpt4?message=${enc}`, { timeout: 15000 })
      return d?.data || d?.result || ''
    }
  ]

  for (const fn of endpoints) {
    try {
      const out = await fn()
      const clean = typeof out === 'string' ? out.trim() : ''
      if (clean && !/legacy api|not found/i.test(clean)) return clean
    } catch (_) {}
  }
  return ''
}

async function askMetaAiBridge(sock, prompt, opts = {}) {
  const cleanPrompt = String(prompt || '').trim()
  if (!cleanPrompt) throw new Error('Prompt empty hai.')
  const persona = String(opts.persona || '').trim()
  const timeoutMs = Number(opts.timeoutMs || 20000)

  // 1) Custom external Meta AI HTTP Bridge (if META_AI_BRIDGE_URL is configured)
  const bridgeUrl = String(process.env.META_AI_BRIDGE_URL || '').trim()
  if (bridgeUrl) {
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (process.env.META_AI_BRIDGE_KEY) {
        headers.Authorization = `Bearer ${process.env.META_AI_BRIDGE_KEY}`
      }
      const res = await axios.post(
        bridgeUrl,
        {
          prompt: cleanPrompt,
          text: cleanPrompt,
          message: cleanPrompt,
          query: cleanPrompt,
          persona: persona || 'metaai'
        },
        { timeout: timeoutMs, headers }
      )
      const data = res.data
      const ans = typeof data === 'string'
        ? data
        : (data?.reply || data?.response || data?.answer || data?.text || data?.message || data?.result || data?.data?.reply || data?.data?.text || '')
      if (String(ans || '').trim()) return String(ans).trim()
    } catch (_) {}
  }

  // 2) Native WhatsApp Meta AI Bridge (13135550002@s.whatsapp.net) via connected Baileys socket
  if (sock && typeof sock.sendMessage === 'function' && sock.ev) {
    setupMetaAiBridge(sock)
    const queue = metaAiQueues.get(sock) || []
    metaAiQueues.set(sock, queue)
    try {
      const waReply = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = queue.indexOf(entry)
          if (idx >= 0) queue.splice(idx, 1)
          reject(new Error('Meta AI bridge timeout'))
        }, timeoutMs)
        const entry = { resolve, reject, timer }
        queue.push(entry)
        sock.sendMessage(META_AI_JID, { text: cleanPrompt }).catch((err) => {
          clearTimeout(timer)
          const idx = queue.indexOf(entry)
          if (idx >= 0) queue.splice(idx, 1)
          reject(err)
        })
      })
      if (waReply && String(waReply).trim()) return String(waReply).trim()
    } catch (_) {}
  }

  // 3) Keyless AI fallbacks (no retired text.pollinations.ai 404 host)
  const fallback = await askMetaAiFallback(cleanPrompt, persona)
  if (fallback) return fallback
  throw new Error('Meta AI Bridge ne reply nahi diya (check karein ke is WhatsApp number par Meta AI enabled hai ya META_AI_BRIDGE_URL set karein).')
}

// ==================== RUNTIME CACHES & GAME STATE ====================
const antiDeleteVault = new Map()
global.antiDeleteVault = antiDeleteVault
const groupGames = new Map()
const funQuizState = new Map()
global.__aitmadCaches = { groupMetaCache, processedAutoVvIds, antiDeleteVault, groupGames, funQuizState }


global.getBotSetting = getSetting
global.setBotSetting = setSetting

module.exports = {
  DL_UA,
  BOT_START_TIME,
  safeReq,
  getBaileys,
  getSetting,
  setSetting,
  deleteSetting,
  sessionModeKey,
  norm,
  toJid,
  isGroupJid,
  getBotNumber,
  getSessionBrand,
  setSessionBrand,
  getOwnerNumbers,
  getPersonalInboxTargets,
  isOwnerUser,
  safeSend,
  groupMetaCache,
  getGroupMeta,
  isGroupAdmin,
  needOwner,
  needGroup,
  needAdmin,
  needBotAdmin,
  parseOnOff,
  pick,
  dlTmpPath,
  rmTmp,
  runCmd,
  fetchJson,
  fetchBuffer,
  downloadMediaFromMessage,
  convertAudioToOpusPtt,
  applyAudioFilter,
  convertToStickerBuffer,
  unwrapMessageLayers,
  isViewOnceMessage,
  extractViewOnceText,
  extractViewOncePayload,
  handleAutoViewOnce,
  detectFemaleVoiceConfig,
  synthesizeTtsAudio,
  META_AI_JID,
  isMetaAiJid,
  setupMetaAiBridge,
  askMetaAiBridge,
  getFfmpegBins,
  antiDeleteVault,
  groupGames,
  funQuizState
}