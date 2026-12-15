'use strict'

const os = require('os')
const {
  BOT_START_TIME,
  getSetting,
  sessionModeKey,
  norm,
  fetchBuffer
} = require('../lib/core')
const {
  registerCommand,
  getAllCommands,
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
  fun: 'funmenu',
  girls: 'girlsmenu',
  boys: 'boysmenu',
  'anime gift': 'animemenu',
  misc: 'miscmenu'
}

function formatCategorySection(cat, prefix) {
  const list = getCommandsByCategory(cat)
  const label = CATEGORY_LABELS[cat] || cat.toUpperCase()
  return (
    `╭───『 *${label}* (${list.length}) 』───╮\n` +
    list.map((c) => `│ • ${prefix}${c.name}`).join('\n') +
    `\n╰──────────────────────╯`
  )
}

async function sendMenuMediaIfConfigured(ctx, text) {
  const scope = sessionModeKey(ctx.botNumber)
  const menuDp = getSetting(scope, 'menuDp', '')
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

registerCommand({
  name: ['alive', 'bot'],
  category: 'system',
  description: 'Check if bot is online and view system stats',
  usage: 'alive',
  handler: async (ctx) => {
    const scope = sessionModeKey(ctx.botNumber)
    const botName = getSetting(scope, 'botName', 'AITMAD-MD BOT')
    const uptime = formatUptime(Date.now() - BOT_START_TIME)
    const memUsed = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)
    const totalCmds = getAllCommands().length
    await ctx.reply(
      `🤖 *${botName} IS ONLINE*\n\n` +
      `• *Status:* Active ✅\n` +
      `• *Uptime:* ${uptime}\n` +
      `• *Commands:* ${totalCmds}\n` +
      `• *RAM:* ${memUsed} MB\n` +
      `• *Platform:* ${os.platform()} (${process.version})\n` +
      `• *Prefix:* \`${ctx.prefix}\`\n\n` +
      `Type *${ctx.prefix}menu* to view all sections.`
    )
  }
})

registerCommand({
  name: ['menu', 'help'],
  category: 'system',
  description: 'Display separate category sections index or open a specific section',
  usage: 'menu [section_name]',
  handler: async (ctx) => {
    const scope = sessionModeKey(ctx.botNumber)
    const botName = getSetting(scope, 'botName', 'AITMAD-MD BOT')
    const prefix = ctx.prefix
    const filter = String(ctx.text || '').trim().toLowerCase()
    const categories = getCategories()

    if (filter) {
      const matchedCat = categories.find((c) => c === filter || c.includes(filter) || SECTION_SHORTCUTS[c] === filter)
      if (!matchedCat) {
        return ctx.reply(`❌ Section *"${ctx.text}"* nahi mila.\nAvailable sections: ${categories.join(', ')}`)
      }
      return ctx.reply(formatCategorySection(matchedCat, prefix))
    }

    const total = getAllCommands().length
    const lines = [
      `╔══════════════════════════╗`,
      `   *${botName}*`,
      `   *Total Commands:* ${total}`,
      `   *Prefix:* ${prefix}  |  *Uptime:* ${formatUptime(Date.now() - BOT_START_TIME)}`,
      `╚══════════════════════════╝`,
      ``,
      `📂 *SEPARATE SECTIONS LIST:*`,
      `Har category ka apna alag section hai — open karne ke liye uska command likhein:`,
      ``
    ]

    for (const cat of categories) {
      const cmds = getCommandsByCategory(cat)
      if (!cmds.length) continue
      const label = CATEGORY_LABELS[cat] || cat.toUpperCase()
      const shortcut = SECTION_SHORTCUTS[cat] || `menu ${cat}`
      lines.push(`• *${label}* (${cmds.length}) → \`${prefix}${shortcut}\``)
    }

    lines.push(``)
    lines.push(`💡 *Tip:* \`${prefix}allmenu\` likhne par saare sections alag-alag messages me mil jayenge.`)

    await sendMenuMediaIfConfigured(ctx, lines.join('\n'))
  }
})

registerCommand({
  name: 'allmenu',
  category: 'system',
  description: 'Send all separate category sections cleanly',
  usage: 'allmenu',
  handler: async (ctx) => {
    const prefix = ctx.prefix
    const categories = getCategories()
    // Group into safe WhatsApp message sizes (~3500 chars max per message)
    let chunk = []
    let len = 0
    for (const cat of categories) {
      const sec = formatCategorySection(cat, prefix)
      if (len + sec.length > 3400 && chunk.length) {
        await ctx.reply(chunk.join('\n\n'))
        chunk = []
        len = 0
      }
      chunk.push(sec)
      len += sec.length + 2
    }
    if (chunk.length) await ctx.reply(chunk.join('\n\n'))
  }
})

// Register dedicated separate section menu command for every category
for (const [cat, shortcut] of Object.entries(SECTION_SHORTCUTS)) {
  registerCommand({
    name: shortcut,
    category: 'system',
    description: `Open the ${cat} section commands`,
    usage: shortcut,
    handler: async (ctx) => {
      await ctx.reply(formatCategorySection(cat, ctx.prefix))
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
