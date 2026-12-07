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
import { setAssetLinkInManifest } from '../src/shared/manifest.js';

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

test('Unmounted embedded stage closes before opening a portal', () => {
  const ctx = createHeadlessSandbox({ id: 'embedded-to-portal' }, { autoMount: false });
  const mounted = [];
  const host = { appendChild(el) { mounted.push(el); el.parentNode = this; }, removeChild(el) { mounted.splice(mounted.indexOf(el), 1); } };
  const stage = Object.assign(ctx.document.createElement('div'), { style: {}, parentNode: null });
  ctx.document.getElementById = id => id === 'galStage' ? stage : null;
  const listeners = new Map();
  const body = { style: { overflow: '' }, children: [], appendChild(el) { this.children.push(el); el.parentNode = this; }, removeChild(el) { this.children.splice(this.children.indexOf(el), 1); el.parentNode = null; } };
  const makeNode = () => ({ style: {}, setAttribute() {}, addEventListener(type, fn) { this[type] = fn; }, appendChild(el) { this.children = [el]; el.parentNode = this; } });
  ctx.parent = {
    parent: null, innerWidth: 1200, innerHeight: 800,
    document: { body, createElement: tag => makeNode(), getElementById: () => null },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: type => listeners.delete(type),
  };
  ctx.parent.parent = ctx.parent;
  stage.parentNode = host;
  host.appendChild(stage);
  vm.runInContext(coreCode, ctx);
  const engine = ctx.STGalgameEngine;
  engine.stage.loadScript('{林海(平静)}你好', { renderStream: false, preload: false });
  const seen = [];
  engine.on('stageClose', () => seen.push(engine.stage.getState().isOpen));
  assert.equal(engine.stage.mountInto(host, { skipPreload: true }), true);
  assert.equal(engine.stage.getState().isOpen, true);
  assert.equal(engine.stage.open(), true);
  assert.equal(engine.stage.getState().isOpen, true);
  engine.stage.close();
  assert.deepEqual(seen, [false, false]);
});

test('CLI preview write contract defaults read-only and patches one fixed-root manifest field', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-galgame-preview-write-'));
  const manifestPath = path.join(tmpDir, 'assets-manifest.json');
  const privatePath = path.join(tmpDir, 'private.json');
  fs.writeFileSync(manifestPath, JSON.stringify({ schemaVersion: 1, characters: { 林海: { sprite: 'old.png', outfits: { 泳装: { sprite: 'swim.png' } } } } }));
  fs.writeFileSync(privatePath, '{"keep":true}');
  const cli = path.join(root, 'bin', 'st-galgame-engine.mjs');
  let port = 43327;
  const server = async (...args) => {
    const child = (await import('node:child_process')).spawn(process.execPath, [cli, ...args], { stdio: 'ignore' });
    for (let n = 0; n < 100; n++) {
      try { await fetch('http://127.0.0.1:' + port + '/'); break; } catch { await new Promise(resolve => setTimeout(resolve, 20)); }
    }
    return child;
  };
  try {
    const readOnly = await server('preview', tmpDir, '--port', '43327');
    try {
      const denied = await fetch('http://127.0.0.1:43327/__st_local_manifest', {
        method: 'PATCH', headers: { Origin: 'http://127.0.0.1:43327', 'Content-Type': 'application/json' }, body: JSON.stringify({ charName: '林海', formKey: '少年态', outfitKey: 'default', exprKey: 'breath', mediaMode: 'sprite', newUrl: 'blocked.png' })
      });
      assert.equal(denied.status, 405);
    } finally { readOnly.kill(); }
    port = 43328;
    const writable = await server('preview', tmpDir, '--port', String(port), '--allow-manifest-write');
    try {
      const patch = { charName: '林海', formKey: '少年态', outfitKey: 'default', exprKey: 'breath', mediaMode: 'sprite', newUrl: 'new.png' };
      const saved = await fetch('http://127.0.0.1:' + port + '/__st_local_manifest', {
        method: 'PATCH', headers: { Origin: 'http://127.0.0.1:' + port, 'Content-Type': 'application/json' }, body: JSON.stringify(patch)
      });
      assert.equal(saved.status, 200);
      const result = await saved.json();
      assert.equal(result.manifest.characters.林海.sprite, 'new.png');
      assert.equal(result.manifest.characters.林海.outfits.泳装.sprite, 'swim.png');
      const wholeFilePut = await fetch('http://127.0.0.1:' + port + '/__st_local_manifest?path=private.json', {
        method: 'PUT', headers: { Origin: 'http://127.0.0.1:' + port, 'Content-Type': 'application/json' }, body: '{}'
      });
      assert.equal(wholeFilePut.status, 405);
      assert.equal(fs.readFileSync(privatePath, 'utf8'), '{"keep":true}');
    } finally { writable.kill(); }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Portal lifecycle reports actual mount and closes exactly once', () => {
  const ctx = createHeadlessSandbox({ id: 'portal-lifecycle' }, { autoMount: false });
  const listeners = new Map();
  const elements = [];
  const makeNode = () => ({
    style: {}, children: [], setAttribute() {}, addEventListener(type, cb) { this[type] = cb; },
    appendChild(el) { this.children.push(el); el.parentNode = this; },
    removeChild(el) { this.children = this.children.filter(child => child !== el); el.parentNode = null; },
  });
  const body = makeNode();
  body.style.overflow = 'scroll';
  const host = {
    document: {
      body, getElementById: id => elements.find(el => el.id === id && el.parentNode) || null,
      createElement() { const el = makeNode(); elements.push(el); return el; },
    },
    addEventListener: (type, cb) => listeners.set(type, cb),
    removeEventListener: type => listeners.delete(type),
  };
  host.parent = host;
  ctx.parent = host;
  vm.runInContext(coreCode, ctx);
  const engine = ctx.STGalgameEngine;
  engine.stage.loadScript('{林海(平静)}你好', { renderStream: false, preload: false });
  const seen = [];
  engine.on('stageOpen', () => seen.push(engine.stage.getState().isOpen));
  engine.on('stageClose', () => seen.push(engine.stage.getState().isOpen));
  assert.equal(engine.stage.open(), true);
  assert.equal(body.children.length, 1);
  assert.equal(body.style.overflow, 'hidden');
  engine.stage.close();
  engine.stage.close();
  assert.equal(body.children.length, 0);
  assert.equal(body.style.overflow, 'scroll');
  assert.equal(listeners.size, 0);
  assert.equal(engine.stage.open(), true);
  const root = body.children[0];
  root.click({ target: root });
  assert.deepEqual(seen, [true, false, true, false]);
});

