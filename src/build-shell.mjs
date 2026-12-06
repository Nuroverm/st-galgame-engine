/**
 * st-galgame-engine 通用前后端分离前端瘦壳编译器（零依赖 Node.js ESM）
 * -------------------------------------------------------------------
 * 让后续任何项目只需维护自己的前端皮肤 + adapter.js，按需开关模块：
 *   modules: { autoMount, dialogueStream, stage, dialogueBox, wandSettings, audio }
 * 并通过 4 线 jsDelivr CDN 动态拉取本仓库 dist/engine-core.js 与 dist/wand-settings.js。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_ENGINE_REPO = 'Nuroverm/st-galgame-engine';
export const DEFAULT_ENGINE_REF = 'v1.1.2';
export const BUILT_IN_THEMES = ['default', 'cyberpunk', 'washi', 'retro-rpg', 'cinema', 'frosted-glass'];
export const DEFAULT_CDN_HOSTS = [
  'testingcf.jsdelivr.net',
  'fastly.jsdelivr.net',
  'gcore.jsdelivr.net',
  'cdn.jsdelivr.net',
];

export function decodeHtmlEntitiesForAudit(jsSource) {
  return String(jsSource || '')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

export function assertScriptGuardrails(scriptCode, filename = 'shell_bundle.js') {
  if (/\$(?:[$&`'\d<])/.test(scriptCode)) {
    const m = scriptCode.match(/.{0,35}\$(?:[$&`'\d<]).{0,35}/);
    throw new Error(`[护栏1失败] <script> 含正则替换占位符 ($1/$&/$$ 等): ${m ? m[0] : ''}`);
  }
  if (new RegExp('<' + '/(?:script|code|pre)', 'i').test(scriptCode)) {
    throw new Error('[护栏2失败] <script> 含字面量 </script> / </code> / </pre>');
  }
  if (/'[^'\n]*(?:&#39;|&apos;|&#x27;)[^'\n]*'|"[^"\n]*(?:&quot;|&#34;)[^"\n]*"/i.test(scriptCode)) {
    throw new Error('[护栏3失败] <script> 含同类型引号内的 HTML 实体');
  }
  new vm.Script(scriptCode, { filename });
  new vm.Script(decodeHtmlEntitiesForAudit(scriptCode), { filename: filename + '.decoded' });
}

export function ensureSingleHtmlFence(htmlDoc) {
  const clean = String(htmlDoc || '')
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(/^```html\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
  const fenced = '```html\n' + clean + '\n```';
  const count = (fenced.match(/```/g) || []).length;
  if (count !== 2 || !fenced.startsWith('```html\n<!DOCTYPE html>') || !fenced.endsWith('</html>\n```')) {
    throw new Error(`围栏门禁失败：必须且仅包裹一层 \`\`\`html ... \`\`\`（当前计数=${count}）`);
  }
  return fenced;
}

export async function verifyCdnReachable(repo = DEFAULT_ENGINE_REPO, ref = DEFAULT_ENGINE_REF, hosts = DEFAULT_CDN_HOSTS, needWand = true) {
  const files = ['dist/engine-core.js'].concat(needWand ? ['dist/wand-settings.js'] : []);
  const results = [];
  for (const rel of files) {
    let okHost = '';
    for (const h of hosts) {
      const url = `https://${h}/gh/${repo}@${ref}/${rel}`;
      try {
        const r = await fetch(url, { method: 'HEAD' });
        if (r.ok) { okHost = url; break; }
      } catch (_) {}
    }
    if (!okHost) {
      throw new Error(`[CDN 零404硬门禁阻断] 4 条镜像均无法访问 ${repo}@${ref}/${rel}，拒绝打包失效瘦壳！`);
    }
    results.push(okHost);
  }
  return results;
}

/**
 * 构建前端文档（支持 cdn 瘦壳分离模式 与 inline 离线兜底模式）
 */
