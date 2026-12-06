# AI 快速换肤指南（基于官方原生默认模板 + 实时预览工作台）

`st-galgame-engine@v1.1.1` 原生内置了一套完整的默认前端模板与实时预览台：
- **默认 HTML 骨架**：`dist/default-shell.html`（CDN：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.1/dist/default-shell.html`）
- **默认令牌化样式**：`dist/default-theme.css`（CDN：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.1/dist/default-theme.css`）
- **实时多端预览台**：`dist/preview-workbench.html`

这套模板专门为 **“其他 AI 模型或开发者 1 分钟快速改造成任意视觉风格”** 设计，内部被清晰切分为两大区域：

---

## 一、两大修改边界（改这里，别碰那里）

### ✅ ZONE A（自由改写区）：只改这里就能换出完全不同的画风
在 `skin.css`（即 `dist/default-theme.css`）顶部 `:root` 中，所有视觉外观都收敛为语义化 CSS Token：

| Token | 作用 | 示例改法 |
| :--- | :--- | :--- |
| `--st-font-body` / `--st-font-display` | 正文与角色名字体 | 文艺电影改 `"Noto Serif SC", serif`；赛博/复古改 `"JetBrains Mono", monospace` |
| `--st-accent` / `--st-accent-soft` | 主题强调色与浅底 | 赛博 `#00e5ff`、古风朱砂 `#b84326`、暗夜紫 `#a855f7` |
| `--st-paper` / `--st-surface` / `--st-shell-bg` | 对话框与楼层底色 | 深色赛博 `rgba(7,15,30,.9)`、暖宣纸 `rgba(251,245,233,.96)` |
| `--st-ink` / `--st-ink-2` / `--st-muted` | 主字色与次级字色 | 暗底改 `#edf7ff`、亮底改 `#1e242c` |
| `--st-radius-card` / `--st-radius-btn` / `--st-radius-pill` | 圆角几何语言 | 机甲/像素改 `2px~4px`、现代手游改 `18px~24px` |
| `--st-blur` / `--st-shadow-card` | 毛玻璃模糊与阴影 | 极简玻璃 `22px`、硬核复古 `0px` |
| `--st-bg-filter` / `--st-sprite-shadow` | 背景调色与立绘轮廓光 | 赛博夜景 `hue-rotate(175deg) brightness(.52) contrast(1.25)`；胶片 `sepia(.25) contrast(1.06)` |

> 进阶大改：如需彻底替换对话框形态（例如改为斜切机甲 `clip-path`、去掉对话框变电影居中字幕、或加竖排章节印章），可继续覆盖 `.gal-textbox` / `.gal-nameplate` / `.gal-dialogue-dock`，或设置 `modules: { dialogueBox: false }` 后监听 `STGalgameEngine.on('step', ...)` 完全自绘（参考仓库 `docs/examples/05..08`）。

### ⛔ ZONE B（引擎布局与移动端安全契约区）：严禁破坏
换肤时务必保留以下 4 条规则不变，否则会出现角色叠死、按钮炸成 4 排或手机横屏切头：
1. `.gal-sprite-slot { position: absolute; bottom: 0; }` 与 `.gal-sprites-host { position: relative; width: 100%; height: 100%; }`
2. `.gal-sprite-img, .gal-sprite-video { max-width: none; height: 100%; width: auto; }`
3. `.gal-quick-ops { flex-wrap: nowrap; overflow-x: auto; }`（单行横滑，禁止在手机端折成多排）
4. `@media (max-height: 500px) and (orientation: landscape)` 内显式复位 `.gal-actors-layer { top: auto; bottom: 0; height: 94%; }` 与 `.gal-sprite-slot { bottom: 0; height: 84%; }`。

---

## 二、AI 快速换肤 + 实时预览标准 4 步流

