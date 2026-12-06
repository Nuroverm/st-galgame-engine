import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

for (const name of ['engine-core.js', 'wand-settings.js']) {
  const code = fs.readFileSync(path.join(root, 'src', name), 'utf8').replace(/\r\n/g, '\n');
  new vm.Script(code, { filename: name });
  fs.writeFileSync(path.join(root, 'dist', name), code, 'utf8');
  console.log(`Synced dist/${name} (${Buffer.byteLength(code, 'utf8').toLocaleString()} B)`);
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