export async function buildShellHtmlDoc(options = {}) {
  const mode = options.mode === 'inline' ? 'inline' : 'cdn';
  const engineRepo = options.engineRepo || DEFAULT_ENGINE_REPO;
  const engineRef = options.engineRef || DEFAULT_ENGINE_REF;
  const cdnHosts = Array.isArray(options.cdnHosts) && options.cdnHosts.length ? options.cdnHosts : DEFAULT_CDN_HOSTS;
  const modules = Object.assign({
    autoMount: true,
    dialogueStream: true,
    stage: true,
    dialogueBox: true,
    wandSettings: true,
    audio: true,
  }, options.modules || {});

  const needCore = modules.dialogueStream !== false || modules.stage !== false || options.loadCore !== false;
  const needWand = modules.wandSettings !== false;

  if (mode === 'cdn' && !options.skipCdnCheck) {
    await verifyCdnReachable(engineRepo, engineRef, cdnHosts, needWand);
  }

  const readFile = p => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  const adapterCode = options.adapterCode ?? (options.adapterPath ? readFile(options.adapterPath) : '');
  const themeName = typeof options.theme === 'string' && options.theme.trim() ? options.theme.trim() : 'default';
  const cssCode = options.cssCode ?? (options.cssPath ? readFile(options.cssPath) : readThemeCss(themeName));
  const htmlShell = options.htmlCode ?? (options.htmlPath ? readFile(options.htmlPath) : readDefaultShellHtml());

  const configInit =
    'window.__ST_GALGAME_CONFIG__ = Object.assign({}, window.__ST_GALGAME_CONFIG__, ' +
    JSON.stringify({ modules }) + ');\n';
  const assetOverride = (typeof options.assetBaseUrl === 'string' && options.assetBaseUrl.trim())
    ? '\n(function(){ if (window.__THEATER_ADAPTER__) { window.__THEATER_ADAPTER__.defaultAssetBaseUrl = ' +
      JSON.stringify(options.assetBaseUrl.trim().replace(/\/+$/, '')) + '; } })();\n'
    : '';
  const adapterBlock = configInit + adapterCode + assetOverride;

  let loaderScript = '';
  if (mode === 'cdn') {
    const coreRel = `/gh/${engineRepo}@${engineRef}/dist/engine-core.js`;
    const wandRel = `/gh/${engineRepo}@${engineRef}/dist/wand-settings.js`;
    loaderScript = `(function () {
  var hosts = ${JSON.stringify(cdnHosts)};
  var needCore = ${JSON.stringify(needCore)};
  var needWand = ${JSON.stringify(needWand)};
  var coreRel = ${JSON.stringify(coreRel)};
  var wandRel = ${JSON.stringify(wandRel)};
  function showFail(msg) {
    try {
      var ds = document.getElementById('dialogueStream');
      if (ds && !ds.children.length) {
        var d = document.createElement('div');
        d.style.cssText = 'padding:10px 12px;color:#b82a2a;font-size:12.5px;';
        d.textContent = msg;
        ds.appendChild(d);
      }
    } catch (_) {}
  }
  function loadScript(rel, resolvedKey, idx, onDone) {
    if (idx >= hosts.length) {
      showFail('引擎加载失败：4 条 CDN 镜像均不可达（' + rel + '），请检查网络或切换离线内联版。');
      return;
    }
    var url = 'https://' + hosts[idx] + rel;
    var s = document.createElement('script');
    s.src = url;
    s.async = false;
    s.onload = function () {
      window[resolvedKey] = url;
      if (onDone) onDone();
    };
    s.onerror = function () {
      if (s.parentNode) s.parentNode.removeChild(s);
      loadScript(rel, resolvedKey, idx + 1, onDone);
    };
    document.body.appendChild(s);
  }
  if (needCore) {
    loadScript(coreRel, '__ST_ENGINE_RESOLVED_CORE_URL__', 0, function () {
      if (needWand) loadScript(wandRel, '__ST_ENGINE_RESOLVED_WAND_URL__', 0);
    });
  } else if (needWand) {
    loadScript(wandRel, '__ST_ENGINE_RESOLVED_WAND_URL__', 0);
  }
})();`;
  } else {
    const coreCode = needCore ? readFile(path.join(REPO_ROOT, 'dist', 'engine-core.js')) : '';
    const wandCode = needWand ? readFile(path.join(REPO_ROOT, 'dist', 'wand-settings.js')) : '';
    loaderScript =
      (coreCode ? 'try {\n' + coreCode + '\n} catch (__e) { console.error("[st-galgame-engine]", __e); }\n' : '') +
      (wandCode ? 'try {\n' + wandCode + '\n} catch (__w) { console.error("[st-galgame-wand]", __w); }\n' : '');
  }

  assertScriptGuardrails(adapterBlock, 'adapter_block');
  assertScriptGuardrails(loaderScript, 'engine_loader');

  // 将 adapter 独立放在 #wsTheaterAdapterScript，方便 Portal 透传时只拷贝轻量化 adapter 而无需重复拷贝大引擎
  const closeScript = '<' + '/script>';
  const combinedInlineTags =
    adapterBlock + '\n' + closeScript + '\n<script id="wsTheaterLoaderScript">\n' + loaderScript;

  let out = htmlShell
    .replace('/*__THEATER_CSS__*/', () => cssCode)
    .replace('<script id="wsTheaterScript">', '<script id="wsTheaterAdapterScript">')
    .replace('/*__THEATER_SCRIPT__*/', () => combinedInlineTags)
    .trim();

  return out;
}

