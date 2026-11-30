# Praka — Neon Table

A single-page color-and-symbol card game with a felt table, themed cards, bots, and friend multiplayer.

## Play modes

- **Local table:** 2–4 players on one device. Choose which seats are friends or bots. A privacy screen appears before each local friend's turn.
- **Online friend:** Create a room and send the 8-character code directly to a friend, or join their room. Online tables support one remote friend and bots in the remaining seats.
- **Bot skill:** Easy bots play randomly; Balanced and Sharp bots prefer useful colors and action cards, and try to block a player who is close to winning.

## Run it

Open `index.html` in a browser for local play. For online rooms, serve the site over HTTPS (for example, publish the repository with GitHub Pages) and allow the PeerJS client to load from `unpkg.com`. The online mode uses PeerJS Cloud for signaling and a WebRTC data channel for game updates; a network that blocks WebRTC may prevent connections.

Room codes are intended for private sharing between friends. Anyone who has the code may try to join while the host is waiting, so do not post it publicly. Online play does not use accounts or store player names on a game server.

## Rules in this version

- Match the active color or the top card's symbol/value. Wild cards let the player choose a color.
- Draw Two and Wild Draw Four make the next player draw and lose their turn. Penalty stacking is off.
- Wild Draw Four is allowed only when the player has no card matching the active color.
- After drawing, the player may play that card or pass. UNO is called automatically at one card.
- The game uses a standard 108-card deck and reshuffles the discard pile when the draw pile runs out.

The online transport uses the shared PeerJS Cloud broker, which is suitable for a lightweight prototype and may occasionally be unavailable. For a production game, run a dedicated PeerServer. Game moves are sent directly between browsers after connection; the host validates each move.
