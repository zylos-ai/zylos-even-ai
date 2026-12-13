# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- Reply pairing now recovers after a missed agent reply: a closed request whose reply has not arrived within 5 minutes is dropped from the queue instead of shifting every later reply by one until restart. ([#3](https://github.com/zylos-ai/zylos-even-ai/issues/3))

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
