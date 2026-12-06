import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { assertScriptGuardrails, buildShellRegexHtml } from '../src/build-shell.mjs';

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
  const parsed = ctx.STGalgameEngine.parser.parseScript(
    '阳光洒在海滩上。\n[L2D: 艾琳 | 左 | 进场]\n{艾琳(开心|跳一下)} 今天海风真舒服！'
  );
  assert.equal(parsed.scriptLines.length, 2);
  assert.equal(parsed.scriptLines[1].speaker, '艾琳');
  assert.equal(parsed.scriptLines[1].emotion, '开心');
  // 真实断言 autoOutfitRules 已自动注入换装指令（不靠手传 outfit）
  const autoCue = (parsed.scriptLines[0].cues || []).find(c => c.target === '艾琳' && c.outfit === '泳装');
  assert.ok(autoCue, 'autoOutfitRules 未自动注入泳装 cue');
  // 校验 live2dUrl + backdrop name + soundKey 多卡隔离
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
  assert.equal(typeof ctx.STGalgameWand.open, 'function');
  assert.equal(typeof ctx.STGalgameWand.mount, 'function');
  assert.equal(typeof ctx.STGalgameWand.getConfig, 'function');
  assert.equal(typeof ctx.STGalgameWand.resolvePreview, 'function');
  const prev = ctx.STGalgameWand.resolvePreview({ charName: '露娜', outfitKey: '泳装', exprKey: 'happy', mediaMode: 'sprite' });
  assert.equal(prev.url, 'https://cdn.example.test/wardrobe/luna_swim_happy.png');
});

test('5. buildShellRegexHtml CDN 瘦壳编译器护栏实测', async () => {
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
  assert.ok(shell.includes('Nuroverm/st-galgame-engine@v1.0.3/dist/engine-core.js'));
  assert.ok(shell.includes('"dialogueStream":false'));
  assert.ok(shell.includes('"dialogueBox":false'));
  assert.ok(shell.length < 6000, '瘦壳体积应极小');
});

test('6. 同仓库旧 commit 缓存防劫持 & mediaBindingVersion 强制刷新实测', () => {
  const adapter = {
    id: 'cache-upgrade-test',
    storageKey: 'cache_upgrade_cfg_v1',
    mediaBindingVersion: 'assets-newsha-v2',
    defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@40a833d',
    presetCharacters: {
      角色甲: {
        sprite: 'sprites/adult/char_a.png',
        emotionSprites: { happy: 'sprites/adult/char_a.png' },
        emotionAvatars: { happy: 'avatars_expressions/base/char_a/01_happy.webp' },
      },
    },
  };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false });
  // 模拟旧版酒馆 localStorage 污染：旧图床 SHA @00dbbd4 + 旧白底表情路径
  ctx.localStorage.setItem('cache_upgrade_cfg_v1', JSON.stringify({
    assetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@00dbbd4',
    characters: {
      角色甲: {
        emotionSprites: { happy: 'expressions/base/char_a/01_happy.png' },
        emotionAvatars: { happy: 'expressions/base/char_a/01_happy.png' },
      },
    },
  }));
  vm.runInContext(coreCode, ctx);
  assert.equal(ctx.STGalgameEngine.assets.getAssetBase(), 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@40a833d');
  const asset = ctx.STGalgameEngine.assets.getCharAsset('角色甲', '开心');
  assert.equal(asset.sprite, 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@40a833d/sprites/adult/char_a.png');
  assert.equal(asset.avatar, 'https://testingcf.jsdelivr.net/gh/demo-user/demo-assets@40a833d/avatars_expressions/base/char_a/01_happy.webp');
});
