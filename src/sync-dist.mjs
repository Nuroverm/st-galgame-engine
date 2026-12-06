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
