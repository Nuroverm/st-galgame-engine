#!/usr/bin/env node
/**
 * st-galgame-engine Zero-Dependency CLI
 * -------------------------------------
 * Commands:
 *   init <dir> [--preset full|stage-only|wand-only|headless]
 *     Scaffold a frontend starter (adapter.js, skin.html, skin.css, worldbook-theater-rules.md).
 *
 *   build --adapter <file> --html <file> --css <file> --out <file>
 *         [--mode cdn|inline] [--repo Nuroverm/st-galgame-engine] [--ref v1.1.0]
 *         [--asset-base <url>] [--modules <json>] [--regex-json <file>] [--skip-cdn-check]
 *     Compile a SillyTavern single-fence HTML shell with all 5 safety guardrails
 *     and optionally emit a ready-to-import SillyTavern Regex JSON file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_ENGINE_REF,
  DEFAULT_ENGINE_REPO,
  buildShellRegexHtml,
  buildSillyTavernRegexJson,
  ensureSingleHtmlFence,
  readStreamingTemplateHtml,
} from '../src/build-shell.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const REF_DIR = path.join(REPO_ROOT, 'skills', 'st-galgame-engine', 'references');

const PRESET_MODULES = {
  full: { autoMount: true, dialogueStream: true, stage: true, dialogueBox: true, wandSettings: true, audio: true },
  'stage-only': { autoMount: true, dialogueStream: false, stage: true, dialogueBox: false, wandSettings: false, audio: true },
  'wand-only': { autoMount: true, dialogueStream: false, stage: false, dialogueBox: false, wandSettings: true, audio: false },
  headless: { autoMount: false, dialogueStream: false, stage: false, dialogueBox: false, wandSettings: false, audio: true },
};

function printUsage() {
  console.log(`st-galgame-engine CLI (v1.1.0)

Usage:
  st-galgame-engine init <dir> [--preset full|stage-only|wand-only|headless]
  st-galgame-engine build --adapter <path> --html <path> --css <path> --out <path>
                          [--mode cdn|inline] [--repo <owner/repo>] [--ref <tag>]
                          [--asset-base <url>] [--modules '<json>']
                          [--regex-json <path>] [--streaming-out <path>] [--skip-cdn-check]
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
  const modules = PRESET_MODULES[preset];
  if (!modules) {
    console.error(`Unknown preset "${preset}". Choose one of: ${Object.keys(PRESET_MODULES).join(', ')}`);
    process.exit(1);
  }
  fs.mkdirSync(targetDir, { recursive: true });

  const copyList = [
    ['adapter-template.js', 'adapter.js'],
    ['minimal-skin-starter.html', 'skin.html'],
    ['mobile-skin-starter.css', 'skin.css'],
    ['worldbook-theater-rules.md', 'worldbook-theater-rules.md'],
  ];
  for (const [srcName, dstName] of copyList) {
    fs.copyFileSync(path.join(REF_DIR, srcName), path.join(targetDir, dstName));
  }

  const configMeta = {
    preset,
    engineRepo: DEFAULT_ENGINE_REPO,
    engineRef: DEFAULT_ENGINE_REF,
    modules,
  };
  fs.writeFileSync(path.join(targetDir, 'engine.config.json'), JSON.stringify(configMeta, null, 2) + '\n', 'utf8');
  console.log(`Initialized st-galgame-engine [${preset}] starter in: ${targetDir}`);
  console.log('Files created: adapter.js, skin.html, skin.css, worldbook-theater-rules.md, engine.config.json');
}

async function cmdBuild(flags) {
  const adapterPath = flags.adapter ? path.resolve(flags.adapter) : '';
  const htmlPath = flags.html ? path.resolve(flags.html) : '';
  const cssPath = flags.css ? path.resolve(flags.css) : '';
  const outPath = flags.out ? path.resolve(flags.out) : '';
  if (!htmlPath || !outPath) {
    console.error('build requires --html <path> and --out <path> (and usually --adapter <path> --css <path>).');
    process.exit(1);
  }

  let modules = PRESET_MODULES.full;
  if (typeof flags.modules === 'string') {
    modules = JSON.parse(flags.modules);
  }

  const fencedShell = await buildShellRegexHtml({
    mode: flags.mode === 'inline' ? 'inline' : 'cdn',
    engineRepo: typeof flags.repo === 'string' ? flags.repo : DEFAULT_ENGINE_REPO,
    engineRef: typeof flags.ref === 'string' ? flags.ref : DEFAULT_ENGINE_REF,
    assetBaseUrl: typeof flags['asset-base'] === 'string' ? flags['asset-base'] : undefined,
    adapterPath: adapterPath || undefined,
    htmlPath,
    cssPath: cssPath || undefined,
    modules,
    skipCdnCheck: Boolean(flags['skip-cdn-check']),
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, fencedShell + '\n', 'utf8');
  console.log(`BUILT SHELL: ${outPath} (${Buffer.byteLength(fencedShell, 'utf8').toLocaleString()} B)`);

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
} else if (cmd === 'init') {
  cmdInit(positional, flags);
} else if (cmd === 'build') {
  await cmdBuild(flags);
} else {
  console.error(`Unknown command: ${cmd}`);
  printUsage();
  process.exit(1);
}
