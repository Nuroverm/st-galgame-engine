# `st-galgame-engine`

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Release](https://img.shields.io/badge/release-v1.3.1-2b5f8f.svg)](./CHANGELOG.md)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0ea5e9.svg)](https://nuroverm.github.io/st-galgame-engine/)
[![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-3a7d5c.svg)](#目录结构)
[![Agent Skill Included](https://img.shields.io/badge/Agent%20Skill-skills%2Fst--galgame--engine-c97a2b.svg)](#一分钟安装通用-agent-skill给所有-ai-编程助手用)

> **🌐 在线实机预览（免安装，打开浏览器即体验）**：
> - **6 套内置风格实时预览台**（桌面 / 手机竖屏 `390×844` / 手机矮横屏 `667×375` / 昼夜切换）：https://nuroverm.github.io/st-galgame-engine/dist/preview-workbench.html
> - **完整示例画廊（6 套原生主题 + 9 个可交互实例）**：https://nuroverm.github.io/st-galgame-engine/docs/examples/index.html

> **前后端分离 · 零单卡硬编码 · 按需拆模块 · Headless API 优先** 的 SillyTavern & Web Galgame / 2.5D 纸片剧场 / Live2D / 角色差分换装运行时引擎。
>
> *A modular, headless-first, zero-dependency Galgame, 2.5D DRV3 paper-stage, Live2D & 10-expression wardrobe runtime engine for SillyTavern rolecards and standalone Web apps — bundled with a portable Agent Skill.*

接入任何新角色卡或 Web 交互前端时，**只需要写自己的前端皮肤（HTML/CSS）和数据配置（`adapter.js`）**，通过 jsDelivr CDN 引入本仓库引擎内核即可——**想要哪部分就用哪部分：不要楼层小剧场、不要内置对话框、只要独立差分换装面板，或只把解析器/缓存/音效当纯 Headless 工具库调用，全部原生支持。**

---

## 核心能力与按需拆模块

| 模块 | 核心能力 | 可独立拆用？ |
| :--- | :--- | :--- |
| **脚本解析器 (`parser`)** | 解析 `{角色(表情\|位置\|动作)}台词`、`[L2D: 角色\|换装=xx\|动作]`、多 `<Theater>` 精准去串台匹配、逐句舞台快照与场景自动换装 | ✅ 纯 Headless 零 DOM 可用 |
| **资产与三级缓存 (`assets`)** | 4 线 CDN 容灾解析、**远程可编辑 `assets-manifest.json` 在线热更新（改云端 JSON 即全玩家换图床/加换装，无需重导卡）**、10 套表情差分与多套服装映射、`CacheStorage → IndexedDB → Memory` 三级持久化缓存、`mediaBindingVersion` 防旧缓存劫持 | ✅ 纯 Headless 零 DOM 可用 |
| **WebAudio 合成音效 (`audio`)** | 零外部音频文件依赖的打字音节声、2.5D 纸片翻动音效、镜头推拉声、海浪/雨声/室内环境音 | ✅ 纯 Headless 零 DOM 可用 |
| **楼层小剧场 (`dialogueStream`)** | 楼层对话流、表情徽章、角色标签、头像放大镜、昼夜响应 | ✅ 设为 `false` 后完全不需要 `#dialogueStream` |
| **2.5D / Live2D 演出舞台 (`stage`)** | 弹丸论破 V3 2.5D 纸片演出（`drv3Mode`）、动态透明 WebM ↔ 静态透明 PNG 一键切换（`mediaMode`）、Live2D（PixiJS）、Portal 全屏穿透、桌面与手机竖屏/矮横屏适配 | ✅ 可隐藏内置对话框，只留背景+立绘舞台 |
| **差分鉴赏 & 换装设置 (`wandSettings`)** | 角色分组、10 套表情 × 多服装实时预览、图床源切换、缓存开关，自动挂入 SillyTavern 魔杖菜单 | ✅ **可不加载 `engine-core.js`，单独引入 `wand-settings.js`** |

---

## 一分钟安装通用 Agent Skill（给所有 AI 编程助手用）

本仓库内置了遵循通用 Agent Skills 规范的跨工具技能包 **[`skills/st-galgame-engine/`](./skills/st-galgame-engine/)**（包含 `SKILL.md`、通用 `adapter` / 移动端防切头皮肤 / 世界书 `<Theater>` 模板、SillyTavern 正则接入指南、实战避坑手册，以及立绘/WebM 透明通道与身高占比自动化质检脚本 `scripts/audit-assets.py`）。

### 方式 A：一行命令安装（支持 Claude Code / Codex / Cursor / Antigravity / OpenCode 等）
```bash
npx skills add Nuroverm/st-galgame-engine
```

### 方式 B：手动复制到你的 Agent Skill 目录
克隆或下载本仓库后，把 `skills/st-galgame-engine/` 整个目录复制到对应客户端路径即可：
- **Antigravity**：`~/.gemini/config/skills/st-galgame-engine/`（或项目内 `.agents/skills/st-galgame-engine/`）
- **Claude Code**：`~/.claude/skills/st-galgame-engine/`（或项目内 `.claude/skills/st-galgame-engine/`）
- **Cursor / Codex / OpenCode**：项目内 `.agents/skills/st-galgame-engine/`

安装后，直接对你的 AI 助手说「帮我的角色卡接入 `st-galgame-engine` 舞台（不要小剧场/只要立绘舞台/要完整版）」或「帮我检查这批立绘与动态 WebM 有没有白底或大头照」，即可自动按全套规范执行。

---

## 快速引入（固定不可变 Tag，4 线 jsDelivr 容灾）

生产环境请始终锁定不可变 Tag（如 **`@v1.3.1`**），避免上游更新意外影响旧卡：

- **引擎主内核**（`esbuild` 压缩，~175 KB，gzip < 46 KB）：
  - `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/dist/engine-core.js`
  - 备用镜像：`fastly.jsdelivr.net` / `gcore.jsdelivr.net` / `cdn.jsdelivr.net`
- **独立差分鉴赏 & 换装设置插件**（真 Shadow DOM 样式隔离，~50 KB）：
  - `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/dist/wand-settings.js`
  - 备用镜像：`fastly.jsdelivr.net` / `gcore.jsdelivr.net` / `cdn.jsdelivr.net`
- **JSON Schema（编辑器自动补全 & 纠错）**：
  - `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/schemas/assets-manifest.schema.json`
- **官方原生 6 套开箱即用风格模板 & 实时调色/验货工作台**：
  - 默认骨架：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/dist/default-shell.html`
  - 实时 6 主题预览与调色验货台：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.1/dist/preview-workbench.html`
  - 单文件直连主题 CSS（每套均完整打包 `ZONE B` 引擎排版与手机横竖屏防切头安全契约，直接替换 `<link>` 或 `--theme <name>` 即可切换）：

| 主题名 (`--theme`) | 风格定位 | 视觉特点 | 直连 CDN 样式文件 |
| :--- | :--- | :--- | :--- |
| **`default`** | 原生极简现代 | 清爽通透、昼夜自适应、百搭任何题材 | `dist/themes/default.css`（兼容 `dist/default-theme.css`） |
| **`cyberpunk`** | 赛博霓虹 · 战术终端 | 青红双色霓虹光影、斜切 `clip-path` 对话舱、网格底纹、等宽字体 | `dist/themes/cyberpunk.css` |
| **`washi`** | 和风宣纸 · 祭典手账 | 暖米宣纸质感、朱砂红印章点缀、典雅宋体名牌、暖光调色 | `dist/themes/washi.css` |
| **`retro-rpg`** | 90s 复古 JRPG · 像素蓝窗 | 经典深蓝渐变双白边窗口、CRT 扫描线、方形像素头像框、金黄字色 | `dist/themes/retro-rpg.css` |
| **`cinema`** | 日系 35mm 宽银幕电影 | 上下电影黑边遮幅氛围、暖金胶片调色、通透宋体无框字幕感 | `dist/themes/cinema.css` |
| **`frosted-glass`** | 苹果极简 · 磨砂玻璃手游 | 高透 `blur(24px)` 液态玻璃气泡、24px 大圆角胶囊按钮、清亮天蓝氛围 | `dist/themes/frosted-glass.css` |

> **按需裁减示例**：
> - **只要差分换装面板（不要小剧场、不要舞台）**：仅引入 `dist/wand-settings.js`，直接调用 `STGalgameWand.open()`。
> - **只要舞台立绘（不要楼层小剧场、不要内置对话框）**：引入 `dist/engine-core.js`，设 `window.__ST_GALGAME_CONFIG__ = { modules: { dialogueStream: false, dialogueBox: false, wandSettings: false } }`，监听 `STGalgameEngine.on('step', ...)` 用自己的前端画台词框。
> - **纯 Headless 工具库**：设 `modules: { autoMount: false }`，直接调用 `STGalgameEngine.parser / assets / audio`。

---

## 零依赖 CLI 快速脚手架与构建

```bash
# 0. 查看全部 6 套内置风格模板名
node bin/st-galgame-engine.mjs themes

# 1. 初始化前端工作区（可用 --theme 直接选任意风格起手，自带 6 主题实时预览台 preview.html）
node bin/st-galgame-engine.mjs init ./my-frontend --preset full --theme cyberpunk

# 2A. 懒人零手写模式：直接指定 --theme 即可用内置成品风格编译 + 生成预览台与正则 JSON
node bin/st-galgame-engine.mjs build \
  --adapter ./my-frontend/adapter.js \
  --theme washi \
  --ref v1.3.1 \
  --out ./my-frontend/dist/theater-cdn-shell.html \
  --regex-json ./my-frontend/dist/regex-theater.json \
  --preview-out ./my-frontend/dist/preview.html

# 2B. 自定义/AI 换肤模式：基于任意内置风格微调 skin.css 后传入编译
node bin/st-galgame-engine.mjs build \
  --adapter ./my-frontend/adapter.js \
  --html ./my-frontend/skin.html \
  --css ./my-frontend/skin.css \
  --ref v1.3.1 \
  --out ./my-frontend/dist/theater-cdn-shell.html \
  --streaming-out ./my-frontend/dist/theater-streaming.html \
  --regex-json ./my-frontend/dist/regex-theater.json

# 3. 上线前一键体检（校验 JSON Schema 拼写、@main 缓存坑、adapter 护栏；加 --online 实测 HTTP 200 与 CORS 头）
node bin/st-galgame-engine.mjs doctor ./my-frontend --online

# 4. 启动本地预览（HTTP 默认只读）
node bin/st-galgame-engine.mjs preview ./my-frontend --port 4321

# 可选：从命令行打印的 127.0.0.1 地址打开，允许 Wand 修改工作区根目录现有 assets-manifest.json
node bin/st-galgame-engine.mjs preview ./my-frontend --port 4321 --allow-manifest-write
```

Wand 的 CLI 写入只更新选中的链接槽位；有浏览器文件句柄时，Wand 优先编辑用户明确绑定的文件。预览远程清单不会切换文件绑定。改好后，在设置中选择对应清单并点「点击更新」。独立预览工作台只编辑草稿和下载导出，不会自动覆盖导入的文件。

---

## 目录结构

```text
st-galgame-engine/
├─ bin/
│  └─ st-galgame-engine.mjs        # 零依赖脚手架、编译与体检 CLI（themes / init / build / doctor）
├─ schemas/
│  └─ assets-manifest.schema.json  # JSON Schema（IDE 自动补全与字段拼写实时纠错）
├─ types/
│  └─ index.d.ts                   # 完整 TypeScript 类型声明（STGalgameEngine / STGalgameWand / Adapter）
├─ src/
│  ├─ shared/                      # engine-core 与 wand-settings 共享模块（超时断路/最快镜像/ETag 清单合并）
│  ├─ core/plugins.js              # 自定义演出指令（BGM/CG/VOICE/自定义TAG）与 beforeStep 插件钩子
│  ├─ engine-core.js               # 满血主引擎源码（含 IntersectionObserver 懒预加载、切后台省电、BroadcastChannel）
│  ├─ wand-settings.js             # 独立差分鉴赏与设置插件源码（真 Shadow DOM 隔离 + JSON 热更新面板）
│  ├─ build-shell.mjs              # 通用 CDN/离线瘦壳编译器（内置 5 道出厂硬门禁 + 6 主题支持）
│  ├─ sync-dist.mjs                # esbuild 压缩构建 + 6 套独立成品主题 CSS + 5 道护栏校验
│  └─ themes/
│     ├─ default/                  # 原生默认骨架、令牌化主样式、6 主题实时预览台源码
│     └─ presets/                  # 5 套成品风格覆盖层（cyberpunk / washi / retro-rpg / cinema / frosted-glass）
├─ dist/
│  ├─ engine-core.js               # CDN 生产产物
│  ├─ wand-settings.js             # CDN 生产产物
│  ├─ default-shell.html           # 官方原生默认前端 HTML 模板（开箱即用）
│  ├─ default-theme.css            # 官方原生默认主题 CSS（ZONE A 换肤 / ZONE B 安全契约）
│  ├─ themes/                      # 6 套单文件直连成品主题 CSS（每套均含完整移动端安全契约）
│  │  ├─ default.css               # 原生极简
│  │  ├─ cyberpunk.css             # 赛博霓虹 · 战术终端
│  │  ├─ washi.css                 # 和风宣纸 · 祭典手账
│  │  ├─ retro-rpg.css             # 90s 复古 JRPG · 像素蓝窗
│  │  ├─ cinema.css                # 日系 35mm 宽银幕电影
│  │  └─ frosted-glass.css         # 苹果极简 · 磨砂玻璃手游
│  ├─ preview-workbench.html       # 桌面 / 手机竖屏 / 矮横屏 / 6 套真实风格一键切换预览台
│  └─ streaming-template.html      # SillyTavern 流式防炸屏过渡模板
├─ skills/
│  └─ st-galgame-engine/           # 通用开源 Agent Skill（支持 npx skills add 一键安装）
│     ├─ SKILL.md
│     ├─ references/               # adapter / 移动端防切头 CSS / HTML / 世界书 / 正则 / 避坑指南
│     └─ scripts/audit-assets.py   # 立绘 RGBA & WebM 透明通道/全身占比/FILL_METRICS 体检脚本
├─ docs/
│  ├─ ADAPTER-AND-API.md           # 完整接口适配手册与最小 DOM/CSS 契约
│  └─ examples/
│     ├─ index.html                # 一键预览 6 套原生主题 + 9 套代码实例的画廊导航页
│     ├─ assets/                   # 单立绘复用示例素材（仅 1 张立绘 + 1 张背景）
│     ├─ 01-full-theater-and-stage.html
│     ├─ 02-stage-only-custom-dialog.html
│     ├─ 03-wardrobe-diff-only.html
│     ├─ 04-headless-parser-and-audio.html
│     ├─ 05-style-cyberpunk-hud.html        # 单立绘换肤：赛博霓虹战术终端
│     ├─ 06-style-retro-rpg-crt.html        # 单立绘换肤：90s 复古 CRT 蓝框 RPG
│     ├─ 07-style-editorial-cinema.html     # 单立绘换肤：日系 35mm 宽银幕胶片电影
│     ├─ 08-style-frosted-mobile-card.html  # 单立绘换肤：极简磨砂玻璃竖屏手游
│     └─ 09-native-default-template.html    # 官方原生默认模板演示（零手写 CSS）
├─ tests/
│  └─ engine.test.mjs              # 零依赖 Node 内置自动化测试（npm test）
├─ CHANGELOG.md
├─ CONTRIBUTING.md
└─ LICENSE
```

---

## 文档、开发与贡献

- 📘 **完整前端适配手册**：[`docs/ADAPTER-AND-API.md`](./docs/ADAPTER-AND-API.md)
- 🧩 **通用 Agent Skill 入口**：[`skills/st-galgame-engine/SKILL.md`](./skills/st-galgame-engine/SKILL.md)
- 📋 **更新日志**：[`CHANGELOG.md`](./CHANGELOG.md)
- 🤝 **贡献指南**：[`CONTRIBUTING.md`](./CONTRIBUTING.md)
- 🧪 **本地开发命令**：
  ```bash
  npm run build   # 同步 src/ 到 dist/ 并过编译护栏
  npm test        # 运行全量单元测试、CLI 端到端测试与 Skill 合规门禁
  ```

---

## License

[MIT](./LICENSE)
