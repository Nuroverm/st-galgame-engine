---
name: st-galgame-engine
description: >-
  Integrate, restyle, preview, build, or troubleshoot the modular frontend/backend-separated
  SillyTavern & Web Galgame / 2.5D DRV3 / Live2D / 10-expression diff runtime engine
  (Nuroverm/st-galgame-engine@v1.3.1). Use whenever a user wants to add a Galgame stage,
  connect image hosts with editable online hot-updatable assets-manifest.json, choose from
  the 6 built-in ready-to-use themes (default, cyberpunk, washi, retro-rpg, cinema,
  frosted-glass) or rapidly restyle them with live desktop/mobile preview, build inline
  theater dialogue streams, standalone wardrobe/expression diff viewers, headless script
  parser/audio frontends, mobile portrait/landscape stage CSS, SillyTavern <Theater>
  regex/worldbook rules, or pre-publish RGBA/WebM asset QC.
---

# `st-galgame-engine` Universal Integration & Rapid Restyling Skill

Use this skill to integrate or restyle the open-source runtime engine **`Nuroverm/st-galgame-engine`** (recommended immutable tag: **`v1.3.1`**) for any SillyTavern rolecard or standalone Web frontend.

Core architecture rule: **3-tier separation — never copy or fork `engine-core.js` / `wand-settings.js` into card projects, and keep image-host URLs/asset catalogs editable in an external `assets-manifest.json` (`assetManifestUrl`) for zero-reimport online hot updates.** Keep runtime logic on the shared CDN engine; start from one of the **6 built-in ready-to-use native themes** (`default`, `cyberpunk`, `washi`, `retro-rpg`, `cinema`, `frosted-glass` in `dist/themes/*.css`), use it directly via `--theme <name>`, OR rapidly fine-tune its CSS tokens (`ZONE A`) with live verification in **`preview.html`**.

---

## 1. Choose the Right Integration Mode

Set `window.__ST_GALGAME_CONFIG__.modules` (before loading engine scripts) to enable only what the project needs:

| Goal | Scripts to Load (4-mirror jsDelivr) | `modules` Config | Frontend Template Needed |
| :--- | :--- | :--- | :--- |
| **Native Zero-Code Full Theater + Stage + Wardrobe** | `dist/engine-core.js` + `dist/wand-settings.js` | All `true` (default) | Pick any of the 6 built-in themes via `--theme default|cyberpunk|washi|retro-rpg|cinema|frosted-glass` (omit `--html`/`--css` on `build`!) |
| **Rapidly Restyled Custom Theme (with Live Preview)** | `dist/engine-core.js` (+ optional `wand-settings.js`) | Full or Stage-Only | Run `init --theme <nearest>` → edit `ZONE A` tokens in `skin.css` → inspect in `preview.html` (Desktop / 390×844 / 667×375) |
| **Stage-Only (No Inline Theater, No Built-in Dialog Box)** | `dist/engine-core.js` only | `{ dialogueStream: false, dialogueBox: false, wandSettings: false }` | `#galStage` + `.gal-bg` + `#galSpritesHost`; render your own Vue/React/HTML UI via `STGalgameEngine.on('step', ...)` |
| **Standalone Wardrobe / Expression Diff Viewer Only** | `dist/wand-settings.js` only | `{ wandSettings: true }` | **Zero DOM required**; call `STGalgameWand.open()` or `STGalgameWand.resolvePreview(...)` |
| **Pure Headless Library (Parser / Assets / Cache / Audio)** | `dist/engine-core.js` only | `{ autoMount: false }` | **Zero DOM required**; call `STGalgameEngine.parser`, `.assets`, `.audio`, `.prefs` |

### Production CDN URLs (Pin an Immutable Tag — Never `@main`)
- Primary host: `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/dist/`
  - Runtime: `engine-core.js`, `wand-settings.js`
  - Shell & Workbench: `default-shell.html`, `preview-workbench.html`
  - 6 Standalone Drop-In Themes (each bundles `ZONE B` mobile safety): `themes/default.css` (alias `default-theme.css`), `themes/cyberpunk.css`, `themes/washi.css`, `themes/retro-rpg.css`, `themes/cinema.css`, `themes/frosted-glass.css`
- Fallback mirrors (in order): `fastly.jsdelivr.net`, `gcore.jsdelivr.net`, `cdn.jsdelivr.net`
- Live online demo (GitHub Pages): `https://nuroverm.github.io/st-galgame-engine/` (`dist/preview-workbench.html`)
- Repo & docs: `https://github.com/Nuroverm/st-galgame-engine` (`docs/ADAPTER-AND-API.md`, `docs/examples/index.html`).

---

## 2. Fast AI Restyling & Integration Workflow

