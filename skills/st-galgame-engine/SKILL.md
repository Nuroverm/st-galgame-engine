---
name: st-galgame-engine
description: >-
  Integrate, customize, build, or troubleshoot the modular frontend/backend-separated
  SillyTavern & Web Galgame / 2.5D DRV3 / Live2D / 10-expression diff runtime engine
  (Nuroverm/st-galgame-engine). Use whenever a user wants to add a Galgame stage,
  inline theater dialogue stream, dynamic WebM <-> static PNG sprite switching,
  standalone wardrobe/expression diff viewer, headless script parser/audio engine,
  mobile portrait/landscape stage CSS, SillyTavern <Theater> regex/worldbook rules,
  or pre-publish RGBA/WebM asset QC for any rolecard or web frontend.
---

# `st-galgame-engine` Universal Integration Skill

Use this skill to integrate the open-source runtime engine **`Nuroverm/st-galgame-engine`** (recommended immutable tag: **`v1.1.0`**) into any SillyTavern rolecard or standalone Web frontend.

Core architecture rule: **never copy or fork `engine-core.js` / `wand-settings.js` into card projects.** Keep runtime logic on the shared CDN engine; keep each project's visuals in its own skin (`HTML`/`CSS`) and data in `adapter.js`. Pick only the modules the user actually wants.

---

## 1. Choose the Right Integration Mode

Set `window.__ST_GALGAME_CONFIG__.modules` (before loading engine scripts) to enable only what the project needs:

| Goal | Scripts to Load (4-mirror jsDelivr) | `modules` Config | Minimum DOM Required |
| :--- | :--- | :--- | :--- |
| **Full Theater + 2.5D/Live2D Stage + Wardrobe Diff** | `dist/engine-core.js` + `dist/wand-settings.js` | All `true` (default) | See [minimal-skin-starter.html](./references/minimal-skin-starter.html) |
| **Stage-Only (No Inline Theater, No Built-in Dialog Box)** | `dist/engine-core.js` only | `{ dialogueStream: false, dialogueBox: false, wandSettings: false }` | `#galStage` + `.gal-bg` + `#galSpritesHost` (optional `#galL2dCanvas`); listen to `STGalgameEngine.on('step', ...)` to render custom Vue/React/HTML UI |
| **Standalone Wardrobe / Expression Diff Viewer Only** | `dist/wand-settings.js` only | `{ wandSettings: true }` | **Zero DOM required**; call `STGalgameWand.open()` or `STGalgameWand.resolvePreview(...)` |
| **Pure Headless Library (Parser / Assets / Cache / Audio)** | `dist/engine-core.js` only | `{ autoMount: false }` | **Zero DOM required**; call `STGalgameEngine.parser`, `.assets`, `.audio`, `.prefs` |

### Production CDN URLs (Pin an Immutable Tag — Never `@main`)
- Primary host: `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.0/dist/`
- Fallback mirrors (in order): `fastly.jsdelivr.net`, `gcore.jsdelivr.net`, `cdn.jsdelivr.net`
- Full API reference & 4 runnable examples live in the repo: `https://github.com/Nuroverm/st-galgame-engine` (`docs/ADAPTER-AND-API.md` & `docs/examples/01..04`).

---

## 2. Standard Integration Workflow

1. **Confirm the target mode** (Full / Stage-Only Custom UI / Wardrobe-Only / Headless) and hosting setup (SillyTavern regex vs standalone Web page).
2. **Author `adapter.js`** from [adapter-template.js](./references/adapter-template.js):
   - Assign **globally unique persistence keys** per project (`storageKey`, `globalVarKey`, `syncEvent`, `prefKey`, `soundKey`, `cacheName`, `idbName`) to prevent cross-card storage collisions.
   - Pin `defaultAssetBaseUrl` to an immutable commit SHA or release tag (never `@main`).
   - Bump `mediaBindingVersion` whenever asset paths change so stale `localStorage` entries auto-refresh without wiping user scale/position/theme tweaks.
   - Measure vertical opaque fill ratios `(sf, vf)` and compute `spriteScale` / `videoScale` instead of raw `heightCm / 180`.
3. **Run pre-publish Asset QC** before shipping any sprite/WebM asset repo:
   - Run [audit-assets.py](./scripts/audit-assets.py) on the local asset repo (`python scripts/audit-assets.py /path/to/assets --emit-metrics`).
   - Fix any white-background RGB PNGs, headshot-cropped WebMs, or missing `alpha_mode=1` streams before committing.
4. **Author or trim the Frontend Skin**:
   - Start from [minimal-skin-starter.html](./references/minimal-skin-starter.html) and [mobile-skin-starter.css](./references/mobile-skin-starter.css) (or delete unneeded DOM blocks per the Mode table above).
   - Never omit the `.gal-sprite-slot` positioning rules or the mobile landscape `top: auto; bottom: 0` reset (see Red Lines below).
