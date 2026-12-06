# `st-galgame-engine` 前端接口适配与按需接入指南

这份文档面向**后续所有新角色卡与独立 Web 前端项目**。
核心原则：**后端运行时引擎（解析、缓存、立绘/2.5D/Live2D 调度、音效、差分预览）全部由 `st-galgame-engine` 接管；新项目只写自己的视觉皮肤（HTML/CSS）与世界观配置（`adapter.js`），按需开关任意模块。**

---

## 1. 按需模块开关矩阵（想要哪块就用哪块）

在加载 `engine-core.js` / `wand-settings.js` **之前**，通过 `window.__ST_GALGAME_CONFIG__.modules`（或 `window.__THEATER_ADAPTER__.modules`）声明需要的模块（默认全部为 `true`）：

```html
<script>
window.__ST_GALGAME_CONFIG__ = {
  modules: {
    autoMount: true,       // false = 纯 Headless 模式，启动时不碰任何页面 DOM
    dialogueStream: true,  // false = 不渲染楼层小剧场对话流，也不需要 #dialogueStream
    stage: true,           // false = 不启用全屏/内嵌舞台与播放按钮
    dialogueBox: true,     // false = 舞台隐藏内置底部对话框，由你自己的前端自绘台词框
    wandSettings: true,    // false = 不挂载差分鉴赏与设置弹窗
    audio: true            // false = 禁用 WebAudio 音效与环境音
  }
};
</script>
```

### 常见 4 种前端组合方式

| 你想要的形态 | 需要引入的脚本 | `modules` 配置 | 示例源码 |
|---|---|---|---|
| **① 完整满血版**（楼层小剧场 + 全屏 2.5D/Live2D 舞台 + 内置对话框 + 差分换装设置） | `engine-core.js` + `wand-settings.js` | 全默认 `true` | [`01-full-theater-and-stage.html`](./examples/01-full-theater-and-stage.html) |
| **② 不要小剧场、不要内置对话框，只要立绘/背景舞台**（你用 Vue/React/原生 HTML 自绘台词框和选项） | 仅 `engine-core.js` | `{ dialogueStream: false, dialogueBox: false, wandSettings: false }` | [`02-stage-only-custom-dialog.html`](./examples/02-stage-only-custom-dialog.html) |
| **③ 不要小剧场、不要舞台，只要角色差分 & 换装鉴赏面板**（比如只做图鉴卡/档案卡） | **仅 `wand-settings.js`**（连 `engine-core.js` 都不用载！） | `{ wandSettings: true }` | [`03-wardrobe-diff-only.html`](./examples/03-wardrobe-diff-only.html) |
| **④ 纯 Headless 工具库**（只用脚本解析器、资源映射、三级缓存、合成音效，舞台也自己画） | 仅 `engine-core.js` | `{ autoMount: false }` | [`04-headless-parser-and-audio.html`](./examples/04-headless-parser-and-audio.html) |

---

## 2. 世界观适配器协议：`window.__THEATER_ADAPTER__`

不同角色卡通过挂载一个纯数据对象 `window.__THEATER_ADAPTER__` 把“作品特有的角色、服装、场景、配色、文案”注入引擎。**引擎本体零单卡硬编码。**

### 2.1 完整字段说明

