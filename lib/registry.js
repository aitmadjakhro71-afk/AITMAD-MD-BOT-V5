'use strict'

const fs = require('fs')
const path = require('path')
const vm = require('vm')

const CATEGORY_ORDER = [
  'system',
  'owner',
  'ghost',
  'admin',
  'group',
  'ai',
  'tools',
  'toolkits',
  'hack',
  'fonts',
  'whatsapp support',
  'download',
  'settings',
  'channel & poll',
  'fun',
  'girls',
  'boys',
  'anime gift',
  'islamic',
  'custom',
  'misc'
]

const CATEGORY_LABELS = {
  system: '⚙️ SYSTEM & CORE',
  owner: '👑 OWNER & SESSION',
  ghost: '👻 GHOST & PROTECTION',
  admin: '🛡️ ADMIN',
  group: '👥 GROUP MANAGEMENT',
  ai: '🤖 AI & AUTOMATION',
  tools: '🧰 TOOLS, STICKERS & AUDIO',
  toolkits: '🛠️ TOOLKITS',
  hack: '💻 HACK (DEFENSE & CYBER)',
  fonts: '🔤 FONTS & STYLING',
  'whatsapp support': '📩 WHATSAPP SUPPORT',
  download: '📥 DOWNLOADERS',
  settings: '🎛️ SETTINGS',
  'channel & poll': '📢 CHANNEL & POLL',
  fun: '🎮 FUN & GAMES',
  girls: '🌸 GIRLS',
  boys: '⚡ BOYS',
  'anime gift': '🎌 ANIME',
  islamic: '🕌 ISLAMIC',
  custom: '🧩 CUSTOM COMMANDS',
  misc: '📡 MISC (EVENT HANDLERS)'
}

// Process-wide singleton state so index.js & commands.js always share the exact same live registry
if (!global.__AITMAD_REG_STATE__) {
  global.__AITMAD_REG_STATE__ = {
    commandMap: new Map(),
    commandEntries: [],
    multiWordNames: []
  }
}

const state = global.__AITMAD_REG_STATE__
const commandMap = state.commandMap
const COMMANDS = commandMap
const commandEntries = state.commandEntries

const CUSTOM_COMMANDS_FILE = path.join(__dirname, '..', 'data', 'custom_commands.json')
const CUSTOM_COMMANDS_DIR = path.join(__dirname, '..', 'commands', 'custom')

function safeCmdFilename(cleanName) {
  return String(cleanName || 'cmd').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'custom_cmd'
}

function writeCustomCommandJsFile(cleanName, { aliases = [], category = 'custom', description = '', ownerOnly = false, code = '' }) {
  try {
    if (!fs.existsSync(CUSTOM_COMMANDS_DIR)) fs.mkdirSync(CUSTOM_COMMANDS_DIR, { recursive: true })
    const filePath = path.join(CUSTOM_COMMANDS_DIR, `${safeCmdFilename(cleanName)}.js`)
    const fileBody = `'use strict'
// Auto-generated custom command from Web Dashboard: .${cleanName}
const { cmd } = require('../../lib/registry')
const core = require('../../lib/core')

const __customCode = ${JSON.stringify(String(code || '').trim())}
module.exports = { name: ${JSON.stringify(cleanName)}, aliases: ${JSON.stringify(aliases)}, category: ${JSON.stringify(category)}, description: ${JSON.stringify(description)}, ownerOnly: ${Boolean(ownerOnly)}, code: __customCode, filePath: __filename }
`
    fs.writeFileSync(filePath, fileBody)
    return filePath
  } catch (_) {
    return ''
  }
}

