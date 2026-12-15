'use strict'

const fs = require('fs')
const crypto = require('crypto')
const axios = require('axios')
const {
  DL_UA,
  norm,
  toJid,
  dlTmpPath,
  rmTmp,
  runCmd,
  fetchJson,
  fetchBuffer,
  downloadMediaFromMessage,
  applyAudioFilter,
  convertToStickerBuffer,
  synthesizeTtsAudio,
  getSetting,
  setSetting
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

// ==================== TTS & VOICE MODIFIERS ====================
async function handleTtsCommand(ctx, forceFemale = true) {
  const usage = `Usage: ${ctx.prefix}${ctx.cmdName} [ur|en] <text>\nExample: ${ctx.prefix}${ctx.cmdName} ur Assalam o Alaikum, kaise hain aap?`
  const quotedText = (ctx.m.quoted?.text || '').trim()
  const raw = (ctx.text || '').trim()
  if (!raw && !quotedText) return ctx.reply(usage)

  let lang = 'auto'
  let speechText = raw || quotedText
  if (raw) {
    const parts = raw.split(/\s+/)
    const first = parts[0].toLowerCase()
    if (['ur', 'urdu', 'en', 'hi', 'ar', 'es', 'fr'].includes(first) && (parts.length > 1 || quotedText)) {
      lang = first === 'urdu' ? 'ur' : first
      speechText = parts.length > 1 ? raw.slice(parts[0].length).trim() : quotedText
    }
  }
  try {
    const { buffer, mimetype, ptt } = await synthesizeTtsAudio(speechText, lang, {
      rate: '-12%',
      ffmpegRateFactor: 0.92
    })
    await ctx.send({ audio: buffer, mimetype, ptt })
  } catch (e) {
    await ctx.reply(`❌ TTS failed: ${e.message}`)
  }
}

registerCommand({
  name: 'tts',
  category: 'tools',
  description: 'Natural, slightly slow-paced female voice TTS (Urdu, Roman Urdu & English)',
  usage: 'tts [ur|en] <text>',
  handler: (ctx) => handleTtsCommand(ctx, true)
})

registerCommand({
  name: 'girltts',
  category: 'tools',
  description: 'Natural female voice note TTS for Urdu & English',
  usage: 'girltts [ur|en] <text>',
  handler: (ctx) => handleTtsCommand(ctx, true)
})

function regAudioEffect(name, filter, desc) {
  registerCommand({
    name,
    category: 'tools',
    description: desc,
    usage: `${name} (reply to audio/voice)`,
    handler: async (ctx) => {
      const target = ctx.m.quoted || ctx.m
      try {
        const dl = await downloadMediaFromMessage(target, 'audio')
        const out = await applyAudioFilter(dl.buffer, filter, 'ogg')
        await ctx.send({ audio: out, mimetype: 'audio/ogg; codecs=opus', ptt: dl.ptt })
      } catch (e) {
        await ctx.reply(`❌ Reply to an audio/voice note for *${name}*: ${e.message}`)
      }
    }
  })
}

regAudioEffect('8d', 'apulsator=hz=0.125', 'Apply 8D spatial surround audio effect')
regAudioEffect('bass', 'bass=g=12:f=110:w=0.6', 'Boost audio bass')
regAudioEffect('chipmunk', 'asetrate=48000*1.45,aresample=48000', 'High-pitched chipmunk voice effect')
regAudioEffect('nightcore', 'asetrate=48000*1.25,aresample=48000', 'Nightcore speed & pitch effect')
regAudioEffect('slowvoice', 'atempo=0.80', 'Slow down voice/audio playback')
regAudioEffect('echovoice', 'aecho=0.8:0.9:500:0.4', 'Add echo effect to audio')
regAudioEffect('robot', 'afftfilt=real=\'hypot(re,im)*sin(0)\':imag=\'hypot(re,im)*cos(0)\':win_size=512:overlap=0.75', 'Robotic voice filter')
regAudioEffect('girlvoice', 'asetrate=48000*1.22,aresample=48000,atempo=0.92', 'Higher-pitch female voice filter')
regAudioEffect('boyvoice', 'asetrate=48000*0.82,aresample=48000,atempo=1.10', 'Deeper male voice filter')

// ==================== ENCODING / TEXT / MATH TOOLS ====================
registerCommand({ name: 'base64', category: 'tools', description: 'Encode text to Base64', usage: 'base64 <text>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text).toString('base64')) : ctx.reply(`Usage: ${ctx.prefix}base64 <text>`) })
registerCommand({ name: 'decode64', category: 'tools', description: 'Decode Base64 to text', usage: 'decode64 <b64>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text, 'base64').toString('utf8')) : ctx.reply(`Usage: ${ctx.prefix}decode64 <base64>`) })
registerCommand({ name: 'binary', category: 'tools', description: 'Convert text to binary', usage: 'binary <text>', handler: (ctx) => ctx.text ? ctx.reply(Array.from(ctx.text).map((c) => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' ')) : ctx.reply(`Usage: ${ctx.prefix}binary <text>`) })
registerCommand({ name: 'unbinary', category: 'tools', description: 'Convert binary to text', usage: 'unbinary <bits>', handler: (ctx) => ctx.text ? ctx.reply(ctx.text.trim().split(/\s+/).map((b) => String.fromCharCode(parseInt(b, 2))).join('')) : ctx.reply(`Usage: ${ctx.prefix}unbinary 01001000 01101001`) })
registerCommand({ name: 'hex', category: 'tools', description: 'Convert text to hex', usage: 'hex <text>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text).toString('hex')) : ctx.reply(`Usage: ${ctx.prefix}hex <text>`) })
registerCommand({ name: 'unhex', category: 'tools', description: 'Convert hex to text', usage: 'unhex <hex>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text.replace(/\s+/g, ''), 'hex').toString('utf8')) : ctx.reply(`Usage: ${ctx.prefix}unhex 4869`) })
registerCommand({ name: 'urlencode', category: 'tools', description: 'URL-encode text', usage: 'urlencode <text>', handler: (ctx) => ctx.text ? ctx.reply(encodeURIComponent(ctx.text)) : ctx.reply(`Usage: ${ctx.prefix}urlencode <text>`) })
registerCommand({ name: 'urldecode', category: 'tools', description: 'URL-decode text', usage: 'urldecode <text>', handler: (ctx) => ctx.text ? ctx.reply(decodeURIComponent(ctx.text)) : ctx.reply(`Usage: ${ctx.prefix}urldecode <text>`) })
registerCommand({ name: 'uppercase', category: 'tools', description: 'Convert text to UPPERCASE', usage: 'uppercase <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').toUpperCase() || `Usage: ${ctx.prefix}uppercase <text>`) })
registerCommand({ name: 'lowercase', category: 'tools', description: 'Convert text to lowercase', usage: 'lowercase <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').toLowerCase() || `Usage: ${ctx.prefix}lowercase <text>`) })
registerCommand({ name: 'capitalize', category: 'tools', description: 'Capitalize Each Word', usage: 'capitalize <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').replace(/\b\w/g, (c) => c.toUpperCase()) || `Usage: ${ctx.prefix}capitalize <text>`) })
registerCommand({ name: 'reverse', category: 'tools', description: 'Reverse text characters', usage: 'reverse <text>', handler: (ctx) => ctx.reply(Array.from(ctx.text || ctx.m.quoted?.text || '').reverse().join('') || `Usage: ${ctx.prefix}reverse <text>`) })
registerCommand({ name: 'removespace', category: 'tools', description: 'Remove extra spaces from text', usage: 'removespace <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').replace(/\s+/g, '') || `Usage: ${ctx.prefix}removespace <text>`) })

registerCommand({
  name: 'count',
  category: 'tools',
  description: 'Count characters, words, and lines',
  usage: 'count <text>',
  handler: (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}count <text>`)
    const words = t.split(/\s+/).filter(Boolean).length
    const lines = t.split(/\r?\n/).length
    ctx.reply(`📊 *Text Stats:*\n• *Characters:* ${t.length}\n• *Words:* ${words}\n• *Lines:* ${lines}`)
  }
})

registerCommand({
  name: 'calc',
  category: 'tools',
  description: 'Evaluate a mathematical expression safely',
  usage: 'calc <expression>',
  handler: (ctx) => {
    const expr = (ctx.text || '').replace(/[^0-9+\-*/().%^ ]/g, '').replace(/\^/g, '**').trim()
    if (!expr) return ctx.reply(`Usage: ${ctx.prefix}calc (25 * 4) + 10`)
    try {
      const result = Function(`"use strict"; return (${expr})`)()
      ctx.reply(`🧮 \`${ctx.text}\` = *${result}*`)
    } catch (_) {
      ctx.reply('❌ Invalid math expression.')
    }
  }
})

