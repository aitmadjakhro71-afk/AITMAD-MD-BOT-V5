'use strict'

const axios = require('axios')
const { getSetting, setSetting, parseOnOff, sessionModeKey } = require('../lib/core')
const { registerCommand } = require('../lib/registry')

async function queryPollinations(prompt, model = 'openai') {
  const res = await axios.post(
    'https://text.pollinations.ai/',
    {
      messages: [
        { role: 'system', content: 'You are a helpful, concise WhatsApp AI assistant.' },
        { role: 'user', content: prompt }
      ],
      model,
      seed: Math.floor(Math.random() * 100000)
    },
    { timeout: 25000, headers: { 'Content-Type': 'application/json' } }
  )
  const out = typeof res.data === 'string' ? res.data : (res.data?.choices?.[0]?.message?.content || JSON.stringify(res.data))
  return String(out || '').trim()
}

async function queryGemini(prompt) {
  const key = process.env.GEMINI_API_KEY || ''
  if (key) {
    const res = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
      { contents: [{ parts: [{ text: prompt }] }] },
      { timeout: 25000 }
    )
    const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text
    if (text) return text.trim()
  }
  return await queryPollinations(prompt, 'gemini')
}

async function queryOpenAI(prompt) {
  const key = process.env.OPENAI_API_KEY || ''
  if (key) {
    const res = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      { model: 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }] },
      { timeout: 25000, headers: { Authorization: `Bearer ${key}` } }
    )
    const text = res.data?.choices?.[0]?.message?.content
    if (text) return text.trim()
  }
  return await queryPollinations(prompt, 'openai')
}

async function queryMistral(prompt) {
  const key = process.env.MISTRAL_API_KEY || ''
  if (key) {
    const res = await axios.post(
      'https://api.mistral.ai/v1/chat/completions',
      { model: 'mistral-small-latest', messages: [{ role: 'user', content: prompt }] },
      { timeout: 25000, headers: { Authorization: `Bearer ${key}` } }
    )
    const text = res.data?.choices?.[0]?.message?.content
    if (text) return text.trim()
  }
  return await queryPollinations(prompt, 'mistral')
}

function makeAiCommand(name, label, runner) {
  registerCommand({
    name,
    category: 'ai',
    description: `Ask ${label} AI a question`,
    usage: `${name} <prompt>`,
    handler: async (ctx) => {
      const prompt = (ctx.text || ctx.m.quoted?.text || '').trim()
      if (!prompt) return ctx.reply(`Usage: ${ctx.prefix}${name} <your question>`)
      try {
        const answer = await runner(prompt)
        if (!answer) throw new Error('Empty response')
        await ctx.reply(`🤖 *${label}*\n\n${answer.slice(0, 3500)}`)
      } catch (err) {
        await ctx.reply(`❌ ${label} error: ${err?.message || 'Try again later.'}`)
      }
    }
  })
}

makeAiCommand('chat', 'AI Chat', (p) => queryPollinations(p, 'openai'))
makeAiCommand('gemini', 'Google Gemini', queryGemini)
makeAiCommand('gpt', 'ChatGPT', queryOpenAI)
makeAiCommand('mistral', 'Mistral AI', queryMistral)

registerCommand({
  name: 'chatbot',
  category: 'ai',
  description: 'Toggle automatic AI chatbot replies in this chat',
  usage: 'chatbot on/off',
  handler: async (ctx) => {
    const on = parseOnOff(ctx.text)
    if (on === null) {
      const cur = getSetting(ctx.from, 'chatbot', false)
      return ctx.reply(`🤖 *Chatbot:* ${cur ? 'ON ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}chatbot on/off`)
    }
    setSetting(ctx.from, 'chatbot', on)
    await ctx.reply(`🤖 *Chatbot* is now *${on ? 'ON ✅' : 'OFF ❌'}* for this chat.`)
  }
})
