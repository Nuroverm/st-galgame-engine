# `st-galgame-engine` 实战避坑与故障排查手册

本文档汇总真实 SillyTavern + 移动端 WebView + 图床接入过程中最容易踩中的致命坑及对应根治方案。

---

## 一、SillyTavern 渲染层 4 大高频坑

### 1. 脚本里的 HTML 实体被酒馆解码导致整个小剧场白屏无反应
- **现象**：HTML 按钮与 CSS 正常渲染，但 `#dialogueStream` 空白，点任何按钮没反应，连 `try/catch` 兜底提示都不出。
- **根因**：酒馆还原 Markdown 代码块时会对 HTML 实体解码，源码 `.replace(/'/g, '&#39;')` 会变成 `.replace(/'/g, ''')`，直接引发解析期 `SyntaxError`。
- **解法**：JS 字符串严禁在同引号内写字面量实体，改为 `'&' + '#39;'` 拼接；使用 `build-shell.mjs` 自动拦截。

### 2. 双重 ```` ```html ```` 围栏导致后续正文与状态栏全被吞进黑框
- **现象**：楼层里出现孤立 ```` ```html ````，正文和状态栏消失。
- **根因**：构建产物已含一层围栏，写进卡包/正则清单时又套了一层。
- **解法**：统一走 `ensureSingleHtmlFence()`，强校验围栏总数 `=== 2`。

### 3. 多 `<Theater>` 块同楼层串台或 iframe 反复闪跳
- **现象**：同一楼层有两个相似开头的 `<Theater>` 块，第 2 块内容变成第 1 块，且在“显示前端代码块”和“已渲染”之间无限闪跳。
- **说明**：`st-galgame-engine` 内核已内置防御——按全文归一化、纯对白指纹与同消息序位精准匹配，且去重严格限制在同一直接父容器内。同时建议世界书规定单回合合并为 1 个 `<Theater>` 块。

### 4. 非 HTTPS 局域网酒馆无法使用 `window.caches`
- **现象**：手机连电脑局域网 IP（`http://192.168.x.x:8000`）访问 SillyTavern 时每次打开舞台都重新拉图。
- **说明**：内核已内置 `CacheStorage → IndexedDB → Memory` 三级降级缓存，局域网 HTTP 环境下自动回退到 IndexedDB 持久缓存。注意每个项目必须在 `adapter.js` 中配置全局唯一的 `cacheName` 与 `idbName`。

---

## 二、移动端横竖屏适配红线（实机验证）

### 1. 手机横屏切头事故（`667×375` 断点叠加）
- **现象**：手机竖屏立绘正常，一横屏高个子角色的头顶就被裁出屏幕外。
- **根因**：手机竖屏样式 `@media (max-width: 768px)` 给 `.gal-actors-layer` 设了 `bottom: 16dvh`，而矮横屏手机（如 `667×375`）宽度也 `<= 768px`，会**同时命中**竖屏的 `bottom: 16dvh` 和横屏的 `height: 92%`，两者叠加把立绘抬到 `108%` 顶出上沿。
- **解法**：在 `@media (max-height: 500px) and (orientation: landscape)` 内必须显式写回：
  ```css
  .gal-actors-layer { top: auto; bottom: 0; height: 94%; }
  .gal-sprite-slot  { bottom: 0; height: 84%; }
  ```

### 2. 自定义皮肤角色全叠在最左侧
- **根因**：引擎把定位与发言高亮类（`left`、`transform`、`zIndex`、`.is-speaking`、`.is-dim`）写在 `.gal-sprite-slot` 上而非 `.gal-sprite-card` 上。
- **解法**：自定义舞台 CSS 必须声明 `.gal-sprite-slot { position: absolute; bottom: 0; }` 与 `.gal-sprites-host { position: relative; width: 100%; height: 100%; }`。

### 3. 手机按钮换行炸框 / 圆形头像被压扁成椭圆
- **解法**：
  - `.gal-quick-ops` 用 `flex-wrap: nowrap; overflow-x: auto;` 单行横向滑动；
  - `.gal-step-num` 加 `white-space: nowrap; flex-shrink: 0;`；
  - `.gal-dock-avatar` 锁定 `flex: 0 0 52px; aspect-ratio: 1 / 1;`；
  - 全屏高度使用 `100dvh` 并用 `env(safe-area-inset-*)` 避开刘海与底部手势条。

---

## 三、美术资产、身高比例与缓存升级 4 大坑

### 1. 白底 RGB 表情 PNG / 大头照误渲 WebM 导致舞台炸白框
- **现象**：动态或静态切到某个表情时，角色身上突然冒出白色大方块，或只剩半颗浮空人头。
- **根因**：批量出表情差分时部分角色漏了透明抠图（存成了 `RGB` 白底图），或者把 `768×768` 头像图直接送进了视频生成管线。
- **解法**：上传图床前**务必运行** [scripts/audit-assets.py](../scripts/audit-assets.py) 全量扫描所有 PNG 的 Alpha 通道与所有 WebM 的 `alpha_mode=1` + 全身垂直包围盒，把问题消灭在推送前。

### 2. 动静切换或不同服装间人物身高骤变
- **根因**：不同素材上下透明留白占比不同（常见 `0.85 ~ 1.00`），直接用 `heightCm / 180` 缩放会造成视觉身高失真。
- **解法**：
  1. 用 `python scripts/audit-assets.py <assets_dir> --emit-metrics` 自动测算每套立绘/WebM 的不透明占高比 `[sf, vf]`，写入 `FILL_METRICS` 反算 `spriteScale` 和 `videoScale`；
  2. CSS 给 `.gal-sprite-img, .gal-sprite-video` 设 `max-width: none; height: 100%; width: auto;`，避免宽袖/大动作被宽度反压身高；
  3. 修改比例基准后递增 `adapter.scaleVersion`，触发旧缓存自动重置。

### 3. 发了新版角色卡但老玩家浏览器仍显示旧图 / 404
- **根因**：老玩家浏览器 `localStorage` 里缓存了旧图床地址（如旧 commit SHA）或旧的 `emotionSprites` / `emotionVideos` 路径。
- **解法**：
  1. 图床地址钉死不可变 commit SHA（如 `@a1b2c3d`），切忌把修改推送后期望原地覆盖旧 SHA（Git commit SHA 和 jsDelivr `@sha` 都是不可变的）；
  2. 新版卡同时更新 `defaultAssetBaseUrl` 到新 SHA 并递增 `mediaBindingVersion`（如 `'myproj-a1b2c3d-v2'`）。`st-galgame-engine@v1.1.0` 会在 `engine-core.js` 与 `wand-settings.js` 中自动检测同 GitHub 仓库旧 SHA 并升级到新地址、同步刷新受管媒体绑定，同时保留玩家自定义的缩放/位置/偏好。

### 4. 场景自动换装与背景切换误触发
- **规则**：
  - 引擎推断背景时**旁白优先于对白**（防止角色在室内聊起“海滩”时把背景误切成海滩），同一旁白多地名时按最后出现位置决胜；
  - 场景自动换装不会覆盖剧本中显式写的 `[L2D: 角色 | 换装=xx]`，并在转场到不匹配场景且角色无对应套装时自动退回默认装。
