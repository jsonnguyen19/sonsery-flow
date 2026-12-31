# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Removed

- License system, Pro gating, Pro-only branding assets, and the community split/sync tooling — the project is now a single fully free open-source repo.

### Added

- Accounts tab: per-account usage sliders, reset times, rotation order, and settings export/import.
- Accounts ban: mark an account as banned until a chosen date and time.
- Accounts stats: usage cycles and limit hits per AI and account over 7 days, 30 days or all kept history.
- Community edition: MIT-licensed, open-source build of Sonsery Flow.
- Core automation flow: shell, read, replace, write tools.
- Bridge RPC read tools over a localhost HTTP bridge.
- AI adapters: ChatGPT, Claude, Gemini, DeepSeek, plus a generic fallback.
- Chrome/Edge MV3 extension with a side panel UI.
- Clipboard watcher + result watcher automation loop.
- Python test suite (pytest) and JavaScript e2e tests (Vitest).
- CI workflow: Ruff, BasedPyright, Pytest, ESLint, Prettier.

[Unreleased]: https://github.com/jsonnguyen19/sonsery-flow/commits/main
