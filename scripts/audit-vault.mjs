import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { inspectZip } from '../src/migration/model.mjs';

const vault = process.argv[2];
if (!vault) throw new Error('Usage: node scripts/audit-vault.mjs <vault directory>');
const zip = new JSZip();
async function add(directory, prefix = '') {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    if (item.isDirectory() && ['node_modules', '.obsidian', '.git', '.trash'].includes(item.name)) continue;
    const relative = `${prefix}${item.name}`;
    const absolute = path.join(directory, item.name);
    if (item.isDirectory()) await add(absolute, `${relative}/`);
    else if (/\.md$/i.test(item.name)) zip.file(relative, await readFile(absolute));
    else if (/\.(png|jpe?g|webp|gif|svg|pdf|m4a|mp3|aac|3gp|docx)$/i.test(item.name)) zip.file(relative, '');
  }
}
await add(vault);
const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
const fakeFile = { arrayBuffer: () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
const plan = await inspectZip(fakeFile);
const counts = Object.fromEntries([...new Set(plan.issues.map(issue => issue.kind))].map(kind =>
  [kind, plan.issues.filter(issue => issue.kind === kind).length]));
console.log(JSON.stringify({ notes: plan.notes.length, media: plan.mediaPaths.length,
  referencedMedia: plan.usedMedia.length, issueCounts: counts,
  yamlIssues: plan.issues.filter(issue => issue.kind === 'yaml'),
  mediaIssues: plan.issues.filter(issue => issue.kind === 'media') }, null, 2));