1. **一键初始化带预览台的工作区**：
   ```bash
   node bin/st-galgame-engine.mjs init ./my-skin --preset full
   ```
   会自动生成：`adapter.js`、`skin.html`、`skin.css`、**`preview.html`（实时预览工作台）**、`preview-stage.html`、`worldbook-theater-rules.md`。
2. **修改 `skin.css` 的 ZONE A（及按需微调 `skin.html`）**：
   - 先改 `:root` 变量定下字体、主色、圆角、毛玻璃与背景调色滤镜；
   - 如需特色装饰（扫描线、电影黑边、和纸纹路、霓虹边框），直接追加装饰类，不破坏 ZONE B。
3. **打开 `preview.html` 实机多端验收**：
   - 顶部工具条自带 **「桌面宽屏」 / 「手机竖屏 390×844」 / 「手机矮横屏 667×375」 / 「昼/夜切换」 / 「刷新皮肤」**；
   - 确认 3 个视口下均无切头、无按钮多行塌陷、无横向滚动条、立绘与头像显示正常。
4. **一键打包出 SillyTavern 正则壳与成品预览台**：
   ```bash
   node bin/st-galgame-engine.mjs build \
     --adapter ./my-skin/adapter.js \
     --html ./my-skin/skin.html \
     --css ./my-skin/skin.css \
     --out ./my-skin/dist/theater-cdn-shell.html \
     --regex-json ./my-skin/dist/regex-theater.json \
     --preview-out ./my-skin/dist/preview-final.html
   ```
   > **懒人零手写模式**：如果暂时不需要改皮肤，直接省略 `--html` 和 `--css`（只传 `--adapter` 和 `--out`），编译器会自动打包官方原生默认模板！

---

## 三、4 套开箱即用的风格 Token 速抄配方

- **赛博霓虹（Cyber HUD）**：
  ```css
  :root {
    --st-font-body: "JetBrains Mono", Consolas, "PingFang SC", monospace;
    --st-accent: #00e5ff; --st-accent-soft: rgba(0,229,255,.15);
    --st-paper: rgba(7,15,30,.9); --st-surface: #0d1a30; --st-shell-bg: #060c18;
    --st-ink: #e6f7ff; --st-ink-2: #93c5e6; --st-line: rgba(0,229,255,.32);
    --st-radius-card: 4px; --st-radius-btn: 2px;
    --st-bg-filter: hue-rotate(175deg) saturate(1.5) brightness(.52) contrast(1.25);
  }
  ```
- **和纸暖金（Japanese Washi）**：
  ```css
  :root {
    --st-accent: #b84326; --st-accent-soft: rgba(184,67,38,.12);
    --st-paper: rgba(251,245,233,.96); --st-shell-bg: #f5ede0;
    --st-ink: #2b2118; --st-line: rgba(140,90,50,.22);
    --st-radius-card: 12px; --st-bg-filter: sepia(.12) saturate(1.06);
  }
  ```
- **文艺 35mm 胶片（Editorial Cinema）**：
  ```css
  :root {
    --st-font-body: "Noto Serif SC", "Songti SC", Georgia, serif;
    --st-accent: #d6a766; --st-paper: rgba(16,14,12,.88); --st-shell-bg: #0f0d0c;
    --st-ink: #f5efe4; --st-ink-2: #cfc4b2; --st-line: rgba(231,204,160,.24);
    --st-radius-card: 6px; --st-bg-filter: sepia(.25) contrast(1.06) brightness(.86);
  }
  ```
- **复古蓝框 RPG（90s JRPG）**：
  ```css
  :root {
    --st-font-body: "Courier New", "SimSun", monospace;
    --st-accent: #ffe885; --st-paper: rgba(17,37,104,.96); --st-shell-bg: #12182b;
    --st-ink: #ffffff; --st-ink-2: #dce6ff; --st-line: #f4f7ff;
    --st-radius-card: 2px; --st-radius-btn: 2px; --st-blur: 0px;
  }
  ```
