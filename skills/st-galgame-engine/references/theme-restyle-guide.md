# 6 套内置成品风格 & AI 快速换肤指南（含实时预览工作台）

`st-galgame-engine@v1.1.3` 原生内置了 **6 套可直接拿来用的单文件风格模板** 与 **6 主题实时预览台**（每套成品主题均已内置 `ZONE B` 引擎排版与手机横竖屏防切头契约）：
- **默认 HTML 骨架**：`dist/default-shell.html`（CDN：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.3/dist/default-shell.html`）
- **实时多端 6 主题预览台**：`dist/preview-workbench.html`（支持 `?theme=<name>` 直达任意风格）
- **6 套单文件直连风格 CSS**（CDN 前缀：`https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.1.3/dist/themes/`）：

| 主题名 (`--theme`) | 风格定位 | 适用题材 | 独立成品文件 |
| :--- | :--- | :--- | :--- |
| **`default`** | 原生极简现代 | 现代日常、轻小说、通用百搭 | `default.css`（别名 `dist/default-theme.css`） |
| **`cyberpunk`** | 赛博霓虹 · 战术终端 | 科幻、机甲、都市异能、赛博朋克 | `cyberpunk.css` |
| **`washi`** | 和风宣纸 · 祭典手账 | 和风、古风、民俗怪谈、温泉旅馆、岛屿物语 | `washi.css` |
| **`retro-rpg`** | 90s 复古 JRPG · 像素蓝窗 | 勇者冒险、像素 RPG、西幻怀旧、地牢探险 | `retro-rpg.css` |
| **`cinema`** | 日系 35mm 宽银幕电影 | 文艺群像、悬疑推理、公路片、电影感叙事 | `cinema.css` |
| **`frosted-glass`** | 苹果极简 · 磨砂玻璃手游 | 现代恋爱、校园甜宠、轻奢手游、清爽竖屏卡 | `frosted-glass.css` |

> **最佳实践**：AI 帮用户换肤前，**先选最接近目标题材的内置主题作为基底**（`init --theme <name>` 或直接 `build --theme <name>`），再只微调 `ZONE A` 变量或装饰细节，速度和视觉完成度最高！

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

1. **一键初始化带预览台的工作区（先选最接近题材的内置主题）**：
   ```bash
   node bin/st-galgame-engine.mjs themes
   node bin/st-galgame-engine.mjs init ./my-skin --preset full --theme washi
   ```
   会自动生成：`adapter.js`、`skin.html`、`skin.css`（已填入对应内置主题的完整 CSS）、**`preview.html`（6 主题实时预览工作台）**、`preview-stage.html`、`worldbook-theater-rules.md`。
2. **如需继续微调，修改 `skin.css` 的 ZONE A（及按需微调装饰层）**：
   - 先改 `:root` 变量定下字体、主色、圆角、毛玻璃与背景调色滤镜；
   - 如需特色装饰（扫描线、电影黑边、和纸纹路、霓虹边框），直接追加装饰类，不破坏 ZONE B。
3. **打开 `preview.html` 实机多端验收**：
   - 顶部工具条自带 **「桌面宽屏」 / 「手机竖屏 390×844」 / 「手机矮横屏 667×375」 / 6 套真实风格直切 / 「昼/夜切换」 / 「刷新皮肤」**；
   - 确认 3 个视口下均无切头、无按钮多行塌陷、无横向滚动条、立绘与头像显示正常。
4. **一键打包出 SillyTavern 正则壳与成品预览台**：
   ```bash
   # 直接选用内置风格零手写打包（省略 --html 与 --css）
   node bin/st-galgame-engine.mjs build \
     --adapter ./my-skin/adapter.js \
     --theme cyberpunk \
     --out ./my-skin/dist/theater-cdn-shell.html \
     --regex-json ./my-skin/dist/regex-theater.json \
     --preview-out ./my-skin/dist/preview-final.html

   # 或传入你二创修改后的自定义皮肤
   node bin/st-galgame-engine.mjs build \
     --adapter ./my-skin/adapter.js \
     --html ./my-skin/skin.html \
     --css ./my-skin/skin.css \
     --out ./my-skin/dist/theater-cdn-shell.html \
     --regex-json ./my-skin/dist/regex-theater.json \
     --preview-out ./my-skin/dist/preview-final.html
   ```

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
