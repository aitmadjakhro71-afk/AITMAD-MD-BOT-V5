'use strict'

const {
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  toJid,
  isGroupJid,
  isGroupAdmin,
  fetchJson,
  pick,
  parseOnOff,
  needAdmin,
  needOwner
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

const BAD_WORDS = [
  'fuck', 'bitch', 'asshole', 'bastard', 'slut', 'whore', 'dick', 'pussy',
  'madarchod', 'bhenchod', 'chutiya', 'harami', 'kamina', 'randi', 'gandu', 'lund', 'bhosdike'
]

const REACT_EMOJIS = ['❤️', '🔥', '✨', '👍', '⚡', '💯', '😎', '🌟']
const antilinkWarns = new Map()

// 1. antibad_handler
async function antibad_handler(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antibad', false)) return false
  const text = String(ctx.body || '').toLowerCase()
  if (!text) return false
  const hit = BAD_WORDS.find((w) => new RegExp(`\\b${w}\\b`, 'i').test(text))
  if (!hit) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  await sock.sendMessage(ctx.from, {
    text: `⚠️ @${norm(ctx.sender)}, *Anti-Badword* active hai. Is group me abusive language allowed nahi hai.`,
    mentions: [ctx.sender]
  })
  return true
}

// 2. antibot_detector
async function antibot_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antibot', false)) return false
  const msgId = String(m.key?.id || '')
  const looksLikeBot = (msgId.startsWith('BAE5') && msgId.length === 16) ||
    (msgId.startsWith('3EB0') && msgId.length >= 20 && !m.pushName)
  if (!looksLikeBot) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
    try { await sock.groupParticipantsUpdate(ctx.from, [ctx.sender], 'remove') } catch (_) {}
  }
  await sock.sendMessage(ctx.from, {
    text: `🤖 *Anti-Bot:* Automated bot detected (@${norm(ctx.sender)}).`,
    mentions: [ctx.sender]
  })
  return true
}

// 3. antigm_detector (Anti Group Mention / Group Status Mention)
async function antigm_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  const antigm = getSetting(ctx.from, 'antigm', false)
  const antigcstatus = getSetting(ctx.from, 'antigcstatus', false)
  if (!antigm && !antigcstatus) return false

  const rawMsg = m.message || {}
  const isGcStatusMention = Boolean(
    rawMsg.groupStatusMentionMessage ||
    rawMsg.messageContextInfo?.groupStatusMention ||
    /status@broadcast/i.test(JSON.stringify(rawMsg.extendedTextMessage?.contextInfo || {}))
  )
  const mentionCount = Array.isArray(m.mentionedJid) ? m.mentionedJid.length : 0
  const isMassMention = antigm && mentionCount >= 10

  if (!isGcStatusMention && !isMassMention) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  await sock.sendMessage(ctx.from, {
    text: `🚫 @${norm(ctx.sender)}, ${isGcStatusMention ? 'Group Status Mention' : 'Mass Mention'} is group me allowed nahi hai.`,
    mentions: [ctx.sender]
  })
  return true
}

// 4. antilink_handler
async function antilink_handler(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antilink', false)) return false
  const text = String(ctx.body || '')
  const hasLink = /(https?:\/\/[^\s]+|chat\.whatsapp\.com\/[A-Za-z0-9]+|wa\.me\/[0-9]+)/i.test(text)
  if (!hasLink) return false

  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }

  const maxWarn = Number(getSetting(ctx.from, 'antilinkWarnLimit', 3)) || 3
  const warnKey = `${ctx.from}:${norm(ctx.sender)}`
  const warns = (antilinkWarns.get(warnKey) || 0) + 1
  antilinkWarns.set(warnKey, warns)

  if (warns >= maxWarn && ctx.isBotAdmin) {
    antilinkWarns.delete(warnKey)
    try { await sock.groupParticipantsUpdate(ctx.from, [ctx.sender], 'remove') } catch (_) {}
    await sock.sendMessage(ctx.from, {
      text: `🔗 *Anti-Link:* @${norm(ctx.sender)} ne ${maxWarn} warnings cross kar li — group se remove kar diya gaya.`,
      mentions: [ctx.sender]
    })
  } else {
    await sock.sendMessage(ctx.from, {
      text: `⚠️ *Anti-Link Warning (${warns}/${maxWarn}):* @${norm(ctx.sender)}, is group me links allow nahi hain.`,
      mentions: [ctx.sender]
    })
  }
  return true
}

