import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const fixture = fileURLToPath(new URL('../fixtures/linking-test-vault/', import.meta.url));
const fixedZipDate = new Date('2026-01-02T12:00:00Z');
// Deliberately synthetic dates, independent of when these fixture files were copied.
const fileDates = { created: '2020-06-01T09:30:00.000Z', modified: '2021-07-02T16:45:00.000Z' };

await writeFile(path.join(fixture, 'source', 'Targets', 'Empty.md'), '');

async function entries(directory, prefix = '') {
  const result = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await entries(path.join(directory, entry.name), `${name}/`));
    else if (/\.(md|svg)$/.test(name)) result.push([name, await readFile(path.join(directory, entry.name))]);
    else throw new Error(`Unexpected fixture file: ${name}`);
  }
  return result;
}

const basic = await entries(path.join(fixture, 'source'));
const edge = await entries(path.join(fixture, 'edge-cases'));
const cycles = await entries(path.join(fixture, 'cycles'));
for (const [name, files] of [
  ['Linking test vault.zip', basic],
  ['Linking test vault - edge cases.zip', [...basic, ...edge]],
  ['Linking test vault - cycles.zip', cycles],
]) {
  const zip = new JSZip(), manifest = {};
  for (const [filename, bytes] of files) {
    if (zip.file(filename)) throw new Error(`Duplicate fixture path: ${filename}`);
    zip.file(filename, bytes, { date: fixedZipDate, createFolders: false });
    if (/\.md$/.test(filename)) manifest[filename] = fileDates;
  }
  zip.file('.obsidian-import-metadata.json', JSON.stringify({ version: 1, files: manifest }, null, 2), { date: fixedZipDate });
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  await writeFile(path.join(fixture, name), bytes);
  console.log(`${name}: ${files.filter(([f]) => f.endsWith('.md')).length} notes, ${bytes.length} bytes`);
}
