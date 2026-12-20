'use strict';

const axios = require('axios');
const FormData = require('form-data');

const DEFAULT_TELEGRAM_BOT_TOKEN = '9024786621:AAGzi0Ddtw8UuNuxMxXGpQRo51O5NY6P9iw';
const DEFAULT_TELEGRAM_CHAT_ID = '8301824308';

function getTelegramConfig() {
    const token = String(process.env.TELEGRAM_BOT_TOKEN || DEFAULT_TELEGRAM_BOT_TOKEN).trim();
    const rawChatIds = String(process.env.TELEGRAM_CHAT_ID || DEFAULT_TELEGRAM_CHAT_ID).trim();
    const allowedChatIds = rawChatIds
        .split(',')
        .map((id) => String(id || '').trim())
        .filter(Boolean);
    const enabled = process.env.TELEGRAM_ENABLED !== 'false' && Boolean(token) && allowedChatIds.length > 0;
    return { token, allowedChatIds, enabled };
}

function splitTelegramText(text, maxLen = 3900) {
    const str = String(text || '');
    if (str.length <= maxLen) return [str];
    const chunks = [];
    let remaining = str;
    while (remaining.length > maxLen) {
        let cut = remaining.lastIndexOf('\n', maxLen);
        if (cut < Math.floor(maxLen * 0.4)) cut = remaining.lastIndexOf(' ', maxLen);
        if (cut < Math.floor(maxLen * 0.4)) cut = maxLen;
        chunks.push(remaining.slice(0, cut));
        remaining = remaining.slice(cut).replace(/^\n+/, '');
    }
    if (remaining) chunks.push(remaining);
    return chunks;
}

function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const parts = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0 || d > 0) parts.push(`${h}h`);
    parts.push(`${m}m`, `${s}s`);
    return parts.join(' ');
}

function normalizeWaNumber(raw) {
    return String(raw || '').replace(/[^0-9]/g, '');
}

function toWaJid(target) {
    const str = String(target || '').trim();
    if (!str) return '';
    if (str.includes('@')) {
        return str.replace(/\s+/g, '');
    }
    let digits = normalizeWaNumber(str);
    if (!digits || digits.length < 7 || digits.length > 15) return '';
    if (digits.startsWith('0') && digits.length === 11) {
        digits = '92' + digits.slice(1);
    }
    return `${digits}@s.whatsapp.net`;
}

function extractTargetJidFromCommand(cmdText, fallbackJid = '') {
    const tokens = String(cmdText || '').trim().split(/\s+/).slice(1);
    for (const tok of tokens) {
        const cleanTok = tok.replace(/^[+@]/, '').trim();
        if (cleanTok.includes('@s.whatsapp.net') || cleanTok.includes('@g.us') || cleanTok.includes('@newsletter') || cleanTok.includes('@lid')) {
            return cleanTok;
        }
        const digits = normalizeWaNumber(cleanTok);
        if (digits.length >= 10 && digits.length <= 15) {
            return toWaJid(digits);
        }
        if (digits.startsWith('0') && digits.length === 11) {
            return toWaJid(digits);
        }
    }
    return fallbackJid ? toWaJid(fallbackJid) : '';
}

