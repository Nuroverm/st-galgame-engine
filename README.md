# `st-galgame-engine`

> **前后端分离、零单卡硬编码、按需拆模块、Headless API 优先** 的 SillyTavern & Web Galgame / 2.5D 纸片剧场 / Live2D / 角色差分换装运行时引擎。

以后做任何新角色卡或 Web 交互前端，**只需要写自己的前端皮肤（HTML/CSS）和配置对象（`adapter.js`）**，通过 jsDelivr CDN 引入本仓库的引擎内核即可——**想用哪部分就接哪部分，哪怕不要小剧场、不要内置对话框、只要立绘舞台或只要差分换装面板，全部原生支持。**

---

## 核心特性（零阉割满血能力）

| 模块 | 能力 | 可独立拆用？ |
|---|---|---|
| **脚本解析器 (`parser`)** | 解析 `{角色(表情\|位置\|动作)}台词`、`[L2D: 角色\|换装=xx\|动作]`、多 `<Theater>` 精准去串台匹配、逐句舞台状态快照计算 | ✅ 纯 Headless 零 DOM 可用 |
| **资产与三级缓存 (`assets`)** | 4 线 CDN/图床解析、10 套表情差分映射、动静立绘回退、`CacheStorage → IndexedDB → Memory` 三级本地持久化缓存、**同仓库旧 Commit 缓存自动升级 + `mediaBindingVersion` 防旧缓存劫持** | ✅ 纯 Headless 零 DOM 可用 |
| **WebAudio 音效与环境音 (`audio`)** | 零外部音频文件依赖的合成打字音效、弹丸 V3 纸片切换音效、镜头推进音效、雨声/虫鸣/海浪环境白噪音 | ✅ 纯 Headless 零 DOM 可用 |
| **楼层小剧场 (`dialogueStream`)** | 楼层内气泡/头像/情绪徽章/舞台调度流、头像放大镜、昼夜模式响应 | ✅ 开关关闭后完全不依赖 `#dialogueStream` |
| **全屏 2.5D / Live2D 演出舞台 (`stage`)** | 弹丸论破 V3 2.5D 纸片演出（`drv3Mode`）、动态 WebM 微呼吸 ↔ 纯静态 PNG 一键切换（`mediaMode`）、Live2D（PixiJS）状态机、Portal 穿透宿主大屏（CDN 0ms 缓存复用）、移动端竖屏/矮横屏适配 | ✅ 可隐藏内置对话框，只留背景+立绘舞台 |
| **差分鉴赏 & 换装设置 (`wandSettings`)** | 角色分组切换、10 套表情 × 多套服装实时预览、图床源切换、缓存开关、自定义角色资源映射，自动挂入 SillyTavern 魔杖菜单 | ✅ **可完全不加载 `engine-core.js`，单独引入 `wand-settings.js` 使用** |

---

## 快速引入（固定版本 CDN，4 线容灾）

生产环境请始终锁定不可变 Tag（如 `@v1.0.3`），避免上游升级影响旧卡：

- **引擎主内核**（~230 KB）：
  - `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.0.3/dist/engine-core.js`
  - 备用镜像：`fastly.jsdelivr.net` / `gcore.jsdelivr.net` / `cdn.jsdelivr.net`
- **独立差分鉴赏 & 换装设置插件**（~48 KB）：
  - `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.0.3/dist/wand-settings.js`
  - 备用镜像：`fastly.jsdelivr.net` / `gcore.jsdelivr.net` / `cdn.jsdelivr.net`

> 💡 **只需其中一部分？**
> - **只要差分换装预览器（不要小剧场、不要舞台）**：只引入 `dist/wand-settings.js` 即可！
> - **只要舞台立绘（不要楼层小剧场、不要内置对话框）**：引入 `dist/engine-core.js`，设置 `window.__ST_GALGAME_CONFIG__ = { modules: { dialogueStream: false, dialogueBox: false, wandSettings: false } }`，然后监听 `STGalgameEngine.on('step', ...)` 用你自己的前端画对话框。
> - **只要解析器/资产/音效（纯 Headless）**：设置 `modules: { autoMount: false }`，直接调用 `window.STGalgameEngine.parser / assets / audio`。

---

## 目录结构

```text
st-galgame-engine/
├─ src/
│  ├─ engine-core.js         # 满血主引擎源码（零单卡硬编码 + 模块化开关 + STGalgameEngine API）
│  ├─ wand-settings.js       # 独立差分鉴赏与设置模块源码（零单卡硬编码 + STGalgameWand API）
│  ├─ build-shell.mjs        # 通用前后端分离 CDN 瘦壳编译器（含 4 道护栏 + HTTP 200 零404硬门禁）
│  └─ sync-dist.mjs          # 同步 src/ -> dist/ 并自动执行语法与护栏校验
├─ dist/
│  ├─ engine-core.js         # CDN 生产产物
│  ├─ wand-settings.js       # CDN 生产产物
│  └─ streaming-template.html# 酒馆流式输出过渡骨架
├─ docs/
│  ├─ ADAPTER-AND-API.md     # 完整前端接口适配手册（所有配置字段、API、事件、最小DOM契约）
│  └─ examples/
│     ├─ 01-full-theater-and-stage.html  # 完整组合：楼层小剧场 + 全屏舞台 + 差分设置
│     ├─ 02-stage-only-custom-dialog.html# 不要小剧场 + 不要内置对话框：只用立绘舞台 + 前端自绘UI
│     ├─ 03-wardrobe-diff-only.html      # 不要小剧场 + 不要舞台：只用独立差分换装鉴赏插件
│     └─ 04-headless-parser-and-audio.html# 纯 Headless：零舞台DOM，只调用解析/资产/音效接口
└─ tests/
   └─ engine.test.mjs        # 零依赖 Node 内置自动化测试（node --test）
```

---

## 完整接口文档与示例

- 📘 **必读适配手册**：[`docs/ADAPTER-AND-API.md`](./docs/ADAPTER-AND-API.md)
- 🧪 **本地运行测试**：
  ```bash
  npm test
  ```
- 🔄 **修改源码后同步 `dist/`**：
  ```bash
  npm run build
  ```

---

## License

MIT
