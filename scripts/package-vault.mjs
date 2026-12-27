import { readdir, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';

const [vault, output = 'obsidian-vault.zip'] = process.argv.slice(2);
if (!vault) throw new Error('Usage: node scripts/package-vault.mjs <vault directory> [output ZIP]');
const out = createWriteStream(output);
const archive = new ZipArchive({ zlib: { level: 6 } });
archive.on('error', error => { throw error; });
archive.pipe(out);
let count = 0;
const dates = {};
async function add(directory, prefix = '') {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    if (item.isDirectory() && ['node_modules', '.obsidian', '.git', '.trash'].includes(item.name)) continue;
    const relative = `${prefix}${item.name}`;
    const absolute = path.join(directory, item.name);
    if (item.isDirectory()) await add(absolute, `${relative}/`);
    else if (/\.(md|png|jpe?g|webp|gif|svg|pdf|m4a|mp3|aac|3gp|docx)$/i.test(item.name)) {
      if (/\.md$/i.test(item.name)) {
        const info = await stat(absolute);
        dates[relative] = { modified: info.mtime.toISOString(),
          ...(info.birthtimeMs > 0 ? { created: info.birthtime.toISOString() } : {}) };
      }
      archive.file(absolute, { name: relative }); count++;
    }
  }
}
await add(vault);
archive.append(JSON.stringify({ version: 1, files: dates }), { name: '.obsidian-import-metadata.json' });
await archive.finalize();
await new Promise((resolve, reject) => { out.on('close', resolve); out.on('error', reject); });
console.log(`Packaged ${count} files into ${output}`);
