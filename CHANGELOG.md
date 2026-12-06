# Changelog

All notable changes to `st-galgame-engine` are documented in this file.

## [1.3.1] - 2026-12-07

### Added
- **Live Sprite Diff Link Editor + Real-Time Local JSON Writing**:
  - Inside `wand-settings.js` **「角色差分鉴赏」（立绘预览界面）**, directly edit the current character/form/outfit/expression/media link right below the preview box; edits immediately preview in-place and write directly to your bound local `assets-manifest.json` file in real time (via native File System Access API `showOpenFilePicker()` on HTTPS / `127.0.0.1`, or `PUT /__st_local_manifest` when running `cli preview`, with 1-click export fallback on `file://`).
  - Upgraded `dist/preview-workbench.html` Studio **「图床清单」** tab with matching real-time local JSON binding & visual link fields + pull-from-preview button.
  - Added zero-dependency local dev preview command `node bin/st-galgame-engine.mjs preview [dir] [--port 4321]` supporting both live local JSON writing (`PUT /__st_local_manifest`) and relative JSON path loading (`./assets-manifest.json`).

### Changed
- **Manual-First JSON Manifest Updating from Settings**:
  - `autoSyncManifest` now defaults to `false` (no silent background overwrite on boot unless explicitly set `autoSyncManifest: true`).
  - In `wand-settings.js` **「图床与缓存」**, separated **「保存路径（暂不更新）」** from **「点击更新（拉取 JSON）」** (supporting relative paths like `./assets-manifest.json`, remote HTTPS URLs, and direct reads from a bound local `FileSystemFileHandle` even on GitHub Pages HTTPS), plus **「选本地 JSON 更新」**.

## [1.3.0] - 2026-12-07

### Added
- **Shared ESM Architecture & `esbuild` Minified Build (`0` runtime deps)**: extracted shared CDN/mirror/manifest modules (`src/shared/cdn.js`, `src/shared/manifest.js`) and plugin registry (`src/core/plugins.js`), eliminating code duplication between `engine-core.js` and `wand-settings.js` while shrinking `dist/engine-core.js` from 241 KB to ~175 KB (-27%, with readable identifiers and all 5 SillyTavern guardrails enforced on every build).
- **Network Resilience (Timeout Circuit-Breaker + Sticky Fastest Mirror + ETag `304` SWR)**:
  - All remote `fetch` calls use a 4.5s `AbortController` timeout circuit-breaker so hung mirrors fail over fast.
  - Session-level Sticky Fastest Mirror remembers the first working jsDelivr node on `hostWindow` and routes subsequent assets there first.
  - `assets-manifest.json` hot-updates send `If-None-Match` and short-circuit on `304 Not Modified`.
- **Multi-Floor Power & Sync Governance**:
  - `IntersectionObserver` lazy-preloading on `#theaterShell` prevents 50+ historical floors from competing for bandwidth.
  - `visibilitychange` listener automatically pauses stage `<video>` elements and suspends WebAudio `AudioContext` when backgrounded on mobile.
  - `BroadcastChannel` synchronizes settings & hot-updated manifests across same-origin floors/tabs.
- **True Shadow DOM Isolation for `wand-settings.js`**: settings/wardrobe modal now mounts inside an open ShadowRoot (`:host { all: initial; }`) so host SillyTavern CSS themes cannot break modal layout.
- **JSON Schema + TypeScript Typings + `cli doctor`**:
  - Added `schemas/assets-manifest.schema.json` (linked via `$schema` for VS Code / Cursor autocomplete & typo checking).
  - Added `types/index.d.ts` (declared in `package.json` `"types"`).
  - Added `st-galgame-engine doctor <manifest.json|dir> [--online]` for offline schema/typo/guardrail validation and online HTTP 200 / CORS / file-size probing.
- **Interactive Theme & Manifest Studio Workbench**: collapsible right-hand Studio drawer in `dist/preview-workbench.html` with live `:root` Token Color/Radius/Blur customizer + 1-click CSS export AND live remote/pasted `assets-manifest.json` tester (works over both `https://` and `file://`).
- **Plugin & Custom Cue Extension Hooks (`STGalgameEngine.plugins`)**: added `registerCueHandler(tag, fn)`, `unregisterCueHandler`, `listCueHandlers`, and `useBeforeStep(fn)`, with native parser support for `[BGM: ...]`, `[CG: ...]`, `[VOICE: ...]`, `[SFX: ...]`, `[FX: ...]` and custom registered `[TAG: ...]` directives.

## [1.2.0] - 2026-12-07

