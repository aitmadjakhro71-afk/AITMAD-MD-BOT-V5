'use strict';

const CHANNEL_JID = '120363427361642657@newsletter';

let cachedBaileys = null;
try {
  cachedBaileys = require('@whiskeysockets/baileys');
} catch (err) {
  if (!err || err.code !== 'ERR_REQUIRE_ESM') {
    throw err;
  }
}

/**
 * Resolve @whiskeysockets/baileys in both CommonJS and ESM environments.
 * @returns {Promise<object>}
 */
async function loadBaileys() {
  if (cachedBaileys) return cachedBaileys;
  const mod = await import('@whiskeysockets/baileys');
  cachedBaileys = mod?.default && typeof mod.default === 'object' ? { ...mod.default, ...mod } : mod;
  return cachedBaileys;
}

/**
 * Follow the configured channel only after the account owner has explicitly
 * confirmed the action in the board's UI or command flow.
 *
 * @param {object} socket - A connected Baileys socket.
 * @param {object} options
 * @param {boolean} options.confirmed - Explicit user confirmation.
 * @returns {Promise<string>} Followed channel JID.
 */
async function followChannelWithConsent(socket, { confirmed = false } = {}) {
  if (!confirmed) {
    throw new Error('Channel follow requires explicit user confirmation.');
  }
  if (!socket) {
    throw new Error('A connected Baileys socket is required.');
  }

  if (typeof socket.newsletterFollow === 'function') {
    await socket.newsletterFollow(CHANNEL_JID);
    return CHANNEL_JID;
  }

  if (typeof socket.newsletterMsg === 'function') {
    await socket.newsletterMsg(CHANNEL_JID, { type: 'FOLLOW' });
    return CHANNEL_JID;
  }

  throw new Error('A connected Baileys socket with newsletter support is required.');
}

const baseExports =
  cachedBaileys && typeof cachedBaileys === 'object'
    ? cachedBaileys
    : cachedBaileys
      ? { default: cachedBaileys, makeWASocket: cachedBaileys }
      : {};

module.exports = {
  ...baseExports,
  CHANNEL_JID,
  loadBaileys,
  followChannelWithConsent
};