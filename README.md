# `st-galgame-engine`

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Release](https://img.shields.io/badge/release-v1.1.1-2b5f8f.svg)](./CHANGELOG.md)
[![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-3a7d5c.svg)](#目录结构)
[![Agent Skill Included](https://img.shields.io/badge/Agent%20Skill-skills%2Fst--galgame--engine-c97a2b.svg)](#一分钟安装通用-agent-skill给所有-ai-编程助手用)

> **前后端分离 · 零单卡硬编码 · 按需拆模块 · Headless API 优先** 的 SillyTavern & Web Galgame / 2.5D 纸片剧场 / Live2D / 角色差分换装运行时引擎。
>
> *A modular, headless-first, zero-dependency Galgame, 2.5D DRV3 paper-stage, Live2D & 10-expression wardrobe runtime engine for SillyTavern rolecards and standalone Web apps — bundled with a portable Agent Skill.*

接入任何新角色卡或 Web 交互前端时，**只需要写自己的前端皮肤（HTML/CSS）和数据配置（`adapter.js`）**，通过 jsDelivr CDN 引入本仓库引擎内核即可——**想要哪部分就用哪部分：不要楼层小剧场、不要内置对话框、只要独立差分换装面板，或只把解析器/缓存/音效当纯 Headless 工具库调用，全部原生支持。**

---

## 核心能力与按需拆模块

| 模块 | 核心能力 | 可独立拆用？ |
| :--- | :--- | :--- |
| **脚本解析器 (`parser`)** | 解析 `{角色(表情\|位置\|动作)}台词`、`[L2D: 角色\|换装=xx\|动作]`、多 `<Theater>` 精准去串台匹配、逐句舞台快照与场景自动换装 | ✅ 纯 Headless 零 DOM 可用 |
| **资产与三级缓存 (`assets`)** | 4 线 CDN 容灾解析、10 套表情差分与多套服装映射、`CacheStorage → IndexedDB → Memory` 三级持久化缓存、**同仓库旧 SHA 缓存自动升级 + `mediaBindingVersion` 防旧缓存劫持** | ✅ 纯 Headless 零 DOM 可用 |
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

生产环境请始终锁定不可变 Tag（如 **`@v1.1.1`**），避免上游更新意外影响旧卡：

- **引擎主内核**（~231 KB）：
  - `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.1/dist/engine-core.js`
  - 备用镜像：`fastly.jsdelivr.net` / `gcore.jsdelivr.net` / `cdn.jsdelivr.net`
- **独立差分鉴赏 & 换装设置插件**（~50 KB）：
  - `https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.1/dist/wand-settings.js`
  - 备用镜像：`fastly.jsdelivr.net` / `gcore.jsdelivr.net` / `cdn.jsdelivr.net`
- **官方原生默认前端模板 & 实时预览台（v1.1.1 新增，开箱即用 / 支持 AI 按 Token 秒换肤）**：
  - 默认样式：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.1/dist/default-theme.css`
  - 默认骨架：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.1/dist/default-shell.html`
  - 实时预览台：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.1/dist/preview-workbench.html`

> **按需裁减示例**：
> - **只要差分换装面板（不要小剧场、不要舞台）**：仅引入 `dist/wand-settings.js`，直接调用 `STGalgameWand.open()`。
> - **只要舞台立绘（不要楼层小剧场、不要内置对话框）**：引入 `dist/engine-core.js`，设 `window.__ST_GALGAME_CONFIG__ = { modules: { dialogueStream: false, dialogueBox: false, wandSettings: false } }`，监听 `STGalgameEngine.on('step', ...)` 用自己的前端画台词框。
> - **纯 Headless 工具库**：设 `modules: { autoMount: false }`，直接调用 `STGalgameEngine.parser / assets / audio`。

---

## 零依赖 CLI 快速脚手架与构建

```bash
# 1. 初始化前端工作区（自动带原生默认模板 + 实时多端预览台 preview.html）
node bin/st-galgame-engine.mjs init ./my-frontend --preset full

# 2A. 懒人零手写模式：不传 --html/--css，直接使用官方原生默认模板编译 + 生成预览台与正则 JSON
node bin/st-galgame-engine.mjs build \
  --adapter ./my-frontend/adapter.js \
  --ref v1.1.1 \
  --out ./my-frontend/dist/theater-cdn-shell.html \
  --regex-json ./my-frontend/dist/regex-theater.json \
  --preview-out ./my-frontend/dist/preview.html

# 2B. 自定义/AI 换肤模式：改完 skin.css 的 ZONE A 变量后传入编译
node bin/st-galgame-engine.mjs build \
  --adapter ./my-frontend/adapter.js \
  --html ./my-frontend/skin.html \
  --css ./my-frontend/skin.css \
  --ref v1.1.1 \
  --out ./my-frontend/dist/theater-cdn-shell.html \
  --streaming-out ./my-frontend/dist/theater-streaming.html \
  --regex-json ./my-frontend/dist/regex-theater.json
```

---

## 目录结构

```text
st-galgame-engine/
├─ bin/
│  └─ st-galgame-engine.mjs        # 零依赖脚手架与编译 CLI（init / build）
├─ src/
│  ├─ engine-core.js               # 满血主引擎源码（零单卡硬编码 + 模块开关 + STGalgameEngine API）
│  ├─ wand-settings.js             # 独立差分鉴赏与设置插件源码（STGalgameWand API）
│  ├─ build-shell.mjs              # 通用 CDN/离线瘦壳编译器（内置 5 道出厂硬门禁）
│  └─ sync-dist.mjs                # 同步 src/ -> dist/ 并执行护栏与语法校验
├─ dist/
│  ├─ engine-core.js               # CDN 生产产物
│  ├─ wand-settings.js             # CDN 生产产物
│  ├─ default-shell.html           # 官方原生默认前端 HTML 模板（开箱即用）
│  ├─ default-theme.css            # 官方原生令牌化 CSS（ZONE A 自由换肤 / ZONE B 安全契约）
│  ├─ preview-workbench.html       # 桌面 / 手机竖屏 / 矮横屏 / Token 一键换肤实时预览台
│  └─ streaming-template.html      # SillyTavern 流式防炸屏过渡模板
├─ skills/
│  └─ st-galgame-engine/           # 通用开源 Agent Skill（支持 npx skills add 一键安装）
│     ├─ SKILL.md
│     ├─ references/               # adapter / 移动端防切头 CSS / HTML / 世界书 / 正则 / 避坑指南
│     └─ scripts/audit-assets.py   # 立绘 RGBA & WebM 透明通道/全身占比/FILL_METRICS 体检脚本
├─ docs/
│  ├─ ADAPTER-AND-API.md           # 完整接口适配手册与最小 DOM/CSS 契约
│  └─ examples/
│     ├─ index.html                # 一键预览 8 套实例的画廊导航页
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