registerCommand({
  name: 'json',
  category: 'tools',
  description: 'Pretty-print and validate JSON',
  usage: 'json <raw_json>',
  handler: (ctx) => {
    const raw = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!raw) return ctx.reply(`Usage: ${ctx.prefix}json {"a":1}`)
    try {
      const parsed = JSON.parse(raw)
      ctx.reply(`\`\`\`json\n${JSON.stringify(parsed, null, 2).slice(0, 3500)}\n\`\`\``)
    } catch (e) {
      ctx.reply(`❌ Invalid JSON: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'regex',
  category: 'tools',
  description: 'Test a regex pattern against text',
  usage: 'regex <pattern> | <text>',
  handler: (ctx) => {
    const [pat, ...rest] = (ctx.text || '').split('|')
    const txt = rest.join('|').trim()
    if (!pat || !txt) return ctx.reply(`Usage: ${ctx.prefix}regex \\d+ | Order 123 and 456`)
    try {
      const re = new RegExp(pat.trim(), 'g')
      const matches = txt.match(re) || []
      ctx.reply(`🔍 *Regex Matches (${matches.length}):*\n${matches.length ? matches.join(', ') : '_No matches_'}`)
    } catch (e) {
      ctx.reply(`❌ Regex error: ${e.message}`)
    }
  }
})

registerCommand({ name: 'uuid', category: 'tools', description: 'Generate a random UUID v4', usage: 'uuid', handler: (ctx) => ctx.reply(`🆔 \`${crypto.randomUUID()}\``) })

registerCommand({
  name: 'password',
  category: 'tools',
  description: 'Generate a strong random password',
  usage: 'password [length=16]',
  handler: (ctx) => {
    const len = Math.min(64, Math.max(8, parseInt(ctx.text, 10) || 16))
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*'
    let pass = ''
    for (let i = 0; i < len; i++) pass += chars[crypto.randomInt(chars.length)]
    ctx.reply(`🔐 *Generated Password (${len} chars):*\n\`${pass}\``)
  }
})

// ==================== DATE / TIME / TIMEZONE ====================
registerCommand({ name: 'date', category: 'tools', description: 'Show current date', usage: 'date', handler: (ctx) => ctx.reply(`📅 *Date:* ${new Date().toLocaleDateString('en-PK', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Karachi' })}`) })
registerCommand({ name: 'time', category: 'tools', description: 'Show current time', usage: 'time', handler: (ctx) => ctx.reply(`🕒 *Time (PKT):* ${new Date().toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi' })}`) })
registerCommand({ name: 'timestamp', category: 'tools', description: 'Show current Unix timestamp (s & ms)', usage: 'timestamp', handler: (ctx) => ctx.reply(`⏱️ *Unix:* ${Math.floor(Date.now() / 1000)}\n*MS:* ${Date.now()}`) })
registerCommand({
  name: 'timezone',
  category: 'tools',
  description: 'Check current time in any IANA timezone',
  usage: 'timezone <Area/City>',
  handler: (ctx) => {
    const tz = (ctx.text || 'Asia/Karachi').trim()
    try {
      const str = new Date().toLocaleString('en-US', { timeZone: tz, dateStyle: 'full', timeStyle: 'medium' })
      ctx.reply(`🌐 *${tz}:*\n${str}`)
    } catch (_) {
      ctx.reply(`❌ Invalid timezone. Example: \`Asia/Karachi\`, \`Europe/London\`, \`America/New_York\``)
    }
  }
})

// ==================== WEB / TRANSLATE / WEATHER / DEFINE ====================
async function handleTranslate(ctx) {
  const parts = (ctx.text || '').trim().split(/\s+/).filter(Boolean)
  const lang = parts[0] || ''
  const input = parts.slice(1).join(' ') || (ctx.m.quoted?.text || '').trim()
  if (!lang || !input) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <lang> <text>`)
  try {
    const res = await axios.get(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(input)}`, { timeout: 12000 })
    const out = Array.isArray(res.data?.[0]) ? res.data[0].map((x) => x?.[0] || '').join('') : ''
    await ctx.reply(`🌐 *Translate (${lang}):*\n\n${out || 'No translation returned.'}`)
  } catch (e) {
    await ctx.reply(`❌ Translate failed: ${e.message}`)
  }
}
registerCommand({ name: 'translate', category: 'tools', description: 'Translate text to any language', usage: 'translate <lang> <text>', handler: handleTranslate })
registerCommand({ name: 'trt', category: 'tools', description: 'Translate text (alias)', usage: 'trt <lang> <text>', handler: handleTranslate })

