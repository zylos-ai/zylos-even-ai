# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.2] - 2026-12-13

### Fixed
- Reply pairing no longer breaks for good after one missed or extra agent reply: each reply now goes to the newest open request, and closed requests leave the queue. If the owner asks the next question before the previous reply arrives, that reply is shown as the answer to the newer question and the newer question's own reply appears as a late reply with the next question. ([#3](https://github.com/zylos-ai/zylos-even-ai/issues/3))

## [0.1.1] - 2026-12-06

### Fixed
- Keep the Even G2 reply hint before the final C4 current-message block. ([#1](https://github.com/zylos-ai/zylos-even-ai/pull/1))

### Changed
- Document the existing public `/even` routing exception and add tests for the bridge's crawler isolation, streaming behavior, and internal reply boundary. ([#1](https://github.com/zylos-ai/zylos-even-ai/pull/1))

## [0.1.0] - 2026-12-05

### Added
- OpenAI-compatible endpoint for the Even App "Custom Agent" (`GET /v1/models`, `POST /v1/chat/completions`) on 127.0.0.1:3436, exposed by Caddy at `/even/*`.
- Each question forwarded to C4 (channel `even-ai`, endpoint `glasses`, session group `glasses`); `scripts/send.js` delivers the agent's reply over loopback.
- FIFO pending queue, reply timeout with a persisted late-reply list shown with the next question.
- `stream_mode` (`auto` / `force` / `off`) SSE experiment switch.
- Probe log (`logs/probe.jsonl`) for measuring the app's request behaviour.

### Upgrade Notes

Initial release. For fresh installation:

```bash
zylos add even-ai
```

No migration required.