```js
window.__THEATER_ADAPTER__ = {
  // === 基础身份与持久化键（多卡并存时务必使用唯一前缀防串数据）===
  id: 'my-card-v1',                        // 作品唯一 ID
  title: '我的视觉小说剧场',                 // 标题
  storageKey: 'mycard_gal_config_v1',      // localStorage 角色资源覆盖配置键
  globalVarKey: 'mycard_media_config_v1',  // Tavern Helper 全局变量同步键
  syncEvent: 'mycard:media-updated',       // 跨楼层实时同步事件名
  prefKey: 'mycard_theater_prefs_v1',      // 偏好设置键（弹丸V3 / 动静立绘 / 缓存 / 播完关闭）
  soundKey: 'mycard_sound_muted_v1',       // 静音状态键
  cacheName: 'mycard-assets-v1',           // CacheStorage 名称
  idbName: 'mycard-assets-idb-v1',         // IndexedDB 名称

  // === 图床 / 远程 JSON 清单在线热更新（v1.3.1+ 推荐）===
  assetManifestUrl: './assets-manifest.json', // 支持相对路径或远程 HTTPS URL；在「差分 · 设置 → 图床与缓存」保存路径后，点击「点击更新」时生效
  autoSyncManifest: false,                 // 默认 false（点设置里的「点击更新」再更新；如需每次打开自动后台拉取则设为 true）
  defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/你的账号/你的图床仓@tag',

  // === 舞台构图与角色规则 ===
  scaleVersion: 'height-strict-v2',        // 身高比例基准版本号（变更后自动刷新用户旧缓存中的缩放系数）
  mediaBindingVersion: 'my-card-assets-v2',// 媒体绑定版本号（v1.0.3+）：设置后自动用新卡预设刷新旧 localStorage 里的立绘/头像/换装路径，防旧缓存劫持
  protagonistAlwaysOnStage: false,         // 主角是否常驻舞台
  protagonistName: '主角',                 // 主角标准名（用于别名归一）
  // 注：1）按身高比例缩放立绘与默认隐藏未登场角色均为引擎内置默认行为；
  //     2）v1.0.3+ 内置「同 GitHub 仓库旧 commit/tag 缓存自动升级」：若旧 localStorage 保存的 assetBaseUrl 与当前卡指向同一个图床仓库但 SHA 过期，自动升级到新版 defaultAssetBaseUrl。

  // === 场景自动换装规则（纯配置驱动，同时支持 keywords 关键词数组 与 pattern/midPattern 正则）===
  autoOutfitRules: [
    {
      outfit: '泳装',
      keywords: ['海滩', '海水浴场', '浪花', '礁石']
      // 也支持更精细的正则区分“开场自动换装”与“句中转场换装”：
      // pattern: '(海滩|沙滩|泳装)',
      // midPattern: '(换上泳装|下水)'
    }
  ],

  // === 背景列表（支持根据正文关键词自动匹配背景，也支持 L2D 指令切换）===
  backdrops: [
    {
      id: 'beach',
      name: '晴空海滩',
      file: 'backgrounds/beach.jpg',       // 相对 defaultAssetBaseUrl 或完整 URL / data:URI（兼容 url 别名）
      keywords: ['海滩', '海岸', '沙滩'],
      atmosphere: 'sea'                    // 可选环境音提示：'sea' | 'indoor' | 'rain' | 'none'
    }
  ],

  // === 角色预设表（key 为标准角色名；可为别名指向同一配置）===
  presetCharacters: {
    '主角': {
      color: '#5b8def',
      heightCm: 165,
      scale: 1.0,
      sprite: 'sprites/hero/default.png',        // 静态立绘（相对 defaultAssetBaseUrl 或完整 URL / data:URI）
      dynamicVideo: 'sprites/hero/breath.webm',  // 可选动态微呼吸 WebM
      avatar: 'avatars/hero/default.png',        // 可选独立头像（不填则自动从立绘裁切头部）
      // 10 套表情差分映射（支持标准键 breath/happy/shy/serious/surprised/sweat/angry/sad/smug/closed 或中文表情名）
      emotionSprites: {
        breath: 'sprites/hero/default.png',
        happy: 'sprites/hero/smile.png'
      },
      emotionVideos: {
        breath: 'sprites/hero/breath.webm',
        happy: 'sprites/hero/smile.webm'
      },
      emotionAvatars: {
        breath: 'avatars/hero/default.webp',
        happy: 'avatars/hero/smile.webp'
      },
      // 多套服装映射（key 为服装名，如 泳装/祭典服/运动服）
      outfits: {
        '泳装': {
          sprite: 'sprites/hero/swim_default.png',
          dynamicVideo: 'sprites/hero/swim_breath.webm',
          emotionSprites: {
            breath: 'sprites/hero/swim_default.png',
            happy: 'sprites/hero/swim_smile.png'
          }
        }
      },
      // 可选：Live2D 模型 URL（配置后自动走 PixiJS Live2D 渲染管线；亦兼容别名 l2dModelUrl）
      // live2dUrl: 'https://.../model3.json'
    }
  },

  // === 快捷索引（用于楼层对话流徽章与配色）===
  avatarColors: { '主角': '#5b8def' },
  circleTags:   { '主角': '主角' },

  // === 差分鉴赏 & 换装设置插件（wand-settings.js）专属外观配置 ===
  wandTitle: '差分鉴赏 · 小剧场设置',       // 弹窗大标题
  sealMark: '鉴',                           // 左上角印章单字
  wandMenuLabel: '小剧场与角色差分鉴赏',     // SillyTavern 魔杖扩展菜单条目文字
  wandButtonLabel: '差分 · 设置',           // 独立网页右上角悬浮按钮文字
  wandFloatingButton: true,                 // 设为 false 可隐藏右上角自动悬浮按钮（改用你自己画的按钮调 STGalgameWand.open()）
  assetPlaceholder: 'https://cdn.example.com/assets',
  characterGroups: [
    { label: '主要角色', names: ['主角', '伙伴A'] },
    { label: '配角群像', names: ['店主B'] }
  ],
  outfitItems: [
    { key: 'default', label: '默认常装' },
    { key: '泳装',    label: '海边泳装' }
  ],
  exprItems: [
    { key: 'breath',    label: '平静 / 呼吸' },
    { key: 'happy',     label: '开心 / 微笑' },
    { key: 'shy',       label: '害羞 / 脸红' },
    { key: 'serious',   label: '认真 / 沉思' },
    { key: 'surprised', label: '惊讶' },
    { key: 'sweat',     label: '汗颜 / 尴尬' },
    { key: 'angry',     label: '生气 / 愤怒' },
    { key: 'sad',       label: '悲伤 / 失落' },
    { key: 'smug',      label: '得意 / 坏笑' },
    { key: 'closed',    label: '闭眼 / 安心' }
  ]
};
```