5. **Compile & Gate for SillyTavern** (if targeting SillyTavern):
   - Follow [sillytavern-regex-guide.md](./references/sillytavern-regex-guide.md) to compile with `build-shell.mjs` or `npx st-galgame-engine build` (enforces CDN HTTP 200 zero-404 gate, `$` placeholder check, `</script>` check, HTML-entity-decoded `vm.Script` syntax check, and single ```` ```html ```` fence check).
   - Add `<Theater>` author rules from [worldbook-theater-rules.md](./references/worldbook-theater-rules.md) to the card's Worldbook.
6. **Verify in a Real Browser**:
   - Test desktop viewport, mobile portrait (`390x844`), and mobile short landscape (`667x375`).
   - Verify dynamic WebM <-> static PNG toggle, 0 console errors, 0 broken asset URLs, and stale-cache auto-upgrade.

---

## 3. Public Runtime API Quick Reference

- **`window.STGalgameEngine`** (`dist/engine-core.js`):
  - `parser`: `parseScript(raw)` / `parseCueLine(line)` / `parseTransforms(tokens)` / `computeStateAt(idx)` / `resolveEmoKey(emo)` / `resolveEmoEntry(emo)`
  - `assets`: `getAssetBase()` / `resolveUrl(u)` / `getCharAsset(name, emo, { outfit })` / `getCharPreset(name)` / `resolveBackdrop(idx)` / `ensureLocal(url)` / `preloadScene(idx, opts)` / `clearCache()`
  - `audio`: `playTypeTick(speaker)` / `playPaperSnap('popup'|'popdown'|'flip'|'cutin')` / `playCameraSfx(k)` / `playCameraPan()` / `startAmbient(bgId, isRain)` / `stopAmbient()` / `toggleMute()` / `isMuted()`
  - `prefs`: `get()` / `set(patch)` / `getMediaMode()` / `setMediaMode('dynamic'|'static')` / `getDrv3Mode()` / `setDrv3Mode(bool)` / `getConfig()` / `saveConfig(cfg)`
  - `stage`: `loadScript(raw, opts)` / `mountInto(el, opts)` / `open(idx)` / `close()` / `showLine(idx)` / `next()` / `prev()` / `setDialogueBoxVisible(bool)` / `getState()`
  - Events: `on(ev, fn)` / `off` / `emit` — `ready`, `scriptLoaded`, `stageOpen`, `stageClose`, `step`, `mediaModeChange`, `drv3ModeChange`, `muteChange`, `prefsChange`, `configSync`.
- **`window.STGalgameWand`** (`dist/wand-settings.js`, zero dependency on `engine-core.js`):
  - `mount()` / `open(opts)` / `close()` / `resolvePreview({ charName, formKey, outfitKey, exprKey, mediaMode, assetBase })` / `getConfig()` / `saveConfig(cfg)` / `getPrefs()` / `savePrefs(p)`.

---

## 4. Non-Negotiable Engineering Red Lines

1. **Mobile Portrait + Short Landscape Anti-Head-Clip CSS**:
   - Portrait (`@media (max-width: 768px)`) MUST set `top: auto` when raising `.gal-actors-layer` (e.g. `top: auto; bottom: 16dvh; height: 78dvh;`).
   - Short landscape (`@media (max-height: 500px) and (orientation: landscape)`) MUST explicitly reset `.gal-actors-layer { top: auto; bottom: 0; height: 94%; }` and `.gal-sprite-slot { bottom: 0; height: 84%; }` — otherwise landscape phones (`667x375`) match BOTH rules and stack `bottom: 16dvh + height: 94% = 110%`, clipping tall characters' heads.
   - Use `100dvh` + `env(safe-area-inset-*)`, single-row horizontal scroll on `.gal-quick-ops`, `white-space: nowrap; flex-shrink: 0` on `.gal-step-num`, and `aspect-ratio: 1 / 1` on circular avatars.
2. **Custom Stage Skin `.gal-sprite-slot` Rule**:
   - The engine applies inline `left`, `transform`, `zIndex`, `.is-speaking`, and `.is-dim` onto `.gal-sprite-slot` (not `.gal-sprite-card`). Always declare `.gal-sprite-slot { position: absolute; bottom: 0; }` or actors will stack at `x = 0`.
3. **SillyTavern Regex Safety**:
   - Never put literal same-quote HTML entities (like `'&#39;'`) inside inline `<script>` tags; SillyTavern decodes them before execution and triggers parse-time `SyntaxError`. Always validate with decoded `vm.Script`.
   - Never double-wrap ```` ```html ```` fences; ensure total ```` ``` ```` count is exactly `2`.
4. **Card Packaging Dual-Compatibility**:
   - For SillyTavern PNG cards, write and verify both `chara` (V2) and `ccv3` (V3) `tEXt` chunks.

---

## 5. Reference Index (Read On Demand)

- Adapter starter template: [references/adapter-template.js](./references/adapter-template.js)
- Minimal HTML skin starter: [references/minimal-skin-starter.html](./references/minimal-skin-starter.html)
- Mobile-safe CSS starter: [references/mobile-skin-starter.css](./references/mobile-skin-starter.css)
- Generic Worldbook `<Theater>` rules: [references/worldbook-theater-rules.md](./references/worldbook-theater-rules.md)
- SillyTavern regex & build guardrails: [references/sillytavern-regex-guide.md](./references/sillytavern-regex-guide.md)
- Deep pitfalls & troubleshooting: [references/pitfalls-and-troubleshooting.md](./references/pitfalls-and-troubleshooting.md)
- Automated asset & `FILL_METRICS` QC script: [scripts/audit-assets.py](./scripts/audit-assets.py)