function registerCommand(opts) {
  if (!opts || typeof opts.handler !== 'function') return null
  const names = (Array.isArray(opts.name) ? opts.name : [opts.name])
    .map((n) => String(n || '').trim().replace(/^[.!/]+/, '').toLowerCase())
    .filter(Boolean)
  if (!names.length) return null

  const primary = names[0]
  const category = String(opts.category || 'misc').trim().toLowerCase()

  const existingPrimary = commandMap.get(primary)
  if (existingPrimary && (opts.replace || opts.isCustom)) {
    const idx = commandEntries.indexOf(existingPrimary)
    if (idx !== -1) commandEntries.splice(idx, 1)
    for (const oldName of existingPrimary.allNames) {
      if (commandMap.get(oldName) === existingPrimary) {
        commandMap.delete(oldName)
      }
    }
  }

  const entry = {
    name: primary,
    aliases: names.slice(1),
    allNames: names,
    category,
    description: opts.description || `${primary} command`,
    usage: opts.usage || primary,
    ownerOnly: Boolean(opts.ownerOnly),
    adminOnly: Boolean(opts.adminOnly),
    groupOnly: Boolean(opts.groupOnly),
    botAdminRequired: Boolean(opts.botAdminRequired),
    isCustom: Boolean(opts.isCustom),
    handler: opts.handler
  }

  commandEntries.push(entry)
  for (const n of names) {
    commandMap.set(n, entry)
    if (n.includes(' ') && !state.multiWordNames.includes(n)) {
      state.multiWordNames.push(n)
    }
  }
  state.multiWordNames.sort((a, b) => b.length - a.length)
  return entry
}

function cmd(nameOrAliases, handler, extra = {}) {
  if (typeof nameOrAliases === 'object' && !Array.isArray(nameOrAliases) && nameOrAliases !== null) {
    return registerCommand(nameOrAliases)
  }
  return registerCommand({
    name: nameOrAliases,
    handler,
    category: extra.category || 'tools',
    description: extra.description,
    usage: extra.usage,
    ownerOnly: extra.ownerOnly,
    adminOnly: extra.adminOnly,
    groupOnly: extra.groupOnly,
    botAdminRequired: extra.botAdminRequired,
    isCustom: extra.isCustom,
    replace: extra.replace
  })
}

function getCommand(name) {
  if (!name) return null
  const clean = String(name).trim().replace(/^[.!/]+/, '').toLowerCase()
  return commandMap.get(clean) || null
}

function matchCommand(bodyAfterPrefix) {
  const raw = String(bodyAfterPrefix || '').trim()
  if (!raw) return null
  const lower = raw.toLowerCase()

  for (const mw of state.multiWordNames) {
    if (lower === mw || lower.startsWith(mw + ' ') || lower.startsWith(mw + '\n')) {
      const entry = commandMap.get(mw)
      if (entry) {
        return {
          entry,
          cmdName: mw,
          argsText: raw.slice(mw.length).trim()
        }
      }
    }
  }

  const firstSpace = raw.search(/\s/)
  const cmdName = (firstSpace === -1 ? raw : raw.slice(0, firstSpace)).toLowerCase()
  const argsText = firstSpace === -1 ? '' : raw.slice(firstSpace + 1).trim()
  const entry = commandMap.get(cmdName)
  if (!entry) return null
  return { entry, cmdName, argsText }
}

function getAllCommands() {
  return commandEntries.slice()
}

function getTotalCommandNamesCount() {
  return commandMap.size
}

function getCommandsByCategory(category) {
  const cat = String(category || '').trim().toLowerCase()
  return commandEntries.filter((e) => e.category === cat)
}

function getCategories() {
  const seen = new Set(commandEntries.map((e) => e.category))
  const ordered = CATEGORY_ORDER.filter((c) => seen.has(c))
  for (const c of seen) {
    if (!ordered.includes(c)) ordered.push(c)
  }
  return ordered
}

// ==================== CUSTOM COMMANDS (WEB UI) ====================