test('Four-actor focus change does not read animation state before initialization', async () => {
  const ctx = createHeadlessSandbox({ id: 'four-actor-focus' }, { autoMount: false, dialogueBox: false });
  const makeNode = () => {
    const style = { setProperty() {}, removeProperty() {} };
    return {
      style, dataset: {}, children: [], classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      appendChild(el) { this.children.push(el); el.parentNode = this; },
      remove() { if (this.parentNode?.children) this.parentNode.children = this.parentNode.children.filter(child => child !== this); },
      setAttribute() {}, addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    };
  };
  const stage = makeNode();
  stage.clientWidth = 1280;
  stage.clientHeight = 720;
  const sprites = makeNode();
  ctx.document.createElement = makeNode;
  ctx.document.getElementById = id => ({ galStage: stage, galSpritesHost: sprites }[id] || null);
  ctx.document.querySelector = () => null;
  vm.runInContext(coreCode, ctx);
  const engine = ctx.STGalgameEngine;
  engine.stage.loadScript('{甲(平静)}第一句\n{乙(平静)}第二句\n{丙(平静)}第三句\n{丁(平静)}第四句', { renderStream: false, preload: false });
  assert.equal(engine.stage.mountInto(ctx.document.body, { skipPreload: true }), true);
  let unhandled;
  const capture = reason => { unhandled = reason; };
  process.on('unhandledRejection', capture);
  try {
    for (let index = 1; index < 4; index++) {
      engine.stage.showLine(index);
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(unhandled, undefined, String(unhandled));
  } finally {
    process.removeListener('unhandledRejection', capture);
    engine.stage.close();
  }
});

test('Reopening and replacing a script cancels pending stage starts', () => {
  const ctx = createHeadlessSandbox({
    id: 'preload-cancel', defaultAssetBaseUrl: 'https://example.test/assets',
    backdrops: [{ id: 'room', name: '室内', file: 'room.png', keywords: ['室内'] }],
  }, { autoMount: false, dialogueBox: false });
  ctx.Image = class { addEventListener() {} };
  const stage = ctx.document.createElement('div');
  const overlay = ctx.document.createElement('div');
  ctx.document.getElementById = id => ({ galStage: stage, galPreloadOverlay: overlay }[id] || null);
  let serial = 0;
  const pending = new Map();
  ctx.setTimeout = (fn, delay) => { pending.set(++serial, { fn, delay }); return serial; };
  ctx.clearTimeout = id => pending.delete(id);
  vm.runInContext(coreCode, ctx);
  const engine = ctx.STGalgameEngine;
  engine.prefs.set({ localCache: false });
  const load = text => engine.stage.loadScript(text, { renderStream: false, preload: false });
  load('{林海(平静)}第一场');
  let steps = 0;
  engine.on('step', () => steps++);
  const openingTimers = () => [...pending.values()].filter(timer => timer.delay === 15000);
  engine.stage.mountInto(ctx.document.body);
  assert.equal(openingTimers().length, 1);
  engine.stage.mountInto(ctx.document.body);
  assert.equal(openingTimers().length, 1);
  load('{林海(平静)}第二场');
  assert.equal(openingTimers().length, 0);
  assert.equal(engine.stage.getState().isOpen, false);
  assert.equal(steps, 0);
});

test('Asset redraw preserves pending step animation during slow model load', async () => {
  const ctx = createHeadlessSandbox({ id: 'slow-model-redraw' }, { autoMount: false, dialogueBox: false });
  const stage = ctx.document.createElement('div');
  const sprites = ctx.document.createElement('div');
  let loadModel;
  const model = { destroy() {}, focus() {}, motion() {} };
  ctx.PIXI = {
    Application: class { constructor() { this.stage = { sortableChildren: false, children: [], addChild() {}, removeChild() {} }; this.renderer = { resize() {} }; } destroy() {} },
    Ticker: {},
    live2d: { Live2DModel: { registerTicker() {}, from: () => new Promise(resolve => { loadModel = () => resolve(model); }) } },
  };
  ctx.PIXI.live2d.Live2DModel.from = url => new Promise(resolve => { loadModel = () => resolve(model); });
  ctx.document.getElementById = id => ({ galStage: stage, galSpritesHost: sprites }[id] || null);
  ctx.document.querySelector = () => null;
  vm.runInContext(coreCode, ctx);
  const engine = ctx.STGalgameEngine;
  engine.stage.loadScript('{林海(平静)}你好', { renderStream: false, preload: false });
  engine.prefs.get();
  engine.assets.applyManifest({ characters: { 林海: { sprite: 'https://assets.example/sprite.png', live2dUrl: 'https://assets.example/model.json' } } }, { persist: false });
  engine.stage.mountInto(ctx.document.body, { skipPreload: true });
  engine.assets.applyManifest({ characters: { 林海: { sprite: 'new.png' } } }, { persist: false });
  await new Promise(resolve => setImmediate(resolve));
  loadModel();
  engine.stage.close();
});

test('Updating assets does not replay the current step', () => {
  const ctx = createHeadlessSandbox({ id: 'asset-redraw' }, { autoMount: false, dialogueBox: false });
  const stage = ctx.document.createElement('div');
  stage.focus = () => {};
  ctx.document.getElementById = id => id === 'galStage' ? stage : null;
  vm.runInContext(coreCode, ctx);
  const engine = ctx.STGalgameEngine;
  engine.stage.loadScript('[VOICE: hello]\n{林海(平静)}你好', { renderStream: false, preload: false });
  let steps = 0;
  let voices = 0;
  engine.on('step', () => steps++);
  engine.on('voice', () => voices++);
  assert.equal(engine.stage.mountInto(ctx.document.body, { skipPreload: true }), true);
  assert.deepEqual([steps, voices], [1, 1]);
  assert.equal(engine.assets.applyManifest({ characters: { 林海: { sprite: 'new.png' } } }, { persist: false }).ok, true);
  assert.deepEqual([steps, voices], [1, 1]);
  engine.stage.close();
  assert.equal(engine.stage.mountInto(ctx.document.body, { skipPreload: true }), true);
  const stepsBeforeRedraw = steps;
  engine.assets.applyManifest({ characters: { 林海: { sprite: 'next.png' } } }, { persist: false });
  assert.equal(steps, stepsBeforeRedraw, '切换静态立绘不得在素材重绘中重放台词事件');
  engine.stage.close();
});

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
  assert.equal(ctx.STGalgameEngine.version, '1.3.1');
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
  assert.equal(ctx.STGalgameWand.version, '1.3.1');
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
  assert.ok(shell.includes('Nuroverm/st-galgame-engine@v1.3.1/dist/engine-core.js'));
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
    assert.ok(regexObj.replaceString.includes('Nuroverm/st-galgame-engine@v1.3.1/dist/engine-core.js'));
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
  walk(path.join(root, 'src', 'shared'));
  walk(path.join(root, 'src', 'core'));
  walk(path.join(root, 'src', 'themes'));
  walk(path.join(root, 'dist', 'themes'));
  walk(path.join(root, 'schemas'));
  walk(path.join(root, 'types'));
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
    assert.equal(readThemeCss(name).trim(), css.replace(/\r\n/g, '\n').trim(), `readThemeCss('${name}') 与 dist/themes/${name}.css 不一致`);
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

test('12. 超时断路 (AbortController) + 最快镜像记忆 (Sticky Mirror) + ETag 304 增量热更新实测', async () => {
  const adapter = {
    id: 'net-resilience-test',
    storageKey: 'net_res_cfg_v1',
    assetManifestUrl: 'https://testingcf.jsdelivr.net/gh/demo-org/demo-assets@abc1234/assets-manifest.json',
    defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-org/demo-assets@abc1234',
    presetCharacters: { 艾琳: { sprite: 'sprites/erin.png' } }
  };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false });
  ctx.AbortController = AbortController;
  const seenUrls = [];
  const seenHeaders = [];
  ctx.fetch = async (url, opts) => {
    seenUrls.push(String(url));
    seenHeaders.push((opts && opts.headers) || {});
    // 第1条镜像 testingcf 故意超时挂起，验证 AbortController 快速断路并切 fastly
    if (String(url).includes('testingcf.jsdelivr.net')) {
      return new Promise((_, reject) => {
        if (opts && opts.signal) {
          opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }
      });
    }
    if (opts && opts.headers && opts.headers['If-None-Match'] === '"etag-v1"') {
      return { ok: false, status: 304, headers: { get: () => '"etag-v1"' } };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === 'etag' ? '"etag-v1"' : '') },
      json: async () => ({
        mediaBindingVersion: 'v-etag-1',
        assetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-org/demo-assets@def5678',
        characters: { 艾琳: { sprite: 'sprites/erin_new.png' } }
      })
    };
  };
  vm.runInContext(coreCode, ctx);

  // 首次同步：testingcf 60ms 超时断路 -> fastly 命中并记录最快镜像 + 记住 ETag
  const r1 = await ctx.STGalgameEngine.assets.syncManifest(undefined, { timeoutMs: 60 });
  assert.equal(r1.ok, true);
  assert.equal(r1.notModified, false);
  assert.ok(r1.sourceUrl.includes('fastly.jsdelivr.net'), '应自动切到 fastly 镜像');
  assert.equal(ctx.__ST_GALGAME_FAST_MIRROR__, 'fastly.jsdelivr.net', '应记住本会话最快镜像');
  assert.ok(ctx.STGalgameEngine.assets.resolveUrl('sprites/a.png').startsWith('https://fastly.jsdelivr.net/'), 'resolveUrl 应优先使用最快镜像');
  assert.ok(ctx.STGalgameEngine.assets.getCharAsset('艾琳', '平静').sprite.startsWith('https://fastly.jsdelivr.net/'), '内部 getCharAsset 应命中 Sticky Mirror');

  // 模拟页面刷新：重新加载 engine-core，验证 localStorage 持久化保留了 manifestEtag / assetManifestUrl 且不被静态旧预设回滚
  const persistedRaw = ctx.localStorage.getItem('net_res_cfg_v1');
  const persistedObj = JSON.parse(persistedRaw);
  assert.equal(persistedObj.manifestEtag, '"etag-v1"', 'saveSharedConfig 必须持久化 manifestEtag');
  assert.equal(persistedObj.manifestVersion, 'v-etag-1', 'saveSharedConfig 必须持久化 manifestVersion');
  const ctxReload = createHeadlessSandbox({
    id: 'net-resilience-test',
    storageKey: 'net_res_cfg_v1',
    mediaBindingVersion: 'old-static-v0',
    assetManifestUrl: 'https://testingcf.jsdelivr.net/gh/demo-org/demo-assets@abc1234/assets-manifest.json',
    defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-org/demo-assets@abc1234',
    backdrops: [{ id: 'b1', file: 'bg/b1.jpg', keywords: ['街道'] }],
    presetCharacters: { 艾琳: { sprite: 'sprites/erin_old.png' } }
  }, { autoMount: false });
  ctxReload.localStorage.setItem('net_res_cfg_v1', persistedRaw);
  ctxReload.__ST_GALGAME_FAST_MIRROR__ = 'fastly.jsdelivr.net';
  ctxReload.AbortController = AbortController;
  ctxReload.fetch = ctx.fetch;
  vm.runInContext(coreCode, ctxReload);
  assert.equal(ctxReload.STGalgameEngine.assets.getAssetBase(), 'https://testingcf.jsdelivr.net/gh/demo-org/demo-assets@def5678', '刷新后不得被静态旧卡 base 回滚');
  assert.ok(ctxReload.STGalgameEngine.assets.getCharAsset('艾琳', '平静').sprite.includes('erin_new.png'), '刷新后不得被静态旧预设回滚角色贴图');
  ctxReload.STGalgameEngine.stage.loadScript('走在街道上。', { renderStream: false, preload: false });
  assert.ok(ctxReload.STGalgameEngine.assets.resolveBackdrop(0).url.startsWith('https://fastly.jsdelivr.net/'), 'resolveBackdrop 应命中 Sticky Mirror');

  // 刷新后二次同步：直接优先命中 fastly 并带持久化的 If-None-Match -> 304 Not Modified 零重绘跳过
  seenUrls.length = 0;
  const r2 = await ctxReload.STGalgameEngine.assets.syncManifest(undefined, { timeoutMs: 60 });
  assert.equal(r2.ok, true);
  assert.equal(r2.notModified, true);
  assert.ok(seenUrls[0].includes('fastly.jsdelivr.net'), '二次同步应直接跳过慢节点命中 fastly');
  assert.equal(seenHeaders[seenHeaders.length - 1]['If-None-Match'], '"etag-v1"');

  // 换新 URL 时不得携带旧 URL 的 ETag
  seenHeaders.length = 0;
  await ctxReload.STGalgameEngine.assets.syncManifest('https://fastly.jsdelivr.net/gh/demo-org/other-assets@zzz/assets-manifest.json', { timeoutMs: 60 });
  assert.equal(seenHeaders[seenHeaders.length - 1]['If-None-Match'], undefined, '新清单 URL 不得复用旧 URL 的 ETag');

  // wand-settings resolvePreview 同样命中 Sticky Fastest Mirror
  const wCtx = createHeadlessSandbox({
    id: 'wand-sticky-test',
    defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/demo-org/demo-assets@abc1234',
    presetCharacters: { 露娜: { sprite: 'sprites/luna.png' } }
  }, { autoMount: false, wandSettings: true });
  wCtx.__ST_GALGAME_FAST_MIRROR__ = 'gcore.jsdelivr.net';
  vm.runInContext(wandCode, wCtx);
  assert.ok(wCtx.STGalgameWand.resolvePreview({ charName: '露娜', mediaMode: 'sprite' }).url.startsWith('https://gcore.jsdelivr.net/'), 'wand-settings resolvePreview 应命中 Sticky Mirror');
});

