'use strict'

try { require('dotenv').config() } catch (_) {}

const {
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  toJid,
  isGroupJid,
  getBotNumber,
  getSessionBrand,
  setSessionBrand,
  getPersonalInboxTargets,
  isOwnerUser,
  safeSend,
  groupMetaCache,
  getGroupMeta,
  isGroupAdmin,
  downloadMediaFromMessage,
  handleAutoViewOnce,
  unwrapMessageLayers,
  antiDeleteVault
} = require('./lib/core')
const { matchCommand, cmd, COMMANDS, loadCustomCommands } = require('./lib/registry')
const { runMiscHandlers, setupEventListeners } = require('./handlers/misc')

// Load all modular command categories (each in its own separate file/section)
require('./commands/system')
require('./commands/owner')
require('./commands/ghost')
require('./commands/admin')
require('./commands/group')
require('./commands/ai')
require('./commands/tools')
require('./commands/toolkits')
require('./commands/hack')
require('./commands/bug')
require('./commands/fonts')
require('./commands/support')
require('./commands/download')
require('./commands/settings')
require('./commands/fun')
require('./commands/girls')
require('./commands/boys')
require('./commands/anime')
require('./commands/islamic')
require('./commands/channel_poll')
require('./commands/legacy_core_owner')
require('./commands/legacy_group')
require('./commands/legacy_download')
require('./commands/legacy_tools')
require('./commands/legacy_fun_anime')

// Load user-created custom commands saved from the Web Dashboard
loadCustomCommands()

function extractBodyText(m) {
  if (!m) return ''
  if (typeof m.text === 'string' && m.text.trim()) return m.text
  if (typeof m.body === 'string' && m.body.trim()) return m.body

  // Unwrap ephemeralMessage, deviceSentMessage, editedMessage, viewOnceMessage, etc.
  const msg = unwrapMessageLayers(m.message) || m.message || {}
  return (
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    msg.buttonsResponseMessage?.selectedButtonId ||
    msg.listResponseMessage?.singleSelectReply?.selectedRowId ||
    msg.templateButtonReplyMessage?.selectedId ||
    ''
  )
}

async function handleAntiDeleteRevoke(sock, m, botNumber) {
  try {
    const scope = sessionModeKey(botNumber)
    if (!getSetting(scope, 'antidelete', true)) return false

    const unwrapped = unwrapMessageLayers(m.message) || m.message || {}
    const protoMsg = unwrapped.protocolMessage
    if (!protoMsg || (protoMsg.type !== 0 && protoMsg.type !== 'REVOKE')) return false

    const targetId = protoMsg?.key?.id || ''
    if (!targetId) return false
    const adKey = botNumber ? `${botNumber}:${targetId}` : targetId
    const cached = antiDeleteVault.get(adKey) || (antiDeleteVault.get(targetId)?.sessionId === botNumber ? antiDeleteVault.get(targetId) : null)
    if (!cached) return false

    const targets = getPersonalInboxTargets(sock, botNumber)
    if (!targets.length) return false

    const chatJid = cached.chat || m.chat || m.key?.remoteJid || ''
    const senderNum = norm(cached.sender || m.sender || chatJid) || 'Unknown'
    let chatLabel = 'Private Chat'
    if (isGroupJid(chatJid)) {
      const meta = await getGroupMeta(sock, chatJid)
      chatLabel = meta?.subject ? `${meta.subject} (Group)` : `Group (${norm(chatJid)})`
    }

    const inner = unwrapMessageLayers(cached.message) || cached.message || {}
    const textBody =
      inner.conversation ||
      inner.extendedTextMessage?.text ||
      inner.imageMessage?.caption ||
      inner.videoMessage?.caption ||
      inner.documentMessage?.caption ||
      ''

    const header =
      `🗑️ *ANTI-DELETE RECOVERED*\n` +
      `• *Sender:* +${senderNum}\n` +
      `• *Chat:* ${chatLabel}\n` +
      `• *Time:* ${new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}`

    const hasMedia = Boolean(
      inner.imageMessage ||
      inner.videoMessage ||
      inner.audioMessage ||
      inner.stickerMessage ||
      inner.documentMessage ||
      inner.ptvMessage
    )

    let media = cached.media || null
    if (hasMedia && !media) {
      try { media = await downloadMediaFromMessage(inner) } catch (_) {}
    }

    for (const targetJid of targets) {
      try {
        if (media && media.buffer) {
          const cap = textBody ? `${header}\n\n📝 *Caption:* ${textBody}` : header
          if (media.mediaType === 'image') {
            await sock.sendMessage(targetJid, { image: media.buffer, caption: cap })
          } else if (media.mediaType === 'video') {
            await sock.sendMessage(targetJid, { video: media.buffer, caption: cap, ptv: media.isPtv })
          } else if (media.mediaType === 'audio') {
            await sock.sendMessage(targetJid, { text: header })
            await sock.sendMessage(targetJid, { audio: media.buffer, mimetype: media.mimetype || 'audio/ogg; codecs=opus', ptt: media.ptt })
          } else if (media.mediaType === 'sticker') {
            await sock.sendMessage(targetJid, { text: header })
            await sock.sendMessage(targetJid, { sticker: media.buffer })
          } else {
            await sock.sendMessage(targetJid, { document: media.buffer, mimetype: media.mimetype || 'application/octet-stream', fileName: media.fileName || 'deleted_file', caption: cap })
          }
        } else if (textBody) {
          await sock.sendMessage(targetJid, { text: `${header}\n\n💬 *Deleted Message:*\n${textBody}` })
        }
      } catch (_) {}
    }
    return true
  } catch (err) {
    console.error('[antidelete] error:', err?.message || err)
    return false
  }
}