### Added
- **Editable Remote JSON Asset Manifest & Online Hot-Update (`assetManifestUrl` / `assets-manifest.json`)**:
  - True 3-tier separation: **Engine Runtime** (`@v1.2.0` CDN) × **Card Thin Shell** (`adapter.js` with `assetManifestUrl` + offline fallback) × **Editable Cloud Asset Manifest** (`assets-manifest.json` on GitHub Pages / Cloudflare R2 / Gist).
  - `engine-core.js` automatically syncs `assetManifestUrl` in the background (with `no-store` cache-busting, automatic 4-mirror jsDelivr fallback, and graceful offline fallback), hot-updating `assetBaseUrl`, `backdrops`, `autoOutfitRules`, and `characters` (sprites, outfits, 10 expressions, dynamic WebMs, avatars) while preserving user-customized `scale`/`offsetX`/`offsetY`.
  - Exposed `STGalgameEngine.assets.syncManifest()`, `.applyManifest()`, `.getManifestUrl()`, `manifestUpdated` event, and standalone `STGalgameWand.syncManifest()` / `.applyManifest()`.
  - Added **「远程 JSON 清单在线热更新」** panel inside `wand-settings.js` (paste URL → 1-click hot-update, plus 1-click export current config to `assets-manifest.json`).
  - Added dedicated Skill guide [`skills/st-galgame-engine/references/asset-hosting-and-hot-update.md`](./skills/st-galgame-engine/references/asset-hosting-and-hot-update.md) + starter template [`assets-manifest.example.json`](./skills/st-galgame-engine/references/assets-manifest.example.json); `cli init` now scaffolds `assets-manifest.json` automatically.

## [1.1.3] - 2026-12-07

### Fixed
- **Direct Double-Click `file://` Opening of `dist/preview-workbench.html`**:
  - Opening `dist/preview-workbench.html` directly without `?target=` now automatically loads `../docs/examples/09-native-default-template.html` instead of failing with `ERR_FILE_NOT_FOUND` on `./preview-stage.html` (while `cli init` and `cli build --preview-out` still target their local generated stage file).
  - Added a strict theme-whitelisted `postMessage` bridge (`st-galgame-wb-ready` / `st-galgame-wb-theme`) between `preview-workbench.html` and `engine-core.js` so switching all 6 built-in themes and Day/Night mode works live even under `file://` opaque cross-origin isolation with zero local HTTP server required.

## [1.1.2] - 2026-12-07

### Added
- **5 Ready-to-Use Built-In Style Themes** (`dist/themes/*.css`, total 6 standalone drop-in themes):
  - `default` (Native Clean Minimalist)
  - `cyberpunk` (Cyberpunk Neon Tactical HUD with cyan/magenta glow, angled `clip-path` dialogue box, grid backdrop, monospace typography)
  - `washi` (Japanese Washi Paper & Festival Journal with warm rice-paper texture, vermilion seal accents, serif nameplate)
  - `retro-rpg` (90s Classic JRPG Blue Window with double white border, CRT scanline atmosphere, square pixel-style avatar frame, golden accents)
  - `cinema` (35mm Anamorphic Widescreen Film with subtle letterbox framing, warm celluloid grading, translucent serif subtitle box)
  - `frosted-glass` (Apple-inspired Frosted Liquid Glass Mobile UI with high-blur glass bubbles, pill buttons, soft sky tint)
- Every compiled `dist/themes/<name>.css` bundles `default-theme.css` (including the protected `ZONE B` engine layout + mobile portrait/short-landscape anti-head-clipping contract) plus the preset layer as a single drop-in CDN stylesheet.
- **CLI & Build API Theme Selection**: added `st-galgame-engine themes` subcommand, `--theme <name>` flag on both `init` and `build`, plus `BUILT_IN_THEMES` and `readThemeCss(themeName)` exports in `src/build-shell.mjs`.
- **Upgraded 6-Theme Live Preview Workbench**: `dist/preview-workbench.html` now dynamically loads all 6 real compiled standalone theme stylesheets (`./themes/<name>.css` with `@v1.1.2` CDN fallback) and supports `?theme=<name>` deep links across Desktop, Mobile Portrait (`390×844`), Mobile Landscape (`667×375`), and Day/Night phase.

## [1.1.1] - 2026-12-07

### Added
- **Native Built-In Frontend Template** (`dist/default-shell.html` + `dist/default-theme.css`) split cleanly into `ZONE A` (semantic `:root` AI restyle tokens) and `ZONE B` (engine layout & mobile portrait/short-landscape anti-head-clip contract). `buildShellHtmlDoc()` and CLI `build` now treat `--html` and `--css` as optional and automatically use the native default template when omitted.
- **Interactive Live Preview Workbench** (`dist/preview-workbench.html`, auto-generated by `cli init` and `cli build --preview-out`): instant Desktop / Mobile Portrait (`390×844`) / Mobile Landscape (`667×375`) viewport switcher, 4 instant CSS-token theme presets, and Day/Night toggle so humans and AI models can rapidly restyle and verify before importing into SillyTavern.
- **AI Rapid Restyling Guide** added to the universal Agent Skill (`skills/st-galgame-engine/references/theme-restyle-guide.md` + updated `SKILL.md`).
- **5 New Runnable Examples**: 4 single-sprite style showcases (`05` Cyberpunk HUD, `06` Retro 90s JRPG CRT, `07` 35mm Editorial Cinema, `08` Frosted Mobile Card), native default template showcase (`09`), and visual gallery index (`docs/examples/index.html`).

### Fixed
- **Multi-Iframe & Sandboxed Mobile WebView Fix (SillyDroid / Tavern Helper 4.13+)**: `hostWindow()` now climbs to the highest accessible same-origin ancestor; when strictly sandboxed inside an iframe (`hw === window`), `launchGalgamePortal()` no longer traps a fake fullscreen Portal inside a 400px message iframe and instead cleanly enters tall mobile inline mode.
- **Single-Sprite Avatar Auto-Head-Crop**: tall full-body sprites reused as circular avatars (`is-expr-tall` / `is-tall-sprite`) now automatically frame the face instead of cropping the waist.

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