> **向后兼容提示**：如果你的旧卡已经上线并保存过用户数据，只需把 `storageKey / globalVarKey / syncEvent / prefKey / soundKey / cacheName / idbName` 设为原卡旧键名，用户所有本地缓存与设置将 100% 无缝继承。

---

## 3. 引擎主 API：`window.STGalgameEngine`

加载 `dist/engine-core.js` 后自动暴露 `window.STGalgameEngine`。

### 3.1 基础信息
- `STGalgameEngine.version` → `'1.3.1'`
- `STGalgameEngine.adapterId` → 当前 `ADAPTER.id`
- `STGalgameEngine.modules` → 生效后的模块开关对象

### 3.2 脚本解析器：`STGalgameEngine.parser`（零 DOM 可调用）
- `parser.parseScript(rawText)` → `{ displayItems, scriptLines, castNames }`
  - 将 `<Theater>` 文本解析为结构化台词数组（含 `type: 'dialogue' | 'narration' | 'stage'`、`speaker`、`emotion`、`text`、`cues`、`inlineLabels`）与出场人物列表 `castNames`。
- `parser.parseCueLine(line)` → 解析单行 `[L2D: 角色|位置|动作|换装=xx]` 指令。
- `parser.parseTransforms(tokens)` → 解析位置/缩放/前倾/闪烁/弹跳等舞台变换词元。
- `parser.computeStateAt(lineIndex)` → 计算当前已加载脚本在第 `lineIndex` 句时的全场舞台快照（每个角色的站位、服装、显隐、朝向）。
- `parser.resolveEmoKey(emotion)` / `parser.resolveEmoEntry(emotion)` → 将表情中文/别名规范化并取得对应的配色与视频键。