// 5. antisticker_detector
async function antisticker_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antisticker', false)) return false
  if (!m.message?.stickerMessage) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  return true
}

// 6. antivideo_detector
async function antivideo_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antivideo', false)) return false
  if (!m.message?.videoMessage && !m.message?.ptvMessage) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  return true
}

// 7. autojoingroups_handler
async function autojoingroups_handler(sock, m, ctx) {
  const scope = sessionModeKey(ctx.botNumber)
  if (!getSetting(scope, 'autojoingroups', false)) return false
  const text = String(ctx.body || '')
  const match = text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]{15,30})/i)
  if (!match) return false
  try {
    await sock.groupAcceptInvite(match[1])
    return true
  } catch (_) {
    return false
  }
}

// 8. autoreact_event
async function autoreact_event(sock, m, ctx) {
  if (ctx.isBot || m.key?.fromMe) return false
  const botNum = norm(ctx.botNumber || sock?.__aitmadSessionId || '')
  if (!botNum) return false
  const scope = sessionModeKey(botNum)
  const enabled = Boolean(getSetting(scope, 'autoreact', false))
  if (!enabled) return false
  try {
    await sock.sendMessage(ctx.from, {
      react: { text: pick(REACT_EMOJIS), key: m.key }
    })
    return true
  } catch (_) {
    return false
  }
}

