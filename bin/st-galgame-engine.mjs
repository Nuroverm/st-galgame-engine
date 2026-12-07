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
 *         [--mode cdn|inline] [--repo Nuroverm/st-galgame-engine] [--ref v1.3.0]
 *         [--asset-base <url>] [--modules <json>] [--regex-json <file>]
 *         [--streaming-out <file>] [--preview-out <file>] [--skip-cdn-check]
 *     Compile a SillyTavern single-fence HTML shell with all 5 safety guardrails
 *     and optionally emit a ready-to-import SillyTavern Regex JSON file.
 *
 *   doctor <manifest.json|project-dir> [--online] [--timeout 5000]
 *     Validate assets-manifest.json schema/typos, adapter guardrails & persistence keys,
 *     and (with --online) probe remote HTTP 200, CORS headers, and asset size budgets.
 *
 *   preview [project-dir] [--port 4321] [--allow-manifest-write]
 *     Start a read-only local preview server by default. Opt in to same-origin
 *     Wand link edits of the existing workspace-root assets-manifest.json.
 *     The standalone preview-workbench keeps an older full-file PUT; CLI blocks it.
 *     Use its File System Access binding or exported draft instead.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUILT_IN_THEMES,
  DEFAULT_ENGINE_REF,
  DEFAULT_ENGINE_REPO,
  assertScriptGuardrails,
  buildShellHtmlDoc,
  buildSillyTavernRegexJson,
  ensureSingleHtmlFence,
  readPreviewWorkbenchHtml,
  readStreamingTemplateHtml,
  readThemeCss,
} from '../src/build-shell.mjs';
import { fetchWithTimeout } from '../src/shared/cdn.js';
import { setAssetLinkInManifest } from '../src/shared/manifest.js';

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
  console.log(`st-galgame-engine CLI (v1.3.1)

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
  st-galgame-engine doctor <manifest.json|project-dir> [--online] [--timeout 5000]
  st-galgame-engine preview [project-dir] [--port 4321] [--allow-manifest-write]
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

async function cmdDoctor(positional, flags) {
  const rawTarget = positional[0] || '.';
  const targetPath = path.resolve(rawTarget);
  const online = Boolean(flags.online);
  const timeoutMs = Number(flags.timeout) || 5000;
  const errors = [];
  const warnings = [];
  const notes = [];

  if (!fs.existsSync(targetPath)) {
    console.error(`[ERROR] Target does not exist: ${targetPath}`);
    process.exit(1);
  }

  const stat = fs.statSync(targetPath);
  const manifestPath = stat.isDirectory() ? path.join(targetPath, 'assets-manifest.json') : (targetPath.endsWith('.json') ? targetPath : '');
  const adapterPath = stat.isDirectory() ? path.join(targetPath, 'adapter.js') : (targetPath.endsWith('.js') ? targetPath : '');

  const ROOT_KEYS = new Set([
    '$schema', 'schemaVersion', 'mediaBindingVersion', 'version', 'assetBaseUrl', 'defaultAssetBaseUrl',
    'defaultBackdropId', 'defaultBackdrop', 'backdrops', 'autoOutfitRules', 'avatarColors', 'circleTags',
    'characterGroups', 'outfitItems', 'bgm', 'voice', 'characters', 'presetCharacters',
  ]);
  const CHAR_KEYS = new Set([
    'color', 'heightCm', 'scale', 'spriteScale', 'videoScale', 'offsetX', 'offsetY',
    'avatar', 'sprite', 'dynamicVideo', 'live2dUrl', 'l2dModelUrl', 'voice',
    'defaultOutfitOnly', 'mediaBindingVersion', 'emotionAvatars', 'emotionSprites', 'emotionVideos', 'outfits',
  ]);
  const OUTFIT_KEYS = new Set([
    'heightCm', 'scale', 'spriteScale', 'videoScale', 'offsetX', 'offsetY',
    'avatar', 'sprite', 'dynamicVideo', 'emotionAvatars', 'emotionSprites', 'emotionVideos',
  ]);
  const VALID_ATMO = new Set(['none', 'sea', 'indoor', 'rain']);
  const urlsToProbe = [];

  if (manifestPath && fs.existsSync(manifestPath)) {
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      errors.push(`assets-manifest.json JSON 语法错误: ${err.message}`);
    }
    if (manifest && (typeof manifest !== 'object' || Array.isArray(manifest))) {
      errors.push('assets-manifest.json 根节点必须是 JSON 对象');
      manifest = null;
    }
    if (manifest) {
      for (const k of Object.keys(manifest)) {
        if (!ROOT_KEYS.has(k)) warnings.push(`manifest 未知顶级字段 "${k}"（请检查拼写）`);
      }
      const base = String(manifest.assetBaseUrl || manifest.defaultAssetBaseUrl || '').trim().replace(/\/+$/, '');
      if (/@(?:main|master)(?:\/|$)/i.test(base) && /jsdelivr\.net/i.test(base)) {
        warnings.push(`assetBaseUrl 使用了易被缓存滞后的分支引用 (${base})，生产环境请改为固定 commit SHA 或 Tag`);
      }
      if (/YOUR_USER|YOUR_ASSETS_REPO|COMMIT_SHA/i.test(base)) {
        warnings.push(`assetBaseUrl 仍包含模板占位符 (${base})，发布前请替换为真实图床地址`);
      }
      let hasRelativePath = false;
      const collectUrl = (label, raw) => {
        const s = String(raw || '').trim();
        if (!s || /^data:/i.test(s)) return;
        if (/^https?:\/\//i.test(s)) {
          urlsToProbe.push({ label, url: s });
        } else {
          hasRelativePath = true;
          if (base && /^https?:\/\//i.test(base)) {
            urlsToProbe.push({ label, url: base + '/' + s.replace(/^\/+/, '') });
          }
        }
      };

      if (Array.isArray(manifest.backdrops)) {
        for (const [idx, bg] of manifest.backdrops.entries()) {
          if (!bg || typeof bg !== 'object') { errors.push(`backdrops[${idx}] 必须是对象`); continue; }
          if (!bg.id) errors.push(`backdrops[${idx}] 缺少必填字段 id`);
          if (!bg.file && !bg.url) errors.push(`backdrops[${idx}] (${bg.id || 'unnamed'}) 缺少 file 或 url`);
          if (bg.atmosphere && !VALID_ATMO.has(bg.atmosphere)) {
            warnings.push(`backdrops[${idx}] (${bg.id}) 的 atmosphere="${bg.atmosphere}" 非标准值（支持 none/sea/indoor/rain）`);
          }
          collectUrl(`backdrop:${bg.id || idx}`, bg.file || bg.url);
        }
      }

      const chars = manifest.characters || manifest.presetCharacters || {};
      if (typeof chars !== 'object' || Array.isArray(chars)) {
        errors.push('characters 必须是对象映射');
      } else {
        for (const [name, ch] of Object.entries(chars)) {
          if (!ch || typeof ch !== 'object') { errors.push(`characters["${name}"] 必须是对象`); continue; }
          for (const ck of Object.keys(ch)) {
            if (!CHAR_KEYS.has(ck)) warnings.push(`characters["${name}"] 含未知字段 "${ck}"（疑似拼写错误）`);
          }
          collectUrl(`char:${name}:sprite`, ch.sprite);
          collectUrl(`char:${name}:video`, ch.dynamicVideo);
          collectUrl(`char:${name}:avatar`, ch.avatar);
          for (const mapKey of ['emotionSprites', 'emotionVideos', 'emotionAvatars']) {
            if (ch[mapKey] && typeof ch[mapKey] === 'object') {
              for (const [ek, ev] of Object.entries(ch[mapKey])) collectUrl(`char:${name}:${mapKey}.${ek}`, ev);
            }
          }
          if (ch.outfits && typeof ch.outfits === 'object') {
            for (const [oname, ov] of Object.entries(ch.outfits)) {
              if (!ov || typeof ov !== 'object') continue;
              for (const ok of Object.keys(ov)) {
                if (!OUTFIT_KEYS.has(ok)) warnings.push(`characters["${name}"].outfits["${oname}"] 含未知字段 "${ok}"`);
              }
              collectUrl(`char:${name}:outfit:${oname}:sprite`, ov.sprite);
              collectUrl(`char:${name}:outfit:${oname}:video`, ov.dynamicVideo);
            }
          }
        }
      }
      if (hasRelativePath && !base) {
        errors.push('manifest 中存在相对资源路径，但 assetBaseUrl 为空');
      }
      notes.push(`已校验 manifest: ${manifestPath}（角色 ${Object.keys(chars).length} 位，背景 ${(manifest.backdrops || []).length} 张，资源路径 ${urlsToProbe.length} 条）`);
    }
  } else if (manifestPath && !stat.isDirectory()) {
    errors.push(`未找到 manifest 文件: ${manifestPath}`);
  }

  if (adapterPath && fs.existsSync(adapterPath)) {
    const adapterSrc = fs.readFileSync(adapterPath, 'utf8');
    try {
      assertScriptGuardrails(adapterSrc, path.basename(adapterPath));
      notes.push(`adapter.js 通过全部 5 道 SillyTavern 编译护栏: ${adapterPath}`);
    } catch (err) {
      errors.push(`adapter.js 护栏失败: ${err.message}`);
    }
    if (/myproj_gal_config_v1|my-project-v1/i.test(adapterSrc)) {
      warnings.push('adapter.js 仍使用默认模板隔离键 (myproj_*)，正式发布前请改为当前作品专属前缀');
    }
    if (/YOUR_USER|YOUR_ASSETS_REPO/i.test(adapterSrc)) {
      warnings.push('adapter.js 仍包含 YOUR_USER/YOUR_ASSETS_REPO 占位图床链接');
    }
  }

  if (online && urlsToProbe.length > 0) {
    const sample = urlsToProbe.slice(0, 20);
    notes.push(`在线探活开始：检查前 ${sample.length} 条资源链接（超时 ${timeoutMs}ms）...`);
    for (const item of sample) {
      try {
        const r = await fetchWithTimeout(item.url, { method: 'HEAD' }, timeoutMs);
        if (!r || !r.ok) {
          errors.push(`[ONLINE HTTP ${r ? r.status : 0}] ${item.label} -> ${item.url}`);
          continue;
        }
        const acao = r.headers && typeof r.headers.get === 'function' ? r.headers.get('access-control-allow-origin') : '';
        if (!acao) {
          warnings.push(`[CORS 缺失] ${item.label} 未返回 Access-Control-Allow-Origin（离线缓存/Canvas 裁切可能受限）: ${item.url}`);
        }
        const len = Number(r.headers && r.headers.get('content-length')) || 0;
        if (len > 3 * 1024 * 1024) {
          warnings.push(`[单文件偏大 ${(len / 1048576).toFixed(2)} MB] ${item.label} -> ${item.url}`);
        }
      } catch (err) {
        errors.push(`[ONLINE ERR ${err.message}] ${item.label} -> ${item.url}`);
      }
    }
  }

  console.log('=== st-galgame-engine doctor report ===');
  for (const n of notes) console.log('  [OK]   ' + n);
  for (const w of warnings) console.log('  [WARN] ' + w);
  for (const e of errors) console.log('  [ERR]  ' + e);
  console.log(`Summary: ${errors.length} error(s), ${warnings.length} warning(s).`);
  if (errors.length > 0) process.exit(1);
}

function cmdPreview(positional, flags) {
  const rootDir = fs.realpathSync(path.resolve(positional[0] || REPO_ROOT));
  const port = Math.max(1024, Math.min(65535, Number(flags.port) || 4321));
  const allowWrite = flags['allow-manifest-write'] === true;
  const manifestPath = path.join(rootDir, 'assets-manifest.json');
  const listenOrigin = 'http://127.0.0.1:' + port;
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.webm': 'video/webm',
  };
  const safeResolveInRoot = (relPath) => {
    let clean;
    try { clean = decodeURIComponent(relPath).replace(/^\/+/, ''); } catch { return ''; }
    if (clean.includes('\0')) return '';
    const abs = path.resolve(rootDir, clean || '.');
    const normRoot = rootDir.endsWith(path.sep) ? rootDir : (rootDir + path.sep);
    if (abs !== rootDir && !abs.startsWith(normRoot)) return '';
    return abs;
  };
  if (allowWrite && !fs.lstatSync(manifestPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('--allow-manifest-write requires an existing regular assets-manifest.json at the workspace root');
  }
  const server = http.createServer((req, res) => {
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (req.headers.host !== new URL(listenOrigin).host) { json(403, { ok: false, error: 'Unexpected Host' }); return; }
    let reqUrl;
    try { reqUrl = new URL(req.url || '/', listenOrigin); } catch { json(400, { ok: false, error: 'Invalid URL' }); return; }
    if (reqUrl.pathname === '/__st_local_manifest') {
      if (!allowWrite || req.method !== 'PATCH') { json(405, { ok: false, error: 'Manifest patch unavailable' }); return; }
      if (reqUrl.search || req.headers.origin !== listenOrigin || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
        json(403, { ok: false, error: 'Expected a same-origin JSON patch with no path parameter' });
        return;
      }
      const chunks = [];
      let size = 0;
      req.on('error', () => { if (!res.headersSent) json(400, { ok: false, error: 'Patch read failed' }); });
      req.on('data', chunk => {
        if (res.headersSent) return;
        size += chunk.length;
        if (size > 16 * 1024) { json(413, { ok: false, error: 'Manifest patch too large' }); return; }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (res.headersSent) return;
        let patch;
        try { patch = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* Invalid JSON below. */ }
        const keys = ['charName', 'formKey', 'outfitKey', 'exprKey', 'mediaMode', 'newUrl'];
        if (!patch || Object.keys(patch).length !== keys.length || keys.some(k => typeof patch[k] !== 'string')) {
          json(400, { ok: false, error: 'Expected one asset link edit' });
          return;
        }
        let tmp;
        try {
          const stat = fs.lstatSync(manifestPath);
          if (!stat.isFile() || stat.nlink !== 1 || fs.realpathSync(manifestPath) !== manifestPath || stat.size > 4 * 1024 * 1024) {
            throw new Error('Expected a regular assets-manifest.json of at most 4 MiB');
          }
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (!setAssetLinkInManifest(manifest, patch)) throw new Error('Invalid asset link edit');
          const next = JSON.stringify(manifest, null, 2) + '\n';
          if (Buffer.byteLength(next) > 4 * 1024 * 1024) throw new Error('Updated manifest exceeds 4 MiB');
          tmp = path.join(rootDir, '.assets-manifest-' + randomUUID() + '.tmp');
          fs.writeFileSync(tmp, next, { encoding: 'utf8', mode: stat.mode & 0o777, flag: 'wx' });
          fs.renameSync(tmp, manifestPath);
          tmp = undefined;
          json(200, { ok: true, manifest });
        } catch (err) {
          json(409, { ok: false, error: '素材清单未写入：' + (err.code || err.message) });
        } finally {
          if (tmp) { try { fs.rmSync(tmp, { force: true }); } catch (err) { console.error('Preview temporary file cleanup failed:', err.code); } }
        }
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { json(405, { ok: false, error: 'Preview accepts only GET and HEAD' }); return; }

    let target = safeResolveInRoot(reqUrl.pathname);
    if (!target) { res.writeHead(403); res.end('Forbidden'); return; }
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      const candidates = ['preview.html', 'dist/preview-workbench.html', 'index.html'];
      const found = candidates.map(c => path.join(target, c)).find(p => fs.existsSync(p));
      if (found) target = found;
    }
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const actual = fs.realpathSync(target);
    if (actual !== rootDir && !actual.startsWith(rootDir + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
    target = actual;
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(target).pipe(res);
  });
  server.listen(port, '127.0.0.1', () => {
    const entryHint = fs.existsSync(path.join(rootDir, 'preview.html'))
      ? '/preview.html'
      : '/dist/preview-workbench.html';
    console.log(`st-galgame-engine local preview server running at http://127.0.0.1:${port}${entryHint}`);
    console.log(`Serving workspace: ${rootDir} (${allowWrite ? 'Wand link edits enabled for assets-manifest.json' : 'read-only HTTP preview'})`);
  });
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
} else if (cmd === 'doctor') {
  await cmdDoctor(positional, flags);
} else if (cmd === 'preview') {
  cmdPreview(positional, flags);
} else {
  console.error(`Unknown command: ${cmd}`);
  printUsage();
  process.exit(1);
}