### 3.3 资产与本地缓存：`STGalgameEngine.assets`（零 DOM 可调用）
- `assets.getAssetBase()` → 当前生效的图床根地址（优先用户设置，其次 `ADAPTER.defaultAssetBaseUrl`）。
- `assets.resolveUrl(relOrAbsUrl)` → 将相对路径拼为完整地址，自动放行 `http(s)://` 与 `data:` URI。
- `assets.getCharAsset(name, emotion, { outfit })` → 返回解析后的完整角色资产包 `{ color, avatar, avatarOutfit, sprite, dynamicVideo, live2dUrl, scale, offsetX, offsetY }`。
- `assets.getCharPreset(name)` → 读取合并用户覆盖后的角色预设。
- `assets.resolveBackdrop(lineIndex)` → 根据当前句与正文关键词推算最佳背景 `{ id, name, url }`。
- `assets.ensureLocal(url)` → 异步经过 `Memory → CacheStorage → IndexedDB → Network` 获取本地 Blob URL。
- `assets.preloadScene(startIndex, { staticOnly })` → 预热本场戏涉及的立绘与换装资源。
- `assets.clearCache()` → 清空本作品对应的本地缓存。
- `assets.getManifestUrl()` / `assets.applyManifest(manifestObj)` / `assets.syncManifest(url)` → 读取、应用或从云端 `assets-manifest.json` 在线热更新图床基址、立绘/换装/表情映射与背景表（同步触发 `manifestUpdated` 与 `configSync` 事件）。

### 3.4 合成音效与环境音：`STGalgameEngine.audio`（零 DOM 可调用）
- `audio.playTypeTick(speakerName)` → 播放打字机音节滴答声（按角色音色微调频率）。
- `audio.playPaperSnap(kind)` → 播放 2.5D 纸片翻动/入场音效（`kind` 可选 `'popup' | 'popdown' | 'flip' | 'cutin'`）。
- `audio.playCameraSfx(kind)` / `audio.playCameraPan()` → 播放镜头推拉音效。
- `audio.startAmbient(bgId, isRain)` / `audio.stopAmbient()` → 启停场景环境音。
- `audio.toggleMute(bgId, isRain)` / `audio.isMuted()` → 切换/查询静音状态（触发 `muteChange` 事件）。

### 3.5 偏好与配置：`STGalgameEngine.prefs`
- `prefs.get()` / `prefs.set(patch)` → 读写演出偏好（`drv3Mode`, `staticSpriteMode`, `autoClose`, `localCache`, `typeSpeedMs`, `autoDelayMs`）。
- `prefs.getMediaMode()` / `prefs.setMediaMode('dynamic' | 'static')` → 切换动态 WebM ↔ 静态 PNG（触发 `mediaModeChange`）。
- `prefs.getDrv3Mode()` / `prefs.setDrv3Mode(boolean)` → 开关弹丸 V3 2.5D 纸片演出（触发 `drv3ModeChange`）。
- `prefs.getConfig()` / `prefs.saveConfig(cfg)` → 读写角色资源覆盖配置（触发 `configSync`）。

### 3.6 舞台控制：`STGalgameEngine.stage`
- `stage.loadScript(rawText, { renderStream, preload })` → 动态注入/替换剧场脚本文本（触发 `scriptLoaded`）。
- `stage.mountInto(containerEl, { startIndex, dialogueBox, skipPreload })` → **直接将舞台嵌入你页面中的任意容器**（不弹窗、不抢全屏，适合单页应用/自定义布局！）。
- `stage.open(startIndex)` → 以全屏 Portal（或本地浮层）方式打开舞台（触发 `stageOpen`）。
- `stage.close()` → 关闭舞台并释放视频与 Live2D 资源（触发 `stageClose`）。
- `stage.showLine(index)` / `stage.next()` / `stage.prev()` → 跳转/推进/回退台词（每次切换都触发 `step` 事件！）。
- `stage.setDialogueBoxVisible(boolean)` → 运行时动态显示或隐藏内置底部对话框。
- `stage.getState()` → 返回 `{ index, total, isOpen, castNames, currentItem, stageState }`。

### 3.7 插件与自定义演出指令扩展：`STGalgameEngine.plugins`（v1.3.1+）
- `plugins.registerCueHandler(tag, handler)` → 注册自定义演出指令处理器（内置识别 `[BGM: ...]`、`[CG: ...]`、`[VOICE: ...]`、`[SFX: ...]`、`[FX: ...]`，也支持注册任意自定义 `[TAG: 参数|key=value]`），返回取消注册函数。
- `plugins.unregisterCueHandler(tag, handler)` / `plugins.listCueHandlers()` → 注销或查看已注册标签。
- `plugins.useBeforeStep(middleware)` → 在每句台词渲染前执行的中间件钩子（可注入语音、好感弹窗或动态改写上下文）。