export async function buildShellRegexHtml(options = {}) {
  return ensureSingleHtmlFence(await buildShellHtmlDoc(options));
}

export function readStreamingTemplateHtml() {
  return fs.readFileSync(path.join(REPO_ROOT, 'dist', 'streaming-template.html'), 'utf8').replace(/\r\n/g, '\n').trim();
}

export function readDefaultShellHtml() {
  const distPath = path.join(REPO_ROOT, 'dist', 'default-shell.html');
  const srcPath = path.join(REPO_ROOT, 'src', 'themes', 'default', 'shell.html');
  const p = fs.existsSync(distPath) ? distPath : srcPath;
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim();
}

export function readDefaultThemeCss() {
  const distPath = path.join(REPO_ROOT, 'dist', 'default-theme.css');
  const srcPath = path.join(REPO_ROOT, 'src', 'themes', 'default', 'theme.css');
  const p = fs.existsSync(distPath) ? distPath : srcPath;
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim();
}

export function readThemeCss(themeName = 'default') {
  const name = String(themeName || 'default').trim().toLowerCase();
  if (!BUILT_IN_THEMES.includes(name)) {
    throw new Error(`未知内置主题 "${themeName}"，可选主题：${BUILT_IN_THEMES.join(', ')}`);
  }
  if (name === 'default') return readDefaultThemeCss();
  const distTheme = path.join(REPO_ROOT, 'dist', 'themes', `${name}.css`);
  if (fs.existsSync(distTheme)) {
    return fs.readFileSync(distTheme, 'utf8').replace(/\r\n/g, '\n').trim();
  }
  const presetPath = path.join(REPO_ROOT, 'src', 'themes', 'presets', `${name}.css`);
  return readDefaultThemeCss() + '\n\n' + fs.readFileSync(presetPath, 'utf8').replace(/\r\n/g, '\n').trim();
}

export function readPreviewWorkbenchHtml() {
  const distPath = path.join(REPO_ROOT, 'dist', 'preview-workbench.html');
  const srcPath = path.join(REPO_ROOT, 'src', 'themes', 'default', 'preview-workbench.html');
  const p = fs.existsSync(distPath) ? distPath : srcPath;
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim();
}

/**
 * 生成可直接导入 SillyTavern 正则面板的标准 JSON 条目
 */
export function buildSillyTavernRegexJson({
  id = 'st-galgame-theater-main',
  scriptName = '[界面]小剧场与Galgame演出',
  findRegex = '/<Theater[^>]*>([\\s\\S]*?)<\\/Theater>/gi',
  replaceString,
  markdownOnly = true,
  promptOnly = false,
  runOnEdit = true,
  placement = [2],
} = {}) {
  if (!replaceString) throw new Error('buildSillyTavernRegexJson 必须提供 replaceString');
  return {
    id,
    scriptName,
    findRegex,
    replaceString,
    trimStrings: [],
    placement,
    disabled: false,
    markdownOnly,
    promptOnly,
    runOnEdit,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  };
}