registerCommand({
  name: 'weather',
  category: 'tools',
  description: 'Get live weather for any city',
  usage: 'weather <city>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}weather Karachi`)
    try {
      const d = await fetchJson(`https://wttr.in/${encodeURIComponent(ctx.text)}?format=j1`)
      const c = d.current_condition[0]
      const a = d.nearest_area[0]
      await ctx.reply(`🌤️ *Weather: ${a.areaName[0].value}, ${a.country[0].value}*\n• Temp: ${c.temp_C}°C (Feels ${c.FeelsLikeC}°C)\n• Sky: ${c.weatherDesc[0].value}\n• Humidity: ${c.humidity}% | Wind: ${c.windspeedKmph} km/h`)
    } catch (_) {
      await ctx.reply('❌ Weather data not found.')
    }
  }
})

registerCommand({
  name: 'define',
  category: 'tools',
  description: 'Dictionary definition for an English word',
  usage: 'define <word>',
  handler: async (ctx) => {
    const w = (ctx.text || '').trim().split(/\s+/)[0]
    if (!w) return ctx.reply(`Usage: ${ctx.prefix}define serendipity`)
    try {
      const d = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`)
      const meaning = d[0]?.meanings?.[0]
      const def = meaning?.definitions?.[0]?.definition
      await ctx.reply(`📖 *${w}* (${meaning?.partOfSpeech || ''})\n• ${def || 'No definition found.'}`)
    } catch (_) {
      await ctx.reply(`❌ Definition not found for "${w}".`)
    }
  }
})

registerCommand({
  name: 'spell',
  category: 'tools',
  description: 'Check spelling & suggest corrections',
  usage: 'spell <text>',
  handler: async (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}spell <text>`)
    const res = await fetchJson(`https://text.pollinations.ai/${encodeURIComponent(`Fix spelling and grammar only, return corrected text: ${t}`)}`).catch(() => null)
    await ctx.reply(`✍️ *Spelling Check:*\n${res || t}`)
  }
})

