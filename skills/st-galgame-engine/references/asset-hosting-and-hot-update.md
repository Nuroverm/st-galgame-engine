# 图床链接接入 & 远程 `assets-manifest.json` 在线热更新指南

在 `st-galgame-engine@v1.3.1+` 中，推荐采用**「引擎内核 × 角色卡瘦壳 × 云端 JSON 图床清单」三层彻底解耦架构**：

1. **引擎内核**：锁定 `Nuroverm/st-galgame-engine@v1.3.1`（4 线 jsDelivr CDN 自动容灾）。
2. **角色卡内 `adapter.js`**：只留轻量兜底配置 + 一行 **`assetManifestUrl`** 指向你的云端 `assets-manifest.json`。
3. **云端可编辑 `assets-manifest.json`**：把所有图床域名、角色立绘、10 套表情、换装、动态 WebM 与场景背景路径全部放进这份独立 JSON。以后**换图床、修某张立绘白底、加新换装、加新角色，只需编辑云端 JSON 并递增 `mediaBindingVersion`，全部老玩家下次打开自动在线热更新，完全不用重新导入角色卡！**

---

## 一、怎么把图床和角色卡连起来？（3 步搞定）

### 第 1 步：把图片和 `assets-manifest.json` 放到图床

推荐把素材和 `assets-manifest.json` 分开或放在同一个静态仓库里（4 种常见免费/高可用图床接入方式对照）：

| 图床方案 | `assetBaseUrl` 写法 | `assetManifestUrl` 推荐放哪里 | 优点与注意事项 |
| :--- | :--- | :--- | :--- |
| **方案 A：GitHub 仓库 + jsDelivr + GitHub Pages（最推荐）** | `https://testingcf.jsdelivr.net/gh/<你的用户名>/<图床仓>@<固定commit或tag>` | `https://<你的用户名>.github.io/<图床仓>/assets-manifest.json` | 图片走 jsDelivr 全球加速（引擎自动 4 镜容灾）；JSON 走 GitHub Pages，改完推 `main` 约 30 秒热更新，**绝不被 `@main` 旧缓存拖住**！ |
| **方案 B：纯 GitHub Pages** | `https://<你的用户名>.github.io/<图床仓>` | `https://<你的用户名>.github.io/<图床仓>/assets-manifest.json` | 零第三方 CDN，天然同源 + HTTPS + CORS 友好；适合中小体积素材库（单仓建议 ≤ 1 GB）。 |
| **方案 C：Cloudflare R2 / 对象存储 + 自定义域名** | `https://assets.yourdomain.com/v1` | `https://assets.yourdomain.com/assets-manifest.json` | 无限流量、高清 WebM 秒开、覆盖 JSON 即秒级热更新；**务必在桶的 CORS 规则里放行 `AllowedOrigins: ["*"]` 与 `GET/HEAD`**。 |
| **方案 D：Catbox / 杂项直链图床混用** | 留空 `""` | 放 GitHub Pages / GitHub Gist Raw / R2 | `characters` 里的 `sprite` / `avatar` / `backdrops[].file` 直接填完整 `https://...` 直链，引擎会自动识别绝对 URL 放行。 |

> **为什么图片要钉死 `@COMMIT_SHA`，而 `assets-manifest.json` 要放 GitHub Pages / R2？**
> - 图片/WebM 体积大且不可变，钉死 `@COMMIT_SHA` 可永久命中浏览器与 CDN 缓存，加载极快；
> - `assets-manifest.json` 只有几 KB，放 GitHub Pages 或 R2 可以随时在线编辑，把里面的 `assetBaseUrl` 改成新 `@NEW_SHA` 或新增角色路径后，玩家端立刻热更新！

### 第 2 步：编辑 `assets-manifest.json`

直接复制模板 [`assets-manifest.example.json`](./assets-manifest.example.json)（或运行 `cli init` 自动生成），也可以在酒馆的 **「差分 · 设置 → 图床基址与适配器」** 里点 **「导出当前配置为 JSON」** 一键生成现成文件。

