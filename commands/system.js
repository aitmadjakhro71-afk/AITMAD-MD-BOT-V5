'use strict'

const os = require('os')
const {
  BOT_START_TIME,
  getSetting,
  getSessionBrand,
  sessionModeKey,
  norm,
  fetchBuffer
} = require('../lib/core')
const {
  registerCommand,
  cmd,
  getAllCommands,
  getTotalCommandNamesCount,
  getCommandsByCategory,
  getCategories,
  CATEGORY_LABELS
} = require('../lib/registry')

function formatUptime(ms) {
  const sec = Math.floor(ms / 1000)
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return `${d}d ${h}h ${m}m ${s}s`
}

const SECTION_SHORTCUTS = {
  system: 'systemmenu',
  owner: 'ownermenu',
  ghost: 'ghostmenu',
  admin: 'adminmenu',
  group: 'groupmenu',
  ai: 'aimenu',
  tools: 'toolsmenu',
  toolkits: 'toolkitsmenu',
  hack: 'hackmenu',
  fonts: 'fontsmenu',
  'whatsapp support': 'supportmenu',
  download: 'downloadmenu',
  settings: 'settingsmenu',
  'channel & poll': 'channelmenu',
  fun: 'funmenu',
  girls: 'girlsmenu',
  boys: 'boysmenu',
  'anime gift': 'animemenu',
  islamic: 'islamicmenu',
  custom: 'custommenu',
  misc: 'miscmenu'
}

function formatCategorySection(cat, prefix) {
  const list = getCommandsByCategory(cat)
  if (!list.length) return ''
  const label = CATEGORY_LABELS[cat] || cat.toUpperCase()
  const totalTriggers = list.reduce((sum, c) => sum + c.allNames.length, 0)
  const lines = list.map((c) => {
    const namesStr = c.allNames.map((n) => `${prefix}${n}`).join(', ')
    return `│ • ${namesStr}`
  })
  return (
    `╭───『 *${label}* (${list.length} | ${totalTriggers} cmds) 』───╮\n` +
    lines.join('\n') +
    `\n╰──────────────────────────────╯`
  )
}

function splitLongSection(sectionText, maxLen = 3600) {
  if (sectionText.length <= maxLen) return [sectionText]
  const lines = sectionText.split('\n')
  const parts = []
  let buf = ''
  for (const line of lines) {
    if (buf.length + line.length + 1 > maxLen && buf) {
      parts.push(buf)
      buf = line
    } else {
      buf = buf ? `${buf}\n${line}` : line
    }
  }
  if (buf) parts.push(buf)
  return parts
}

async function sendMenuMediaIfConfigured(ctx, text) {
  const scope = sessionModeKey(ctx.botNumber)
  const menuDp = getSetting(scope, 'menuDp', '') || getSetting(scope, 'menuPic', '')
  const menuAudio = getSetting(scope, 'menuAudio', '')

  if (menuDp) {
    try {
      const imgBuf = await fetchBuffer(menuDp)
      await ctx.send({ image: imgBuf, caption: text })
    } catch (_) {
      await ctx.reply(text)
    }
  } else {
    await ctx.reply(text)
  }

  if (menuAudio) {
    try {
      const audBuf = await fetchBuffer(menuAudio)
      await ctx.send({ audio: audBuf, mimetype: 'audio/mpeg', ptt: false })
    } catch (_) {}
  }
}

async function sendFullMenu(ctx) {
  const scope = sessionModeKey(ctx.botNumber)
  const brand = getSessionBrand(ctx.botNumber)
  const botName = getSetting(scope, 'botName', brand?.name || 'AITMAD-MD BOT')
  const ownerName = getSetting(scope, 'ownerName', brand?.ownerName || 'Owner')
  const prefix = ctx.prefix
  const filter = String(ctx.text || '').trim().toLowerCase()
  const categories = getCategories()

  if (filter) {
    const matchedCat = categories.find(
      (c) => c === filter || c.includes(filter) || SECTION_SHORTCUTS[c] === filter
    )
    if (!matchedCat) {
      return ctx.reply(
        `❌ Section *"${ctx.text}"* nahi mila.\nAvailable sections: ${categories.join(', ')}`
      )
    }
    const sec = formatCategorySection(matchedCat, prefix)
    const parts = splitLongSection(sec, 3600)
    for (const p of parts) await ctx.reply(p)
    return
  }

  const totalEntries = getAllCommands().length
  const totalNames = getTotalCommandNamesCount()
  const memUsed = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)

  const header =
    `╔══════════════════════════════╗\n` +
    `   🤖 *${botName}*\n` +
    `   👑 *Owner:* ${ownerName}\n` +
    `   📊 *Total Commands:* ${totalNames} (${totalEntries} groups)\n` +
    `   ⚡ *Prefix:* ${prefix}  |  *RAM:* ${memUsed} MB\n` +
    `   ⏱️ *Uptime:* ${formatUptime(Date.now() - BOT_START_TIME)}\n` +
    `╚══════════════════════════════╝\n\n` +
    `📜 *COMPLETE COMMANDS & ALIASES MENU:*`

  const chunks = []
  let current = header

  for (const cat of categories) {
    const sec = formatCategorySection(cat, prefix)
    if (!sec) continue
    const secParts = splitLongSection(sec, 3500)
    for (const part of secParts) {
      if (current.length + part.length + 2 > 3700) {
        chunks.push(current)
        current = part
      } else {
        current = current ? `${current}\n\n${part}` : part
      }
    }
  }
  if (current) chunks.push(current)

  if (chunks.length) {
    await sendMenuMediaIfConfigured(ctx, chunks[0])
    for (let i = 1; i < chunks.length; i++) {
      await ctx.reply(chunks[i])
    }
  }
}

