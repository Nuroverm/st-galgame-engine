#!/usr/bin/env node
/**
 * st-galgame-engine Zero-Dependency CLI
 * -------------------------------------
 * Commands:
 *   themes
 *     List all built-in ready-to-use native themes (default, cyberpunk, washi, retro-rpg, cinema, frosted-glass).
 *
 *   init <dir> [--preset full|stage-only|wand-only|headless] [--theme <name>]
 *     Scaffold a frontend starter (adapter.js, assets-manifest.json, skin.html, skin.css, preview.html, worldbook-theater-rules.md).
 *
 *   build --adapter <file> --out <file>
 *         [--theme default|cyberpunk|washi|retro-rpg|cinema|frosted-glass]
 *         [--html <file>] [--css <file>]
 *         [--mode cdn|inline] [--repo Nuroverm/st-galgame-engine] [--ref v1.2.0]
 *         [--asset-base <url>] [--modules <json>] [--regex-json <file>]
 *         [--streaming-out <file>] [--preview-out <file>] [--skip-cdn-check]
 *     Compile a SillyTavern single-fence HTML shell with all 5 safety guardrails
 *     and optionally emit a ready-to-import SillyTavern Regex JSON file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUILT_IN_THEMES,
  DEFAULT_ENGINE_REF,
  DEFAULT_ENGINE_REPO,
  buildShellHtmlDoc,
  buildSillyTavernRegexJson,
  ensureSingleHtmlFence,
  readPreviewWorkbenchHtml,
  readStreamingTemplateHtml,
  readThemeCss,
} from '../src/build-shell.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const REF_DIR = path.join(REPO_ROOT, 'skills', 'st-galgame-engine', 'references');
const DEFAULT_THEME_DIR = path.join(REPO_ROOT, 'src', 'themes', 'default');

const PRESET_MODULES = {
  full: { autoMount: true, dialogueStream: true, stage: true, dialogueBox: true, wandSettings: true, audio: true },
  'stage-only': { autoMount: true, dialogueStream: false, stage: true, dialogueBox: false, wandSettings: false, audio: true },
  'wand-only': { autoMount: true, dialogueStream: false, stage: false, dialogueBox: false, wandSettings: true, audio: false },
  headless: { autoMount: false, dialogueStream: false, stage: false, dialogueBox: false, wandSettings: false, audio: true },
};

function printUsage() {
  console.log(`st-galgame-engine CLI (v1.2.0)

Usage:
  st-galgame-engine themes
  st-galgame-engine init <dir> [--preset full|stage-only|wand-only|headless]
                         [--theme ${BUILT_IN_THEMES.join('|')}]
  st-galgame-engine build --adapter <path> --out <path>
                          [--theme ${BUILT_IN_THEMES.join('|')}]
                          [--html <path>] [--css <path>]
                          [--mode cdn|inline] [--repo <owner/repo>] [--ref <tag>]
                          [--asset-base <url>] [--modules '<json>']
                          [--regex-json <path>] [--streaming-out <path>]
                          [--preview-out <path>] [--skip-cdn-check]
  (Omit --html / --css to directly use any built-in native theme via --theme.)
`);
}

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[k] = true;
      } else {
        flags[k] = next;
        i++;
      }
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

function cmdInit(positional, flags) {
  const targetDir = path.resolve(positional[0] || './st-galgame-frontend');
  const preset = String(flags.preset || 'full');
  const theme = String(flags.theme || 'default');
  const modules = PRESET_MODULES[preset];
  if (!modules) {
    console.error(`Unknown preset "${preset}". Choose one of: ${Object.keys(PRESET_MODULES).join(', ')}`);
    process.exit(1);
  }
  const themeCss = readThemeCss(theme);
  fs.mkdirSync(targetDir, { recursive: true });

  fs.copyFileSync(path.join(REF_DIR, 'adapter-template.js'), path.join(targetDir, 'adapter.js'));
  fs.copyFileSync(path.join(REF_DIR, 'assets-manifest.example.json'), path.join(targetDir, 'assets-manifest.json'));
  fs.copyFileSync(path.join(DEFAULT_THEME_DIR, 'shell.html'), path.join(targetDir, 'skin.html'));
  fs.writeFileSync(path.join(targetDir, 'skin.css'), themeCss + '\n', 'utf8');
  fs.copyFileSync(path.join(DEFAULT_THEME_DIR, 'preview-workbench.html'), path.join(targetDir, 'preview.html'));
  fs.copyFileSync(path.join(REF_DIR, 'worldbook-theater-rules.md'), path.join(targetDir, 'worldbook-theater-rules.md'));

  const sampleScript = [
    '午后的微风吹过海港码头，前端风格实时预览台已就绪。',
    '[L2D: 主角|左|进场]',
    '[L2D: 星野葵|右|进场]',
    '{星野葵(开心|右|跳一下)}这就是官方原生默认模板！你可以直接改 skin.css 里的 ZONE A 变量秒换任何风格。',
    '{主角(微笑|左|前倾)}切到顶部“手机竖屏 / 手机矮横屏”就能当场验证多端排版，不用反复导入酒馆。',
  ].join('\n');
  const starterHtml = fs.readFileSync(path.join(DEFAULT_THEME_DIR, 'shell.html'), 'utf8')
    .replace('<style id="wsTheaterStyle">\n/*__THEATER_CSS__*/\n</style>', '<link rel="stylesheet" href="./skin.css" />')
    .replace('$1', sampleScript)
    .replace(
      '<script id="wsTheaterScript">\n/*__THEATER_SCRIPT__*/\n</script>',
      `<script>window.__ST_GALGAME_CONFIG__=${JSON.stringify({ modules })};</script>\n` +
      '<script src="./adapter.js"></script>\n' +
      `<script src="https://testingcf.jsdelivr.net/gh/${DEFAULT_ENGINE_REPO}@${DEFAULT_ENGINE_REF}/dist/engine-core.js"></script>\n` +
      `<script src="https://testingcf.jsdelivr.net/gh/${DEFAULT_ENGINE_REPO}@${DEFAULT_ENGINE_REF}/dist/wand-settings.js"></script>`
    );
  fs.writeFileSync(path.join(targetDir, 'preview-stage.html'), starterHtml, 'utf8');

  const configMeta = {
    preset,
    theme,
    engineRepo: DEFAULT_ENGINE_REPO,
    engineRef: DEFAULT_ENGINE_REF,
    modules,
  };
  fs.writeFileSync(path.join(targetDir, 'engine.config.json'), JSON.stringify(configMeta, null, 2) + '\n', 'utf8');
  console.log(`Initialized st-galgame-engine [preset=${preset}, theme=${theme}] starter in: ${targetDir}`);
  console.log('Files created: adapter.js, assets-manifest.json, skin.html, skin.css, preview.html, preview-stage.html, worldbook-theater-rules.md, engine.config.json');
}

