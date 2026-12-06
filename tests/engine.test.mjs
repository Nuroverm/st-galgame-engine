import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  BUILT_IN_THEMES,
  assertScriptGuardrails,
  buildShellRegexHtml,
  buildSillyTavernRegexJson,
  readThemeCss,
} from '../src/build-shell.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const coreCode = fs.readFileSync(path.join(root, 'dist/engine-core.js'), 'utf8');
const wandCode = fs.readFileSync(path.join(root, 'dist/wand-settings.js'), 'utf8');

function createHeadlessSandbox(adapter, modules) {
  const storage = new Map();
  const dummyEl = () => ({
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, setAttribute() {}, getAttribute() { return ''; }, appendChild() {}, remove() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, children: [],
  });
  const doc = {
    body: dummyEl(),
    documentElement: dummyEl(),
    head: dummyEl(),
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return dummyEl(); },
    addEventListener() {},
  };
  const win = {
    document: doc,
    location: { protocol: 'https:', href: 'https://example.test/' },
    navigator: { userAgent: 'NodeTest', platform: 'Win32', maxTouchPoints: 0 },
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k),
    },
    addEventListener() {},
    removeEventListener() {},
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: fn => setTimeout(fn, 0),
    cancelAnimationFrame: id => clearTimeout(id),
    __THEATER_ADAPTER__: adapter,
    __ST_GALGAME_CONFIG__: { modules },
  };
  win.window = win;
  win.parent = win;
  win.top = win;
  return vm.createContext(win);
}

test('1. 零单卡硬编码 & 4道编译护栏校验', () => {
  assert.ok(!/warashimori|童守|御神|六位岛神|十位青年|wushu-boy|portraits_shiba|tsj-float-toggle/i.test(coreCode), 'engine-core.js 含单卡硬编码');
  assert.ok(!/warashimori|童守|御神|六位岛神|十位青年|wushu-boy|portraits_shiba|tsj-float-toggle/i.test(wandCode), 'wand-settings.js 含单卡硬编码');
  assert.ok(!/ws_theater_sound_muted_v1/.test(coreCode), 'engine-core.js 不得硬编码旧 soundKey');
  assert.ok(!/ws-theater-assets-v1|ws-theater-assets-idb-v1/.test(wandCode), 'wand-settings.js 不得硬编码旧缓存库名');
  assertScriptGuardrails(coreCode, 'engine-core.js');
  assertScriptGuardrails(wandCode, 'wand-settings.js');
});

test('2. 全功能保留核验（弹丸V3 / 动静切换 / 差分预览 / 公开API）', () => {
  for (const key of ['btnDrv3Mode', 'btnMediaMode', 'drv3Mode', 'STGalgameEngine', 'autoOutfitRules', '__ST_ENGINE_RESOLVED_CORE_URL__']) {
    assert.ok(coreCode.includes(key), 'engine-core.js 缺失核心标识: ' + key);
  }
  for (const key of ['diffPreviewBox', 'STGalgameWand', 'resolveCanonicalGroups', 'resolveOutfitItems']) {
    assert.ok(wandCode.includes(key), 'wand-settings.js 缺失核心标识: ' + key);
  }
});

