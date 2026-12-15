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

// Map<lowercaseCommandName, CommandEntry>
const commandMap = new Map()
// Legacy-compatible COMMANDS registry (alias to commandMap)
const COMMANDS = commandMap
// Unique primary entries in registration order
const commandEntries = []
// Multi-word command names sorted longest-first for greedy matching
let multiWordNames = []

const CUSTOM_COMMANDS_FILE = path.join(__dirname, '..', 'data', 'custom_commands.json')

/**
 * Register a command or list of aliases under a category.
 * @param {Object} opts
 * @param {string|string[]} opts.name
 * @param {string} [opts.category]
 * @param {string} [opts.description]
 * @param {string} [opts.usage]
 * @param {boolean} [opts.ownerOnly]
 * @param {boolean} [opts.adminOnly]
 * @param {boolean} [opts.groupOnly]
 * @param {boolean} [opts.botAdminRequired]
 * @param {boolean} [opts.isCustom]
 * @param {Function} opts.handler
 */
function registerCommand(opts) {
  if (!opts || typeof opts.handler !== 'function') return null
  const names = (Array.isArray(opts.name) ? opts.name : [opts.name])
    .map((n) => String(n || '').trim().replace(/^[.!/]+/, '').toLowerCase())
    .filter(Boolean)
  if (!names.length) return null

  const primary = names[0]
  const category = String(opts.category || 'misc').trim().toLowerCase()

  // If replacing an existing custom command or exact primary entry, remove old entry first
  const existingPrimary = commandMap.get(primary)
  if (existingPrimary && existingPrimary.name === primary && (opts.replace || opts.isCustom)) {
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
    if (n.includes(' ') && !multiWordNames.includes(n)) {
      multiWordNames.push(n)
    }
  }
  multiWordNames.sort((a, b) => b.length - a.length)
  return entry
}

/**
 * Legacy old commands.js style helper:
 * cmd('name', async (ctx) => { ... })
 * or cmd(['name', 'alias'], async (ctx) => { ... }, { category: 'tools' })
 */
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

/**
 * Match a command from raw text after prefix, supporting multi-word commands.
 * Returns { entry, cmdName, argsText } or null.
 */
function matchCommand(bodyAfterPrefix) {
  const raw = String(bodyAfterPrefix || '').trim()
  if (!raw) return null
  const lower = raw.toLowerCase()

  for (const mw of multiWordNames) {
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
    .replace(/\s+/g, '')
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

function compileCustomCommandCode(cleanName, code, meta = {}) {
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

  // 1) If user pasted code using cmd(...), registerCommand(...), or module.exports = ...
  if (/\b(cmd|registerCommand)\s*\(|\bmodule\.exports\b|\bexports\./.test(src)) {
    vm.runInContext(src, context, { timeout: 2000 })
    if (typeof capturedHandler === 'function') return capturedHandler
    if (typeof mod.exports === 'function') return mod.exports
    if (mod.exports && typeof mod.exports.handler === 'function') return mod.exports.handler
  }

  // 2) If user pasted an arrow function or function expression: async (ctx) => { ... } or (ctx) => ... or async function(ctx) { ... }
  try {
    const maybeFn = vm.runInContext(`(${src})`, context, { timeout: 2000 })
    if (typeof maybeFn === 'function') return maybeFn
  } catch (_) {}

  // 3) Otherwise treat pasted code as the async body of (ctx) => { <code> }
  const wrapped = `(async function(ctx) {\n${src}\n})`
  const compiled = vm.runInContext(wrapped, context, { timeout: 2000 })
  if (typeof compiled !== 'function') {
    throw new Error('Could not compile command code into a handler function.')
  }
  return compiled
}

function addCustomCommand({ name, aliases = [], code, category = 'custom', description = '', ownerOnly = false }) {
  const cleanName = normalizeCommandName(name)
  if (!cleanName) throw new Error('Valid command name is required (e.g. test or .test).')

  const cleanAliases = (Array.isArray(aliases) ? aliases : String(aliases || '').split(','))
    .map(normalizeCommandName)
    .filter((a) => a && a !== cleanName)

  const allNames = [cleanName, ...new Set(cleanAliases)]
  const cleanCat = String(category || 'custom').trim().toLowerCase() || 'custom'
  const handler = compileCustomCommandCode(cleanName, code, { category: cleanCat, description })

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
      const handler = compileCustomCommandCode(cleanName, item.code, item)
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
  loadCustomCommands
}