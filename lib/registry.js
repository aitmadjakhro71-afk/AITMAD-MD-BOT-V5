'use strict'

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
  'fun',
  'girls',
  'boys',
  'anime gift',
  'misc'
]

const CATEGORY_LABELS = {
  system: '⚙️ SYSTEM',
  owner: '👑 OWNER',
  ghost: '👻 GHOST',
  admin: '🛡️ ADMIN',
  group: '👥 GROUP',
  ai: '🤖 AI',
  tools: '🧰 TOOLS',
  toolkits: '🛠️ TOOLKITS',
  hack: '💻 HACK (DEFENSE & CYBER)',
  fonts: '🔤 FONTS',
  'whatsapp support': '📩 WHATSAPP SUPPORT',
  download: '📥 DOWNLOAD',
  settings: '🎛️ SETTINGS',
  fun: '🎮 FUN',
  girls: '🌸 GIRLS',
  boys: '⚡ BOYS',
  'anime gift': '🎌 ANIME GIFT',
  misc: '📡 MISC (EVENT HANDLERS)'
}

// Map<lowercaseCommandName, CommandEntry>
const commandMap = new Map()
// Unique primary entries in registration order
const commandEntries = []
// Multi-word command names sorted longest-first for greedy matching
let multiWordNames = []

/**
 * Register a command or list of aliases under a category.
 * @param {Object} opts
 * @param {string|string[]} opts.name
 * @param {string} opts.category
 * @param {string} [opts.description]
 * @param {string} [opts.usage]
 * @param {boolean} [opts.ownerOnly]
 * @param {boolean} [opts.adminOnly]
 * @param {boolean} [opts.groupOnly]
 * @param {boolean} [opts.botAdminRequired]
 * @param {Function} opts.handler
 */
function registerCommand(opts) {
  const names = (Array.isArray(opts.name) ? opts.name : [opts.name])
    .map((n) => String(n || '').trim().toLowerCase())
    .filter(Boolean)
  if (!names.length || typeof opts.handler !== 'function') return null

  const primary = names[0]
  const category = String(opts.category || 'misc').trim().toLowerCase()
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

function getCommand(name) {
  if (!name) return null
  return commandMap.get(String(name).trim().toLowerCase()) || null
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

module.exports = {
  CATEGORY_ORDER,
  CATEGORY_LABELS,
  registerCommand,
  getCommand,
  matchCommand,
  getAllCommands,
  getCommandsByCategory,
  getCategories
}