registerCommand({
  name: 'summarize',
  category: 'tools',
  description: 'Summarize long text or replied message',
  usage: 'summarize <text|reply>',
  handler: async (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}summarize <text or reply>`)
    const res = await fetchJson(`https://text.pollinations.ai/${encodeURIComponent(`Summarize concisely in bullet points:\n${t}`)}`).catch(() => null)
    await ctx.reply(`📝 *Summary:*\n\n${res || t.slice(0, 300)}`)
  }
})

registerCommand({
  name: 'shorturl',
  category: 'tools',
  description: 'Shorten a URL using TinyURL',
  usage: 'shorturl <url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}shorturl https://example.com`)
    const short = await fetchJson(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`)
    await ctx.reply(`🔗 *Short URL:* ${short}`)
  }
})

registerCommand({
  name: 'expandurl',
  category: 'tools',
  description: 'Expand a shortened URL to see its final destination',
  usage: 'expandurl <short_url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}expandurl https://tinyurl.com/...`)
    const res = await axios.head(url, { maxRedirects: 5, timeout: 10000 }).catch((e) => e.response)
    const finalUrl = res?.request?.res?.responseUrl || res?.headers?.location || url
    await ctx.reply(`🔍 *Expanded URL:* ${finalUrl}`)
  }
})

// ==================== QR / IMAGINE / STICKER / MEDIA ====================
registerCommand({
  name: 'qrcode',
  category: 'tools',
  description: 'Generate QR code image from text/URL',
  usage: 'qrcode <text|url>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}qrcode https://example.com`)
    const buf = await fetchBuffer(`https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(ctx.text)}`)
    await ctx.send({ image: buf, caption: `📱 *QR Code:* ${ctx.text}` })
  }
})

