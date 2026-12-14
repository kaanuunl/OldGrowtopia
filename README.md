# OldGrowtopia

A community Growtopia private server with its own website: player accounts (GrowID),
a web panel, an item price tracker, a market, an in-game economy and a Discord bot.

> Fan project. Not affiliated with or endorsed by Ubisoft. Growtopia and its game
> assets belong to their respective owners.

## What is inside

| Folder | Contents |
| --- | --- |
| `src/` | The website and panel: Next.js 15 (App Router), TypeScript, Tailwind CSS v4 |
| `prisma/` | Site database schema (Prisma; SQLite for development) and seed |
| `server/` | The C++ game server (ENet, MariaDB); see [server/README.md](server/README.md) |
| `game/` | A TypeScript game server for local development (based on GrowServer) |
| `discord-bot/` | Discord bot: welcome, rules, account sync, voice moderation |
| `proxy/` | Small TLS proxy for game discovery |
| `docker/` | Dockerfiles and compose files for local testing and deployment |
| `scripts/` | Asset tools, test suites and maintenance scripts |
| `public/` | Static files: item icons, brand images, connect guides |

## Quick start

Requirements: Node.js 20+, npm. For the C++ server: a C++20 compiler, OpenSSL and MariaDB.

```bash
cp .env.example .env    # then fill in AUTH_SECRET and ENCRYPTION_KEY
npm install
npm run setup           # prisma generate + db push + seed
npm run cache:warm      # download the game assets (once)
npm run dev             # http://localhost:3000
```

Create the first admin account:

```bash
SEED_ADMIN_GROWID=MyName SEED_ADMIN_PASSWORD=a-strong-password npm run db:seed
```

Game server:

```bash
npm run game:dev        # TypeScript development server (SQLite)
npm run server          # C++ server in server/ (build it first, see server/README.md)
```

Docker: `docker/compose.mac.yml` is an isolated local test stack (it reads its settings
from `.local/mac.env`, which you create yourself) and `docker/compose.prod.yml` is the
production layout (it reads `docker/*.env` files that are never committed).

## Configuration

All settings are environment variables; `.env.example` lists and explains each one.
Never commit `.env`, certificates (`certs/`) or anything under `docker/*.env`.

Values in this repository that point at a real deployment were replaced with
placeholders, for example the game server address `203.0.113.10` (a documentation
IP range) in `public/downloads/OldGrowtopia-Mac.command`. Set your own before use.

Optional:

- `ANTHROPIC_API_KEY` and `OLDBOT_SYSTEM_PROMPT`: the chat assistant (OldBot). Without a
  key it answers only from its built-in FAQ.
- `DISCORD_BOT_TOKEN`: the Discord bot.
- `SMTP_*`: e-mail one-time codes.

## Tests

```bash
npm run typecheck
npm run test:all
```

## License

The C++ server in `server/` keeps its upstream Apache License 2.0 (`server/LICENSE`).
