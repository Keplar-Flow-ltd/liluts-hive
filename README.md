# HIVE — a liluts game night

A PvP property-trading board game for **voice channels** — the zero-install game night. A member clicks the Activity launcher, the friends already in the call take seats, and a 2–6 player table starts in seconds while the voice conversation keeps rolling.

> **liluts reskin applied.** The game ships with its own original identity — the liluts Honeycomb Dark v2 design system (Keplar-aligned blues, the amber seed, SDG badges) and an all-original 40-space catalog (Waxwing Row → The Grand Hexagon) plus the Wander / Hive Chest card decks. Every price, rent ladder, house cost and card effect is identical to the classic ruleset the engine was tested against — only names, groups and flavor text moved. No Monopoly names or trade dress remain in the UI or catalog.

This repository is the working prototype of the full design blueprint (`Monopoly Voice — Game Design & Delivery Blueprint v1.0`): a **server-authoritative rules engine** implementing the complete classic ruleset, driven through **networked rooms** over HTTP + SSE, with the same module boundaries and event contract the production stack (Fastify · Socket.IO · Redis · PostgreSQL · Discord Embedded App SDK) ships with. The liluts branding lives in `design-tokens.json` terms in `src/app/globals.css` and the brand assets in `public/`.

## What's implemented

**Rules engine** (`src/lib/engine/`) — the complete §3 rulebook, pure TypeScript, zero framework deps:

- 40-space classic board, typed catalog fixture, standard 16-card Chance / Community Chest decks (shuffled per game, server-side)
- Turn FSM: `LOBBY → TURN_START → (JAIL_CHOICE | PRE_ROLL) → ROLLING → MOVE_RESOLVE → LANDING_* → (AUCTION | TRADE)? → POST_MOVE_ASSETS → TURN_END → GAME_OVER` with `BANKRUPTCY_RESOLVE` reachable from any debt
- Dice (2d6, server-rolled), doubles logic, three-doubles-to-jail
- Rent ladders: title deeds, doubled site rent on complete unmortgaged groups, railroad 25/50/100/200, utilities 4×/10×
- Building: even-build rule, hotel as 5th building, enforced global 32-house / 12-hotel bank pool (the building-shortage strategy emerges naturally)
- Jail: fine, Get Out of Jail Free cards (tradable), three doubles attempts, third-failure forced payment
- Auctions: open ascending, no minimum, bid ≤ cash (the bank does not extend credit), 15-second no-new-bid timeout
- Trading: any player, any time; deeds / cash / GOOJF both directions; atomic validation; 60-second expiry; mortgaged deeds transfer with the 10% fee
- Mortgages: half-price, no rent while mortgaged, redeem at principal + 10%
- Bankruptcy: manual raise-cash window with auto-liquidation fallback; player-creditor asset transfer (with 10% fee on received mortgaged deeds); bank-creditor deed auctions; last-solvent-player wins
- House rules (lobby toggles): Free Parking pot, double GO salary, no auctions
- Server-side timers: 45s turns (auto-roll / auto-decline), auction bid timeout, trade expiry — a disconnected or stalling client cannot stall the table
- Event-sourced ledger with explicit counterparty on every money movement

**Rooms + realtime** (`src/lib/rooms/`, `src/app/api/`) — the sandbox tier of the spec's Room Manager / Realtime Gateway:

- Rooms keyed by 4-letter code (the Discord build keys rooms by the SDK `instanceId` — same seam)
- SSE stream (`GET /api/rooms/:id/stream`) delivering seq-ordered authoritative state
- Idempotent actions (`actionId` dedup — a double-tapped Roll is one roll)
- Snapshot recovery (`GET /api/rooms/:id/snapshot`) — reconnects rehydrate from the server, never client replay memory
- Per-room timers, idle-room sweep (10-minute archive per spec §3.11)

**Client** (`src/app/`, `src/components/`) — render-only, classic tabletop look:

