# Contributing to `st-galgame-engine`

Thank you for helping improve `st-galgame-engine` and its universal Agent Skill!

## Core Engineering Principles

1. **Zero Single-Card Hardcoding**: Never commit character names, asset repo URLs, card titles, or work-specific keywords into `src/`, `dist/`, `skills/`, or `bin/`. All work-specific config belongs in each card's `adapter.js`.
2. **Zero Runtime Dependencies**: `dist/engine-core.js`, `dist/wand-settings.js`, `src/build-shell.mjs`, and `bin/st-galgame-engine.mjs` must stay dependency-free standard browser JS / Node.js ESM.
3. **Preserve Modularity & Headless Support**: Any new feature must respect `window.__ST_GALGAME_CONFIG__.modules` (must not crash when `dialogueStream`, `stage`, `dialogueBox`, `wandSettings`, or `autoMount` are disabled).
4. **Respect SillyTavern Regex Guardrails**: Never put `$1`/`$&`/`$$`, literal `</script>`, or same-quote HTML entities (`'&#39;'`) inside inline scripts.

## Local Development Workflow

```bash
# 1. Edit source files under src/ (never edit dist/ directly)
# 2. Sync dist/ and run static guardrails
npm run build

# 3. Run full automated tests (engine, wand, CLI, and Skill audit)
npm test
```

## Pull Request Checklist

- [ ] `npm run build` executed and `dist/` matches `src/`.
- [ ] `npm test` passes with 0 failures.
- [ ] If public APIs or adapter fields changed, updated `docs/ADAPTER-AND-API.md` and `skills/st-galgame-engine/`.
- [ ] No local paths, personal credentials, or card-specific strings introduced.
