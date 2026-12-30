# 🧠 Second Brain v2

<img src="assets/banner.svg" alt="Second Brain v2 — Free serverless Persian second brain Telegram bot and Mini App" width="100%" />

<div align="center">

**A free, serverless, Persian-first second brain for Telegram — bring your own AI key.**

[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-12%20passing-38bdf8.svg)](tests)
[![Serverless](https://img.shields.io/badge/infra-zero%20servers-7c5cff.svg)](#zero-infrastructure)
[![Telegram Mini App](https://img.shields.io/badge/Telegram-Mini%20App-2ca5e0.svg)](#mini-app)
[![Runtime deps](https://img.shields.io/badge/runtime%20deps-0-ef4444.svg)](package.json)

[فارسی](README.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

</div>

---

## What is this?

A **personal AI companion and second brain** living inside Telegram, running entirely on **Telegram Cloud Serverless** — no server, no Docker, no domain, no database to manage, and **zero infrastructure cost**. It keeps a double-entry money ledger, reminders, people/relationship graph, notes, and conversational memory. The only external dependency is **your own free AI key** (Gemini or OpenRouter).

> 💡 **Philosophy:** your data stays yours, the code is open, maintenance is free, and the AI key is yours.

## Screenshots

<p align="center">
  <img src="docs/screenshots/01-overview.jpg" width="32%" alt="Overview tab" />
  <img src="docs/screenshots/02-finance.jpg" width="32%" alt="Finance tab" />
  <img src="docs/screenshots/03-actions.jpg" width="32%" alt="Tasks tab" />
</p>
<p align="center">
  <img src="docs/screenshots/04-knowledge.jpg" width="32%" alt="Knowledge graph tab" />
  <img src="docs/screenshots/05-settings.jpg" width="32%" alt="Settings tab" />
</p>

## Features

- 💰 **Deterministic finance ledger** — income/expense/transfers across Iranian banks, debts & receivables, settlement, edit and undo. Math runs in code, not in the model.
- 📅 **Jalali calendar & Tehran time** — understands “tomorrow 5pm”, “20 Aban 9am”, recurring due dates; full Persian text/number normalization.
- 🏦 **Iranian bank SMS parser** — detects deposits/withdrawals and converts Rial/Toman automatically.
- ⏰ **Smart reminders** — cron delivery plus in-band catch-up on the next message, done/snooze buttons, daily/weekly/monthly recurrence.
- 🧬 **People & relationship graph** — profiles for people, companies and projects, links between them and remembered facts.
- 🗂 **Self-organizing archive** — notes and object locations keyed by `topicKey`; when facts change, the old note is marked `superseded`.
- 🎙📸 **Multimodal secretary** — voice notes and receipt photos go straight to Gemini, records are created with a one-tap **Undo** button.
- 🧠 **Low-token memory** — a Persian context router pulls only relevant records in code, keeping prompt size controlled over time.
- 📱 **Five-tab Mini App** — Overview, Finance & Banks, Tasks, Knowledge Graph, Settings — with Telegram authentication and zero front-end frameworks.
- 🔐 **Privacy & access control** — private by default, single owner, allowlist, stealth mode for strangers, automatic deletion of key messages.
- 📦 **Backup & restore** — full JSON export in chat and idempotent restore.
- 📊 **Token usage & diagnostics** — usage reports, provider/model switching and `/doctor` self-check.
- 🌤 **Weather & light web search** — Iranian cities weather and Persian Wikipedia + DuckDuckGo search with no extra key.
- 🚀 **CI/CD** — GitHub Actions tests, builds the Mini App and deploys on push; cron processes reminders every 5 minutes.

## Zero infrastructure

| Component | Where it runs | Cost |
|---|---|---|
| Bot & logic | Telegram Cloud Serverless (V8 isolates) | Free |
| Database | Telegram Cloud platform DB | Free |
| Mini App hosting | Same platform static hosting | Free |
| Reminders | GitHub Actions (`cron.yml` every 5 min) + in-band catch-up | Free |
| AI | Your own free Gemini / OpenRouter key | Free |

No runtime npm dependencies. No servers to maintain.

## Architecture

```mermaid
flowchart LR
    U[Telegram user] -->|messages, voice, photo| H[handlers/message]
    U -->|buttons| C[handlers/callback_query]
    U -->|Mini App| W[webapp 5 tabs]
    W -->|verified initData| E[endpoints/api_dashboard]

    H --> A[lib/gemini]
    H --> R[lib/context_router]
    R -->|relevant records| A
    A --> X[lib/archivist]
    X --> F[lib/finance]
    X --> G[lib/graph]
    X --> P[lib/persian]
    X --> DB[(Cloud SQLite DB)]

    E --> X
    E --> DB
    CR[cron endpoint] --> DB
    GH[GitHub Actions */5m] --> CR
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full design.

## Quick start

**Requirements:** Node.js 20+, a bot token from [@BotFather](https://t.me/BotFather), and a free API key from [Google AI Studio](https://aistudio.google.com/) (or [OpenRouter](https://openrouter.ai/)).

```bash
git clone https://github.com/armindev3027/second-brain-bot.git
cd second-brain-bot
npm install

npx tgcloud login      # link the project to your bot
npm run migrate        # create database tables
npm run deploy         # build the Mini App + deploy serverless
```

`deploy` prints your Mini App URL (like `https://app<APP_ID>.tgcloud.ai/`). Register it:

```text
/set_miniapp https://app<APP_ID>.tgcloud.ai/
```

Then in a private chat with the bot:

```text
/start                 ← first user becomes the sole owner
/set_gemini AIzaSy...  ← free Gemini key (the key message is auto-deleted)
/doctor                ← full health check
```

For automatic deploys, add a repository secret named `TGCLOUD_TOKEN` with your bot/platform token. `test.yml` runs tests and syntax checks on every PR with no secrets required.

> ⏱ GitHub scheduled workflows can be delayed a few minutes and are paused after 60 days of repository inactivity. That is why the bot also delivers overdue reminders in-band on every new message.

## Commands

`/start` `/help` `/app` `/new` `/reset` `/finances` `/reminders` `/debts` `/people` `/notes` `/weather [city]` `/briefing` `/backup` `/export` `/restore` `/usage` `/models` `/set_gemini <KEY>` `/set_openrouter <KEY>` `/provider gemini|openrouter` `/set_miniapp <URL>` `/status` `/doctor` `/myid` `/owner` `/add_user <id>` `/remove_user <id>` `/set_owner <id>`

## Security & privacy (summary)

- Private by default: only the owner and allowlisted users get any response; strangers are silently ignored.
- Every Mini App endpoint verifies Telegram `initData`; test endpoints are owner-only.
- Key messages are deleted from chat; **AI keys and data are stored unencrypted in the platform database** — do not store highly sensitive data.
- Messages/voice/photos are sent to your chosen AI provider for processing.

See [`SECURITY.md`](SECURITY.md) for the full data boundary and reporting process.

## Limitations

- Free-tier AI quotas apply; the bot shows a friendly message when quota is exhausted.
- Voice and photo processing require a Gemini key (OpenRouter path is text-only).
- Built-in web search is lightweight (Persian Wikipedia + DuckDuckGo).
- Current runtime is tied to Telegram Cloud Serverless by design (zero infrastructure).

## Testing

```bash
npm test          # 12 unit tests with node:test
npm run build     # build dist/ for the Mini App
npm run deploy    # build + push
```

## Roadmap

- [ ] Hybrid semantic search with free Gemini embeddings + answers with citations
- [ ] Markdown (Obsidian) / CSV export and Telegram Saved Messages import
- [ ] Editable/mergeable memory + audit log
- [ ] Budgets & alerts, savings goals, installments, recurring transactions
- [ ] Optional “Connections” tab (web search, Notion, ICS calendar, Whisper fallback, Gist backup)
- [ ] Public Persian benchmark & hosted Mini App demo

## License

[MIT](LICENSE) — free to use, modify and distribute. This is an independent open-source project, not affiliated with Telegram, Google or OpenRouter.