test('13. 插件与自定义演出指令钩子（BGM / CG / VOICE / 自定义 TAG + beforeStep）实测', () => {
  const adapter = { id: 'plugin-test', presetCharacters: { 艾琳: { sprite: 'erin.png' } } };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false });
  vm.runInContext(coreCode, ctx);

  const received = [];
  const beforeSteps = [];
  const offBgm = ctx.STGalgameEngine.plugins.registerCueHandler('BGM', (cue) => received.push(cue));
  ctx.STGalgameEngine.plugins.registerCueHandler('SHAKE', (cue) => received.push(cue));
  ctx.STGalgameEngine.plugins.useBeforeStep((stepCtx) => beforeSteps.push(stepCtx.index));
  assert.deepEqual([...ctx.STGalgameEngine.plugins.listCueHandlers()], ['BGM', 'SHAKE']);

  const script = [
    '[BGM: summer_breeze | volume=0.8 | fade=1.5]',
    '[FX: screen | shake]',
    '[CG: opening | enter]',
    '[SHAKE: heavy | duration=400]',
    '{艾琳(开心)}听见海边的音乐了吗？'
  ].join('\n');
  const parsed = ctx.STGalgameEngine.parser.parseScript(script);
  assert.equal(parsed.scriptLines.length, 1);
  assert.equal(parsed.scriptLines[0].pluginCues.length, 4, '含变换词的 [FX/CG] 指令必须进入 pluginCues，不得被 L2D 规则劫持');
  assert.deepEqual([...parsed.castNames], ['艾琳'], '插件指令标签不得被误加入 castNames');
  assert.equal(parsed.scriptLines[0].pluginCues[0].tag, 'BGM');
  assert.equal(parsed.scriptLines[0].pluginCues[0].params.volume, '0.8');
  assert.equal(parsed.scriptLines[0].pluginCues[1].tag, 'FX');
  assert.equal(parsed.scriptLines[0].pluginCues[2].tag, 'CG');
  assert.equal(parsed.scriptLines[0].pluginCues[3].tag, 'SHAKE');

  ctx.STGalgameEngine.stage.loadScript(script, { renderStream: false, preload: false });
  ctx.STGalgameEngine.stage.showLine(0);
  assert.equal(received.length, 2);
  assert.equal(beforeSteps.length, 1);
  offBgm();
  assert.deepEqual([...ctx.STGalgameEngine.plugins.listCueHandlers()], ['SHAKE']);
});