// 9. chatbot_handler
async function chatbot_handler(sock, m, ctx) {
  if (ctx.isBot || m.key?.fromMe || ctx.isCommand) return false
  const botNum = norm(ctx.botNumber || sock?.__aitmadSessionId || '')
  if (!botNum) return false
  const scope = sessionModeKey(botNum)
  const enabled = Boolean(getSetting(scope, 'chatbot', false))
  if (!enabled) return false
  const text = String(ctx.body || '').trim()
  if (!text || text.length < 2) return false

  // In groups, only reply when bot is mentioned or replied to
  if (ctx.isGroup) {
    const botNum = norm(ctx.botNumber)
    const mentioned = Array.isArray(m.mentionedJid) && m.mentionedJid.some((j) => norm(j) === botNum)
    const repliedToBot = m.quoted && norm(m.quoted.sender) === botNum
    if (!mentioned && !repliedToBot) return false
  }

  try {
    const prompt = `You are a friendly WhatsApp assistant. Reply concisely and naturally in the user's language (English or Roman Urdu). User: ${text}`
    const res = await fetchJson(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`, { timeout: 15000 })
    const replyText = typeof res === 'string' ? res.trim() : (res?.text || res?.response || '')
    if (replyText) {
      await sock.sendMessage(ctx.from, { text: replyText.slice(0, 1500) }, { quoted: m })
      return true
    }
  } catch (_) {}
  return false
}

// 10. mention_handler
async function mention_handler(sock, m, ctx) {
  if (ctx.isBot || m.key?.fromMe || !ctx.isGroup) return false
  const scope = sessionModeKey(ctx.botNumber)
  if (!getSetting(scope, 'mention', false)) return false
  const botNum = norm(ctx.botNumber)
  const ownerNum = norm(getSetting(scope, 'ownerJid', '') || botNum)
  const mentioned = Array.isArray(m.mentionedJid) ? m.mentionedJid.map(norm) : []
  if (!mentioned.includes(botNum) && !mentioned.includes(ownerNum)) return false

  const customMsg = getSetting(scope, 'mentionText', '👋 Ji! Owner/Bot ko tag kiya gaya hai — command ke liye `.menu` likhein.')
  await sock.sendMessage(ctx.from, { text: customMsg }, { quoted: m })
  return true
}

// 11. statussaver_event
async function statussaver_event(sock, rawMsg, botNumber) {
  try {
    if (!rawMsg?.key || rawMsg.key.remoteJid !== 'status@broadcast') return false
    const scope = sessionModeKey(botNumber)
    const autoSeen = getSetting(scope, 'autostatusseen', true)
    const autoReact = getSetting(scope, 'autostsreact', false)
    const autoReply = getSetting(scope, 'autostsreply', false)

    if (autoSeen) {
      try { await sock.readMessages([rawMsg.key]) } catch (_) {}
    }
    if (autoReact && rawMsg.key.participant) {
      try {
        await sock.sendMessage('status@broadcast', {
          react: { text: pick(REACT_EMOJIS), key: rawMsg.key }
        }, { statusJidList: [rawMsg.key.participant] })
      } catch (_) {}
    }
    if (autoReply && rawMsg.key.participant) {
      const replyText = getSetting(scope, 'statusReplyText', '🔥 Nice status!')
      try {
        await sock.sendMessage(rawMsg.key.participant, { text: replyText }, { quoted: rawMsg })
      } catch (_) {}
    }
    return true
  } catch (_) {
    return false
  }
}

async function runMiscHandlers(sock, m, ctx) {
  await autojoingroups_handler(sock, m, ctx)
  if (await antibad_handler(sock, m, ctx)) return true
  if (await antibot_detector(sock, m, ctx)) return true
  if (await antigm_detector(sock, m, ctx)) return true
  if (await antilink_handler(sock, m, ctx)) return true
  if (await antisticker_detector(sock, m, ctx)) return true
  if (await antivideo_detector(sock, m, ctx)) return true
  autoreact_event(sock, m, ctx).catch(() => {})
  mention_handler(sock, m, ctx).catch(() => {})
  chatbot_handler(sock, m, ctx).catch(() => {})
  return false
}

function setupEventListeners(sock) {
  if (!sock || sock.__miscListenersInstalled) return
  sock.__miscListenersInstalled = true
  sock.ev.on('messages.upsert', async ({ messages }) => {
    const liveBotNumber = norm(sock?.user?.id || sock?.__aitmadSessionId || '')
    if (!liveBotNumber) return
    for (const rawMsg of messages || []) {
      if (rawMsg?.key?.remoteJid === 'status@broadcast') {
        statussaver_event(sock, rawMsg, liveBotNumber).catch(() => {})
      }
    }
  })
}

// Register all 11 misc handler entries so `menu` & `plugins` display and toggle them
const HANDLER_SPECS = [
  { name: 'antibad_handler', key: 'antibad', scope: 'group', desc: 'Auto-delete bad words in group' },
  { name: 'antibot_detector', key: 'antibot', scope: 'group', desc: 'Detect & remove automated bots in group' },
  { name: 'antigm_detector', key: 'antigm', scope: 'group', desc: 'Detect mass/group status mentions' },
  { name: 'antilink_handler', key: 'antilink', scope: 'group', desc: 'Auto-delete links & warn senders' },
  { name: 'antisticker_detector', key: 'antisticker', scope: 'group', desc: 'Auto-delete stickers in group' },
  { name: 'antivideo_detector', key: 'antivideo', scope: 'group', desc: 'Auto-delete videos in group' },
  { name: 'autojoingroups_handler', key: 'autojoingroups', scope: 'session', desc: 'Auto-join WhatsApp group invite links' },
  { name: 'autoreact_event', key: 'autoreact', scope: 'session', desc: 'Auto-react to incoming messages' },
  { name: 'chatbot_handler', key: 'chatbot', scope: 'session', desc: 'Auto-reply with AI in chat' },
  { name: 'mention_handler', key: 'mention', scope: 'session', desc: 'Auto-respond when bot/owner is mentioned' },
  { name: 'statussaver_event', key: 'autostatusseen', scope: 'session', desc: 'Auto-view/react/save WhatsApp statuses' }
]

for (const h of HANDLER_SPECS) {
  registerCommand({
    name: h.name,
    category: 'misc',
    description: h.desc,
    usage: `${h.name} [on/off]`,
    handler: async (ctx) => {
      const targetScope = h.scope === 'group' ? ctx.from : sessionModeKey(ctx.botNumber)
      const toggle = parseOnOff(ctx.text)
      if (toggle !== null) {
        if (h.scope === 'group' && !(await needAdmin(ctx))) return
        if (h.scope === 'session' && !(await needOwner(ctx))) return
        setSetting(targetScope, h.key, toggle)
        return ctx.reply(`📡 *${h.name}* is now *${toggle ? 'ON ✅' : 'OFF ❌'}*`)
      }
      const cur = getSetting(targetScope, h.key, h.key === 'autostatusseen')
      await ctx.reply(
        `📡 *${h.name}*\n` +
        `• Description: ${h.desc}\n` +
        `• Status: ${cur ? 'ON ✅' : 'OFF ❌'}\n` +
        `• Usage: ${ctx.prefix}${h.name} on/off`
      )
    }
  })
}

module.exports = {
  antibad_handler,
  antibot_detector,
  antigm_detector,
  antilink_handler,
  antisticker_detector,
  antivideo_detector,
  autojoingroups_handler,
  autoreact_event,
  chatbot_handler,
  mention_handler,
  statussaver_event,
  runMiscHandlers,
  setupEventListeners
}