function normalizeCommandName(rawName) {
  return String(rawName || '')
    .trim()
    .replace(/^[.!/]+/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function readCustomCommandsFile() {
  try {
    if (!fs.existsSync(CUSTOM_COMMANDS_FILE)) return []
    const raw = fs.readFileSync(CUSTOM_COMMANDS_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch (_) {
    return []
  }
}

function writeCustomCommandsFile(list) {
  const dir = path.dirname(CUSTOM_COMMANDS_FILE)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(CUSTOM_COMMANDS_FILE, JSON.stringify(list, null, 2))
}

function wrapCustomHandler(cleanName, fn) {
  return async function customCommandRunner(ctx) {
    try {
      if (ctx && ctx.m && !ctx.m.reply && typeof ctx.reply === 'function') {
        ctx.m.reply = ctx.reply
      }
      if (fn.length >= 2 && ctx && ctx.sock && ctx.m) {
        return await fn(ctx.sock, ctx.m, ctx)
      }
      return await fn(ctx)
    } catch (err) {
      console.error(`[CUSTOM_CMD_ERR][.${cleanName}]`, err?.stack || err?.message || err)
      if (ctx && typeof ctx.reply === 'function') {
        await ctx.reply(`❌ Custom command (.${cleanName}) error: ${err?.message || err}`)
      }
    }
  }
}

function compileCustomCommandCode(cleanName, code) {
  const src = String(code || '').trim()
  if (!src) throw new Error('Command code is required.')

  const core = require('./core')
  let capturedHandler = null
  const localCmd = (n, h) => {
    if (typeof h === 'function') capturedHandler = h
    else if (n && typeof n.handler === 'function') capturedHandler = n.handler
  }
  const localReg = (opts) => {
    if (opts && typeof opts.handler === 'function') capturedHandler = opts.handler
  }

  const mod = { exports: {} }
  const sandbox = {
    require,
    module: mod,
    exports: mod.exports,
    __dirname: path.join(__dirname, '..'),
    __filename: path.join(__dirname, '..', 'custom_command.js'),
    global,
    console,
    Buffer,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    URLSearchParams,
    process,
    fetch: typeof fetch !== 'undefined' ? fetch : undefined,
    AbortController: typeof AbortController !== 'undefined' ? AbortController : undefined,
    core,
    COMMANDS: commandMap,
    cmd: localCmd,
    registerCommand: localReg
  }
  const context = vm.createContext(sandbox)

  // 1) Full module / cmd() / registerCommand() / module.exports style
  if (/\b(cmd|registerCommand)\s*\(|\bmodule\.exports\b|\bexports\./.test(src)) {
    vm.runInContext(src, context, { timeout: 2000 })
    if (typeof capturedHandler === 'function') return wrapCustomHandler(cleanName, capturedHandler)
    if (typeof mod.exports === 'function') return wrapCustomHandler(cleanName, mod.exports)
    if (mod.exports && typeof mod.exports.handler === 'function') return wrapCustomHandler(cleanName, mod.exports.handler)
    if (mod.exports && typeof mod.exports.run === 'function') return wrapCustomHandler(cleanName, mod.exports.run)
    if (mod.exports && typeof mod.exports.execute === 'function') return wrapCustomHandler(cleanName, mod.exports.execute)
  }

  // 2) Arrow function or function expression: async (ctx) => { ... } or async function test(ctx) { ... }
  try {
    const maybeFn = vm.runInContext(`(${src})`, context, { timeout: 2000 })
    if (typeof maybeFn === 'function') return wrapCustomHandler(cleanName, maybeFn)
  } catch (_) {}

  // 3) Raw statements body: destructure ctx fields so reply(), sock, m, from, text, args all work
  const wrapped = `(async function(ctx) {
    const { sock, m, from, sender, botNumber, pushName, isGroup, isBot, isOwner, isAdmin, isBotAdmin, body, cmdName, text, args, prefix, reply, send } = ctx || {};
    ${src}
  })`
  const compiled = vm.runInContext(wrapped, context, { timeout: 2000 })
  if (typeof compiled !== 'function') {
    throw new Error('Could not compile command code into a handler function.')
  }
  return wrapCustomHandler(cleanName, compiled)
}

function addCustomCommand({ name, aliases = [], code, category = 'custom', description = '', ownerOnly = false }) {
  const cleanName = normalizeCommandName(name)
  if (!cleanName) throw new Error('Valid command name is required (e.g. test or .test).')

  const cleanAliases = (Array.isArray(aliases) ? aliases : String(aliases || '').split(','))
    .map(normalizeCommandName)
    .filter((a) => a && a !== cleanName)

  const allNames = [cleanName, ...new Set(cleanAliases)]
  const cleanCat = String(category || 'custom').trim().toLowerCase() || 'custom'
  const handler = compileCustomCommandCode(cleanName, code)

  const entry = registerCommand({
    name: allNames,
    category: cleanCat,
    description: description || `Custom command: ${cleanName}`,
    usage: cleanName,
    ownerOnly: Boolean(ownerOnly),
    isCustom: true,
    replace: true,
    handler
  })

  const list = readCustomCommandsFile().filter((item) => normalizeCommandName(item.name) !== cleanName)
  list.push({
    name: cleanName,
    aliases: cleanAliases,
    category: cleanCat,
    description: description || `Custom command: ${cleanName}`,
    ownerOnly: Boolean(ownerOnly),
    code: String(code || '').trim(),
    createdAt: new Date().toISOString()
  })
  writeCustomCommandsFile(list)
  const jsFilePath = writeCustomCommandJsFile(cleanName, { aliases: cleanAliases, category: cleanCat, description: entry.description, ownerOnly: Boolean(ownerOnly), code })
  entry.filePath = jsFilePath

  return entry
}

function deleteCustomCommand(name) {
  const cleanName = normalizeCommandName(name)
  if (!cleanName) return false

  const existing = commandMap.get(cleanName)
  if (existing && existing.isCustom) {
    const idx = commandEntries.indexOf(existing)
    if (idx !== -1) commandEntries.splice(idx, 1)
    for (const n of existing.allNames) {
      if (commandMap.get(n) === existing) commandMap.delete(n)
    }
  }

  const list = readCustomCommandsFile()
  const next = list.filter((item) => normalizeCommandName(item.name) !== cleanName)
  try {
    const jsPath = path.join(CUSTOM_COMMANDS_DIR, `${safeCmdFilename(cleanName)}.js`)
    if (fs.existsSync(jsPath)) fs.unlinkSync(jsPath)
  } catch (_) {}
  if (next.length !== list.length) {
    writeCustomCommandsFile(next)
    return true
  }
  return false
}

function listCustomCommands() {
  return readCustomCommandsFile()
}

function loadCustomCommands() {
  const list = readCustomCommandsFile()
  let loaded = 0
  for (const item of list) {
    try {
      const cleanName = normalizeCommandName(item.name)
      if (!cleanName || !item.code) continue
      const handler = compileCustomCommandCode(cleanName, item.code)
      const allNames = [cleanName, ...(Array.isArray(item.aliases) ? item.aliases.map(normalizeCommandName).filter(Boolean) : [])]
      registerCommand({
        name: allNames,
        category: String(item.category || 'custom').trim().toLowerCase() || 'custom',
        description: item.description || `Custom command: ${cleanName}`,
        usage: cleanName,
        ownerOnly: Boolean(item.ownerOnly),
        isCustom: true,
        replace: true,
        handler
      })
      loaded++
    } catch (err) {
      console.error(`[CUSTOM_CMD_LOAD_ERR] ${item?.name}:`, err?.message || err)
    }
  }
  return loaded
}

module.exports = {
  CATEGORY_ORDER,
  CATEGORY_LABELS,
  COMMANDS,
  registerCommand,
  cmd,
  getCommand,
  matchCommand,
  getAllCommands,
  getTotalCommandNamesCount,
  getCommandsByCategory,
  getCategories,
  normalizeCommandName,
  addCustomCommand,
  deleteCustomCommand,
  listCustomCommands,
  loadCustomCommands,
  CUSTOM_COMMANDS_DIR
}