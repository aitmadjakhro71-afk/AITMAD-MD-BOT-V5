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
  isOwnerUser,
  isGroupAdmin,
  handleAutoViewOnce,
  unwrapMessageLayers,
  antiDeleteVault
} = require('./lib/core')
const { matchCommand } = require('./lib/registry')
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
require('./commands/fonts')
require('./commands/support')
require('./commands/download')
require('./commands/settings')
require('./commands/fun')
require('./commands/girls')
require('./commands/boys')
require('./commands/anime')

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

async function handleMessage(sock, m, chatUpdate, store) {
  try {
    if (!m || !m.key) return
    const from = m.chat || m.key.remoteJid || ''
    if (!from || from === 'status@broadcast') return

    // Ensure background event listeners are attached to this socket
    setupEventListeners(sock)

    const botNumber = getBotNumber(sock)
    const scope = sessionModeKey(botNumber)
    const sender = m.sender || (m.key.fromMe ? toJid(botNumber) : (m.key.participant || from))
    const isGroup = isGroupJid(from)
    const isBot = Boolean(m.key.fromMe)
    const isOwner = isBot || isOwnerUser(sender, botNumber)

    // 1) Auto View-Once Interceptor (Text + Media -> Owner Private Inbox)
    handleAutoViewOnce(sock, m, botNumber).catch(() => {})

    // 2) Cache private chat JIDs for bcprivate
    if (!isGroup && sender && !isBot) {
      const known = getSetting('global', 'knownPrivateJids', [])
      if (!known.includes(from)) {
        known.push(from)
        if (known.length > 500) known.shift()
        setSetting('global', 'knownPrivateJids', known)
      }
    }

    // 3) Anti-Delete vault caching
    if (m.key.id && m.message && !m.message.protocolMessage) {
      antiDeleteVault.set(m.key.id, { key: m.key, message: m.message, sender, chat: from, ts: Date.now() })
      if (antiDeleteVault.size > 1000) {
        const firstKey = antiDeleteVault.keys().next().value
        antiDeleteVault.delete(firstKey)
      }
    }

    // 4) Presence & Read Receipts (respecting Ghost Mode)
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
      reply: (text) => sock.sendMessage(from, { text: String(text) }, { quoted: m }),
      send: (payload, opts = {}) => sock.sendMessage(from, payload, { quoted: m, ...opts })
    }

    // 5) Run all 11 background misc event handlers
    const blockedByModeration = await runMiscHandlers(sock, m, baseCtx)
    if (blockedByModeration && !isOwner && !isAdmin) return

    // 6) Command Matching & Dispatch
    if (!isCommand) return
    const afterPrefix = body.slice(matchedPrefix.length).trim()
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

    // Disabled command check
    const disabled = getSetting('global', 'disabledCommands', [])
    if (disabled.includes(entry.name) || disabled.includes(cmdName)) {
      return baseCtx.reply(`⛔ Command *${cmdName}* is currently disabled by the owner.`)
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
      if (m?.chat || m?.key?.remoteJid) {
        await sock.sendMessage(m.chat || m.key.remoteJid, {
          text: `❌ Command error: ${err?.message || 'Unexpected failure'}`
        }, { quoted: m })
      }
    } catch (_) {}
  }
}

function listAntiDeleteVault() {
  return Array.from(antiDeleteVault.values())
}

function clearAntiDeleteCache() {
  antiDeleteVault.clear()
  return true
}

module.exports = handleMessage
module.exports.setupEventListeners = setupEventListeners
module.exports.listAntiDeleteVault = listAntiDeleteVault
module.exports.clearAntiDeleteCache = clearAntiDeleteCache
module.exports.getSetting = getSetting
module.exports.setSetting = setSetting
module.exports.sessionModeKey = sessionModeKey