关键字段说明：
- **`mediaBindingVersion`**：每次修改图床路径、修图或新增换装时递增（例如 `"2026-12-07-v2"`），引擎会自动刷新受管媒体字段，同时保留玩家自己调过的缩放与偏移。
- **`assetBaseUrl`**：相对路径的前缀根地址；如果某张图已经是 `https://...` 或 `data:...` 完整地址，引擎会直接放行，不会重复拼接。
- **`backdrops` / `autoOutfitRules`**：场景背景与自动换装规则也可以热更新。
- **`characters`**：每个角色的立绘（`sprite`）、微呼吸动画（`dynamicVideo`）、头像（`avatar`）、Live2D（`live2dUrl`）、10 套表情（`emotionSprites` / `emotionVideos` / `emotionAvatars`）与多套换装（`outfits`）。

### 第 3 步：在 `adapter.js` 中填上 `assetManifestUrl`

```js
window.__THEATER_ADAPTER__ = {
  id: 'my-card-v1',
  // ... 唯一持久化键（storageKey / cacheName / idbName 等）...

  // 1. 开启在线 JSON 热更新（支持单个 URL 或多个备用镜像数组）
  assetManifestUrl: 'https://YOUR_USER.github.io/YOUR_ASSETS_REPO/assets-manifest.json',
  autoSyncManifest: true, // 默认 true：启动时后台静默拉取，断网时无报错自动使用下方本地兜底

  // 2. 本地离线兜底基址（断网或玩家尚未联网时依然可用）
  defaultAssetBaseUrl: 'https://testingcf.jsdelivr.net/gh/YOUR_USER/YOUR_ASSETS_REPO@COMMIT_SHA',
  mediaBindingVersion: '2026-12-07-v1',
  backdrops: [ /* 本地兜底背景 */ ],
  presetCharacters: { /* 本地兜底角色 */ }
};
```

---

## 二、运行时热更新 API 与玩家端操作

1. **立绘预览界面直接改链 + 实时写入本地 `assets-manifest.json`（推荐工作流）**：
   - 在线打开 GitHub Pages 预览台或本地运行 `node bin/st-galgame-engine.mjs preview ./my-frontend`；
   - 打开 **「差分 · 设置 → 角色差分鉴赏」（立绘预览界面）**，点击 **「绑定本地 JSON」** 选中本地 `assets-manifest.json`；
   - 切换任意角色 / 形态 / 换装 / 表情 / 形式后，直接在预览框下方的 **「编辑当前链接」** 输入框修改链接，**预览立即更新且同步实时写入本地硬盘 JSON 文件**（此时不打断小剧场舞台）；
2. **设置里填 JSON 路径 → 点击「点击更新」再同步生效**：
   - 切到 **「图床与缓存」**，在 **「JSON 清单文件路径 / 网址」** 填入 `./assets-manifest.json` 或你的云端网址，点 **「保存路径（暂不更新）」**；
   - 需要更新小剧场和所有楼层时，点 **「点击更新（拉取 JSON）」** 才会读取最新 JSON 并刷新舞台（`autoSyncManifest` 默认为 `false`，不会在页面加载时静默覆盖；如需自动拉取可在 `adapter.js` 显式设 `autoSyncManifest: true`）。
3. **代码手动触发 API**：
   ```js
   // 主引擎 API
   const res = await STGalgameEngine.assets.syncManifest(); // 或传入新 URL
   STGalgameEngine.on('manifestUpdated', (info) => console.log('已热更新至:', info.version));

   // 独立差分插件 API（不加载 engine-core.js 也支持）
   await STGalgameWand.syncManifest('https://yourname.github.io/assets/assets-manifest.json');
   ```

---

## 三、图床防踩坑 4 条红线

1. **必须允许跨域（CORS）**：浏览器 `fetch` 拉取 `assets-manifest.json` 需要目标服务器返回 `Access-Control-Allow-Origin: *`（GitHub Pages、jsDelivr、raw.githubusercontent.com 均原生自带；Cloudflare R2 / 自建 Nginx 需手动配 CORS）。
2. **禁止把热更新 JSON 写死成 jsDelivr `@main`**：jsDelivr 对分支名 `@main` 有长达 12~24 小时的边缘缓存；**图片用 `@COMMIT_SHA` 走 jsDelivr，JSON 清单走 GitHub Pages 或 R2** 才是最佳实践。
3. **始终保留最简本地兜底**：在 `adapter.js` 里仍保留 `defaultAssetBaseUrl` 与基础 `presetCharacters`，确保玩家断网或图床临时抽风时小剧场不会白屏。
4. **单卡独立图床键**：每张角色卡务必把 `storageKey / globalVarKey / cacheName / idbName` 改成作品专属前缀，避免多张卡的热更新配置互相覆盖。