### 3.8 事件总线：`STGalgameEngine.on / off / emit`
`on(eventName, handler)` 返回一个取消订阅函数 `unsubscribe()`。

| 事件名 | 触发时机 | `detail` 载荷 |
|---|---|---|
| `ready` | 引擎初始化完毕 | `{ version, modules }` |
| `scriptLoaded` | 调用 `stage.loadScript()` 后 | `{ total, castNames }` |
| `stageOpen` | 舞台打开（Portal 或 `mountInto`） | `{ mode: 'portal' \| 'embedded', startIndex }` |
| `stageClose` | 舞台关闭 | `{}` |
| `step` | **每切换一句台词/舞台调度** | `{ index, total, item, stageState, backdrop, textFx }` |
| `mediaModeChange` | 切换动态/静态立绘 | `{ mode: 'dynamic' \| 'static' }` |
| `drv3ModeChange` | 切换弹丸 V3 2.5D 模式 | `{ enabled: boolean }` |
| `muteChange` | 切换静音 | `{ muted: boolean }` |
| `prefsChange` | 修改演出偏好 | 完整 `prefs` 对象 |
| `configSync` | 保存/同步外部资产配置 | 完整 `cfg` 对象 |
| `manifestUpdated` | 远程 `assets-manifest.json` 热更新生效 | `{ version, etag, assetBaseUrl, manifestUrl, manifest }` |
| `pluginCue` | 触发任意 `[BGM/CG/VOICE/自定义TAG]` 指令 | `{ cue: { tag, raw, args, params }, context }` |

---

## 4. 独立差分 & 换装插件 API：`window.STGalgameWand`

`dist/wand-settings.js` **零依赖 `engine-core.js`**，可以单独加载，暴露 `window.STGalgameWand`：

- `STGalgameWand.version` → `'1.3.1'`
- `STGalgameWand.open(opts)` → 打开差分鉴赏 & 换装设置弹窗（基于 `#st-theater-wand-settings-host` 作用域样式隔离，不会污染你页面 CSS）。
- `STGalgameWand.close()` → 关闭弹窗。
- `STGalgameWand.mount()` → 手动挂载魔杖菜单入口与快捷按钮（当 `modules.autoMount === false` 时可按需手动调用）。
- `STGalgameWand.resolvePreview({ charName, formKey, outfitKey, exprKey, mediaMode, assetBase })` → 纯函数解析指定角色/形态/服饰/表情的预览资源路径，返回 `{ raw, url, charName, formKey, outfitKey, exprKey, mediaMode }`（适合自定义图鉴前端直接复用差分映射，无需打开弹窗）。
- `STGalgameWand.getConfig()` / `STGalgameWand.saveConfig(cfg)` → 读写资源覆盖配置，保存时自动广播 `ADAPTER.syncEvent`。
- `STGalgameWand.applyManifest(obj)` / `STGalgameWand.syncManifest(url)` → 独立差分模式也原生支持在线拉取 `assets-manifest.json` 热更新。
- `STGalgameWand.getPrefs()` / `STGalgameWand.savePrefs(prefs)` → 读写演出偏好。

---

## 5. 按需裁剪时的最小 DOM & CSS 契约（你不需要的 DOM 可以全删！）

很多时候你的新前端**根本不想写完整的酒馆小剧场外壳**。下表告诉你每个模块到底依赖哪些 DOM ID——**没开对应模块时，相关 DOM 可以一个都不写**：

