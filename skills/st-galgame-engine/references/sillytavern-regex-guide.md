# SillyTavern 正则接入与 5 道编译硬门禁指南

在 SillyTavern（搭配酒馆助手 JS-Slash-Runner / Tavern Helper）中使用 `st-galgame-engine`，通常配置 **2 条 `markdownOnly: true` 正则**即可实现完整体验：

---

## 1. 两条正则的精确匹配表达式

### 正则 1：流式生成防炸屏占位（优先匹配未闭合标签）
- **名称**：`[流式]小剧场生成中`
- **查找正则（`findRegex`）**：`/<Theater[^>]*>(?![\s\S]*?<\/Theater>)[\s\S]*$/gi`
- **替换为（`replaceString`）**：使用仓库内置 `dist/streaming-template.html` 包裹单层 ```` ```html ... ``` ```` 围栏。
- **作用**：AI 还在流式吐字且 `</Theater>` 尚未闭合时，先显示美观的加载提示卡，避免半截剧本刷屏或触发无效脚本执行。

### 正则 2：正式前后端分离瘦壳（匹配完整闭合块）
- **名称**：`[界面]小剧场与Galgame演出`
- **查找正则（`findRegex`）**：`/<Theater[^>]*>([\s\S]*?)<\/Theater>/gi`
- **替换为（`replaceString`）**：由 `build-shell.mjs` 或 CLI 编译产出的单层 ```` ```html ... ``` ```` 瘦壳 HTML（约 `10~110 KB`，视角色表大小而定）。

---

## 2. 使用零依赖 CLI 一键编译与导出正则 JSON

克隆或安装 `st-galgame-engine` 后，可直接运行内置 CLI（无需手写打包脚本）：

```bash
# 0. 查看全部 6 套内置主题（default / cyberpunk / washi / retro-rpg / cinema / frosted-glass）
node bin/st-galgame-engine.mjs themes

# 1. 初始化前端脚手架（可选 --theme 直接选任意风格，自带 6 主题实时预览台 preview.html）
node bin/st-galgame-engine.mjs init ./my-card-frontend --preset full --theme washi

# 2A. 懒人零手写模式：省略 --html 和 --css，直接指定 --theme 用内置成品风格编译 + 导出正则 JSON 与预览台
node bin/st-galgame-engine.mjs build \
  --adapter ./my-card-frontend/adapter.js \
  --theme washi \
  --ref v1.3.0 \
  --out ./my-card-frontend/dist/theater-cdn-shell.html \
  --regex-json ./my-card-frontend/dist/regex-theater.json \
  --preview-out ./my-card-frontend/dist/preview.html

# 2B. 自定义/换肤模式：传入改好样式的 skin.html 与 skin.css
node bin/st-galgame-engine.mjs build \
  --adapter ./my-card-frontend/adapter.js \
  --html ./my-card-frontend/skin.html \
  --css ./my-card-frontend/skin.css \
  --ref v1.3.0 \
  --out ./my-card-frontend/dist/theater-cdn-shell.html \
  --regex-json ./my-card-frontend/dist/regex-theater.json
```

或在你自己的 Node.js 构建脚本中调用 ESM API：

```js
import {
  buildShellRegexHtml,
  buildSillyTavernRegexJson,
  ensureSingleHtmlFence,
  readStreamingTemplateHtml,
} from 'st-galgame-engine';

const replaceHtml = await buildShellRegexHtml({
  mode: 'cdn', // 离线单机调试可改为 'inline'
  engineRepo: 'Nuroverm/st-galgame-engine',
  engineRef: 'v1.3.0',
  theme: 'cyberpunk', // 省略 htmlPath/cssPath 时可任选 6 套内置主题之一
  adapterPath: './frontend/adapter.js',
  cssPath: './frontend/skin.css',
  htmlPath: './frontend/skin.html',
  modules: {
    autoMount: true,
    dialogueStream: true,
    stage: true,
    dialogueBox: true,
    wandSettings: true,
    audio: true,
  },
});

const streamingHtml = ensureSingleHtmlFence(readStreamingTemplateHtml());
const regexEntry = buildSillyTavernRegexJson({ replaceString: replaceHtml });
```

---

## 3. 出厂 5 道编译硬门禁（内置于 `build-shell.mjs`）

1. **CDN 零 404 实测门禁**：`mode: 'cdn'` 下编译前对 4 条 jsDelivr 镜像发 `HEAD` 探测，全不通直接阻断构建，避免发出 404 死壳。
2. **正则 `$` 占位符护栏**：禁止内联 `<script>` 出现 `$1` / `$&` / `$$` / `` $` `` / `$'`，防止 SillyTavern 执行 `String.prototype.replace` 时损坏脚本（仅允许 `<textarea id="wsTheaterRaw">$1</textarea>`）。
3. **字面量 `</script>` 护栏**：禁止内联 JS 出现字面量闭合标签导致 HTML 提前截断。
4. **HTML 实体解码语法双检**：同时用 `vm.Script` 校验源码与 HTML 实体解码后代码，拦截 `'&#39;'` 被解码成 `'''` 的经典酒馆白屏坑。
5. **单层代码块围栏校验**：断言输出严格以 ```` ```html\n<!DOCTYPE html> ```` 开头、以 ```` </html>\n``` ```` 结尾且围栏总数严格等于 `2`。

---

## 4. 纯前端无构建接入（无需 Node.js）

如果你在做独立网页或直接手改单个 HTML 文件，只需按顺序引入：

```html
<script>
window.__ST_GALGAME_CONFIG__ = {
  modules: {
    dialogueStream: false, // 不要楼层小剧场可关
    dialogueBox: false,    // 不要内置对话框可关
    wandSettings: true     // 只要差分面板时甚至可以不加载 engine-core.js
  }
};
</script>
<!-- 6 套风格任选其一：default / cyberpunk / washi / retro-rpg / cinema / frosted-glass -->
<link rel="stylesheet" href="https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.0/dist/themes/cyberpunk.css" />
<script src="./adapter.js"></script>
<script src="https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.0/dist/engine-core.js"></script>
<script src="https://testingcf.jsdelivr.net/gh/Nuroverm/st-galgame-engine@v1.3.0/dist/wand-settings.js"></script>
```
