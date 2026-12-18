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
  const target = norm(userJid)
  return meta.participants.some((p) => {
    const pNum = norm(p.id || p.jid || '')
    return pNum === target && (p.admin === 'admin' || p.admin === 'superadmin')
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
    headers: { 'User-Agent': DL_UA, ...(opts.headers || {}) },
    params: opts.params
  })
  return res.data
}

async function fetchBuffer(url, opts = {}) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: opts.timeout || 25000,
    maxContentLength: 80 * 1024 * 1024,
    headers: { 'User-Agent': DL_UA, ...(opts.headers || {}) }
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
  const unwrapped = unwrapMessageLayers(msgObj)
  if (!unwrapped) throw new Error('Empty message')

  const candidates = [
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['stickerMessage', 'sticker'],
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

// Always output valid WhatsApp Voice Note (OGG Opus + ptt: true)
async function convertAudioToOpusPtt(inputBuf, inputExt = 'mp3', rateFactor = null) {
  if (!Buffer.isBuffer(inputBuf) || inputBuf.length <= 100) {
    throw new Error('Input audio buffer is empty or invalid.')
  }
  const inPath = dlTmpPath(inputExt)
  const outPath = dlTmpPath('ogg')
  try {
    fs.writeFileSync(inPath, inputBuf)
    const args = ['-y', '-i', inPath]
    if (rateFactor && Number(rateFactor) !== 1) {
      const factor = Math.max(0.5, Math.min(2.0, Number(rateFactor)))
      args.push('-filter:a', `atempo=${factor}`)
    }
    args.push('-vn', '-c:a', 'libopus', '-b:a', '48k', '-ac', '1', '-ar', '48000', '-application', 'voip', '-f', 'ogg', outPath)
    await runCmd('ffmpeg', args)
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
  } catch (_) {
  } finally {
    rmTmp(inPath)
    rmTmp(outPath)
  }

  // Only return inputBuf as PTT if it is ALREADY a valid OGG/Opus stream (never send MP3/WAV as ptt: true)
  if (isValidOggOpus(inputBuf)) {
    return {
      buffer: inputBuf,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true
    }
  }
  throw new Error('PTT OGG/Opus conversion failed (ffmpeg required to encode valid OGG/Opus voice note).')
}

async function applyAudioFilter(inputBuf, filterExpr, inputExt = 'ogg') {
  const inPath = dlTmpPath(inputExt)
  const outPath = dlTmpPath('ogg')
  try {
    fs.writeFileSync(inPath, inputBuf)
    await runCmd('ffmpeg', ['-y', '-i', inPath, '-vn', '-af', filterExpr, '-c:a', 'libopus', '-b:a', '64k', outPath])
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
  const ext = isVideo ? 'mp4' : 'png'
  const inPath = dlTmpPath(ext)
  const outPath = dlTmpPath('webp')
  try {
    fs.writeFileSync(inPath, inputBuf)
    const vf = isVideo
      ? 'scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:-1:-1:color=white@0.0'
      : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=white@0.0'
    const args = isVideo
      ? ['-y', '-i', inPath, '-vcodec', 'libwebp', '-vf', vf, '-loop', '0', '-ss', '00:00:00', '-t', '00:00:06', '-preset', 'default', '-an', '-vsync', '0', outPath]
      : ['-y', '-i', inPath, '-vcodec', 'libwebp', '-vf', vf, '-preset', 'default', outPath]
    await runCmd('ffmpeg', args)
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
      return fs.readFileSync(outPath)
    }
    throw new Error('Sticker conversion failed')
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
      if (processedAutoVvIds.size > 1500) {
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
  const apiKey = ELEVENLABS_API_KEY
  if (!apiKey) return null
  const idx = Math.max(0, Math.min(ELEVENLABS_VOICES.length - 1, Number(voiceIndex) || 0))
  const voiceId = ELEVENLABS_VOICES[idx]
  const res = await axios.post(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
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
        Accept: 'audio/mpeg'
      },
      responseType: 'arraybuffer',
      timeout: 25000
    }
  )
  const buf = Buffer.from(res.data)
  return buf.length > 200 ? buf : null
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

  const voiceCfg = detectFemaleVoiceConfig(cleanedText, lang)
  const edgeVoice = opts.voice || voiceCfg.edgeVoice
  const rate = opts.rate || voiceCfg.rate || '+0%'
  let rawAudio = null
  let rawExt = 'mp3'

  try {
    rawAudio = await synthesizeElevenLabsTts(cleanedText, voiceIdx)
  } catch (_) {}

  const msedge = safeReq('msedge-tts', null)
  if (msedge && msedge.MsEdgeTTS) {
    const tmpDir = dlTmpPath('dir')
    try {
      fs.mkdirSync(tmpDir, { recursive: true })
      const tts = new msedge.MsEdgeTTS()
      const fmt = msedge.OUTPUT_FORMAT?.AUDIO_24KHZ_96KBITRATE_MONO_MP3 || 'audio-24khz-48kbitrate-mono-mp3'
      await tts.setMetadata(edgeVoice, fmt)
      if (typeof tts.toStream === 'function') {
        const streamRes = tts.toStream(cleanedText, { rate })
        const audioStream = streamRes?.audioStream || streamRes
        if (audioStream && typeof audioStream.on === 'function') {
          const chunks = []
          await new Promise((resolve, reject) => {
            audioStream.on('data', (c) => chunks.push(c))
            audioStream.on('end', resolve)
            audioStream.on('close', resolve)
            audioStream.on('error', reject)
          })
          const b = Buffer.concat(chunks)
          if (b.length > 100) rawAudio = b
        }
      }
    } catch (_) {
    } finally {
      rmTmp(tmpDir)
    }
  }

  if (!rawAudio) {
    for (const runner of [
      (out) => runCmd('edge-tts', ['--voice', edgeVoice, `--rate=${rate}`, '--text', cleanedText, '--write-media', out]),
      (out) => runCmd('python3', ['-m', 'edge_tts', '--voice', edgeVoice, `--rate=${rate}`, '--text', cleanedText, '--write-media', out])
    ]) {
      const tmpMp3 = dlTmpPath('mp3')
      try {
        await runner(tmpMp3)
        if (fs.existsSync(tmpMp3) && fs.statSync(tmpMp3).size > 100) {
          rawAudio = fs.readFileSync(tmpMp3)
          break
        }
      } catch (_) {
      } finally {
        rmTmp(tmpMp3)
      }
    }
  }

  if (!rawAudio) {
    try {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(cleanedText.slice(0, 200))}&tl=${encodeURIComponent(voiceCfg.gLang)}&client=tw-ob`
      const b = await fetchBuffer(url)
      if (isValidAudioHeader(b)) rawAudio = b
    } catch (_) {}
  }

  if (!rawAudio) {
    const wavTmp = dlTmpPath('wav')
    try {
      for (const bin of ['espeak-ng', 'espeak']) {
        try {
          await runCmd(bin, ['-v', `${voiceCfg.gLang}+f3`, '-s', '165', '-w', wavTmp, cleanedText])
          if (fs.existsSync(wavTmp) && fs.statSync(wavTmp).size > 100) {
            rawAudio = fs.readFileSync(wavTmp)
            rawExt = 'wav'
            break
          }
        } catch (_) {}
      }
    } finally {
      rmTmp(wavTmp)
    }
  }

  if (!rawAudio || rawAudio.length <= 100) {
    throw new Error('TTS audio generate nahi ho saka — dobara try karo.')
  }

  const rateFactor = opts.ffmpegRateFactor || null
  try {
    return await convertAudioToOpusPtt(rawAudio, rawExt, rateFactor)
  } catch (convErr) {
    // Fallback: ask msedge-tts directly for OGG/Opus if ffmpeg is unavailable
    if (msedge && msedge.MsEdgeTTS) {
      try {
        const tts = new msedge.MsEdgeTTS()
        const oggFmt = msedge.OUTPUT_FORMAT?.OGG_24KHZ_16BIT_MONO_OPUS || 'ogg-24khz-16bit-mono-opus'
        await tts.setMetadata(edgeVoice, oggFmt)
        if (typeof tts.toStream === 'function') {
          const streamRes = tts.toStream(cleanedText, { rate })
          const audioStream = streamRes?.audioStream || streamRes
          if (audioStream && typeof audioStream.on === 'function') {
            const chunks = []
            await new Promise((resolve, reject) => {
              audioStream.on('data', (c) => chunks.push(c))
              audioStream.on('end', resolve)
              audioStream.on('close', resolve)
              audioStream.on('error', reject)
            })
            const oggBuf = Buffer.concat(chunks)
            if (isValidOggOpus(oggBuf)) {
              return { buffer: oggBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true }
            }
          }
        }
      } catch (_) {}
    }
    throw convErr
  }
}

// ==================== RUNTIME CACHES & GAME STATE ====================
const antiDeleteVault = new Map()
global.antiDeleteVault = antiDeleteVault
const groupGames = new Map()
const funQuizState = new Map()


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
  antiDeleteVault,
  groupGames,
  funQuizState
}