async function handleMessage(sock, m, chatUpdate, store) {
  try {
    if (!m || !m.key) return
    const from = m.chat || m.key.remoteJid || ''
    if (!from || from === 'status@broadcast') return

    // Ensure background event listeners are attached to this socket
    setupEventListeners(sock)

    const botNumber = getBotNumber(sock) || norm(sock?.__aitmadSessionId || '')
    const scope = sessionModeKey(botNumber)
    const sender = m.sender || (m.key.fromMe ? toJid(botNumber) : (m.key.participant || from))
    const isGroup = isGroupJid(from)
    const isBot = Boolean(m.key.fromMe)
    const isOwner = isBot || isOwnerUser(sender, botNumber)

    // 1) Anti-Delete check (deleted messages/media -> paired number personal inbox)
    if (await handleAntiDeleteRevoke(sock, m, botNumber)) return

    // 2) Auto View-Once Interceptor (Text + Media -> paired number personal inbox)
    handleAutoViewOnce(sock, m, botNumber).catch(() => {})

    // 3) Cache private chat JIDs for bcprivate
    if (!isGroup && sender && !isBot) {
      const known = getSetting(scope, 'knownPrivateJids', [])
      if (!known.includes(from)) {
        known.push(from)
        if (known.length > 500) known.shift()
        setSetting(scope, 'knownPrivateJids', known)
      }
    }

    // 4) Anti-Delete vault caching (cache message + media buffer for reliable recovery)
    if (m.key.id && m.message && !m.message.protocolMessage && !m.key.fromMe) {
      const adKey = botNumber ? `${botNumber}:${m.key.id}` : m.key.id
      const entry = {
        id: m.key.id,
        cacheKey: adKey,
        sessionId: botNumber || '',
        key: m.key,
        message: m.message,
        sender,
        chat: from,
        pushName: m.pushName || '',
        ts: Date.now(),
        media: null
      }
      antiDeleteVault.set(adKey, entry)
      if (antiDeleteVault.size > 1000) {
        const firstKey = antiDeleteVault.keys().next().value
        antiDeleteVault.delete(firstKey)
      }
      // Pre-cache media asynchronously if present so deletion cannot strip it
      const inner = unwrapMessageLayers(m.message) || m.message
      if (inner && (inner.imageMessage || inner.videoMessage || inner.audioMessage || inner.stickerMessage || inner.documentMessage || inner.ptvMessage)) {
        downloadMediaFromMessage(inner).then((dl) => { entry.media = dl }).catch(() => {})
      }
    }

    // 5) Presence & Read Receipts (respecting Ghost Mode)
    const ghostSilent = getSetting(scope, 'ghostsilent', false) || getSetting(scope, 'ghost', false)
    if (!ghostSilent && !isBot) {
      if (getSetting(scope, 'autoread', false) && !getSetting(scope, 'antiread', false)) {
        try { await sock.readMessages([m.key]) } catch (_) {}
      }
      if (getSetting(scope, 'autotyping', false) && !getSetting(scope, 'hidetyping', false)) {
        try { await sock.sendPresenceUpdate('composing', from) } catch (_) {}
      } else if (getSetting(scope, 'autorecording', false) && !getSetting(scope, 'hiderecording', false)) {
        try { await sock.sendPresenceUpdate('recording', from) } catch (_) {}
      }
    }

    const body = String(extractBodyText(m) || '').trim()
    const configuredPrefix = getSetting(scope, 'prefix', '.')
    const allowedPrefixes = [...new Set([configuredPrefix, '.', '!', '/'].filter(Boolean))]
    const matchedPrefix = allowedPrefixes.find((p) => body.startsWith(p)) || ''
    const isCommand = Boolean(matchedPrefix)

    const isAdmin = isGroup ? await isGroupAdmin(sock, from, sender) : false
    const isBotAdmin = isGroup ? await isGroupAdmin(sock, from, toJid(botNumber)) : false

    const baseCtx = {
      sock,
      m,
      chatUpdate,
      store,
      from,
      sender,
      botNumber,
      pushName: m.pushName || norm(sender),
      isGroup,
      isBot,
      isOwner,
      isAdmin,
      isBotAdmin,
      body,
      isCommand,
      prefix: matchedPrefix || configuredPrefix || '.',
      reply: (text) => safeSend(sock, from, { text: String(text) }, m),
      send: (payload, opts = {}) => safeSend(sock, from, payload, m, opts)
    }

    // 6) Run all 11 background misc event handlers
    const blockedByModeration = await runMiscHandlers(sock, m, baseCtx)
    if (blockedByModeration && !isOwner && !isAdmin) return

    // 7) Command Matching & Dispatch
    if (!isCommand) return
    const afterPrefix = body.slice(matchedPrefix.length).trim()
    // Save replied sticker/video/image/audio into Sticker Vault with .asrsave
    if (/^asrsave(?:\s|$)/i.test(afterPrefix)) {
      try {
        const rawCur = typeof unwrapMessageLayers === 'function'
          ? unwrapMessageLayers(m.message || {})
          : (m.message || {})
        const ctxQuoted =
          rawCur?.extendedTextMessage?.contextInfo?.quotedMessage ||
          rawCur?.imageMessage?.contextInfo?.quotedMessage ||
          rawCur?.videoMessage?.contextInfo?.quotedMessage ||
          null
        const rawTarget = m.quoted?.message || m.quoted?.msg || ctxQuoted || m.message || {}
        const unwrapped = typeof unwrapMessageLayers === 'function'
          ? unwrapMessageLayers(rawTarget)
          : rawTarget

        let mediaType = ''
        let ext = 'webp'
        if (unwrapped?.stickerMessage) { mediaType = 'sticker'; ext = 'webp' }
        else if (unwrapped?.videoMessage || unwrapped?.ptvMessage) { mediaType = 'video'; ext = 'mp4' }
        else if (unwrapped?.audioMessage) { mediaType = 'audio'; ext = 'ogg' }
        else if (unwrapped?.imageMessage) { mediaType = 'image'; ext = 'png' }

        if (!mediaType) {
          return await safeSend(sock, from, {
            text: `❌ Kisi sticker, video, image ya audio par reply kar ke *${matchedPrefix}asrsave* likhein!`
          }, m)
        }

        const dl = await downloadMediaFromMessage(unwrapped, mediaType)
        if (!dl || !Buffer.isBuffer(dl.buffer) || dl.buffer.length < 100) {
          return await safeSend(sock, from, { text: '❌ Media download nahi ho saka, dobara try karein.' }, m)
        }

        let res = null
        if (mediaType === 'image' && typeof global.uploadStickerBuffer === 'function') {
          res = await global.uploadStickerBuffer(dl.buffer, 'asrsave.png', dl.mimetype || 'image/png')
        } else if (typeof global.saveUniqueStickerBuffer === 'function') {
          res = global.saveUniqueStickerBuffer(dl.buffer, `asrsave:${from}`, ext)
        }

        if (res?.saved) {
          const typeLabel = res.kind === 'video' ? 'Video (with Sound 🔊)' : (res.kind === 'audio' ? 'Audio 🔊' : 'Sticker')
          return await safeSend(sock, from, {
            text: `✅ *${typeLabel} save ho gaya!*\n🎯 *Command:* \`${matchedPrefix}sr${res.index}\`\n📁 *File:* ${res.fileName}\n📊 *Total Available:* ${res.total} (${res.commandRange})`
          }, m)
        }
        if (res?.duplicate) {
          const info = typeof global.listSavedStickers === 'function' ? global.listSavedStickers() : { total: 0, commandRange: 'None' }
          return await safeSend(sock, from, {
            text: `ℹ️ Ye sticker pehle se saved hai! (Duplicate skip hua)\n📊 *Total Available:* ${info.total} (${info.commandRange})`
          }, m)
        }
        return await safeSend(sock, from, { text: `❌ Save failed: ${res?.reason || 'unknown error'}` }, m)
      } catch (e) {
        return await safeSend(sock, from, { text: `❌ .asrsave error: ${e?.message || e}` }, m)
      }
    }

    // Dynamic Saved Sticker Vault commands: .sr1 .. .sr1000+ (supports stickers, video-with-sound & audio!)
    const srMatch = afterPrefix.match(/^sr([1-9]\d{0,4})(?:\s|$)/i)
    if (srMatch) {
      const idxNum = parseInt(srMatch[1], 10)
      const info = typeof global.listSavedStickers === 'function' ? global.listSavedStickers() : null
      if (info && info.dir && Array.isArray(info.files) && info.files.length > 0) {
        const fsMod = require('fs')
        const pathMod = require('path')
        const chosen = idxNum <= info.files.length
          ? info.files[idxNum - 1]
          : info.files[Math.floor(Math.random() * info.files.length)]
        const fullPath = pathMod.join(info.dir, chosen)
        if (fsMod.existsSync(fullPath)) {
          const buf = fsMod.readFileSync(fullPath)
          const ext = (pathMod.extname(chosen) || '.webp').slice(1).toLowerCase()
          if (ext === 'mp4' || ext === 'webm' || ext === 'mov') {
            return await safeSend(sock, from, { video: buf, mimetype: ext === 'webm' ? 'video/webm' : 'video/mp4' }, m)
          }
          if (ext === 'ogg' || ext === 'mp3' || ext === 'm4a' || ext === 'wav') {
            const mimeMap = { ogg: 'audio/ogg; codecs=opus', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' }
            return await safeSend(sock, from, { audio: buf, mimetype: mimeMap[ext] || 'audio/mpeg', ptt: ext === 'ogg' }, m)
          }
          return await safeSend(sock, from, { sticker: buf }, m)
        }
      }
    }


    // .st1 .. .st1000 / .ht1 .. .ht1000 Standalone 1000 In-Code Sound Stickers (100% separate from .sr)
    const stMatch = afterPrefix.match(/^(?:st|ht)(\d*)(?:\s|$)/i)
    if (stMatch) {
      const invokedPrefix = /^ht/i.test(afterPrefix) ? 'ht' : 'st'
      const numStr = stMatch[1]
      const idxNum = numStr ? parseInt(numStr, 10) : NaN
      if (!Number.isInteger(idxNum) || idxNum < 1 || idxNum > 1000) {
        return await safeSend(sock, from, {
          text: `ℹ️ Usage: *${matchedPrefix}st1* to *${matchedPrefix}st1000* (ya *${matchedPrefix}ht1* to *${matchedPrefix}ht1000*)\nExample: \`${matchedPrefix}${invokedPrefix}1\`, \`${matchedPrefix}${invokedPrefix}25\`, \`${matchedPrefix}${invokedPrefix}1000\`\n🔊 Sab 1000 sound slots code ke andar hain aur *.sr* stickers se bilkul alag hain.`
        }, m)
      }

      // 1000-slot sound registry stored directly inside code (audio-only, zero .sr mixing)
      if (!global.__SOUND_STICKER_REGISTRY_1000) {
        const STYLES = ['chime', 'laser', 'boing', 'siren', 'retro', 'chord', 'alert', 'bounce', 'whoosh', 'bell']
        const reg = Object.create(null)
        for (let i = 1; i <= 1000; i++) {
          const style = STYLES[(i - 1) % STYLES.length]
          reg[String(i)] = {
            id: i,
            name: `Sound Sticker #${i} (${style})`,
            style,
            type: 'audio',
            category: 'sound_sticker',
            path: `database/st_stickers/st_${i}.mp3`,
            url: '',
            data: ''
          }
        }
        global.__SOUND_STICKER_REGISTRY_1000 = reg
      }

      // Pure-JS in-code WAV sound synthesizer (generates 1000 unique playable audio buffers with ZERO external files)
      const generateInCodeSoundWav = (id) => {
        const sampleRate = 8000
        const durationSec = 0.75 + ((id % 6) * 0.15) // 0.75s to 1.50s
        const numSamples = Math.floor(sampleRate * durationSec)
        const buf = Buffer.alloc(44 + numSamples * 2)
        // RIFF WAVE header (PCM 16-bit mono)
        buf.write('RIFF', 0)
        buf.writeUInt32LE(36 + numSamples * 2, 4)
        buf.write('WAVE', 8)
        buf.write('fmt ', 12)
        buf.writeUInt32LE(16, 16)
        buf.writeUInt16LE(1, 20)
        buf.writeUInt16LE(1, 22)
        buf.writeUInt32LE(sampleRate, 24)
        buf.writeUInt32LE(sampleRate * 2, 28)
        buf.writeUInt16LE(2, 32)
        buf.writeUInt16LE(16, 34)
        buf.write('data', 36)
        buf.writeUInt32LE(numSamples * 2, 40)

        const mode = (id - 1) % 10
        const baseFreq = 210 + ((id * 37) % 690)
        const secondFreq = baseFreq * (1.25 + ((id % 5) * 0.125))
        let phase = 0
        for (let i = 0; i < numSamples; i++) {
          const t = i / sampleRate
          const progress = i / numSamples
          const env = Math.sin(Math.min(1, progress * 12) * Math.PI * 0.5) * Math.pow(1 - progress, 0.55)
          let freq = baseFreq
          let val = 0
          if (mode === 0) { // chime
            freq = progress < 0.35 ? baseFreq : (progress < 0.7 ? baseFreq * 1.25 : baseFreq * 1.5)
            phase += (2 * Math.PI * freq) / sampleRate
            val = Math.sin(phase) * 0.8 + Math.sin(phase * 2) * 0.2
          } else if (mode === 1) { // laser sweep
            freq = baseFreq * (2.6 - progress * 2.1)
            phase += (2 * Math.PI * freq) / sampleRate
            val = Math.sin(phase)
          } else if (mode === 2) { // boing
            freq = baseFreq * (1 + 0.45 * Math.sin(2 * Math.PI * (5 + (id % 5)) * t))
            phase += (2 * Math.PI * freq) / sampleRate
            val = Math.sin(phase)
          } else if (mode === 3) { // siren
            freq = baseFreq + 260 * Math.sin(2 * Math.PI * (2 + (id % 4)) * t)
            phase += (2 * Math.PI * freq) / sampleRate
            val = Math.sin(phase)
          } else if (mode === 4) { // retro arpeggio
            const step = Math.floor(t * (8 + (id % 4))) % 4
            const mults = [1, 1.2, 1.5, 2]
            freq = baseFreq * mults[step]
            phase += (2 * Math.PI * freq) / sampleRate
            val = Math.sin(phase) >= 0 ? 0.65 : -0.65
          } else if (mode === 5) { // chord
            val = (Math.sin(2 * Math.PI * baseFreq * t) + Math.sin(2 * Math.PI * secondFreq * t) + Math.sin(2 * Math.PI * baseFreq * 1.5 * t)) / 3
          } else if (mode === 6) { // double alert
            const on = (t < 0.22) || (t > 0.30 && t < 0.56) || (t > 0.64)
            freq = on ? (baseFreq + (t > 0.3 ? 140 : 0)) : baseFreq
            phase += (2 * Math.PI * freq) / sampleRate
            val = on ? Math.sin(phase) : 0
          } else if (mode === 7) { // bounce
            const bounceEnv = Math.abs(Math.sin(2 * Math.PI * (3 + (id % 3)) * t))
            freq = baseFreq * (0.8 + bounceEnv * 0.9)
            phase += (2 * Math.PI * freq) / sampleRate
            val = Math.sin(phase) * bounceEnv
          } else if (mode === 8) { // whoosh rise
            freq = 160 + (baseFreq * 1.8) * Math.pow(progress, 1.4)
            phase += (2 * Math.PI * freq) / sampleRate
            val = Math.sin(phase) * 0.75 + (Math.sin(phase * 3) * 0.25)
          } else { // bell
            val = (Math.sin(2 * Math.PI * baseFreq * t) * 0.65 + Math.sin(2 * Math.PI * baseFreq * 2.756 * t) * 0.35) * Math.exp(-3.2 * t)
          }
          const sample = Math.max(-1, Math.min(1, val * env * 0.85))
          buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2)
        }
        return buf
      }

      const fsMod = require('fs')
      const pathMod = require('path')
      const entry = global.__SOUND_STICKER_REGISTRY_1000[String(idxNum)]

      // Priority 1: Custom in-code base64 audio data
      if (entry?.data && typeof entry.data === 'string' && entry.data.length > 50) {
        try {
          const cleanB64 = entry.data.replace(/^data:audio\/[^;]+;base64,/i, '')
          const buf = Buffer.from(cleanB64, 'base64')
          if (buf.length > 50) {
            const isOgg = /^data:audio\/ogg/i.test(entry.data)
            return await safeSend(sock, from, {
              audio: buf,
              mimetype: isOgg ? 'audio/ogg; codecs=opus' : 'audio/mpeg',
              ptt: isOgg
            }, m)
          }
        } catch (_) {}
      }

      // Priority 2: Dedicated local custom folder (database/st_stickers/ — NEVER touches .sr vault)
      const dedicatedDir = pathMod.join(__dirname, 'database', 'st_stickers')
      const candidatePaths = [
        pathMod.join(dedicatedDir, `st_${idxNum}.mp3`),
        pathMod.join(dedicatedDir, `st_${idxNum}.ogg`),
        pathMod.join(dedicatedDir, `st_${idxNum}.m4a`),
        pathMod.join(dedicatedDir, `st_${idxNum}.wav`),
        pathMod.join(dedicatedDir, `ht_${idxNum}.mp3`),
        pathMod.join(dedicatedDir, `ht_${idxNum}.ogg`)
      ]
      for (const localPath of candidatePaths) {
        if (fsMod.existsSync(localPath)) {
          const buf = fsMod.readFileSync(localPath)
          const ext = (pathMod.extname(localPath) || '.mp3').slice(1).toLowerCase()
          const mimeMap = { ogg: 'audio/ogg; codecs=opus', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' }
          return await safeSend(sock, from, {
            audio: buf,
            mimetype: mimeMap[ext] || 'audio/mpeg',
            ptt: ext === 'ogg'
          }, m)
        }
      }

      // Priority 3: Direct HTTP/HTTPS audio URL override
      if (entry?.url && /^https?:\/\//i.test(entry.url)) {
        const isOgg = /\.ogg(\?|#|$)/i.test(entry.url)
        return await safeSend(sock, from, {
          audio: { url: entry.url },
          mimetype: isOgg ? 'audio/ogg; codecs=opus' : 'audio/mpeg',
          ptt: isOgg
        }, m)
      }

      // Priority 4: Built-in in-code playable WAV sound effect (#1 .. #1000, ZERO .sr mixing!)
      const wavBuf = generateInCodeSoundWav(idxNum)
      return await safeSend(sock, from, {
        audio: wavBuf,
        mimetype: 'audio/wav',
        ptt: false,
        fileName: `sound_sticker_${idxNum}.wav`
      }, m)
    }

    const matched = matchCommand(afterPrefix)
    if (!matched) return

    const { entry, cmdName, argsText } = matched

    // Blacklist check
    const blacklist = getSetting('global', 'blacklist', [])
    if (!isOwner && blacklist.includes(norm(sender))) return

    // Bot mode check (self vs public)
    const botMode = getSetting(scope, 'mode', 'public')
    if (botMode === 'self' && !isOwner) return

    // Group Admin-Lock check
    if (isGroup && getSetting(from, 'adminlock', false) && !isAdmin && !isOwner) return

    // Disabled command check (global + per-session)
    const globalDisabled = getSetting('global', 'disabledCommands', [])
    const sessionDisabled = getSetting(scope, 'disabledCommands', [])
    const disabled = new Set([
      ...(Array.isArray(globalDisabled) ? globalDisabled : []),
      ...(Array.isArray(sessionDisabled) ? sessionDisabled : [])
    ].map((x) => String(x || '').toLowerCase()))
    const entryKey = String(entry.name || '').toLowerCase()
    const cmdKey = String(cmdName || '').toLowerCase()
    if (disabled.has(entryKey) || disabled.has(cmdKey)) {
      return baseCtx.reply(`⛔ Command *${cmdName}* is currently disabled.`)
    }

    const ctx = {
      ...baseCtx,
      cmdName,
      text: argsText,
      args: argsText ? argsText.split(/\s+/) : []
    }

    await entry.handler(ctx)
  } catch (err) {
    console.error('[HANDLE_MESSAGE_ERR]', err?.stack || err?.message || err)
    try {
      const jid = m?.chat || m?.key?.remoteJid
      if (jid) {
        await safeSend(sock, jid, { text: `❌ Command error: ${err?.message || 'Unexpected failure'}` }, m)
      }
    } catch (_) {}
  }
}

function listAntiDeleteVault(sessionId = '') {
  const all = Array.from(antiDeleteVault.values())
  const clean = norm(sessionId || '')
  if (!clean) return all
  return all.filter((item) => norm(item?.sessionId || '') === clean)
}

function clearAntiDeleteCache(sessionId = '') {
  const clean = norm(sessionId || '')
  if (!clean) {
    antiDeleteVault.clear()
    return true
  }
  for (const [k, v] of antiDeleteVault.entries()) {
    if (norm(v?.sessionId || '') === clean) antiDeleteVault.delete(k)
  }
  return true
}

module.exports = handleMessage
module.exports.setupEventListeners = setupEventListeners
module.exports.groupMetadataCache = groupMetaCache
module.exports.listAntiDeleteVault = listAntiDeleteVault
module.exports.clearAntiDeleteCache = clearAntiDeleteCache
module.exports.getSetting = getSetting
module.exports.setSetting = setSetting
module.exports.sessionModeKey = sessionModeKey
module.exports.getSessionBrand = getSessionBrand
module.exports.setSessionBrand = setSessionBrand
module.exports.cmd = cmd
module.exports.COMMANDS = COMMANDS