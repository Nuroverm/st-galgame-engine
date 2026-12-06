import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { assertScriptGuardrails } from './build-shell.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

for (const name of ['engine-core.js', 'wand-settings.js']) {
  const entryPath = path.join(root, 'src', name);
  const srcBytes = fs.statSync(entryPath).size;
  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    // 保留变量名避免 esbuild 将局部标识符压成 `$` 与 `&&` 拼出 `$&`（会触发 SillyTavern 正则替换占位符！）
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    format: 'iife',
    target: ['es2020'],
    charset: 'utf8',
    legalComments: 'none',
    write: false,
  });
  const code = result.outputFiles[0].text.replace(/\r\n/g, '\n');
  assertScriptGuardrails(code, name);
  fs.writeFileSync(path.join(root, 'dist', name), code, 'utf8');
  const outBytes = Buffer.byteLength(code, 'utf8');
  const savedPct = Math.round((1 - outBytes / Math.max(1, srcBytes)) * 100);
  console.log(`Bundled & minified dist/${name}: ${srcBytes.toLocaleString()} B -> ${outBytes.toLocaleString()} B (-${savedPct}%)`);
}

for (const [srcRel, dstName] of [
  ['src/themes/default/shell.html', 'default-shell.html'],
  ['src/themes/default/theme.css', 'default-theme.css'],
  ['src/themes/default/preview-workbench.html', 'preview-workbench.html'],
]) {
  const content = fs.readFileSync(path.join(root, srcRel), 'utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(path.join(root, 'dist', dstName), content, 'utf8');
  console.log(`Synced dist/${dstName} (${Buffer.byteLength(content, 'utf8').toLocaleString()} B)`);
}

// 打包 6 套开箱即用的单文件完整主题 CSS 到 dist/themes/<name>.css（内置 ZONE B 安全契约，单 <link> 直插即可用）
const baseCss = fs.readFileSync(path.join(root, 'src/themes/default/theme.css'), 'utf8').replace(/\r\n/g, '\n').trim();
const themesOutDir = path.join(root, 'dist', 'themes');
fs.mkdirSync(themesOutDir, { recursive: true });
fs.writeFileSync(path.join(themesOutDir, 'default.css'), baseCss + '\n', 'utf8');
console.log(`Built dist/themes/default.css (${Buffer.byteLength(baseCss + '\n', 'utf8').toLocaleString()} B)`);

const presetDir = path.join(root, 'src', 'themes', 'presets');
for (const file of fs.readdirSync(presetDir).filter(f => f.endsWith('.css')).sort()) {
  const presetCss = fs.readFileSync(path.join(presetDir, file), 'utf8').replace(/\r\n/g, '\n').trim();
  const combined = baseCss + '\n\n' + presetCss + '\n';
  fs.writeFileSync(path.join(themesOutDir, file), combined, 'utf8');
  console.log(`Built dist/themes/${file} (${Buffer.byteLength(combined, 'utf8').toLocaleString()} B)`);
}
