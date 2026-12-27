import { build } from 'esbuild';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';

const packages = new Set();
const files = ['index.html', 'manifest.json', 'README.md', 'LICENSE', 'SECURITY.md', 'THIRD_PARTY_NOTICES.txt'];

await mkdir('dist', { recursive: true });
for (const name of ['index', 'migration']) {
  for (const sandbox of [false, true]) {
    const output = `${name}${sandbox ? '-sandbox' : ''}.js`;
    const result = await build({
      entryPoints: [`src/widgets/${name}.tsx`],
      outfile: `dist/${output}`,
      metafile: true,
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2020',
      minify: true,
      banner: sandbox ? undefined : { js: 'const IMPORT_META=import.meta;' },
      loader: { '.css': 'text' },
    });
    files.push(output);
    for (const input of Object.keys(result.metafile.inputs)) {
      const pkg = input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/);
      if (pkg) packages.add(pkg[1]);
    }
  }
}
await writeFile('dist/index.html', `<!doctype html><body><script>
const name = new URLSearchParams(location.search).get('widgetName');
if (!['index','migration'].includes(name)) throw new Error('Unknown widget');
const script = document.createElement('script'); script.type = 'module'; script.src = name + '-sandbox.js'; document.body.append(script);
</script></body>`);
await writeFile('dist/manifest.json', await readFile('public/manifest.json'));
for (const name of ['README.md', 'LICENSE', 'SECURITY.md'])
  await writeFile(`dist/${name}`, await readFile(name));

const notices = [];
for (const directory of [...packages].sort()) {
  const { name, version, license } = JSON.parse(await readFile(`${directory}/package.json`, 'utf8'));
  const filename = (await readdir(directory)).find(file => /^license(?:\.|$)/i.test(file));
  // SDK 0.0.46 declares ISC in its metadata but ships without a license file.
  const licensePath = name === '@remnote/plugin-sdk' && version === '0.0.46'
    ? 'scripts/remnote-sdk-license.txt' : `${directory}/${filename}`;
  const terms = await readFile(licensePath, 'utf8');
  notices.push(`${name} ${version} (${license})\n\n${terms.trim()}`);
}
await writeFile('dist/THIRD_PARTY_NOTICES.txt', notices.join('\n\n---\n\n') + '\n');

const archive = new JSZip();
for (const name of files)
  archive.file(name, await readFile(`dist/${name}`), { date: new Date('2026-01-01T00:00:00Z') });
await writeFile('PluginZip.zip', await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log('Built PluginZip.zip');