test('3. 纯 Headless 模式实测（无需小剧场、无需对话框、零DOM直接调解析/自动换装/音频隔离/Live2D接口）', () => {
  const adapter = {
    id: 'demo-rpg',
    soundKey: 'demo_rpg_sound_muted_v1',
    defaultAssetBaseUrl: 'https://cdn.example.test/assets',
    backdrops: [{ id: 'beach', name: '晴空海滩', file: 'bg/beach.jpg', keywords: ['海滩'], atmosphere: 'sea' }],
    autoOutfitRules: [{ outfit: '泳装', keywords: ['海滩', '泳池'] }],
    presetCharacters: {
      艾琳: {
        color: '#2d7ff9',
        sprite: 'sprites/erin_calm.png',
        live2dUrl: 'l2d/erin/model3.json',
        emotionSprites: { happy: 'sprites/erin_happy.png' },
        outfits: { 泳装: { sprite: 'sprites/erin_swim.png' } },
      },
    },
  };
  const ctx = createHeadlessSandbox(adapter, {
    autoMount: false,
    dialogueStream: false,
    stage: false,
    dialogueBox: false,
    wandSettings: false,
    audio: false,
  });
  vm.runInContext(coreCode, ctx);
  assert.ok(ctx.STGalgameEngine, '未暴露 window.STGalgameEngine');
  assert.equal(ctx.STGalgameEngine.version, '1.2.0');
  const parsed = ctx.STGalgameEngine.parser.parseScript(
    '阳光洒在海滩上。\n[L2D: 艾琳 | 左 | 进场]\n{艾琳(开心|跳一下)} 今天海风真舒服！'
  );
  assert.equal(parsed.scriptLines.length, 2);
  assert.equal(parsed.scriptLines[1].speaker, '艾琳');
  assert.equal(parsed.scriptLines[1].emotion, '开心');
  const autoCue = (parsed.scriptLines[0].cues || []).find(c => c.target === '艾琳' && c.outfit === '泳装');
  assert.ok(autoCue, 'autoOutfitRules 未自动注入泳装 cue');
  const asset = ctx.STGalgameEngine.assets.getCharAsset('艾琳', '开心', { outfit: autoCue.outfit });
  assert.ok(asset.sprite.includes('erin_swim.png'), '换装资产解析失败: ' + asset.sprite);
  assert.equal(asset.live2dUrl, 'https://cdn.example.test/assets/l2d/erin/model3.json');
  ctx.STGalgameEngine.stage.loadScript('阳光洒在海滩上。\n{艾琳(开心)} 你好', { renderStream: false, preload: false });
  const bg = ctx.STGalgameEngine.assets.resolveBackdrop(0);
  assert.equal(bg.id, 'beach');
  assert.equal(bg.name, '晴空海滩');
  ctx.STGalgameEngine.audio.toggleMute();
  assert.equal(ctx.localStorage.getItem('demo_rpg_sound_muted_v1'), '1');
  assert.equal(ctx.localStorage.getItem('ws_theater_sound_muted_v1'), null);
});

test('4. 独立 Wand 模式实测（不加载 engine-core，暴露 resolvePreview 并校验缓存隔离）', () => {
  const adapter = {
    id: 'wardrobe-only',
    cacheName: 'wardrobe-cache-v1',
    idbName: 'wardrobe-idb-v1',
    defaultAssetBaseUrl: 'https://cdn.example.test/wardrobe',
    wandTitle: '试衣间差分预览',
    presetCharacters: {
      露娜: {
        sprite: 'luna.png',
        outfits: { 泳装: { sprite: 'luna_swim.png', emotionSprites: { happy: 'luna_swim_happy.png' } } }
      }
    },
  };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false, wandSettings: true });
  vm.runInContext(wandCode, ctx);
  assert.ok(ctx.STGalgameWand, '未暴露 window.STGalgameWand');
  assert.equal(ctx.STGalgameWand.version, '1.2.0');
  assert.equal(typeof ctx.STGalgameWand.open, 'function');
  assert.equal(typeof ctx.STGalgameWand.mount, 'function');
  assert.equal(typeof ctx.STGalgameWand.getConfig, 'function');
  assert.equal(typeof ctx.STGalgameWand.resolvePreview, 'function');
  const prev = ctx.STGalgameWand.resolvePreview({ charName: '露娜', outfitKey: '泳装', exprKey: 'happy', mediaMode: 'sprite' });
  assert.equal(prev.url, 'https://cdn.example.test/wardrobe/luna_swim_happy.png');
});