| 场景 | 必须存在的 DOM 选择器 | 可以完全删除的 DOM |
|---|---|---|
| **纯 Headless**（`autoMount: false`） | **无**（零 DOM 依赖） | 全部 |
| **仅差分换装面板**（只载 `wand-settings.js`） | **无**（弹窗自带 `#st-theater-wand-settings-host` 作用域样式） | 全部 |
| **仅舞台立绘、不要小剧场、不要对话框**（`dialogueStream: false, dialogueBox: false`） | `#galStage`（内含 `.gal-bg` 与 `#galSpritesHost`；如需 Live2D 再加 `#galL2dCanvas`） | `#theaterShell`、`#dialogueStream`、`#galDialogueDock`、`#galNameplate`、`#galTextContent`、`#stageLogModal`、所有内置按钮均可删除 |
| **完整楼层小剧场 + 全屏舞台** | `#wsTheaterRaw`、`#theaterShell`、`#dialogueStream`、`#playToggleBtn`、`#wandSettingsQuickBtn`、`#galStage`（含完整对话舱与按钮） | 可参考 `docs/examples/01-full-theater-and-stage.html` |

> **自绘舞台 CSS 必配最小规则（含手机横竖屏防切头）**：引擎通过给每个角色生成的 `.gal-sprite-slot` 下发内联 `left`、`transform`、`zIndex` 以及 `.is-speaking` / `.is-dim` 类来控制多角色站位与发言高亮，因此自定义皮肤中务必保留：
> ```css
> .gal-sprites-host { position: relative; width: 100%; height: 100%; }
> .gal-sprite-slot { position: absolute; bottom: 0; height: 84%; transform-origin: center bottom; transition: left .4s ease, transform .4s ease, filter .3s ease; }
> .gal-sprite-slot.is-dim { filter: brightness(.72) saturate(.88); }
> .gal-sprite-card { position: relative; width: 100%; height: 100%; display: flex; align-items: flex-end; justify-content: center; }
> /* 手机竖屏与矮横屏叠加时务必复位 top:auto; bottom:0 防止高个子角色被顶出上沿切头 */
> @media (max-width: 768px) { .gal-actors-layer { top: auto; bottom: 16dvh; height: 78dvh; } }
> @media (max-height: 500px) and (orientation: landscape) {
>   .gal-actors-layer { top: auto; bottom: 0; height: 94%; }
>   .gal-sprite-slot { bottom: 0; height: 84%; }
> }
> ```

---

## 6. 使用 `build-shell.mjs` 打包 SillyTavern 正则瘦壳（内置零 404 硬门禁）

如果你在开发 SillyTavern 角色卡，可以直接在自己的构建脚本里调用本仓库提供的 `src/build-shell.mjs`：

```js
import { buildShellRegexHtml, buildShellHtmlDoc } from '../st-galgame-engine/src/build-shell.mjs';

const regex5Html = await buildShellRegexHtml({
  mode: 'cdn',                                   // 默认 'cdn' 瘦壳；传 'inline' 生成离线单文件兜底版
  engineRepo: 'Nuroverm/st-galgame-engine',
  engineRef: 'v1.3.1',                           // 锁定不可变 Tag
  theme: 'cyberpunk',                            // 可选：省略 htmlPath/cssPath 时直接选用 6 套内置成品主题（default | cyberpunk | washi | retro-rpg | cinema | frosted-glass）
  adapterPath: './frontend/my-adapter.js',
  // cssPath: './frontend/my-skin.css',          // 如需自定义皮肤再传，覆盖 theme
  // htmlPath: './frontend/my-skin.html',
  modules: {
    dialogueStream: true,
    stage: true,
    dialogueBox: true,
    wandSettings: true,
    audio: true
  }
});
```

`buildShellRegexHtml()` 会自动执行 **5 道出厂门禁**：
1. **CDN 零 404 实测门禁**：`mode: 'cdn'` 下打包前自动对 4 条 jsDelivr 镜像发 `HEAD` 请求，若 `engine-core.js` 或 `wand-settings.js` 不可达直接报错阻断，绝不允许产出 404 死壳！
2. **正则 `$1`/`$&`/`$$` 占位符护栏**：禁止脚本内出现会误触发 `String.prototype.replace` 的特殊符号。
3. **字面量 `</script>` 护栏**：禁止内联脚本闭合提前截断 HTML。
4. **HTML 实体解码语法双检**：同时用 `vm.Script` 校验原文与实体解码后代码，杜绝 SillyTavern 解码破坏脚本。
5. **单层 ` ```html ... ``` ` 围栏校验**：确保输出可直接填入 SillyTavern 正则替换框。