async function cmdBuild(flags) {
  const adapterPath = flags.adapter ? path.resolve(flags.adapter) : '';
  const htmlPath = flags.html ? path.resolve(flags.html) : '';
  const cssPath = flags.css ? path.resolve(flags.css) : '';
  const outPath = flags.out ? path.resolve(flags.out) : '';
  if (!outPath) {
    console.error('build requires --out <path> (and usually --adapter <path>; --html and --css are optional and default to the native built-in template).');
    process.exit(1);
  }

  let modules = PRESET_MODULES.full;
  if (typeof flags.modules === 'string') {
    modules = JSON.parse(flags.modules);
  }

  const rawHtmlDoc = await buildShellHtmlDoc({
    mode: flags.mode === 'inline' ? 'inline' : 'cdn',
    engineRepo: typeof flags.repo === 'string' ? flags.repo : DEFAULT_ENGINE_REPO,
    engineRef: typeof flags.ref === 'string' ? flags.ref : DEFAULT_ENGINE_REF,
    assetBaseUrl: typeof flags['asset-base'] === 'string' ? flags['asset-base'] : undefined,
    theme: typeof flags.theme === 'string' ? flags.theme : 'default',
    adapterPath: adapterPath || undefined,
    htmlPath: htmlPath || undefined,
    cssPath: cssPath || undefined,
    modules,
    skipCdnCheck: Boolean(flags['skip-cdn-check']),
  });
  const fencedShell = ensureSingleHtmlFence(rawHtmlDoc);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, fencedShell + '\n', 'utf8');
  console.log(`BUILT SHELL: ${outPath} (${Buffer.byteLength(fencedShell, 'utf8').toLocaleString()} B)`);

  if (typeof flags['preview-out'] === 'string') {
    const pOut = path.resolve(flags['preview-out']);
    fs.mkdirSync(path.dirname(pOut), { recursive: true });
    const stageOut = path.join(path.dirname(pOut), path.basename(pOut, path.extname(pOut)) + '-stage.html');
    const demoScript = '预览模式已就绪。\n[L2D: 主角|中|进场]\n{主角(开心|中|跳一下)}这是自动生成的实时前端预览页！';
    fs.writeFileSync(stageOut, rawHtmlDoc.replace('$1', () => demoScript), 'utf8');
    const wbHtml = readPreviewWorkbenchHtml().replace('./preview-stage.html', './' + path.basename(stageOut));
    fs.writeFileSync(pOut, wbHtml, 'utf8');
    console.log(`BUILT PREVIEW WORKBENCH: ${pOut} (stage: ${stageOut})`);
  }

  if (typeof flags['streaming-out'] === 'string') {
    const sOut = path.resolve(flags['streaming-out']);
    fs.mkdirSync(path.dirname(sOut), { recursive: true });
    const sf = ensureSingleHtmlFence(readStreamingTemplateHtml());
    fs.writeFileSync(sOut, sf + '\n', 'utf8');
    console.log(`BUILT STREAMING: ${sOut} (${Buffer.byteLength(sf, 'utf8')} B)`);
  }

  if (typeof flags['regex-json'] === 'string') {
    const rOut = path.resolve(flags['regex-json']);
    fs.mkdirSync(path.dirname(rOut), { recursive: true });
    const entry = buildSillyTavernRegexJson({ replaceString: fencedShell });
    fs.writeFileSync(rOut, JSON.stringify(entry, null, 2) + '\n', 'utf8');
    console.log(`BUILT REGEX JSON: ${rOut}`);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const { flags, positional } = parseFlags(rest);

if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
  printUsage();
} else if (cmd === 'themes') {
  console.log('Available built-in themes (use via --theme <name> or direct CDN <link>):');
  for (const t of BUILT_IN_THEMES) {
    console.log(`  - ${t.padEnd(14)} https://testingcf.jsdelivr.net/gh/${DEFAULT_ENGINE_REPO}@${DEFAULT_ENGINE_REF}/dist/themes/${t}.css`);
  }
} else if (cmd === 'init') {
  cmdInit(positional, flags);
} else if (cmd === 'build') {
  await cmdBuild(flags);
} else {
  console.error(`Unknown command: ${cmd}`);
  printUsage();
  process.exit(1);
}