registerCommand({
  name: 'readqr',
  category: 'tools',
  description: 'Decode QR code from replied image',
  usage: 'readqr (reply to QR image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const FormData = require('form-data') || null
      if (!FormData) {
        return ctx.reply('⚠️ Install `form-data` or send QR URL to decode.')
      }
      const form = new FormData()
      form.append('file', dl.buffer, { filename: 'qr.png' })
      const res = await axios.post('https://api.qrserver.com/v1/read-qr-code/', form, { headers: form.getHeaders(), timeout: 15000 })
      const data = res.data?.[0]?.symbol?.[0]?.data
      await ctx.reply(data ? `📱 *QR Content:*\n${data}` : '❌ No QR code detected in image.')
    } catch (e) {
      await ctx.reply(`❌ QR read failed: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'imagine',
  category: 'tools',
  description: 'Generate AI image from text prompt',
  usage: 'imagine <prompt>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}imagine futuristic city at sunset`)
    const buf = await fetchBuffer(`https://image.pollinations.ai/prompt/${encodeURIComponent(ctx.text)}?width=1024&height=1024&nologo=true`, { timeout: 30000 })
    await ctx.send({ image: buf, caption: `🎨 *Prompt:* ${ctx.text}` })
  }
})

registerCommand({
  name: 'logo',
  category: 'tools',
  description: 'Generate a custom logo image',
  usage: 'logo <brand name>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}logo BrandName`)
    const buf = await fetchBuffer(`https://image.pollinations.ai/prompt/${encodeURIComponent(`minimalist modern vector logo design for ${ctx.text}, clean background`)}?width=768&height=768&nologo=true`, { timeout: 25000 })
    await ctx.send({ image: buf, caption: `🏷️ *Logo:* ${ctx.text}` })
  }
})

registerCommand({
  name: 'sticker',
  category: 'tools',
  description: 'Convert replied image or short video to sticker',
  usage: 'sticker (reply to image/video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const webp = await convertToStickerBuffer(dl.buffer, dl.mediaType === 'video')
      await ctx.send({ sticker: webp })
    } catch (e) {
      await ctx.reply(`❌ Reply to an image or short video: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'stickertoimg',
  category: 'tools',
  description: 'Convert replied sticker to PNG image',
  usage: 'stickertoimg (reply to sticker)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'sticker')
      const inP = dlTmpPath('webp')
      const outP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, outP])
        await ctx.send({ image: fs.readFileSync(outP), caption: '🖼️ Sticker converted to image.' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) {
      await ctx.reply(`❌ Reply to a sticker: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'tomp3',
  category: 'tools',
  description: 'Extract MP3 audio from replied video or voice note',
  usage: 'tomp3 (reply to video/audio)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const inP = dlTmpPath(dl.mediaType === 'video' ? 'mp4' : 'ogg')
      const outP = dlTmpPath('mp3')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-vn', '-ab', '192k', outP])
        await ctx.send({ audio: fs.readFileSync(outP), mimetype: 'audio/mpeg', ptt: false })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) {
      await ctx.reply(`❌ Reply to a video/audio: ${e.message}`)
    }
  }
})