- 11×11 CSS-grid board with color bars, houses/hotels, mortgage clips, owner markers, live tokens
- Landing (create/join, house-rule toggles), lobby (seats, invite link), game (action bar driven by the FSM state, deed cards, auction bar with live countdown, trade builder + response banner, manage-assets panel, table log, turn timer)
- Live updates via SSE; typed errors render inline

**Also in the box:**

- `prisma/schema.prisma` — the spec §6 nine-table data model (guilds, users, game_sessions, players, player_properties, transactions, trade_offers, trade_items, spaces) for the PostgreSQL port
- `scripts/simulate.ts` — headless simulator (the doc's Sprint-2 demo): plays full random games against the real engine, asserts the money invariant after every single action

## Quick start

```bash
bun install        # or npm install
bun run dev        # http://localhost:3000
```

Open the app, **create a table**, share the code (or the `/room/CODE` link), and take seats from 2–6 browser tabs or devices. Each tab is a player; the server is the only authority.

## Tests

```bash
bun run test       # 36 unit tests: rules, invariants, security
bun run simulate   # headless random games with the money invariant checked
bun run typecheck  # strict TS
python3 scripts/smoke_test.py   # end-to-end HTTP smoke test (dev server running)
```

**Money invariant** (spec §7.4): across any event sequence, the sum of all player cash plus the free-parking pot plus net bank absorption equals the starting total. The simulator asserts it after every action — 460k+ actions verified in the last full run.

## Architecture (sandbox tier → production port)

```
Discord iframe (production)          Browser (this prototype)
        │                                     │
        ▼                                     ▼
┌─────────────────────────────────────────────────────┐
│  Next.js App Router :3000                            │
│  ├── /              landing + lobby + board (React)  │
│  ├── /api/rooms/*   REST + SSE  ◄── Realtime Gateway │
│  ├── lib/rooms/     timers, subscribers, idempotency │
│  │                  (Room Manager)                   │
│  └── lib/engine/    FSM + rulebook + ledger          │
│                     (Authoritative Rules Engine)     │n└─────────────────────────────────────────────────────┘
```

Production port notes (the seams are deliberate):

| Prototype | Production (spec §4) |
|---|---|
| Next.js API routes | Fastify REST service |
| SSE stream | Socket.IO gateway (same event semantics: `state:sync` / `state:delta` / `turn:begin` / typed `error`) |
| In-memory room map | Redis presence + pub/sub + per-game write lock |
| Ledger array | PostgreSQL `transactions` table (Prisma, `prisma/schema.prisma`) |
| 4-letter room code | SDK `instanceId` room key |
| Name + localStorage token | OAuth2 PKCE via Embedded App SDK, short-lived JWT |

The engine (`src/lib/engine/`) and the room-manager interface are framework-free — the port is a transport swap, not a rewrite.

## Repository layout

```
src/
  lib/engine/      catalog.ts (board fixture) · types.ts · engine.ts (FSM + rules) · engine.test.ts
  lib/rooms/       roomManager.ts
  lib/client/      useGame.ts (SSE hook)
  app/             page.tsx (landing) · room/[id]/page.tsx (table) · api/rooms/*
  components/      Board · ActionBar · Panels · Modals · DeedModal
scripts/           simulate.ts · smoke_test.py · dom-check.cjs
prisma/            schema.prisma (production data model)
```

## Status

Prototype: playable end-to-end (create → seats → start → rolls → buys → auctions → trades → buildings → bankruptcy → winner), 36/36 unit tests green, money invariant verified across hundreds of thousands of simulated actions.

Not yet wired (needs the Discord Developer Portal app): Embedded App SDK handshake, OAuth2 identity, voice-channel presence, App Directory listing. See the blueprint's §9 next steps — Day 1 is the portal registration.

## Legal

The classic Monopoly® ruleset *mechanics* (not protectable) are implemented under an original identity: the liluts HIVE catalog (`src/lib/engine/catalog.ts`) contains no Hasbro street names, and the UI carries no Monopoly trade dress. HIVE is a community initiative of Keplar Flow Limited.