1. **Pick the closest built-in theme & scaffold with live 6-theme preview workbench**:
   ```bash
   node bin/st-galgame-engine.mjs themes
   node bin/st-galgame-engine.mjs init ./my-frontend --preset full --theme cyberpunk
   ```
   Generates `adapter.js`, `skin.html`, `skin.css` (compiled from the chosen built-in theme with tokenized `ZONE A` + protected `ZONE B`), `preview.html` (Desktop / 390×844 Portrait / 667×375 Landscape / Day-Night / 6 real built-in themes switcher), `preview-stage.html`, and `worldbook-theater-rules.md`.
2. **Connect Image Host & Editable JSON Hot-Update (`assets-manifest.json`)** following [asset-hosting-and-hot-update.md](./references/asset-hosting-and-hot-update.md) & [adapter-template.js](./references/adapter-template.js):
   - Store image-host base URL, `mediaBindingVersion`, `backdrops`, `autoOutfitRules`, and `characters` in an editable remote `assets-manifest.json` ([assets-manifest.example.json](./references/assets-manifest.example.json)) hosted on GitHub Pages / Cloudflare R2 / Gist (with CORS enabled), and point `adapter.assetManifestUrl` to it so future sprite/outfit/CDN updates hot-reload for all players without re-importing the card.
   - Still keep minimal offline fallback defaults in `adapter.js` (`defaultAssetBaseUrl` pinned to an immutable `@COMMIT_SHA` or tag, never `@main`).
   - Assign **globally unique persistence keys** per project (`storageKey`, `globalVarKey`, `syncEvent`, `prefKey`, `soundKey`, `cacheName`, `idbName`).
   - Measure vertical opaque fill ratios `(sf, vf)` via `audit-assets.py --emit-metrics` and compute `spriteScale` / `videoScale`.
3. **Rapidly restyle the frontend** following [theme-restyle-guide.md](./references/theme-restyle-guide.md):
   - Edit ONLY `ZONE A` (`:root` tokens: fonts, colors, border-radius, blur, `--st-bg-filter`, `--st-sprite-shadow`) and visual accents; OR turn off `dialogueBox: false` for a completely custom HUD.
   - **Never break `ZONE B`** (engine layout + mobile anti-head-clipping + single-row scroll toolbar).
   - Open `preview.html` in a browser to inspect Desktop, Mobile Portrait (`390×844`), Mobile Landscape (`667×375`), and Day/Night phase BEFORE shipping.
4. **Run pre-publish `doctor` + Asset QC**:
   - Run `node bin/st-galgame-engine.mjs doctor ./my-frontend --online` to validate `assets-manifest.json` against the JSON Schema, catch typos or `@main` cache traps, verify `adapter.js` guardrails, and probe remote HTTP 200 & CORS headers.
   - Run `python scripts/audit-assets.py /path/to/assets --emit-metrics metrics.json` ([audit-assets.py](./scripts/audit-assets.py)) to catch un-cutout RGB PNGs, headshot-cropped WebMs, or missing `alpha_mode=1`.
   - Open `preview.html` (or `https://nuroverm.github.io/st-galgame-engine/dist/preview-workbench.html`) and toggle **「✨ 调色 / 验货」** to tune tokens live or inject your `assets-manifest.json` across Desktop / `390×844` / `667×375`.
5. **Compile & Gate for SillyTavern**:
   - Use `node bin/st-galgame-engine.mjs build --adapter ./adapter.js --theme washi --out ./dist/shell.html --regex-json ./dist/regex.json --preview-out ./dist/preview.html` (omit `--html`/`--css` to ship any of the 6 built-in themes directly via `--theme`, or pass your restyled `skin.html`/`skin.css`).
   - Follow [sillytavern-regex-guide.md](./references/sillytavern-regex-guide.md) and add `<Theater>` rules from [worldbook-theater-rules.md](./references/worldbook-theater-rules.md).

---

## 3. Public Runtime API Quick Reference