test('14. Shadow DOM 隔离 + JSON Schema + TypeScript 类型 + CLI doctor 体检实测', () => {
  // 1) Schema & .d.ts 存在且合法
  const schemaPath = path.join(root, 'schemas', 'assets-manifest.schema.json');
  const dtsPath = path.join(root, 'types', 'index.d.ts');
  assert.ok(fs.existsSync(schemaPath), '缺失 schemas/assets-manifest.schema.json');
  assert.ok(fs.existsSync(dtsPath), '缺失 types/index.d.ts');
  const schemaObj = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  assert.equal(schemaObj.properties.schemaVersion.const, 1);
  assert.ok(fs.readFileSync(dtsPath, 'utf8').includes('interface STGalgameEngineAPI'));

  // 2) wand-settings.js 打开弹窗时调用 attachShadow({ mode: 'open' }) 实现真 Shadow DOM 隔离
  const adapter = { id: 'shadow-test', presetCharacters: { 露娜: { sprite: 'luna.png' } } };
  const ctx = createHeadlessSandbox(adapter, { autoMount: false, wandSettings: true });
  let shadowCreated = null;
  ctx.document.createElement = () => ({
    style: {}, dataset: {},
    attachShadow(opts) { shadowCreated = opts; return { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, setAttribute() {}, getAttribute() { return ''; }, appendChild() {}, remove() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, children: [],
  });
  vm.runInContext(wandCode, ctx);
  ctx.STGalgameWand.open();
  assert.equal(shadowCreated && shadowCreated.mode, 'open', 'wand-settings 弹窗应使用 open Shadow DOM 隔离');

  // 3) CLI doctor 离线校验：合法 manifest 通过、含拼写错误告警、缺必填字段阻断报错
  const cli = path.join(root, 'bin', 'st-galgame-engine.mjs');
  const exampleManifest = path.join(root, 'skills', 'st-galgame-engine', 'references', 'assets-manifest.example.json');
  const okOut = execFileSync(process.execPath, [cli, 'doctor', exampleManifest], { encoding: 'utf8' });
  assert.ok(okOut.includes('0 error(s)'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-galgame-doctor-'));
  try {
    const warnManifest = path.join(tmpDir, 'warn.json');
    fs.writeFileSync(warnManifest, JSON.stringify({
      assetBaseUrl: 'https://testingcf.jsdelivr.net/gh/foo/bar@main',
      characters: { 艾琳: { sprite: 'a.png', emotionSprits: { happy: 'b.png' } } }
    }), 'utf8');
    const warnOut = execFileSync(process.execPath, [cli, 'doctor', warnManifest], { encoding: 'utf8' });
    assert.ok(warnOut.includes('emotionSprits'), 'doctor 未检出字段拼写错误');
    assert.ok(warnOut.includes('@main'), 'doctor 未告警 @main 缓存风险');

    const badManifest = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(badManifest, JSON.stringify({
      assetBaseUrl: '',
      backdrops: [{ id: 'bg1' }],
      characters: { 艾琳: { sprite: 'rel/a.png' } }
    }), 'utf8');
    let failed = false;
    try {
      execFileSync(process.execPath, [cli, 'doctor', badManifest], { stdio: 'pipe' });
    } catch (_) {
      failed = true;
    }
    assert.equal(failed, true, 'doctor 应对缺失 backdrop file 与空 assetBaseUrl 返回非零退出码');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('15. 切后台 AudioContext 挂起恢复 + BroadcastChannel 跨楼层同步 + 调色盘纯黑 hexToRgba 回归测试', async () => {
  // 1) visibilitychange 触发 AudioContext.suspend() / resume()
  const visHandlers = [];
  let audioState = 'running';
  let suspendedCount = 0;
  let resumedCount = 0;
  const ctxA = createHeadlessSandbox({ id: 'bc-room', soundKey: 'bc_sound_v1', prefKey: 'bc_pref_v1', storageKey: 'bc_cfg_v1', presetCharacters: {} }, { autoMount: true, dialogueStream: false });
  const sharedStorage = new Map();
  const makeStorage = () => ({
    getItem: k => (sharedStorage.has(k) ? sharedStorage.get(k) : null),
    setItem: (k, v) => sharedStorage.set(k, String(v)),
    removeItem: k => sharedStorage.delete(k),
  });
  ctxA.localStorage = makeStorage();
  ctxA.document.addEventListener = (ev, fn) => { if (ev === 'visibilitychange') visHandlers.push(fn); };
  ctxA.document.visibilityState = 'visible';
  ctxA.document.hidden = false;
  ctxA.AudioContext = function MockAC() {
    return {
      get state() { return audioState; },
      currentTime: 0,
      destination: {},
      createOscillator: () => ({ type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }),
      createGain: () => ({ gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }),
      suspend: async () => { audioState = 'suspended'; suspendedCount++; },
      resume: async () => { audioState = 'running'; resumedCount++; },
    };
  };

  // Mock BroadcastChannel 总线，验证跨楼层同步静音与热更新清单
  const bus = new Map();
  class MockBC {
    constructor(name) {
      this.name = name;
      if (!bus.has(name)) bus.set(name, new Set());
      bus.get(name).add(this);
    }
    postMessage(data) {
      for (const peer of bus.get(this.name) || []) {
        if (peer !== this && typeof peer.onmessage === 'function') {
          peer.onmessage({ data });
        }
      }
    }
    close() { bus.get(this.name)?.delete(this); }
  }
  ctxA.BroadcastChannel = MockBC;
  vm.runInContext(coreCode, ctxA);

  const ctxB = createHeadlessSandbox({ id: 'bc-room', soundKey: 'bc_sound_v1', prefKey: 'bc_pref_v1', storageKey: 'bc_cfg_v1', presetCharacters: {} }, { autoMount: true, dialogueStream: false });
  ctxB.localStorage = makeStorage();
  ctxB.BroadcastChannel = MockBC;
  ctxB.requestAnimationFrame = (fn) => { fn(); return 1; };
  vm.runInContext(coreCode, ctxB);

  // 触发音频创建并测试切后台挂起 & 恢复
  ctxA.STGalgameEngine.audio.playTypeTick('艾琳');
  ctxA.document.visibilityState = 'hidden';
  ctxA.document.hidden = true;
  for (const fn of visHandlers) fn();
  assert.equal(suspendedCount, 1, '切后台时应挂起 AudioContext');
  ctxA.document.visibilityState = 'visible';
  ctxA.document.hidden = false;
  for (const fn of visHandlers) fn();
  assert.equal(resumedCount, 1, '切回前台时应恢复 AudioContext');

  // 楼层 A 静音 + 热更新清单 -> 楼层 B 自动通过 BroadcastChannel 实时同步
  ctxA.STGalgameEngine.audio.toggleMute();
  assert.equal(ctxB.STGalgameEngine.audio.isMuted(), true, 'BroadcastChannel 应跨楼层同步静音状态');
  ctxA.STGalgameEngine.assets.applyManifest({
    mediaBindingVersion: 'bc-v2',
    assetBaseUrl: 'https://cdn.example.test/bc-v2',
    backdrops: [{ id: 'bc_bg', name: '跨楼层背景', file: 'bg/bc.jpg', keywords: ['广场'] }],
    characters: { 跨楼层角色: { sprite: 'sprites/bc.png' } }
  });
  assert.equal(ctxB.STGalgameEngine.assets.getAssetBase(), 'https://cdn.example.test/bc-v2', 'BroadcastChannel 应跨楼层同步新图床基址');
  assert.equal(ctxB.STGalgameEngine.assets.getCharAsset('跨楼层角色', '平静').sprite, 'https://cdn.example.test/bc-v2/sprites/bc.png');

  // 2) preview-workbench.html hexToRgba('#000000', 80) 不得把纯黑误变纯白
  const wbHtml = fs.readFileSync(path.join(root, 'dist', 'preview-workbench.html'), 'utf8');
  const fnMatch = wbHtml.match(/function hexToRgba\([\s\S]*?\n  \}/);
  assert.ok(fnMatch, '未在 preview-workbench.html 找到 hexToRgba');
  const hexToRgba = vm.runInNewContext('(' + fnMatch[0] + ')');
  assert.equal(hexToRgba('#000000', 80), 'rgba(0, 0, 0, 0.80)');
  assert.equal(hexToRgba('#001a33', 0), 'rgba(0, 26, 51, 0.00)');
});

test('16. 立绘预览界面改链写本地 JSON + 设置保存路径仅点击更新再拉取实测', async () => {
  // 1) setAssetLinkInManifest 精准写入基础立绘 / 换装表情 / 头像槽位
  const m = { schemaVersion: 1, characters: { 林海: { sprite: 'old.png', outfits: {} } } };
  assert.equal(setAssetLinkInManifest(m, { charName: '林海', outfitKey: 'default', exprKey: 'breath', mediaMode: 'sprite', newUrl: 'sprites/new_calm.png' }), true);
  assert.equal(m.characters['林海'].sprite, 'sprites/new_calm.png');
  assert.equal(m.characters['林海'].emotionSprites.breath, 'sprites/new_calm.png');
  assert.equal(setAssetLinkInManifest(m, { charName: '林海', outfitKey: '泳装', exprKey: 'happy', mediaMode: 'video', newUrl: 'dyn/swim_happy.webm' }), true);
  assert.equal(m.characters['林海'].outfits['泳装'].emotionVideos.happy, 'dyn/swim_happy.webm');
  const alias = { presetCharacters: { 阿遥: { sprite: 'old.png' } } };
  assert.equal(setAssetLinkInManifest(alias, { charName: '阿遥', mediaMode: 'sprite', newUrl: 'new.png' }), true);
  assert.equal(alias.characters, undefined, '编辑旧版 alias 时不得创建一个会遮蔽 alias 的 characters 对象');
  assert.equal(alias.presetCharacters.阿遥.emotionSprites.breath, 'new.png');
  assert.equal(setAssetLinkInManifest({ characters: {} }, { charName: '__proto__', newUrl: 'x' }), false);

  // 2) engine-core 默认 autoSyncManifest=false：启动不自动静默拉取，只有手动调用 syncManifest（点击更新）才拉取
  let fetchCount = 0;
  let lastFetchUrl = '';
  const adapter = {
    id: 'manual-sync-test',
    storageKey: 'manual_sync_cfg_v1',
    assetManifestUrl: './assets-manifest.json',
    defaultAssetBaseUrl: 'https://cdn.example.test/old',
    presetCharacters: { 林海: { sprite: 'old.png' } }
  };
  const ctx = createHeadlessSandbox(adapter, { autoMount: true, dialogueStream: false });
  ctx.fetch = async (url) => {
    fetchCount++;
    lastFetchUrl = String(url);
    return {
      ok: true,
      status: 200,
      headers: { get: () => '' },
      json: async () => ({
        mediaBindingVersion: 'manual-v2',
        assetBaseUrl: 'https://cdn.example.test/new',
        characters: { 林海: { sprite: 'sprites/new_calm.png' } }
      })
    };
  };
  vm.runInContext(coreCode, ctx);
  assert.equal(fetchCount, 0, '默认不得在启动时自动静默拉取 JSON，需等待用户点击更新');
  const syncRes = await ctx.STGalgameEngine.assets.syncManifest();
  assert.equal(syncRes.ok, true);
  assert.equal(fetchCount, 1);
  assert.ok(lastFetchUrl.startsWith('./assets-manifest.json?_st_m='), '相对 JSON 路径应支持防缓存拉取');
  assert.equal(ctx.STGalgameEngine.assets.getAssetBase(), 'https://cdn.example.test/new');

  // 3) wand-settings 立绘预览界面包含改链输入框与绑定本地 JSON 按钮，图床与缓存包含保存路径与点击更新分离按钮
  assert.ok(wandCode.includes('inpDiffAssetUrl'), '立绘预览界面缺少链接编辑输入框');
  assert.ok(wandCode.includes('apply-diff-link'), '立绘预览界面缺少实时写入本地 JSON 动作');
  assert.ok(wandCode.includes('bind-local-json'), '缺少绑定本地 JSON 文件按钮');
  assert.ok(wandCode.includes('save-manifest-url'), '设置页缺少「保存路径（暂不更新）」按钮');
  assert.ok(wandCode.includes('pick-local-manifest'), '设置页缺少「选本地 JSON 更新」兜底按钮');
});