test('5. buildShellRegexHtml & buildSillyTavernRegexJson 护栏实测', async () => {
  const shell = await buildShellRegexHtml({
    mode: 'cdn',
    skipCdnCheck: true,
    modules: { dialogueStream: false, stage: true, dialogueBox: false, wandSettings: true },
    adapterCode: "window.__THEATER_ADAPTER__ = { id: 'custom-card', presetCharacters: {} };",
    cssCode: 'body { margin: 0; }',
    htmlCode: '<!DOCTYPE html><html><head><style id="wsTheaterStyle">/*__THEATER_CSS__*/</style></head><body><div id="galStage"></div><script id="wsTheaterScript">/*__THEATER_SCRIPT__*/</script></body></html>',
  });
  assert.ok(shell.startsWith('```html\n<!DOCTYPE html>'));
  assert.ok(shell.endsWith('</html>\n```'));
  assert.ok(shell.includes('Nuroverm/st-galgame-engine@v1.2.0/dist/engine-core.js'));
  assert.ok(shell.includes('"dialogueStream":false'));
  assert.ok(shell.includes('"dialogueBox":false'));
  assert.ok(shell.length < 6000, '瘦壳体积应极小');
  const regexJson = buildSillyTavernRegexJson({ replaceString: shell });
  assert.equal(regexJson.markdownOnly, true);
  assert.equal(regexJson.replaceString, shell);
});

test('6. engine-core 同仓库旧 commit 缓存防劫持 & mediaBindingVersion 强制刷新实测', () => {
  const adapter = {
    id: 'cache-upgrade-test',
    storageKey: 'cache_upgrade_cfg_v1',
    mediaBindingVersion: 'assets-newsha-v2',
    defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@648d2bc',
    presetCharacters: {
      角色甲: {
        sprite: 'sprites/adult/char_a.png',
        emotionSprites: { happy: 'expressions/base/char_a/01_happy.png' },
        emotionAvatars: { happy: 'avatars_expressions/base/char_a/01_happy.webp' },
      },
    },
  };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false });
  ctx.localStorage.setItem('cache_upgrade_cfg_v1', JSON.stringify({
    assetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@00dbbd4',
    characters: {
      角色甲: {
        emotionSprites: { happy: 'old/bad_opaque.png' },
        emotionAvatars: { happy: 'old/bad_avatar.png' },
      },
    },
  }));
  vm.runInContext(coreCode, ctx);
  assert.equal(ctx.STGalgameEngine.assets.getAssetBase(), 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@648d2bc');
  const asset = ctx.STGalgameEngine.assets.getCharAsset('角色甲', '开心');
  assert.equal(asset.sprite, 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@648d2bc/expressions/base/char_a/01_happy.png');
  assert.equal(asset.avatar, 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@648d2bc/avatars_expressions/base/char_a/01_happy.webp');
});

test('7. wand-settings 独立模式同仓库旧 SHA 自动升级 & mediaBindingVersion 同步实测', () => {
  const adapter = {
    id: 'wand-upgrade-test',
    storageKey: 'wand_upgrade_cfg_v1',
    mediaBindingVersion: 'wand-assets-v2',
    defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@648d2bc',
    presetCharacters: {
      角色乙: {
        sprite: 'sprites/char_b.png',
        emotionVideos: { happy: 'dynamic_expressions/base/char_b/01_happy.webm' },
      },
    },
  };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false, wandSettings: true });
  ctx.localStorage.setItem('wand_upgrade_cfg_v1', JSON.stringify({
    mediaBindingVersion: 'wand-assets-v1',
    assetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@40a833d',
    characters: {
      角色乙: {
        scale: 1.15,
        emotionVideos: { happy: 'dynamic/char_b_breath_alpha.webm' },
      },
    },
  }));
  vm.runInContext(wandCode, ctx);
  const cfg = ctx.STGalgameWand.getConfig();
  assert.equal(cfg.assetBaseUrl, 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@648d2bc');
  assert.equal(cfg.mediaBindingVersion, 'wand-assets-v2');
  assert.equal(cfg.characters['角色乙'].emotionVideos.happy, 'dynamic_expressions/base/char_b/01_happy.webm');
  assert.equal(cfg.characters['角色乙'].scale, 1.15, '应保留用户自定义缩放系数');
});