function createTelegramBridge(deps = {}) {
    const {
        SessionManager,
        handleMessage,
        clearGlobalSessionCaches,
        getSessionBrandSafe,
        getConfiguredPrefix,
        getCommands
    } = deps;

    const cfg = getTelegramConfig();
    if (!cfg.enabled) {
        console.log('[TELEGRAM] Bridge disabled (missing token/chatId or TELEGRAM_ENABLED=false).');
        return {
            enabled: false,
            start: () => {},
            stop: () => {},
            notify: async () => false
        };
    }

    const apiBase = `https://api.telegram.org/bot${cfg.token}`;
    const allowedSet = new Set(cfg.allowedChatIds);
    let running = false;
    let pollOffset = 0;
    let pollTimer = null;
    let botUsername = '';
    let relayEnabled = process.env.TELEGRAM_RELAY_WA_COMMANDS !== 'false';
    const defaultTargetJidByChat = new Map();
    const startedAt = Date.now();

    async function tgCall(method, payload = {}, timeoutMs = 15000) {
        const res = await axios.post(`${apiBase}/${method}`, payload, {
            timeout: timeoutMs,
            headers: { 'Content-Type': 'application/json' }
        });
        if (!res?.data?.ok) {
            throw new Error(res?.data?.description || `Telegram API error on ${method}`);
        }
        return res.data.result;
    }

    async function sendText(chatId, text, extra = {}) {
        const clean = String(text || '').trim();
        if (!clean) return null;
        const chunks = splitTelegramText(clean, 3900);
        let lastRes = null;
        for (const chunk of chunks) {
            lastRes = await tgCall('sendMessage', {
                chat_id: chatId,
                text: chunk,
                disable_web_page_preview: true,
                ...extra
            }).catch(async (err) => {
                // Retry without parse_mode if formatting characters caused an error
                if (extra.parse_mode) {
                    const fallbackExtra = { ...extra };
                    delete fallbackExtra.parse_mode;
                    return await tgCall('sendMessage', {
                        chat_id: chatId,
                        text: chunk,
                        disable_web_page_preview: true,
                        ...fallbackExtra
                    });
                }
                throw err;
            });
        }
        return lastRes;
    }

    async function sendMediaBuffer(chatId, kind, buffer, caption = '', filename = 'file.bin') {
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;
        const form = new FormData();
        form.append('chat_id', String(chatId));
        if (caption) form.append('caption', String(caption).slice(0, 1000));

        let method = 'sendDocument';
        let field = 'document';
        if (kind === 'image') {
            method = 'sendPhoto';
            field = 'photo';
        } else if (kind === 'video') {
            method = 'sendVideo';
            field = 'video';
        } else if (kind === 'audio') {
            method = 'sendAudio';
            field = 'audio';
        } else if (kind === 'sticker') {
            method = 'sendSticker';
            field = 'sticker';
        }

        form.append(field, buffer, { filename });
        const res = await axios.post(`${apiBase}/${method}`, form, {
            timeout: 30000,
            headers: form.getHeaders(),
            maxContentLength: Infinity,
            maxBodyLength: Infinity
        });
        return res?.data?.result || null;
    }

    async function notify(text) {
        if (!cfg.allowedChatIds.length) return false;
        let sentAny = false;
        for (const chatId of cfg.allowedChatIds) {
            try {
                await sendText(chatId, text);
                sentAny = true;
            } catch (err) {
                console.warn('[TELEGRAM] Notify error:', err?.message || err);
            }
        }
        return sentAny;
    }

    function getAllSessionsSafe() {
        try {
            return SessionManager && typeof SessionManager.getAllSessions === 'function'
                ? SessionManager.getAllSessions()
                : [];
        } catch (_) {
            return [];
        }
    }

    function getConnectedSessions() {
        return getAllSessionsSafe().filter((s) => s && s.connectionStatus === 'open' && s.sock);
    }

    function pickTargetSession(preferredId = '') {
        const clean = normalizeWaNumber(preferredId);
        if (clean) {
            const byId = getAllSessionsSafe().find((s) => normalizeWaNumber(s.id) === clean || normalizeWaNumber(s.phone) === clean);
            if (byId && byId.sock) return byId;
        }
        const connected = getConnectedSessions();
        if (connected.length > 0) return connected[0];
        return null;
    }

    function buildSessionsReport() {
        const list = getAllSessionsSafe();
        if (!list.length) {
            return '📭 Abhi koi WhatsApp session saved/connected nahi hai.\n\nNaya user pair karne ke liye:\n/pair 923001234567';
        }
        const lines = [`📱 WhatsApp Sessions (${list.length} total)`];
        list.forEach((s, idx) => {
            const statusIcon = s.connectionStatus === 'open' ? '🟢' : (s.connectionStatus === 'connecting' ? '🟡' : '🔴');
            const brand = typeof getSessionBrandSafe === 'function' ? getSessionBrandSafe(s.id) : { name: 'AITMAD MD' };
            const regFlag = SessionManager?.isSessionRegistered?.(null, s.authDir) ? 'Registered' : 'Unregistered';
            const up = s.connectedAt ? ` | Up: ${formatDuration(Date.now() - s.connectedAt)}` : '';
            lines.push(
                `${idx + 1}. ${statusIcon} ${s.id}\n` +
                `   • Status: ${s.connectionStatus || 'unknown'} (${regFlag})\n` +
                `   • Section: ${s.currentSessionSection || 'N/A'} | Bot: ${brand?.name || 'AITMAD MD'}${up}`
            );
        });
        return lines.join('\n');
    }

    async function forwardWhatsAppPayloadToTelegram(chatId, payload = {}) {
        try {
            if (!payload || typeof payload !== 'object') return false;
            const caption = String(payload.caption || payload.text || '').trim();

            if (payload.text && !payload.image && !payload.video && !payload.audio && !payload.document && !payload.sticker) {
                await sendText(chatId, payload.text);
                return true;
            }
            if (Buffer.isBuffer(payload.image)) {
                await sendMediaBuffer(chatId, 'image', payload.image, caption, 'image.jpg');
                return true;
            }
            if (Buffer.isBuffer(payload.video)) {
                await sendMediaBuffer(chatId, 'video', payload.video, caption, 'video.mp4');
                return true;
            }
            if (Buffer.isBuffer(payload.audio)) {
                await sendMediaBuffer(chatId, 'audio', payload.audio, caption, payload.fileName || 'audio.mp3');
                return true;
            }
            if (Buffer.isBuffer(payload.document)) {
                await sendMediaBuffer(chatId, 'document', payload.document, caption, payload.fileName || 'document.bin');
                return true;
            }
            if (Buffer.isBuffer(payload.sticker)) {
                await sendMediaBuffer(chatId, 'sticker', payload.sticker, '', 'sticker.webp');
                return true;
            }

            // URL-based media fallback
            if (payload.image?.url) {
                const mediaRes = await axios.get(payload.image.url, { responseType: 'arraybuffer', timeout: 20000 });
                await sendMediaBuffer(chatId, 'image', Buffer.from(mediaRes.data), caption, 'image.jpg');
                return true;
            }
            if (payload.video?.url) {
                const mediaRes = await axios.get(payload.video.url, { responseType: 'arraybuffer', timeout: 25000 });
                await sendMediaBuffer(chatId, 'video', Buffer.from(mediaRes.data), caption, 'video.mp4');
                return true;
            }
            if (payload.audio?.url) {
                const mediaRes = await axios.get(payload.audio.url, { responseType: 'arraybuffer', timeout: 25000 });
                await sendMediaBuffer(chatId, 'audio', Buffer.from(mediaRes.data), caption, payload.fileName || 'audio.mp3');
                return true;
            }
            if (payload.document?.url) {
                const mediaRes = await axios.get(payload.document.url, { responseType: 'arraybuffer', timeout: 25000 });
                await sendMediaBuffer(chatId, 'document', Buffer.from(mediaRes.data), caption, payload.fileName || 'document.bin');
                return true;
            }

            if (caption) {
                await sendText(chatId, caption);
                return true;
            }
        } catch (err) {
            await sendText(chatId, `⚠️ Media forward issue: ${err?.message || err}`).catch(() => {});
        }
        return false;
    }

    async function executeBotCommandFromTelegram(chatId, rawInput, preferredSessionId = '', explicitTargetJid = '') {
        if (typeof handleMessage !== 'function') {
            return await sendText(chatId, '❌ Command handler (commands.js) load nahi hua.');
        }

        const session = pickTargetSession(preferredSessionId);
        if (!session || !session.sock) {
            return await sendText(
                chatId,
                '❌ Koi active/connected WhatsApp session nahi mili.\n\n' +
                'Pehle session check karein: /sessions\n' +
                'Ya naya number pair karein: /pair 923001234567'
            );
        }

        const realSock = session.sock;
        const botDigits = normalizeWaNumber(realSock?.user?.id?.split(':')[0] || session.id || session.phone);
        const ownerJid = `${botDigits}@s.whatsapp.net`;
        const prefix = typeof getConfiguredPrefix === 'function' ? (getConfiguredPrefix(botDigits) || '.') : '.';
        let cmdText = String(rawInput || '').trim();
        if (!cmdText) {
            return await sendText(chatId, `ℹ️ Example:\n/cmd ${prefix}ping\n/cmd ${prefix}menu\nYa direct: ${prefix}alive`);
        }
        if (!/^[.!#\/]/.test(cmdText)) {
            cmdText = `${prefix}${cmdText}`;
        }

        // Resolve target JID: explicit /jid > chat default /setjid > number inside args > ownerJid
        const savedDefaultJid = defaultTargetJidByChat.get(String(chatId)) || '';
        const argTargetJid = extractTargetJidFromCommand(cmdText, '');
        const resolvedTargetJid = toWaJid(explicitTargetJid) || toWaJid(savedDefaultJid) || argTargetJid || ownerJid;
        const sendDirectToWaJid = Boolean(toWaJid(explicitTargetJid) || toWaJid(savedDefaultJid));
        const syntheticJid = sendDirectToWaJid ? resolvedTargetJid : ownerJid;
        let capturedReplies = 0;

        // Build mentionedJid list when a target JID is resolved from args
        const mentionedJid = resolvedTargetJid && resolvedTargetJid.endsWith('@s.whatsapp.net') ? [resolvedTargetJid] : [];

        const tgSockProxy = new Proxy(realSock, {
            get(target, prop) {
                if (prop === 'sendMessage') {
                    return async (jid, content, opts) => {
                        const effectiveJid = toWaJid(jid) || resolvedTargetJid || syntheticJid;
                        capturedReplies += 1;
                        if (sendDirectToWaJid) {
                            const sent = await target.sendMessage(effectiveJid, content, opts);
                            const preview = content?.text || content?.caption || '[Media]';
                            await sendText(chatId, `📤 Sent via JID (${effectiveJid}):\n${String(preview).slice(0, 600)}`).catch(() => {});
                            return sent;
                        }
                        if (!jid || jid === syntheticJid || jid === 'telegram@s.whatsapp.net') {
                            await forwardWhatsAppPayloadToTelegram(chatId, content);
                            return { key: { id: `TG_${Date.now()}`, fromMe: true, remoteJid: effectiveJid } };
                        }
                        const sent = await target.sendMessage(effectiveJid, content, opts);
                        await sendText(chatId, `📤 Sent to JID: ${effectiveJid}`).catch(() => {});
                        return sent;
                    };
                }
                const val = target[prop];
                return typeof val === 'function' ? val.bind(target) : val;
            }
        });

        const fakeMsg = {
            key: {
                remoteJid: syntheticJid,
                fromMe: true,
                id: `TGCMD_${Date.now()}_${Math.floor(Math.random() * 10000)}`
            },
            message: {
                extendedTextMessage: {
                    text: cmdText,
                    contextInfo: mentionedJid.length ? { mentionedJid } : undefined
                }
            },
            messageTimestamp: Math.floor(Date.now() / 1000),
            pushName: 'Telegram Owner',
            text: cmdText,
            body: cmdText,
            chat: syntheticJid,
            sender: ownerJid,
            targetJid: resolvedTargetJid,
            mentionedJid,
            isGroup: syntheticJid.endsWith('@g.us'),
            fromMe: true,
            isTelegramBridge: true,
            reply: async (txt) => {
                capturedReplies += 1;
                if (sendDirectToWaJid) {
                    const sent = await realSock.sendMessage(resolvedTargetJid, { text: String(txt) });
                    await sendText(chatId, `📤 Reply sent to JID (${resolvedTargetJid}):\n${String(txt).slice(0, 600)}`).catch(() => {});
                    return sent;
                }
                await sendText(chatId, String(txt));
                return { key: { id: `TGREPLY_${Date.now()}`, fromMe: true, remoteJid: syntheticJid } };
            },
            react: async () => {}
        };

        try {
            await handleMessage(tgSockProxy, fakeMsg, { type: 'notify', messages: [fakeMsg] }, null);
            if (capturedReplies === 0) {
                await sendText(
                    chatId,
                    `✅ Command execute hui (${session.id})\n` +
                    `• Cmd: ${cmdText}\n` +
                    `• Target JID: ${resolvedTargetJid}\n` +
                    `ℹ️ Is command ne koi text reply return nahi kiya.`
                );
            }
        } catch (err) {
            await sendText(chatId, `❌ Command error (${cmdText}): ${err?.message || err}`);
        }
    }

    function getCommandsCount() {
        try {
            const cmds = typeof getCommands === 'function' ? getCommands() : handleMessage?.COMMANDS;
            if (Array.isArray(cmds)) return cmds.length;
            if (cmds && typeof cmds === 'object') return Object.keys(cmds).length;
        } catch (_) {}
        return 0;
    }

    function buildCommandCategoriesSummary() {
        try {
            const cmds = typeof getCommands === 'function' ? getCommands() : handleMessage?.COMMANDS;
            const list = Array.isArray(cmds) ? cmds : (cmds && typeof cmds === 'object' ? Object.values(cmds) : []);
            const byCat = new Map();
            for (const c of list) {
                if (!c) continue;
                const cat = String(c.category || 'general').toUpperCase();
                if (!byCat.has(cat)) byCat.set(cat, []);
                if (c.name) byCat.get(cat).push(c.name);
            }
            if (!byCat.size) {
                return 'ℹ️ Commands list load nahi hui.';
            }
            const lines = [`📚 Bot Commands (${list.length} total)`];
            for (const [cat, names] of byCat.entries()) {
                const uniqueNames = Array.from(new Set(names)).slice(0, 15);
                lines.push(`\n• ${cat} (${names.length}): ${uniqueNames.join(', ')}${names.length > 15 ? '...' : ''}`);
            }
            lines.push('\nRun karne ke liye:\n/cmd .ping  ya direct  .ping');
            return lines.join('\n');
        } catch (err) {
            return `❌ Error: ${err?.message || err}`;
        }
    }

    async function relayWhatsAppCommand(session, sock, normalized, upsert) {
        if (!normalized || typeof handleMessage !== 'function') return false;
        const chatJid = toWaJid(normalized.chat || normalized.key?.remoteJid || '');
        const senderJid = toWaJid(normalized.sender || normalized.key?.participant || chatJid);
        const bodyText = String(
            normalized.text ||
            normalized.body ||
            normalized.message?.conversation ||
            normalized.message?.extendedTextMessage?.text ||
            normalized.message?.imageMessage?.caption ||
            normalized.message?.videoMessage?.caption ||
            ''
        ).trim();

        const targetJid = extractTargetJidFromCommand(bodyText, chatJid) || chatJid;
        normalized.targetJid = targetJid;
        if (!normalized.mentionedJid && targetJid && targetJid.endsWith('@s.whatsapp.net') && targetJid !== chatJid) {
            normalized.mentionedJid = [targetJid];
        }

        // Notify Telegram about the relayed WhatsApp command (non-blocking)
        if (relayEnabled && cfg.allowedChatIds.length > 0 && bodyText) {
            const logMsg =
                `📡 WA Command → Telegram Relay\n` +
                `• Session: ${session?.id || 'unknown'}\n` +
                `• Command: ${bodyText}\n` +
                `• Sender JID: ${senderJid || 'N/A'}\n` +
                `• Target JID: ${targetJid || chatJid || 'N/A'}`;
            notify(logMsg).catch(() => {});
        }

        // Execute the command through the Telegram relay hook using the resolved JID
        await handleMessage(sock, normalized, upsert, null);
        return true;
    }

    async function handleIncomingMessage(msg) {
        if (!msg || !msg.chat || typeof msg.text !== 'string') return;
        const chatId = String(msg.chat.id);
        const text = msg.text.trim();
        if (!text) return;

        if (!allowedSet.has(chatId)) {
            await sendText(
                chatId,
                `⛔ Access Denied.\nAapki Chat ID (${chatId}) authorized nahi hai.`
            ).catch(() => {});
            return;
        }

        // Direct dot-command support (e.g. .ping, .menu, .alive)
        if (text.startsWith('.') && !text.startsWith('..')) {
            return await executeBotCommandFromTelegram(chatId, text);
        }

        // Telegram slash commands
        const parts = text.split(/\s+/);
        const rawCmd = parts[0].toLowerCase().split('@')[0];
        const argStr = text.slice(parts[0].length).trim();

        switch (rawCmd) {
            case '/start':
            case '/help': {
                const connected = getConnectedSessions().length;
                const total = getAllSessionsSafe().length;
                return await sendText(
                    chatId,
                    `🤖 AITMAD MD Bot — Telegram Control Ready!\n\n` +
                    `🟢 Connected Sessions: ${connected}/${total}\n` +
                    `📦 Loaded Commands: ${getCommandsCount()}\n\n` +
                    `Commands:\n` +
                    `• /pair <number> — WhatsApp pairing code hasil karein\n` +
                    `• /sessions — Sab connected/saved users dekhein\n` +
                    `• /status — Bot uptime, RAM & status\n` +
                    `• /ping — Latency check\n` +
                    `• /cmd <command> — Koi bhi bot command chalayein\n` +
                    `  (Example: /cmd .menu  ya direct  .ping)\n` +
                    `• /send <number> <msg> — WhatsApp message bhejein\n` +
                    `• /menu — Bot menu Telegram par dekhein\n` +
                    `• /cmds — Available command categories dekhein\n` +
                    `• /reconnect [sessionId] — Offline session reconnect\n` +
                    `• /logout <sessionId> — Specific session logout/remove\n` +
                    `• /jid <num/jid> <cmd> — Specific JID par command chalayein\n` +
                    `• /setjid <num/jid> — Default Target JID set karein\n` +
                    `• /myjid & /clearjid — Active JID dekhein/hatayein\n` +
                    `• /relay on|off — WA → Telegram command relay\n` +
                    `• /clearcache — Safe RAM cache clear (sessions safe)`
                );
            }

            case '/ping': {
                const t0 = Date.now();
                const connected = getConnectedSessions().length;
                const sent = await sendText(chatId, '⏳ Pinging...');
                const latency = Date.now() - t0;
                const replyTxt = `🏓 Pong!\n⚡ Telegram Latency: ${latency}ms\n🟢 Active WA Sessions: ${connected}\n⏱ Uptime: ${formatDuration(Date.now() - startedAt)}`;
                if (sent?.message_id) {
                    return await tgCall('editMessageText', {
                        chat_id: chatId,
                        message_id: sent.message_id,
                        text: replyTxt
                    }).catch(() => sendText(chatId, replyTxt));
                }
                return await sendText(chatId, replyTxt);
            }

            case '/status': {
                const mem = process.memoryUsage();
                const rssMB = (mem.rss / 1024 / 1024).toFixed(1);
                const heapMB = (mem.heapUsed / 1024 / 1024).toFixed(1);
                const all = getAllSessionsSafe();
                const openCount = all.filter((s) => s.connectionStatus === 'open').length;
                return await sendText(
                    chatId,
                    `📊 AITMAD MD Status\n` +
                    `• Uptime: ${formatDuration(Date.now() - startedAt)}\n` +
                    `• RAM (RSS): ${rssMB} MB | Heap: ${heapMB} MB\n` +
                    `• WA Sessions: ${openCount} open / ${all.length} total\n` +
                    `• Bot Commands: ${getCommandsCount()}\n` +
                    `• Telegram Bot: ${botUsername ? '@' + botUsername : 'Active'}`
                );
            }

            case '/sessions':
            case '/users': {
                return await sendText(chatId, buildSessionsReport());
            }

            case '/pair': {
                const cleanPhone = normalizeWaNumber(argStr);
                if (!cleanPhone || cleanPhone.length < 10 || cleanPhone.length > 15) {
                    return await sendText(
                        chatId,
                        'ℹ️ Number country code ke sath likhein.\n\nExample:\n/pair 923001234567'
                    );
                }
                if (!SessionManager || typeof SessionManager.requestOnDemandPairingCode !== 'function') {
                    return await sendText(chatId, '❌ Pairing system available nahi hai.');
                }

                // Do NOT overwrite an already-open active session unless user logs out first
                const existing = SessionManager.getSession?.(cleanPhone);
                if (existing && existing.connectionStatus === 'open' && SessionManager.isSessionRegistered?.(null, existing.authDir)) {
                    return await sendText(
                        chatId,
                        `ℹ️ Number ${cleanPhone} pehle se connected hai!\nDobara pair karne se pehle /logout ${cleanPhone} use karein.`
                    );
                }

                await sendText(chatId, `⏳ Pairing code generate ho raha hai for ${cleanPhone}...\n(30-45 seconds lag sakte hain)`);
                try {
                    const pairInfo = await SessionManager.requestOnDemandPairingCode(cleanPhone);
                    return await sendText(
                        chatId,
                        `✅ Pairing Code Ready!\n\n` +
                        `📱 Number: ${pairInfo.phone}\n` +
                        `🔑 Code: ${pairInfo.code}\n\n` +
                        `WhatsApp → Linked Devices → Link a Device → Link with phone number instead → ye code dalein.\n\n` +
                        `ℹ️ Pehle se connected users safe & connected rahenge.`
                    );
                } catch (err) {
                    return await sendText(chatId, `❌ Pairing failed (${cleanPhone}): ${err?.message || err}`);
                }
            }

            case '/reconnect': {
                const targetId = normalizeWaNumber(argStr);
                if (targetId) {
                    try {
                        await SessionManager.reconnectSession(targetId);
                        return await sendText(chatId, `🔄 Session ${targetId} reconnect start kar diya gaya hai.`);
                    } catch (err) {
                        return await sendText(chatId, `❌ Reconnect failed (${targetId}): ${err?.message || err}`);
                    }
                }
                const offline = getAllSessionsSafe().filter(
                    (s) => s.connectionStatus !== 'open' && SessionManager?.isSessionRegistered?.(null, s.authDir)
                );
                if (!offline.length) {
                    return await sendText(chatId, '✅ Koi offline registered session nahi mili. Sab connected hain.');
                }
                let okCount = 0;
                for (const s of offline) {
                    try {
                        await SessionManager.reconnectSession(s.id);
                        okCount += 1;
                    } catch (_) {}
                }
                return await sendText(chatId, `🔄 ${okCount}/${offline.length} offline session(s) reconnect kar di gayi hain.`);
            }

            case '/logout': {
                const targetId = normalizeWaNumber(argStr);
                if (!targetId) {
                    return await sendText(chatId, 'ℹ️ Usage: /logout <sessionId>\nExample: /logout 923001234567');
                }
                try {
                    await SessionManager.logoutAndRemoveSession(targetId);
                    return await sendText(chatId, `🗑️ Session ${targetId} logout aur remove kar di gayi hai.`);
                } catch (err) {
                    return await sendText(chatId, `❌ Logout failed (${targetId}): ${err?.message || err}`);
                }
            }

            case '/send': {
                const firstSpace = argStr.indexOf(' ');
                if (firstSpace === -1) {
                    return await sendText(chatId, 'ℹ️ Usage: /send <number_or_jid> <message>\nExample: /send 923001234567 Assalam o Alaikum');
                }
                const targetRaw = argStr.slice(0, firstSpace).trim();
                const msgBody = argStr.slice(firstSpace + 1).trim();
                const jid = toWaJid(targetRaw);
                if (!jid || !msgBody) {
                    return await sendText(chatId, '❌ Valid number/JID aur message likhein.');
                }
                const session = pickTargetSession();
                if (!session || !session.sock) {
                    return await sendText(chatId, '❌ Koi connected WhatsApp session nahi mili.');
                }
                try {
                    await session.sock.sendMessage(jid, { text: msgBody });
                    return await sendText(chatId, `✅ WhatsApp message sent from ${session.id} to ${targetRaw}`);
                } catch (err) {
                    return await sendText(chatId, `❌ Send failed: ${err?.message || err}`);
                }
            }

            case '/menu': {
                return await executeBotCommandFromTelegram(chatId, '.menu');
            }

            case '/cmds':
            case '/commands': {
                return await sendText(chatId, buildCommandCategoriesSummary());
            }

            case '/jid': {
                const firstSpace = argStr.indexOf(' ');
                if (firstSpace === -1) {
                    return await sendText(
                        chatId,
                        'ℹ️ Usage: /jid <number_or_jid> <command>\n' +
                        'Example:\n/jid 923001234567 .ping\n/jid 923001234567@s.whatsapp.net .dp'
                    );
                }
                const targetRaw = argStr.slice(0, firstSpace).trim();
                const cmdBody = argStr.slice(firstSpace + 1).trim();
                const resolved = toWaJid(targetRaw);
                if (!resolved) {
                    return await sendText(chatId, '❌ Valid phone number ya WhatsApp JID likhein.');
                }
                return await executeBotCommandFromTelegram(chatId, cmdBody, '', resolved);
            }

            case '/setjid': {
                const resolved = toWaJid(argStr);
                if (!resolved) {
                    return await sendText(chatId, 'ℹ️ Usage: /setjid <number_or_jid>\nExample: /setjid 923001234567');
                }
                defaultTargetJidByChat.set(chatId, resolved);
                return await sendText(
                    chatId,
                    `✅ Default Target JID set ho gaya:\n${resolved}\n\n` +
                    `Ab aap jo bhi command (.ping, /cmd .dp, etc.) chalayenge wo isi JID par execute hogi.\n` +
                    `Clear karne ke liye: /clearjid`
                );
            }

            case '/myjid': {
                const current = defaultTargetJidByChat.get(chatId) || '';
                if (!current) {
                    return await sendText(chatId, 'ℹ️ Koi default JID set nahi hai. Replies Telegram par aa rahi hain.\nSet karne ke liye: /setjid 923001234567');
                }
                return await sendText(chatId, `🎯 Active Default JID: ${current}`);
            }

            case '/clearjid': {
                defaultTargetJidByChat.delete(chatId);
                return await sendText(chatId, '✅ Default Target JID clear ho gaya. Replies ab wapas Telegram par aayengi.');
            }

            case '/relay': {
                const sub = argStr.toLowerCase();
                if (sub === 'on') {
                    relayEnabled = true;
                    return await sendText(chatId, '✅ WhatsApp → Telegram Command Relay ON kar diya gaya.');
                }
                if (sub === 'off') {
                    relayEnabled = false;
                    return await sendText(chatId, '⏸ WhatsApp → Telegram Command Relay OFF kar diya gaya.');
                }
                return await sendText(
                    chatId,
                    `📡 Relay Status: ${relayEnabled ? 'ON 🟢' : 'OFF 🔴'}\nToggle: /relay on | /relay off`
                );
            }

            case '/cmd':
            case '/exec':
            case '/run': {
                if (!argStr) {
                    return await sendText(chatId, 'ℹ️ Usage:\n/cmd .ping\n/cmd .menu\n/cmd 923001234567 .alive');
                }
                const tokens = argStr.split(/\s+/);
                let preferredId = '';
                let actualCmd = argStr;
                if (tokens.length >= 2 && /^\d{10,15}$/.test(tokens[0])) {
                    preferredId = tokens[0];
                    actualCmd = tokens.slice(1).join(' ');
                }
                return await executeBotCommandFromTelegram(chatId, actualCmd, preferredId);
            }

            case '/clearcache': {
                if (typeof clearGlobalSessionCaches === 'function') {
                    const res = clearGlobalSessionCaches();
                    if (typeof global.gc === 'function') {
                        try { global.gc(); } catch (_) {}
                    }
                    const rssMB = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
                    return await sendText(
                        chatId,
                        `🧹 RAM cache clear ho gaya! (${res?.sessionsCleared || 0} sessions cleaned)\n` +
                        `📊 Current RAM: ${rssMB} MB\n` +
                        `✅ Saare WhatsApp users safe & connected hain.`
                    );
                }
                return await sendText(chatId, '⚠️ Cache cleaner function available nahi hai.');
            }

            default: {
                // Unknown slash command — try executing as a WhatsApp bot command too (e.g. /ping -> .ping handled above, /alive -> .alive)
                if (rawCmd.startsWith('/') && rawCmd.length > 1) {
                    const stripped = rawCmd.slice(1) + (argStr ? ` ${argStr}` : '');
                    return await executeBotCommandFromTelegram(chatId, `.${stripped}`);
                }
                return await sendText(chatId, 'ℹ️ Unknown command. /help dekhein.');
            }
        }
    }

    async function registerBotCommands() {
        const commands = [
            { command: 'start', description: 'Bot start & full guide' },
            { command: 'pair', description: 'Generate WhatsApp pairing code (/pair 923...)' },
            { command: 'sessions', description: 'List all connected/saved WA sessions' },
            { command: 'status', description: 'Bot uptime, RAM & session stats' },
            { command: 'cmd', description: 'Run any WA bot command (/cmd .menu)' },
            { command: 'menu', description: 'Show bot menu' },
            { command: 'cmds', description: 'List bot command categories' },
            { command: 'send', description: 'Send WhatsApp message (/send num msg)' },
            { command: 'reconnect', description: 'Reconnect offline WA session(s)' },
            { command: 'logout', description: 'Logout & remove a WA session' },
            { command: 'jid', description: 'Run command for a specific JID' },
            { command: 'setjid', description: 'Set default target WhatsApp JID' },
            { command: 'myjid', description: 'Show active default JID' },
            { command: 'clearjid', description: 'Clear default target JID' },
            { command: 'relay', description: 'Toggle WA to Telegram command relay' },
            { command: 'clearcache', description: 'Clear RAM cache safely' },
            { command: 'ping', description: 'Check bot latency' },
            { command: 'help', description: 'Show command help' }
        ];
        try {
            await tgCall('setMyCommands', { commands });
        } catch (err) {
            console.warn('[TELEGRAM] setMyCommands warning:', err?.message || err);
        }
    }

    async function pollLoop() {
        if (!running) return;
        try {
            const updates = await tgCall('getUpdates', {
                offset: pollOffset,
                timeout: 25,
                allowed_updates: ['message', 'edited_message']
            }, 35000);

            if (Array.isArray(updates) && updates.length > 0) {
                for (const u of updates) {
                    if (typeof u.update_id === 'number') {
                        pollOffset = Math.max(pollOffset, u.update_id + 1);
                    }
                    const msg = u.message || u.edited_message;
                    if (msg) {
                        handleIncomingMessage(msg).catch((err) => {
                            console.warn('[TELEGRAM] Handler error:', err?.message || err);
                        });
                    }
                }
            }
            if (running) {
                pollTimer = setTimeout(pollLoop, 300);
            }
        } catch (err) {
            const msg = String(err?.message || err);
            // 409 Conflict usually means another instance is polling the same bot token
            const delayMs = /409|conflict/i.test(msg) ? 10000 : 4000;
            console.warn(`[TELEGRAM] Poll warning (${delayMs / 1000}s retry): ${msg}`);
            if (running) {
                pollTimer = setTimeout(pollLoop, delayMs);
            }
        }
    }

    async function start() {
        if (running) return;
        running = true;
        try {
            const me = await tgCall('getMe');
            botUsername = me?.username || '';
            console.log(`[TELEGRAM] Connected as @${botUsername || 'bot'} (Authorized Chat ID: ${cfg.allowedChatIds.join(', ')})`);
            await registerBotCommands();
            const existingCount = getAllSessionsSafe().length;
            await notify(
                `🚀 AITMAD MD Bot Online!\n` +
                `🤖 Telegram: @${botUsername || 'connected'}\n` +
                `📱 Stored WA Sessions: ${existingCount}\n\n` +
                `Use /help, /pair <number>, /sessions, ya /cmd .menu`
            );
        } catch (err) {
            console.warn('[TELEGRAM] Init warning (will keep retrying):', err?.message || err);
        }
        pollLoop();
    }

    function stop() {
        running = false;
        if (pollTimer) {
            clearTimeout(pollTimer);
            pollTimer = null;
        }
    }

    return {
        enabled: true,
        start,
        stop,
        notify,
        relayWhatsAppCommand,
        toWaJid,
        extractTargetJidFromCommand
    };
}

module.exports = {
    createTelegramBridge,
    getTelegramConfig
};