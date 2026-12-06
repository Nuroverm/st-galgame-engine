# Changelog

All notable changes to `st-galgame-engine` are documented in this file.

## [1.1.0] - 2026-12-07

### Added
- **Universal Open-Source Agent Skill** bundled at [`skills/st-galgame-engine/`](./skills/st-galgame-engine/) (`SKILL.md`, generic `adapter-template.js`, `minimal-skin-starter.html`, mobile portrait/landscape anti-head-clip `mobile-skin-starter.css`, generic `worldbook-theater-rules.md`, `sillytavern-regex-guide.md`, `pitfalls-and-troubleshooting.md`, and standalone `scripts/audit-assets.py` asset QC + `FILL_METRICS` tool). Compatible with `npx skills add Nuroverm/st-galgame-engine`, Antigravity, Claude Code, Codex, Cursor, and OpenCode.
- **Zero-Dependency CLI** (`bin/st-galgame-engine.mjs`):
  - `init <dir> [--preset full|stage-only|wand-only|headless]` scaffolds a clean frontend starter.
  - `build` compiles SillyTavern single-fence HTML shells (with all 5 safety guardrails) and optionally exports ready-to-import SillyTavern Regex JSON (`--regex-json`) and streaming placeholder HTML (`--streaming-out`).
- **`buildSillyTavernRegexJson()`** helper exported from `src/build-shell.mjs`.
- **GitHub Actions CI** (`.github/workflows/ci.yml`), `CHANGELOG.md`, and `CONTRIBUTING.md`.

### Improved
- **`wand-settings.js` `mediaBindingVersion` parity**: standalone `STGalgameWand.getConfig()` now refreshes managed character media bindings whenever `adapter.mediaBindingVersion` changes, matching `engine-core.js`.
- **Expanded automated tests** (`tests/engine.test.mjs`): added coverage for `wand-settings` `mediaBindingVersion` sync, CLI `init`/`build`/`--regex-json`, and zero-leak Skill validation.

## [1.0.3] - 2026-12-06

### Fixed
- Prevented stale same-repo GitHub commit/tag/branch URLs in `localStorage` from overriding a newer card's `defaultAssetBaseUrl`.
- Added adapter-level `mediaBindingVersion` support so managed `emotionSprites`, `emotionVideos`, `emotionAvatars`, and `outfits` refresh cleanly on card updates while keeping user sizing/offset/color settings.
- Documented mobile portrait + short landscape (`max-height: 500px and orientation: landscape`) anti-head-clipping CSS reset rules.

## [1.0.2] - 2026-12-06

### Fixed
- Isolated `soundKey`, `cacheName`, and `idbName` per adapter to avoid multi-card collisions.
- Exposed pure `STGalgameWand.resolvePreview()` API for custom wardrobe/diff gallery UIs.

## [1.0.1] - 2026-12-06

### Improved
- Added dual `keywords`/`midKeywords` + `pattern`/`midPattern` support in `autoOutfitRules` and `file`/`url` alias compatibility in `backdrops`.

## [1.0.0] - 2026-12-06

### Added
- Initial modular, headless-first open-source release of `st-galgame-engine` (`dist/engine-core.js`, `dist/wand-settings.js`, `src/build-shell.mjs`, `docs/ADAPTER-AND-API.md`, and 4 modular examples).
