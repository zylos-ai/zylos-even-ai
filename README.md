<p align="center">
  <img src="./assets/logo.png" alt="Zylos" height="120">
</p>

<h1 align="center">zylos-even-ai</h1>

<p align="center">
  Even Realities G2 glasses channel: bridges the Even App Custom Agent endpoint to the Zylos agent via C4
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg" alt="Node.js"></a>
  <a href="https://discord.gg/GS2J39EGff"><img src="https://img.shields.io/badge/Discord-join-5865F2?logo=discord&logoColor=white" alt="Discord"></a>
  <a href="https://x.com/ZylosAI"><img src="https://img.shields.io/badge/X-follow-000000?logo=x&logoColor=white" alt="X"></a>
  <a href="https://zylos.ai"><img src="https://img.shields.io/badge/website-zylos.ai-blue" alt="Website"></a>
  <a href="https://openmax.com"><img src="https://img.shields.io/badge/Built%20by-OpenMax-orange" alt="Built by OpenMax"></a>
</p>

---

- **Even App Custom Agent endpoint** — OpenAI-compatible `GET /v1/models` and `POST /v1/chat/completions`, bearer-token protected, exposed at `https://<domain>/even/`
- **C4 bridge** — each question spoken on the G2 glasses reaches the Zylos agent in its own `glasses` session group; the agent's reply answers the waiting request
- **Timeouts and late replies** — slow answers are kept and shown with the next question
- **Measurement** — probe log of every request and an SSE test switch (`stream_mode`)

## Install

```bash
zylos add even-ai
```

The install hook creates `~/zylos/components/even-ai/config.json` and generates
`token` and `internal_token` (never printed).

## Configuration

`~/zylos/components/even-ai/config.json`:

```json
{
  "enabled": true,
  "port": 3436,
  "owner_name": "owner",
  "reply_timeout_seconds": 280,
  "stream_mode": "auto",
  "token": "<generated>",
  "internal_token": "<generated>"
}
```

`stream_mode`: `auto` (stream only when the request sets `stream: true`),
`force` (always SSE) or `off`.

## Usage

In the Even App, add a Custom Agent with the public endpoint
(`https://<domain>/even/v1/...`) and `token` as the API key. The agent replies with:

```bash
cat <<'EOF' | node ~/zylos/.claude/skills/comm-bridge/scripts/c4-send.js "even-ai" "glasses"
reply text
EOF
```

## Design Notes

Development-time architecture notes live in [docs/DESIGN.md](./docs/DESIGN.md).

## Built by OpenMax

Zylos is the open-source core of [OpenMax](https://openmax.com/) — the Human × Agent Collaboration Platform.

## License

[MIT](./LICENSE)