- **`window.STGalgameEngine`** (`dist/engine-core.js`):
  - `parser`: `parseScript(raw)` / `parseCueLine(line)` / `parseTransforms(tokens)` / `computeStateAt(idx)` / `resolveEmoKey(emo)` / `resolveEmoEntry(emo)`
  - `assets`: `getAssetBase()` / `resolveUrl(u)` / `getCharAsset(name, emo, { outfit })` / `getCharPreset(name)` / `resolveBackdrop(idx)` / `ensureLocal(url)` / `preloadScene(idx, opts)` / `clearCache()` / `getManifestUrl()` / `applyManifest(obj)` / `syncManifest(url)` (with 4.5s timeout, sticky fastest mirror, and `ETag` `304` SWR)
  - `plugins`: `registerCueHandler(tag, fn)` / `unregisterCueHandler(tag, fn)` / `listCueHandlers()` / `useBeforeStep(fn)` (supports `[BGM: ...]`, `[CG: ...]`, `[VOICE: ...]`, `[SFX: ...]`, `[FX: ...]`, and custom `[TAG: ...]`)
  - `audio`: `playTypeTick(speaker)` / `playPaperSnap('popup'|'popdown'|'flip'|'cutin')` / `playCameraSfx(k)` / `playCameraPan()` / `startAmbient(bgId, isRain)` / `stopAmbient()` / `toggleMute()` / `isMuted()`
  - `prefs`: `get()` / `set(patch)` / `getMediaMode()` / `setMediaMode('dynamic'|'static')` / `getDrv3Mode()` / `setDrv3Mode(bool)` / `getConfig()` / `saveConfig(cfg)`
  - `stage`: `loadScript(raw, opts)` / `mountInto(el, opts)` / `open(idx)` / `close()` / `showLine(idx)` / `next()` / `prev()` / `setDialogueBoxVisible(bool)` / `getState()`
  - Events: `on(ev, fn)` / `off` / `emit` — `ready`, `scriptLoaded`, `stageOpen`, `stageClose`, `step`, `mediaModeChange`, `drv3ModeChange`, `muteChange`, `prefsChange`, `configSync`, `manifestUpdated`.
- **`window.STGalgameWand`** (`dist/wand-settings.js`, zero dependency on `engine-core.js`):
  - `mount()` / `open(opts)` / `close()` / `resolvePreview({ charName, formKey, outfitKey, exprKey, mediaMode, assetBase })` / `getConfig()` / `saveConfig(cfg)` / `applyManifest(obj)` / `syncManifest(url)` / `getPrefs()` / `savePrefs(p)`.

---

## 4. Non-Negotiable Engineering Red Lines

1. **Mobile Portrait + Short Landscape Anti-Head-Clip CSS**:
   - Portrait (`@media (max-width: 768px)`) MUST set `top: auto` when raising `.gal-actors-layer` (e.g. `top: auto; bottom: 16dvh; height: 78dvh;`).
   - Short landscape (`@media (max-height: 500px) and (orientation: landscape)`) MUST explicitly reset `.gal-actors-layer { top: auto; bottom: 0; height: 94%; }` and `.gal-sprite-slot { bottom: 0; height: 84%; }` — otherwise `667×375` landscape phones match both rules and clip tall characters' heads.
   - Keep `.gal-quick-ops` single-row horizontal-scrolling (`flex-wrap: nowrap; overflow-x: auto;`) so expanded mobile buttons never wrap into 4 rows and bury the stage.
2. **Multi-Iframe & Sandbox Safety (`v1.1.1+`)**:
   - `hostWindow()` climbs to the highest accessible same-origin ancestor; when strictly sandboxed (`hw === window` inside an iframe, e.g. SillyDroid / sandboxed Tavern Helper), the engine cleanly enters tall inline mode instead of trapping a fake fullscreen Portal inside a 400px message iframe.
3. **Custom Stage Skin `.gal-sprite-slot` Rule**:
   - The engine applies inline `left`, `transform`, `zIndex`, `.is-speaking`, and `.is-dim` onto `.gal-sprite-slot` (not `.gal-sprite-card`). Always declare `.gal-sprite-slot { position: absolute; bottom: 0; }`.
4. **SillyTavern Regex & Card Packaging Safety**:
   - Never put literal same-quote HTML entities (`'&#39;'`) inside inline `<script>`; always validate with decoded `vm.Script` and single ```` ```html ```` fence (`count === 2`).
   - For SillyTavern PNG cards, write and verify both `chara` (V2) and `ccv3` (V3) `tEXt` chunks.

---

## 5. Reference Index (Read On Demand)

- **Image-Host Connection & Remote JSON Hot-Update Playbook**: [references/asset-hosting-and-hot-update.md](./references/asset-hosting-and-hot-update.md)
- **Editable JSON Asset Manifest Starter**: [references/assets-manifest.example.json](./references/assets-manifest.example.json)
- **AI Rapid Theme Restyling & Token Playbook**: [references/theme-restyle-guide.md](./references/theme-restyle-guide.md)
- Adapter starter template: [references/adapter-template.js](./references/adapter-template.js)
- Minimal HTML skin starter: [references/minimal-skin-starter.html](./references/minimal-skin-starter.html)
- Mobile-safe CSS starter: [references/mobile-skin-starter.css](./references/mobile-skin-starter.css)
- Generic Worldbook `<Theater>` rules: [references/worldbook-theater-rules.md](./references/worldbook-theater-rules.md)
- SillyTavern regex & build guardrails: [references/sillytavern-regex-guide.md](./references/sillytavern-regex-guide.md)
- Deep pitfalls & troubleshooting: [references/pitfalls-and-troubleshooting.md](./references/pitfalls-and-troubleshooting.md)
- Automated asset & `FILL_METRICS` QC script: [scripts/audit-assets.py](./scripts/audit-assets.py)
