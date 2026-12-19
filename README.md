<p align="center">
  <img src="public/brand/og.png" alt="OldGrowtopia" width="720">
</p>

<h1 align="center">OldGrowtopia</h1>

<p align="center">
  <b>The old Growtopia, back online.</b><br>
  A community-made Growtopia private server with its own website, player panel and Discord bot.
</p>

<p align="center">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-15-black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178c6">
  <img alt="C++" src="https://img.shields.io/badge/C%2B%2B-20-00599c">
  <img alt="MariaDB" src="https://img.shields.io/badge/MariaDB-11-003545">
  <img alt="Discord" src="https://img.shields.io/badge/Discord-bot-5865f2">
  <img alt="Languages" src="https://img.shields.io/badge/site-11%20languages-6aa84f">
</p>

> [!IMPORTANT]
> **A fan project, made for fun.** OldGrowtopia is an unofficial, community-driven project, built by
> players for players out of love for the game we grew up with. It is **not** affiliated with,
> endorsed by or connected to Ubisoft or the official Growtopia team, and it is not meant to
> infringe on anyone's rights. *Growtopia* and all of its names, artwork and game assets belong to
> their respective owners. If you are a rights holder and want something changed or removed,
> please open an issue and it will be taken care of.

---

## Table of contents

- [What is OldGrowtopia?](#what-is-oldgrowtopia)
- [The game server](#the-game-server)
- [The website and player panel](#the-website-and-player-panel)
- [The Discord bot](#the-discord-bot)
- [How it fits together](#how-it-fits-together)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Tests](#tests)
- [Project layout](#project-layout)
- [Credits](#credits)

---

## What is OldGrowtopia?

Many players miss the Growtopia they remember: simpler worlds, a calmer economy and the
community that made it special. OldGrowtopia brings that feeling back as a small, friendly
community server. You play with the normal Growtopia client, and you use one **GrowID** for
everything: the game, the website and Discord.

The project has three parts that work together:

| | Part | What it does |
| --- | --- | --- |
| 🎮 | **Game server** (`server/`) | A C++ server that speaks the Growtopia protocol: worlds, items, locks, trading, events and much more |
| 🌐 | **Website and panel** (`src/`) | Accounts, a community price tracker, a market, a store, quests, news, server status and a full staff panel |
| 🤖 | **Discord bot** (`discord-bot/`) | Welcomes members, links Discord to GrowIDs, keeps roles in sync, posts news and events, and helps moderate |

<p align="center">
  <img src=".github/readme/site-home.jpg" alt="OldGrowtopia home page" width="900">
</p>

---

## The game server

The game server is written in C++ (ENet, MariaDB) and runs inside Docker. Players connect with
the regular Growtopia client. The website's **How to connect** page walks them through the setup
for iPhone/iPad, Android, macOS and Windows, with a short video for each.

<p align="center">
  <img src=".github/readme/game-login.jpg" alt="Logging in to OldGrowtopia from the game" width="820"><br>
  <sub>The OldGrowtopia login screen inside the game: one GrowID for the game and the website.</sub>
</p>

**What you can do in game**

- 🌍 **Worlds and building.** Farming, breaking and placing blocks, doors, signs, weather and
  special worlds. Small, Big, Huge and World Locks have access lists and lock access offers,
  and world owners have their own moderation tools (`/kick`, `/pull`, `/ban`).
- 🤝 **Trading and economy.** Safe trading, an auction, Donation Boxes, Vending Machines, recycling
  and a MAGPLANT, all on a gem and lock economy that is shared with the website.
- 🎣 **Activities.** Fishing and fish training, cooking, forging, the combiner, fossils, the
  Startopia space adventure, the Game Generator, Carnival games, ghosts and more.
- 🎉 **Seasonal events.** WinterFest, Halloween, Valentine's, SummerFest, Lunar New Year, Carnival,
  Harvest, Easter and others, each with its own items, worlds and banners.
- 👥 **Social.** Friends, guilds, private messages (`/msg`), `/who`, `/mods`, `/find` and `/warp`.
- 🛡️ **Fair play.** Staff roles with clear colors, server moderation commands, anti-cheat checks
  and logs that the staff panel can show.

<p align="center">
  <img src=".github/readme/events.jpg" alt="Seasonal event banners" width="820"><br>
  <sub>Every seasonal event gets its own banner on the website, in the in-game news and on Discord.</sub>
</p>

For local development there is also a **TypeScript game server** in `game/` (based on
[GrowServer](https://github.com/StileDevs/GrowServer)) that runs on SQLite, so you can test
without MariaDB.

---

## The website and player panel

A Next.js 15 site (App Router, Tailwind CSS v4, Prisma). The dark-brown and green design follows
the game's own look, and everything works on phones too. The site is translated into **11
languages**: English, Turkish, Indonesian, German, Spanish, French, Portuguese, Russian, Arabic,
Japanese and Chinese.

### OldPricer: community item prices

All 16,000+ items from the game's `items.dat`, with search, categories and rarity. Prices are set
by **community voting** with staff review, not invented, and the price history shows how each
item moves.

<p align="center"><img src=".github/readme/site-items.jpg" alt="OldPricer item price tracker" width="900"></p>

### Market and OldToken store

A player market with daily gainers and losers, plus a store for in-game currency packs. OldToken
is the site's own currency: it can be sent to other players and used for memberships.

<p align="center">
  <img src=".github/readme/site-market.jpg" alt="Market" width="440">
  <img src=".github/readme/site-store.jpg" alt="OldToken store" width="440">
</p>

### Memberships, quests and news

Optional Supporter and Super Supporter plans, game quests with rewards, and **The OldGrowtopia
Gazette**: the news feed that the game and Discord show too.

<p align="center">
  <img src=".github/readme/site-pricing.jpg" alt="Membership plans" width="440">
  <img src=".github/readme/site-quests.jpg" alt="Quests" width="440">
</p>
<p align="center"><img src=".github/readme/site-news.jpg" alt="The OldGrowtopia Gazette" width="900"></p>

### Your account

- **Backpack and worlds.** Your inventory and the worlds you own, read straight from the game.
- **Friends and guild.** Your friends list and guild.
- **Security.** E-mail one-time codes, two-step login, remembered devices and a full account history.
- **Preferences.** Language, list and price settings that follow you to every device, plus notifications.

### Connect guide and server status

Step-by-step connection guides for every platform, with downloadable setup tools and videos, and
a live status page for the website, game server, market, chat and price tracker.

<p align="center">
  <img src=".github/readme/site-connect.jpg" alt="How to connect" width="440">
  <img src=".github/readme/site-status.jpg" alt="Server status" width="440">
</p>

### Staff panel

A full admin area for the team: player lookup and moderation, suspicious activity, economy
census, payments, audit log, visits, security checks and backups.

<p align="center"><img src=".github/readme/site-admin.jpg" alt="Staff panel" width="900"></p>

### On your phone

<p align="center"><img src=".github/readme/site-mobile.jpg" alt="Mobile layout" width="520"></p>

---

## The Discord bot

The bot (`discord-bot/`, discord.js) connects the Discord server to the game and the website.

<p align="center">
  <img src="public/brand/discord-welcome.png" alt="Discord welcome banner" width="720"><br>
  <img src="public/brand/discord-rules.png" alt="Discord rules banner" width="720">
</p>

**Members**
- A welcome card for every newcomer, a goodbye when someone leaves and a thank-you for every boost.
- Rules are signed with a ✅ button, which unlocks the server (the Member role).

**Commands**

| Everyone | Staff | Owner |
| --- | --- | --- |
| `/link` `/unlink` `/profile` `/world` `/price` `/online` `/status` `/events` `/rules` `/help` | `/ban` `/unban` `/mute` `/unmute` `/kick` `/voicemod` | `/setup` builds the whole server layout: channels, roles and permissions |

**Automatic**
- **Every 60 s:** updates the `#server-status` message, posts new Gazette news to `#announcements`
  and posts event starts and ends to `#events`.
- **Every 30 s:** linked members' roles, nicknames, timeouts and bans follow their game account,
  and every change goes to `#mod-log`.
- **Every 10 min:** refreshes the server stats channels (members, players in game, boosts).
- **Voice moderation (optional):** a self-hosted speech-to-text service
  ([whisper.cpp](https://github.com/ggml-org/whisper.cpp)) helps staff catch slurs and threats in
  the busiest voice channel. It never joins locked channels.

<p align="center">
  <img src="public/brand/discord-goodbye.png" alt="Discord goodbye banner" width="720">
</p>

---

## How it fits together

```
            Growtopia client                       Browser / phone
                  │  UDP 17091                           │  HTTPS
                  ▼                                      ▼
        ┌──────────────────┐   signed login    ┌──────────────────────┐
        │  C++ game server │ ◄──── token ───── │   Next.js website    │
        │    (server/)     │                   │   and panel (src/)   │
        └────────┬─────────┘                   └──────────┬───────────┘
                 │                                        │
                 ▼                                        ▼
        ┌──────────────────┐   shared game     ┌──────────────────────┐
        │     MariaDB      │ ◄──── data ─────► │  site DB (Prisma)    │
        └──────────────────┘                   └──────────┬───────────┘
                                                          │  bot API
                                               ┌──────────▼───────────┐
                                               │  Discord bot         │
                                               │  (discord-bot/)      │
                                               └──────────────────────┘
```

- **Accounts live on the website.** The game accepts the site's signed login token, so one GrowID
  works everywhere.
- **Game data lives in MariaDB.** The site reads it for inventories, worlds and the market, and
  writes deliveries back.
- **Production runs in Docker** (`docker/compose.prod.yml`): the site, the game server, MariaDB,
  a small discovery proxy, the Discord bot and an optional speech-to-text service.

---

## Getting started

**Requirements:** Node.js 20+ and npm. For the C++ server you also need a C++20 compiler, OpenSSL
and MariaDB, or Docker.

```bash
git clone <this repository>
cd oldgrowtopia
cp .env.example .env      # fill in AUTH_SECRET and ENCRYPTION_KEY (see below)
npm install
npm run setup             # prisma generate + database + item catalogue
npm run cache:warm        # download the game assets once
npm run dev               # http://localhost:3000
```

Create the first admin account:

```bash
SEED_ADMIN_GROWID=MyName SEED_ADMIN_PASSWORD=a-strong-password npm run db:seed
```

Run a game server:

```bash
npm run game:dev          # TypeScript development server (SQLite)
npm run server            # C++ server (build it first, see server/README.md)
```

**Docker:** `docker/compose.mac.yml` is an isolated local test stack. It reads its settings from
`.local/mac.env`, which you create yourself. `docker/compose.prod.yml` is the production layout and
reads `docker/*.env` files that are never committed.

---

## Configuration

Every setting is an environment variable. [`.env.example`](.env.example) lists and explains each
one.

| Variable | Purpose |
| --- | --- |
| `AUTH_SECRET` | Signs sessions and game login tokens (at least 32 random characters) |
| `ENCRYPTION_KEY` | Encrypts sensitive database fields (64 hex characters) |
| `GAME_PUBLIC_HOST`, `GAME_PORT` | The address the game client is sent to |
| `GAME_DB_*` | The MariaDB connection of the C++ server |
| `SMTP_*` | E-mail one-time codes (optional) |
| `DISCORD_BOT_TOKEN` | The Discord bot (optional) |
| `ANTHROPIC_API_KEY`, `OLDBOT_SYSTEM_PROMPT` | The optional chat assistant "OldBot". Without a key it answers from its built-in FAQ |

Generate the two secrets with:

```bash
openssl rand -hex 32
```

> [!NOTE]
> Addresses that pointed at the live deployment were replaced with placeholders, for example
> `203.0.113.10` (a documentation IP range) in `public/downloads/OldGrowtopia-Mac.command`. Set your
> own before you use them. Never commit `.env`, `certs/` or `docker/*.env`.

---

## Tests

```bash
npm run typecheck
npm run test:all          # site, economy, security, game protocol, Discord bot and more
```

There are focused suites too, such as `test:security`, `test:economy`, `test:market`,
`test:discord-bot` and `test:game`. See `package.json` for the full list.

---

## Project layout

| Folder | Contents |
| --- | --- |
| `src/` | Website and panel (Next.js App Router, Tailwind CSS v4) |
| `prisma/` | Site database schema, seed and item catalogue |
| `server/` | C++ game server, see [server/README.md](server/README.md) |
| `game/` | TypeScript development game server (based on GrowServer) |
| `game-overrides/` | OldGrowtopia's custom game files (branding, event art) |
| `discord-bot/` | Discord bot |
| `proxy/` | Small TLS proxy for game discovery |
| `docker/` | Dockerfiles, compose files and deployment scripts |
| `scripts/` | Asset tools, test suites and maintenance scripts |
| `public/` | Static files: item icons, brand art and connect guides |

---

## Credits

- The Growtopia private server community and these open projects:
  [GrowServer](https://github.com/StileDevs/GrowServer), [GTopia](https://github.com/keichira/GTopia),
  [Gurotopia](https://github.com/gurotopia/Gurotopia) and [ZTzTopia/enet](https://github.com/ZTzTopia/enet).
- Fonts: [Fredoka](https://github.com/hafontia/Fredoka-One) and [Geist](https://github.com/vercel/geist-font)
  (SIL Open Font License).
- Every player who helped test, report bugs and keep the old days alive. 💚

### License

Everything in this repository except `server/` is released under the [MIT License](LICENSE).
The C++ server in `server/` keeps its upstream Apache License 2.0 ([`server/LICENSE`](server/LICENSE)).
Growtopia and its assets belong to their respective owners and are not covered by either license.
This repository is shared for the community, for learning and for fun.