test('8. CLI init + build + --regex-json 端到端实测', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-galgame-cli-'));
  try {
    const cli = path.join(root, 'bin', 'st-galgame-engine.mjs');
    execFileSync(process.execPath, [cli, 'init', tmpDir, '--preset', 'stage-only'], { stdio: 'pipe' });
    assert.ok(fs.existsSync(path.join(tmpDir, 'adapter.js')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'assets-manifest.json')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'skin.html')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'skin.css')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'preview.html')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'preview-stage.html')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'worldbook-theater-rules.md')));

    const shellOut = path.join(tmpDir, 'dist', 'shell.html');
    const streamOut = path.join(tmpDir, 'dist', 'streaming.html');
    const regexOut = path.join(tmpDir, 'dist', 'regex.json');
    const previewOut = path.join(tmpDir, 'dist', 'preview-built.html');
    // 故意省略 --html 与 --css，实测原生默认模板零手写直出 + 预览工作台生成！
    execFileSync(
      process.execPath,
      [
        cli, 'build',
        '--adapter', path.join(tmpDir, 'adapter.js'),
        '--out', shellOut,
        '--streaming-out', streamOut,
        '--regex-json', regexOut,
        '--preview-out', previewOut,
        '--skip-cdn-check',
      ],
      { stdio: 'pipe' }
    );
    const shell = fs.readFileSync(shellOut, 'utf8').trim();
    assert.ok(shell.startsWith('```html\n<!DOCTYPE html>'));
    assert.ok(shell.endsWith('</html>\n```'));
    assert.ok(shell.includes('ZONE A — AI RESTYLE & THEME TOKENS'), '未自动注入原生默认模板 CSS');
    assert.ok(fs.existsSync(previewOut), '未生成预览工作台 HTML');
    const regexObj = JSON.parse(fs.readFileSync(regexOut, 'utf8'));
    assert.equal(regexObj.markdownOnly, true);
    assert.ok(regexObj.replaceString.includes('Nuroverm/st-galgame-engine@v1.2.0/dist/engine-core.js'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('9. 开源通用 Agent Skill 合规性与零隐私/零单卡泄漏门禁', () => {
  const skillRoot = path.join(root, 'skills', 'st-galgame-engine');
  const skillMd = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
  assert.match(skillMd, /^---\r?\nname:\s*st-galgame-engine\r?\ndescription:/, 'SKILL.md 缺少合法 YAML frontmatter');

  // 验证 SKILL.md 里所有相对路径链接全部真实存在
  const relLinks = [...skillMd.matchAll(/\]\(\.\/([^)#]+)\)/g)].map(m => m[1]);
  assert.ok(relLinks.length >= 6, 'SKILL.md 应链接到 references/ 与 scripts/ 下的辅助文档');
  for (const rel of relLinks) {
    assert.ok(fs.existsSync(path.join(skillRoot, rel)), `SKILL.md 断链: ./${rel}`);
  }

  // 全仓扫描 skills/、docs/、bin/、README.md，严禁泄露个人路径或特定私有角色卡信息
  const leakPat = /童守|warashimori|wushu|御神鉴|阳太|C:\\Users|\/Users\/zheng|Cardwright|st-galgame-theater-v2/i;
  const checkFiles = [
    path.join(root, 'README.md'),
    path.join(root, 'CHANGELOG.md'),
    path.join(root, 'CONTRIBUTING.md'),
    path.join(root, 'bin', 'st-galgame-engine.mjs'),
  ];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(md|html|js|mjs|css|py|json|txt)$/i.test(ent.name)) checkFiles.push(full);
    }
  };
  walk(skillRoot);
  walk(path.join(root, 'docs'));
  walk(path.join(root, 'src', 'themes'));
  walk(path.join(root, 'dist', 'themes'));
  for (const f of checkFiles) {
    const content = fs.readFileSync(f, 'utf8');
    const hit = content.match(leakPat);
    assert.equal(hit, null, `开源文件含私有/单卡泄露 [${path.relative(root, f)}]: ${hit?.[0]}`);
  }
});

test('10. 6 套内置成品风格模板（dist/themes/*.css + CLI themes / init --theme / build --theme）端到端实测', () => {
  assert.deepEqual(BUILT_IN_THEMES, ['default', 'cyberpunk', 'washi', 'retro-rpg', 'cinema', 'frosted-glass']);

  const presetSignatures = {
    default: 'ZONE A — AI RESTYLE & THEME TOKENS',
    cyberpunk: 'clip-path',
    washi: '#b83c24',
    'retro-rpg': 'repeating-linear-gradient',
    cinema: '35mm',
    'frosted-glass': 'Theme Preset: frosted-glass',
  };

  for (const name of BUILT_IN_THEMES) {
    const distFile = path.join(root, 'dist', 'themes', `${name}.css`);
    assert.ok(fs.existsSync(distFile), `缺失编译产物 dist/themes/${name}.css`);
    const css = fs.readFileSync(distFile, 'utf8');
    assert.ok(css.includes('ZONE A — AI RESTYLE & THEME TOKENS'), `${name}.css 缺少主模板 ZONE A`);
    assert.ok(css.includes('max-height: 500px'), `${name}.css 缺少矮横屏防切头安全契约`);
    assert.ok(css.toLowerCase().includes(presetSignatures[name].toLowerCase()), `${name}.css 缺少主题特征样式: ${presetSignatures[name]}`);
    assert.equal(readThemeCss(name).trim(), css.trim(), `readThemeCss('${name}') 与 dist/themes/${name}.css 不一致`);
  }

  const cli = path.join(root, 'bin', 'st-galgame-engine.mjs');
  const themesOut = execFileSync(process.execPath, [cli, 'themes'], { encoding: 'utf8' });
  for (const name of BUILT_IN_THEMES) {
    assert.ok(themesOut.includes(name), `CLI themes 输出缺少主题名: ${name}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-galgame-theme-'));
  try {
    execFileSync(process.execPath, [cli, 'init', tmpDir, '--preset', 'full', '--theme', 'cyberpunk'], { stdio: 'pipe' });
    const initCss = fs.readFileSync(path.join(tmpDir, 'skin.css'), 'utf8');
    assert.ok(initCss.includes('clip-path'), 'init --theme cyberpunk 未写入赛博主题 CSS');

    const retroShellOut = path.join(tmpDir, 'dist', 'retro-shell.html');
    execFileSync(
      process.execPath,
      [
        cli, 'build',
        '--adapter', path.join(tmpDir, 'adapter.js'),
        '--theme', 'retro-rpg',
        '--out', retroShellOut,
        '--skip-cdn-check',
      ],
      { stdio: 'pipe' }
    );
    const retroShell = fs.readFileSync(retroShellOut, 'utf8').trim();
    assert.ok(retroShell.startsWith('```html\n<!DOCTYPE html>'));
    assert.ok(retroShell.endsWith('</html>\n```'));
    assert.ok(retroShell.includes('repeating-linear-gradient'), 'build --theme retro-rpg 未注入复古主题 CSS');
    assert.ok(retroShell.includes('max-height: 500px'), 'build --theme retro-rpg 丢失手机矮横屏安全契约');

    // 验证 dist/preview-workbench.html 支持直接双击打开（自动命中 09 示例页 + file:// postMessage 换肤桥）
    const wbHtml = fs.readFileSync(path.join(root, 'dist', 'preview-workbench.html'), 'utf8');
    assert.ok(wbHtml.includes('../docs/examples/09-native-default-template.html'), 'preview-workbench.html 缺少 dist 直接打开时的默认示例页回退');
    assert.ok(wbHtml.includes('st-galgame-wb-theme'), 'preview-workbench.html 缺少 file:// postMessage 换肤桥接');
    assert.ok(coreCode.includes('st-galgame-wb-theme'), 'engine-core.js 缺少 file:// postMessage 换肤接收器');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('11. 远程可编辑 assets-manifest.json 在线热更新实测（engine-core + wand-settings + 断网优雅降级）', async () => {
  const remoteManifest = {
    schemaVersion: 1,
    mediaBindingVersion: 'hotfix-2026-12-07-v2',
    assetBaseUrl: 'https://assets.example.test/v2',
    backdrops: [
      { id: 'shrine', name: '夏日祭典神社', file: 'bg/shrine_night.jpg', keywords: ['祭典', '神社'], atmosphere: 'indoor' }
    ],
    autoOutfitRules: [{ outfit: '祭典服', keywords: ['祭典', '烟花'] }],
    characters: {
      艾琳: {
        sprite: 'sprites/erin_v2.png',
        emotionSprites: { happy: 'expr/erin_happy_v2.png' },
        outfits: { 祭典服: { sprite: 'outfits/erin_festival.png', emotionSprites: { happy: 'expr/erin_fest_happy.png' } } }
      },
      新角色: {
        color: '#e67e22',
        scale: 0.95,
        sprite: 'sprites/newbie.png'
      }
    }
  };

  // A) engine-core 远程热更新（保留用户自定义 scale，热更新图床基址/新换装/新角色/背景）
  const adapter = {
    id: 'manifest-hot-test',
    storageKey: 'manifest_hot_cfg_v1',
    assetManifestUrl: 'https://assets.example.test/assets-manifest.json',
    defaultAssetBaseUrl: 'https://assets.example.test/v1',
    backdrops: [{ id: 'old', name: '旧街道', file: 'bg/old.jpg', keywords: ['街道'] }],
    presetCharacters: { 艾琳: { sprite: 'sprites/erin_v1.png', scale: 1.0 } }
  };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false });
  ctx.localStorage.setItem('manifest_hot_cfg_v1', JSON.stringify({
    assetBaseUrl: 'https://assets.example.test/v1',
    characters: { 艾琳: { scale: 1.18, offsetY: 12 } }
  }));
  ctx.fetch = async (url) => {
    assert.ok(String(url).startsWith('https://assets.example.test/assets-manifest.json'));
    return { ok: true, status: 200, json: async () => remoteManifest };
  };
  vm.runInContext(coreCode, ctx);
  let firedEvent = null;
  ctx.STGalgameEngine.on('manifestUpdated', (d) => { firedEvent = d; });
  const syncRes = await ctx.STGalgameEngine.assets.syncManifest();
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.version, 'hotfix-2026-12-07-v2');
  assert.equal(ctx.STGalgameEngine.assets.getAssetBase(), 'https://assets.example.test/v2');
  assert.ok(firedEvent && firedEvent.version === 'hotfix-2026-12-07-v2', '未触发 manifestUpdated 事件');
  const erinFest = ctx.STGalgameEngine.assets.getCharAsset('艾琳', '开心', { outfit: '祭典服' });
  assert.equal(erinFest.sprite, 'https://assets.example.test/v2/expr/erin_fest_happy.png');
  assert.equal(ctx.STGalgameEngine.prefs.getConfig().characters['艾琳'].scale, 1.18, '热更新不得覆盖用户自定义 scale');
  const newbie = ctx.STGalgameEngine.assets.getCharAsset('新角色', '平静');
  assert.equal(newbie.sprite, 'https://assets.example.test/v2/sprites/newbie.png');
  ctx.STGalgameEngine.stage.loadScript('今晚去神社逛祭典。', { renderStream: false, preload: false });
  assert.equal(ctx.STGalgameEngine.assets.resolveBackdrop(0).id, 'shrine');

  // B) 断网/异常时优雅降级，不报错不破坏现有配置
  ctx.fetch = async () => { throw new Error('offline'); };
  const failRes = await ctx.STGalgameEngine.assets.syncManifest();
  assert.equal(failRes.ok, false);
  assert.equal(ctx.STGalgameEngine.assets.getAssetBase(), 'https://assets.example.test/v2');

  // C) 独立 wand-settings.js 模式热更新实测
  const wAdapter = {
    id: 'wand-manifest-test',
    storageKey: 'wand_manifest_cfg_v1',
    assetManifestUrl: 'https://assets.example.test/assets-manifest.json',
    defaultAssetBaseUrl: 'https://assets.example.test/v1',
    presetCharacters: { 艾琳: { sprite: 'sprites/erin_v1.png' } }
  };
  const wCtx = createHeadlessSandbox(wAdapter, { autoMount: false, wandSettings: true });
  wCtx.fetch = async () => ({ ok: true, status: 200, json: async () => remoteManifest });
  vm.runInContext(wandCode, wCtx);
  const wSync = await wCtx.STGalgameWand.syncManifest();
  assert.equal(wSync.ok, true);
  const prev = wCtx.STGalgameWand.resolvePreview({ charName: '艾琳', outfitKey: '祭典服', exprKey: 'happy', mediaMode: 'sprite' });
  assert.equal(prev.url, 'https://assets.example.test/v2/expr/erin_fest_happy.png');
});