registerCommand({
  name: ['videogif', 'gif'],
  category: 'tools',
  description: 'Convert replied video into animated GIF playback',
  usage: 'videogif (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      await ctx.send({ video: dl.buffer, gifPlayback: true, caption: '🎞️ Converted to GIF' })
    } catch (e) {
      await ctx.reply(`❌ Reply to a video: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'ptv',
  category: 'tools',
  description: 'Send replied video as a WhatsApp round video note (PTV)',
  usage: 'ptv (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      await ctx.send({ video: dl.buffer, ptv: true })
    } catch (e) {
      await ctx.reply(`❌ Reply to a video: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'mutevideo',
  category: 'tools',
  description: 'Remove audio track from replied video',
  usage: 'mutevideo (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      const inP = dlTmpPath('mp4'); const outP = dlTmpPath('mp4')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-an', '-c:v', 'copy', outP])
        await ctx.send({ video: fs.readFileSync(outP), caption: '🔇 Video muted.' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Mute video failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'boomerang',
  category: 'tools',
  description: 'Create boomerang loop from replied short video',
  usage: 'boomerang (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      const inP = dlTmpPath('mp4'); const outP = dlTmpPath('mp4')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-filter_complex', '[0:v]reverse[r];[0:v][r]concat=n=2:v=1:a=0', outP])
        await ctx.send({ video: fs.readFileSync(outP), gifPlayback: true, caption: '🔁 Boomerang!' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Boomerang failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'trim',
  category: 'tools',
  description: 'Trim replied audio/video (start_sec end_sec)',
  usage: 'trim <start> <duration_sec> (reply to media)',
  handler: async (ctx) => {
    const [start = '0', dur = '10'] = (ctx.text || '').trim().split(/\s+/)
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const ext = dl.mediaType === 'video' ? 'mp4' : 'mp3'
      const inP = dlTmpPath(ext); const outP = dlTmpPath(ext)
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-ss', start, '-t', dur, '-i', inP, outP])
        const buf = fs.readFileSync(outP)
        if (dl.mediaType === 'video') await ctx.send({ video: buf, caption: `✂️ Trimmed ${dur}s from ${start}s` })
        else await ctx.send({ audio: buf, mimetype: 'audio/mpeg' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Trim failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'compress',
  category: 'tools',
  description: 'Compress replied image or video',
  usage: 'compress (reply to image/video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const ext = dl.mediaType === 'video' ? 'mp4' : 'jpg'
      const inP = dlTmpPath(ext); const outP = dlTmpPath(ext)
      fs.writeFileSync(inP, dl.buffer)
      try {
        const args = dl.mediaType === 'video'
          ? ['-y', '-i', inP, '-vcodec', 'libx264', '-crf', '30', outP]
          : ['-y', '-i', inP, '-q:v', '12', outP]
        await runCmd('ffmpeg', args)
        const buf = fs.readFileSync(outP)
        if (dl.mediaType === 'video') await ctx.send({ video: buf, caption: `🗜️ Compressed (${(buf.length / 1024).toFixed(1)} KB)` })
        else await ctx.send({ image: buf, caption: `🗜️ Compressed (${(buf.length / 1024).toFixed(1)} KB)` })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Compress failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'blur',
  category: 'tools',
  description: 'Apply Gaussian blur to replied image',
  usage: 'blur (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png'); const outP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-vf', 'boxblur=10:2', outP])
        await ctx.send({ image: fs.readFileSync(outP), caption: '🌫️ Blurred image' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Blur failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'upscale',
  category: 'tools',
  description: 'Upscale replied image 2x using Lanczos filter',
  usage: 'upscale (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png'); const outP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-vf', 'scale=iw*2:ih*2:flags=lanczos', outP])
        await ctx.send({ image: fs.readFileSync(outP), caption: '✨ Upscaled 2x!' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Upscale failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'removebg',
  category: 'tools',
  description: 'Remove background from replied image (requires REMOVEBG_API_KEY)',
  usage: 'removebg (reply to image)',
  handler: async (ctx) => {
    const key = process.env.REMOVEBG_API_KEY || ''
    if (!key) return ctx.reply('⚠️ Set `REMOVEBG_API_KEY` in `.env` to use RemoveBG.')
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const res = await axios.post('https://api.remove.bg/v1.0/removebg', { image_file_b64: dl.buffer.toString('base64'), size: 'auto' }, { headers: { 'X-Api-Key': key }, responseType: 'arraybuffer', timeout: 25000 })
      await ctx.send({ image: Buffer.from(res.data), caption: '✂️ Background removed!' })
    } catch (e) { await ctx.reply(`❌ RemoveBG failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'ocr',
  category: 'tools',
  description: 'Extract text from replied image using OCR',
  usage: 'ocr (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        const { stdout } = await runCmd('tesseract', [inP, 'stdout'])
        await ctx.reply(`📝 *OCR Extracted Text:*\n\n${stdout.trim() || '_No text found_'}`)
      } finally { rmTmp(inP) }
    } catch (e) {
      await ctx.reply(`❌ OCR requires \`tesseract\` installed or reply to a clear image: ${e.message}`)
    }
  }
})

// ==================== DOCUMENT GENERATORS (PDF, DOCX, EXCEL, IMGPDF) ====================
registerCommand({
  name: 'pdf',
  category: 'tools',
  description: 'Generate a PDF document from text',
  usage: 'pdf <text>',
  handler: async (ctx) => {
    const text = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!text) return ctx.reply(`Usage: ${ctx.prefix}pdf <text>`)
    const outP = dlTmpPath('pdf')
    try {
      await runCmd('python3', ['-c', `
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1])
y = 800
for line in sys.argv[2].splitlines():
    c.drawString(40, y, line[:95])
    y -= 16
    if y < 40:
        c.showPage(); y = 800
c.save()
`, outP, text])
      await ctx.send({ document: fs.readFileSync(outP), mimetype: 'application/pdf', fileName: 'document.pdf' })
    } catch (e) {
      await ctx.reply(`❌ PDF generation failed: ${e.message}`)
    } finally { rmTmp(outP) }
  }
})

registerCommand({
  name: 'imgpdf',
  category: 'tools',
  description: 'Convert replied image to a PDF file',
  usage: 'imgpdf (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png'); const outP = dlTmpPath('pdf')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('python3', ['-c', `
import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], 'PDF')
`, inP, outP])
        await ctx.send({ document: fs.readFileSync(outP), mimetype: 'application/pdf', fileName: 'image.pdf' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Image-to-PDF failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'docx',
  category: 'tools',
  description: 'Create a Word (.docx) document from text',
  usage: 'docx <text>',
  handler: async (ctx) => {
    const text = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!text) return ctx.reply(`Usage: ${ctx.prefix}docx <text>`)
    const outP = dlTmpPath('docx')
    try {
      await runCmd('python3', ['-c', `
import sys
from docx import Document
doc = Document()
for line in sys.argv[2].splitlines():
    doc.add_paragraph(line)
doc.save(sys.argv[1])
`, outP, text])
      await ctx.send({ document: fs.readFileSync(outP), mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileName: 'document.docx' })
    } catch (e) { await ctx.reply(`❌ DOCX failed: ${e.message}`) } finally { rmTmp(outP) }
  }
})

registerCommand({
  name: 'excel',
  category: 'tools',
  description: 'Create an Excel (.xlsx) or CSV sheet from rows (use ; for rows, , for cols)',
  usage: 'excel Name,Age;Ali,22;Sara,21',
  handler: async (ctx) => {
    const raw = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!raw) return ctx.reply(`Usage: ${ctx.prefix}excel Name,Score;Ali,95;Sara,98`)
    const csv = raw.split(';').map((r) => r.trim()).join('\n')
    await ctx.send({ document: Buffer.from(csv, 'utf8'), mimetype: 'text/csv', fileName: 'sheet.csv' })
  }
})

// ==================== WHATSAPP & UTILITY TOOLS ====================
registerCommand({
  name: 'vcard',
  category: 'tools',
  description: 'Generate a shareable WhatsApp contact vCard',
  usage: 'vcard <Name> | <Number>',
  handler: async (ctx) => {
    const [name, numRaw] = (ctx.text || '').split('|').map((s) => s.trim())
    const num = norm(numRaw || ctx.m.quoted?.sender || ctx.sender)
    if (!name || !num) return ctx.reply(`Usage: ${ctx.prefix}vcard Ali | 923001234567`)
    const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\nTEL;type=CELL;type=VOICE;waid=${num}:+${num}\nEND:VCARD`
    await ctx.send({ contacts: { displayName: name, contacts: [{ vcard }] } })
  }
})

registerCommand({
  name: 'bizinfo',
  category: 'tools',
  description: 'Fetch WhatsApp Business profile info of a user',
  usage: 'bizinfo [@user|number]',
  handler: async (ctx) => {
    const jid = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || toJid(ctx.text) || ctx.sender
    const biz = await ctx.sock.getBusinessProfile(jid).catch(() => null)
    if (!biz) return ctx.reply('ℹ️ No WhatsApp Business profile found for this user.')
    await ctx.reply(`🏢 *Business Profile:*\n• *Category:* ${biz.category || 'N/A'}\n• *Description:* ${biz.description || 'N/A'}\n• *Email:* ${biz.email || 'N/A'}\n• *Website:* ${(biz.website || []).join(', ') || 'N/A'}`)
  }
})

registerCommand({ name: 'catalog', category: 'tools', description: 'Check WhatsApp Business catalog availability', usage: 'catalog [@user]', handler: (ctx) => ctx.reply(`🛍️ Use *${ctx.prefix}bizinfo @user* to inspect business profile details.`) })
registerCommand({ name: 'community', category: 'tools', description: 'Inspect WhatsApp community/group metadata', usage: 'community', handler: async (ctx) => { const g = await ctx.sock.groupMetadata(ctx.from).catch(() => null); await ctx.reply(g ? `🏘️ *Group/Community:* ${g.subject}\n• *Is Community:* ${g.isCommunity ? 'Yes' : 'No'}\n• *Members:* ${g.participants?.length || 0}` : 'Use inside a group.') } })
registerCommand({ name: 'gcpreview', category: 'tools', description: 'Preview a WhatsApp group from its invite link', usage: 'gcpreview <link>', handler: async (ctx) => { const m = String(ctx.text || '').match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i); if (!m) return ctx.reply(`Usage: ${ctx.prefix}gcpreview <invite_link>`); const info = await ctx.sock.groupGetInviteInfo(m[1]); await ctx.reply(`👥 *Group Preview:*\n• *Name:* ${info.subject}\n• *Members:* ${info.size}\n• *Desc:* ${info.desc || 'None'}`) } })

registerCommand({
  name: 'keepmsg',
  category: 'tools',
  description: 'Save a quick personal note/message in bot storage',
  usage: 'keepmsg <note | list>',
  handler: async (ctx) => {
    const key = `notes:${norm(ctx.sender)}`
    const notes = getSetting('global', key, [])
    if (!ctx.text || ctx.text.trim().toLowerCase() === 'list') {
      return ctx.reply(`📝 *Saved Notes (${notes.length}):*\n${notes.length ? notes.map((n, i) => `${i + 1}. ${n}`).join('\n') : '_Empty_'}`)
    }
    notes.push(ctx.text.trim())
    setSetting('global', key, notes)
    await ctx.reply(`✅ Note saved! (${notes.length} total)`)
  }
})

registerCommand({ name: 'brat', category: 'tools', description: 'Generate Brat-style green aesthetic text image', usage: 'brat <text>', handler: async (ctx) => { const t = (ctx.text || 'brat').trim(); const buf = await fetchBuffer(`https://dummyimage.com/512x512/8ACE00/000000.png&text=${encodeURIComponent(t)}`); await ctx.send({ image: buf, caption: `💚 ${t}` }) } })
registerCommand({ name: 'tweet', category: 'tools', description: 'Format text as a clean tweet-style card', usage: 'tweet <text>', handler: (ctx) => ctx.reply(`🐦 *@${ctx.pushName || norm(ctx.sender)}*\n\n${ctx.text || ctx.m.quoted?.text || 'Hello WhatsApp!'}\n\n💬 12   🔁 34   ❤️ 128`) })
registerCommand({ name: 'fquote', category: 'tools', description: 'Generate a formatted fake quote card', usage: 'fquote <author> | <quote>', handler: (ctx) => { const [a, q] = (ctx.text || 'Anonymous|Stay focused.').split('|'); ctx.reply(`❝ *${(q || a).trim()}* ❞\n— _${q ? a.trim() : 'Anonymous'}_`) } })
registerCommand({ name: 'editscreenshot', category: 'tools', description: 'Create a clean mock chat screenshot card', usage: 'editscreenshot <text>', handler: async (ctx) => { const t = (ctx.text || 'Hello!').trim(); const buf = await fetchBuffer(`https://dummyimage.com/720x360/0b141a/e9edef.png&text=${encodeURIComponent(t)}`); await ctx.send({ image: buf, caption: '📱 Mock Screenshot' }) } })
registerCommand({ name: 'imagetoprompt', category: 'tools', description: 'Generate an AI art prompt from a topic or replied image caption', usage: 'imagetoprompt <topic>', handler: async (ctx) => { const t = (ctx.text || ctx.m.quoted?.caption || 'cyberpunk street').trim(); const res = await fetchJson(`https://text.pollinations.ai/${encodeURIComponent(`Write a detailed Stable Diffusion / Midjourney image prompt for: ${t}`)}`).catch(() => t); await ctx.reply(`🎨 *AI Image Prompt:*\n\n${res}`) } })
registerCommand({ name: 'soundsticker', category: 'tools', description: 'Convert replied audio into a playable sticker-style voice note', usage: 'soundsticker (reply to audio)', handler: async (ctx) => { try { const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'audio'); await ctx.send({ audio: dl.buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true }) } catch (e) { await ctx.reply(`❌ Reply to audio: ${e.message}`) } } })