registerCommand({
  name: ['alive', 'bot'],
  category: 'system',
  description: 'Check if bot is online and view system stats',
  usage: 'alive',
  handler: async (ctx) => {
    const scope = sessionModeKey(ctx.botNumber)
    const brand = getSessionBrand(ctx.botNumber)
    const botName = getSetting(scope, 'botName', brand?.name || 'AITMAD-MD BOT')
    const uptime = formatUptime(Date.now() - BOT_START_TIME)
    const memUsed = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)
    const totalCmds = getTotalCommandNamesCount()
    await ctx.reply(
      `🤖 *${botName} IS ONLINE*\n\n` +
      `• *Status:* Active ✅\n` +
      `• *Uptime:* ${uptime}\n` +
      `• *Total Commands:* ${totalCmds}\n` +
      `• *RAM:* ${memUsed} MB\n` +
      `• *Platform:* ${os.platform()} (${process.version})\n` +
      `• *Prefix:* \`${ctx.prefix}\`\n\n` +
      `Type *${ctx.prefix}menu* to view all commands.`
    )
  }
})

registerCommand({
  name: ['menu', 'help', 'allmenu', 'newmenu', 'renewedhelp'],
  category: 'system',
  description: 'Display complete menu with all commands and aliases',
  usage: 'menu [section_name]',
  handler: sendFullMenu
})

// Register dedicated separate section menu command for every category
for (const [cat, shortcut] of Object.entries(SECTION_SHORTCUTS)) {
  registerCommand({
    name: shortcut,
    category: 'system',
    description: `Open the ${cat} section commands`,
    usage: shortcut,
    handler: async (ctx) => {
      const sec = formatCategorySection(cat, ctx.prefix)
      if (!sec) return ctx.reply(`ℹ️ *${cat}* section abhi khali hai.`)
      const parts = splitLongSection(sec, 3600)
      for (const p of parts) await ctx.reply(p)
    }
  })
}

registerCommand({
  name: 'ping',
  category: 'system',
  description: 'Check bot response latency',
  usage: 'ping',
  handler: async (ctx) => {
    const t0 = Date.now()
    const sent = await ctx.reply('🏓 Pinging...')
    const latency = Date.now() - t0
    const mem = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)
    const msg = `🏓 *Pong!*\n• *Speed:* ${latency} ms\n• *RAM:* ${mem} MB`
    if (sent?.key) {
      try {
        await ctx.sock.sendMessage(ctx.from, { text: msg, edit: sent.key })
        return
      } catch (_) {}
    }
    await ctx.reply(msg)
  }
})

registerCommand({
  name: 'uptime',
  category: 'system',
  description: 'Show bot uptime and host memory',
  usage: 'uptime',
  handler: async (ctx) => {
    const up = formatUptime(Date.now() - BOT_START_TIME)
    const sysUp = formatUptime(os.uptime() * 1000)
    await ctx.reply(`⏱️ *Bot Uptime:* ${up}\n🖥️ *Server Uptime:* ${sysUp}`)
  }
})

async function handlePairCommand(ctx, modeLabel) {
  const num = norm(ctx.text || ctx.sender)
  if (!num || num.length < 7) {
    return ctx.reply(`Usage: ${ctx.prefix}${modeLabel} <phone_number>\nExample: ${ctx.prefix}${modeLabel} 923001234567`)
  }
  try {
    if (global.SessionManager && typeof global.SessionManager.requestPairingCode === 'function') {
      const code = await global.SessionManager.requestPairingCode(num)
      return ctx.reply(`🔗 *WhatsApp Pairing Code (${modeLabel.toUpperCase()})*\n\n• *Number:* +${num}\n• *Code:* \`${code}\`\n\nWhatsApp > Linked Devices > Link with phone number me yeh code enter karein.`)
    }
    if (typeof ctx.sock?.requestPairingCode === 'function') {
      const code = await ctx.sock.requestPairingCode(num)
      return ctx.reply(`🔗 *WhatsApp Pairing Code*\n\n• *Number:* +${num}\n• *Code:* \`${code}\``)
    }
    return ctx.reply(`⚠️ Pairing service active session par available nahi hai. Multi-session manager ya fresh pairing socket se try karein.`)
  } catch (err) {
    await ctx.reply(`❌ Pairing fail: ${err?.message || err}`)
  }
}

registerCommand({
  name: 'pair',
  category: 'system',
  description: 'Generate WhatsApp Web pairing code for a number',
  usage: 'pair <number>',
  handler: (ctx) => handlePairCommand(ctx, 'pair')
})

registerCommand({
  name: 'pair2',
  category: 'system',
  description: 'Alternate WhatsApp pairing code generator',
  usage: 'pair2 <number>',
  handler: (ctx) => handlePairCommand(ctx, 'pair2')
})
