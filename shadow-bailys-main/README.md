# Shadow Baileys

A small, reusable helper for Baileys-based WhatsApp boards.

## What it does

This package exposes the configured Shadow channel JID:

```text
120363427361642657@newsletter
```

It also exposes `followChannelWithConsent(socket, { confirmed })`, which follows the channel only after the account owner has explicitly confirmed the action in the board interface or command flow.

## Usage

```js
const { followChannelWithConsent } = require('./index');

// Set this from a clear UI/command confirmation made by the account owner.
await followChannelWithConsent(sock, { confirmed: true });
```

The helper intentionally refuses to follow a channel when `confirmed` is not `true`. Boards should show the channel name and ask the user to confirm before calling it. It does not alter the existing pairing method or generate pairing codes.
