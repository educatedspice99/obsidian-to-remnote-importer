import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { createImporterServer } from '../scripts/serve.mjs';
import { sdk } from '../testing/sdk.mjs';
import { inspectMarkdown, inspectZip } from '../src/migration/model.mjs';
import { attachmentBridgeEndpoint, bindPlanToKnowledgeBase, prepareImportPlan, migrate } from '../src/migration/engine.mjs';

test('attachment bridge addresses stay on loopback rather than resolving against the app or a hosted site', () => {
  assert.equal(attachmentBridgeEndpoint('http://localhost:9191/migration.js'), 'http://localhost:9191/bridge');
  for (const location of ['app://js/index.html', 'blob:app://js/123', 'https://plugins.example/migration.js'])
    assert.equal(attachmentBridgeEndpoint(location), 'http://127.0.0.1:8081/bridge');
});

test('one import invocation finishes a note with more than a thousand blocks', async () => {
  const { plugin, rems } = sdk();
  const paragraphs = Array.from({ length: 1005 }, (_, i) => `Paragraph ${i + 1}`).join('\n\n');
  const source = await inspectMarkdown(new File([paragraphs], 'Long note.md'));
  const plan = await prepareImportPlan(plugin, source);
  const result = await migrate(plugin, plan);
  assert.equal(result.done, true);
  assert.equal(Object.keys(result.blocks).length, 1005);
  const doc = rems.get(result.docs['Long note.md']);
  assert.equal(doc.children.length, 1005);
  assert.deepEqual(rems.get(doc.children.at(-1)).text, ['Paragraph 1005']);
});

test('an import refuses a changed destination before creating content', async () => {
  const { plugin, rems, switchKb } = sdk();
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File(['Body'], 'Note.md')));
  switchKb('other-kb');
  await assert.rejects(migrate(plugin, plan), /knowledge base changed/);
  assert.equal(rems.size, 0);
});

test('a thousand-note vault keeps document identities, aliases and cross-note targets through every phase', async () => {
  const zip = new JSZip(), count = 1000;
  const filename = i => `Folder ${i % 10}/Note ${i}.md`;
  for (let i = 0; i < count; i++) {
    const next = filename((i + 1) % count).replace(/\.md$/, '');
    zip.file(filename(i), i % 10 === 0 ? '' : `---\naliases: [Label ${i}]\n---\n[[${next}]]\n\nParagraph ${i}.\n\n` +
      (i % 10 === 1 ? `- Container\n\n    | Target |\n    | --- |\n    | [[${next}]] |` : '> [!note] Callout\n>\n> Body.'));
  }
  const { plugin, rems } = sdk();
  plugin.app.transaction = async () => { throw new Error('Widget transaction callbacks are unavailable'); };
  const source = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  const plan = await prepareImportPlan(plugin, source, { timestampSource: 'yaml' });
  const state = await migrate(plugin, plan);
  assert.equal(state.done, true);
  assert.equal(Object.keys(state.docs).length, count);
  assert.equal(new Set(Object.values(state.docs)).size, count);
  assert.equal(state.report.nativeAliases, 900);
  for (let i = 0; i < count; i++) {
    const doc = rems.get(state.docs[filename(i)]);
    assert.equal(doc.document, true);
    assert.deepEqual(doc.text, [`Note ${i}`]);
    assert.ok(rems.get(doc.parent).folder);
    if (i % 10 === 0) { assert.equal(doc.children.length, 0); continue; }
    const first = rems.get(doc.children[0]);
    assert.ok(first.text.some(part => part?._id === state.docs[filename((i + 1) % count)]));
    assert.equal(typeof state.aliases[filename(i)][`Label ${i}`], 'string');
  }
});

test('destination creation errors stop without retrying or depending on a transaction callback', async () => {
  const { plugin, rems } = sdk();
  plugin.app.transaction = async () => { throw new Error('Widget transaction callbacks are unavailable'); };
  const create = plugin.rem.createRem;
  plugin.rem.createRem = async () => { const rem = await create(); rem.setIsDocument = async () => { throw new Error('Native write failed'); }; return rem; };
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File(['Body'], 'Example.md')), { timestampSource: 'yaml' });
  await assert.rejects(migrate(plugin, plan), /Native write failed/);
  assert.equal(rems.size, 1, 'a failed creation is not retried or replaced');
});

test('a host that returns without running transaction callbacks cannot skip document creation', async () => {
  const { plugin, rems } = sdk();
  plugin.app.transaction = async () => undefined;
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File(['Body'], 'Example.md')), { timestampSource: 'yaml' });
  const result = await migrate(plugin, plan);
  assert.equal(result.done, true);
  const doc = rems.get(result.docs['Example.md']);
  assert.equal(doc.document, true);
  assert.deepEqual(rems.get(doc.children[0]).text, ['Body']);
});

test('unreadable newly created documents stop before blocks without creating a replacement', async () => {
  const { plugin, rems } = sdk();
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File(['Body'], 'Example author.md')), { timestampSource: 'yaml' });
  const find = plugin.rem.findOne;
  plugin.rem.findOne = async id => rems.get(id)?.document ? undefined : find(id);
  await assert.rejects(migrate(plugin, plan), /could not read document Example author\.md immediately after creation/);
  assert.equal([...rems.values()].filter(rem => rem.document).length, 1);
  assert.ok(![...rems.values()].some(rem => rem.text.includes('Importing content…')));
});

test('documents becoming unreadable after structure are reported without claiming deletion or recreating them', async () => {
  const { plugin, rems } = sdk();
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File(['Body'], 'Example author.md')), { timestampSource: 'yaml' });
  const find = plugin.rem.findOne;
  plugin.rem.findOne = async id => {
    const rem = rems.get(id);
    return rem?.document && rem.children.length ? undefined : find(id);
  };
  await assert.rejects(migrate(plugin, plan), /before metadata, after structure and tables.*does not confirm deletion/);
  assert.equal([...rems.values()].filter(rem => rem.document).length, 1);
});

test('date-named source notes are ordinary documents in their original folders', async () => {
  const { plugin, rems } = sdk();
  plugin.date.getDailyDoc = async () => { throw Error('A filename must not request a Daily Document'); };
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File(['Body'], '2026-01-02.md')), { timestampSource: 'yaml' });
  const result = await migrate(plugin, plan);
  assert.equal(rems.get(result.docs['2026-01-02.md']).document, true);
});

test('empty source notes with commas and trailing periods remain documents', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File([''], 'Example, Alex T..md'));
  const plan = await prepareImportPlan(plugin, source, { timestampSource: 'yaml' });
  const result = await migrate(plugin, plan);
  const document = rems.get(result.docs['Example, Alex T..md']);
  assert.equal(document.document, true);
  assert.deepEqual(document.text, ['Example, Alex T.']);
  assert.equal(document.children.length, 0);
});

test('defaults use YAML then file dates and tagged card behavior can be disabled', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File([
    '---\ntags: [flashcards]\ncreated: 2024-01-02\n---\n# Heading\n\nFront >> Back\n\nA {{cloze}}.',
  ], 'Cards.md', { lastModified: Date.parse('2025-03-04T12:00:00Z') }));
  const tagged = await prepareImportPlan(plugin, source);
  assert.equal(tagged.metadata.timestampSource, 'yaml-or-file');
  assert.equal(tagged.notes[0].properties.created, '2024-01-02');
  assert.equal(tagged.notes[0].properties.modified, '2025-03-04T12:00:00.000Z');
  assert.equal(tagged.notes[0].blocks.length, 1);
  const ordinary = await prepareImportPlan(plugin, source, { flashcardMode: 'off' });
  assert.equal(ordinary.notes[0].flashcards, false);
  assert.equal(ordinary.notes[0].blocks.length, 3);
  const result = await migrate(plugin, ordinary);
  assert.equal(rems.get(result.blocks['Cards.md:11']).backText, undefined);
  assert.ok([...rems.values()].some(r => r.text.includes('Front >> Back')));
  assert.ok(![...rems.values()].some(r => r.backText || r.text.some(part => part?.cId)));
  assert.equal(source.notes[0].flashcards, true, 'changing behavior leaves the source plan intact');
  const restored = await prepareImportPlan(plugin, source, { flashcardMode: 'tagged' });
  assert.equal(restored.notes[0].blocks.length, 1);
});

test('unconfirmed attachment uploads stop before creating source documents', async () => {
  const { plugin, rems } = sdk();
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File([
    '![](data:image/png;base64,AQID)',
  ], 'Attachment.md')));
  plugin.richText.parseFromMarkdown = async () => [{ i: 'i', url: 'data:image/png;base64,AQID' }];
  let attempts = 0;
  plugin.rem.createSingleRemWithMarkdown = async () => { attempts++; return undefined; };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ url: 'http://127.0.0.1/bridge/example.png' }) });
  try {
    await assert.rejects(migrate(plugin, plan), /did not store/);
    assert.equal(attempts, 1);
    assert.equal(rems.size, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test('failed attachment fetch reports its filename and loopback endpoint without retrying', async () => {
  const { plugin, rems } = sdk();
  const plan = await prepareImportPlan(plugin, await inspectMarkdown(new File(['![](data:image/png;base64,AQID)'], 'Transfer.md')));
  plugin.richText.parseFromMarkdown = async () => [];
  const previous = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async url => {
    attempts++;
    assert.match(url, /^http:\/\/127\.0\.0\.1:8081\/bridge\?/);
    throw new TypeError('Failed to fetch');
  };
  try {
    await assert.rejects(migrate(plugin, plan), error => error.message.includes(plan.usedMedia[0]) &&
      error.message.includes('Local attachment transfer failed') && error.message.includes('127.0.0.1:8081/bridge'));
    assert.equal(attempts, 1);
    assert.equal(rems.size, 0);
  } finally { globalThis.fetch = previous; }
});

test('sandbox audio transfers send the page capability and release completed copies beyond total cache capacity', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'obsidian-importer-audio-'));
  await writeFile(path.join(root, 'index.html'), '<!doctype html><body>Test importer</body>');
  const server = createImporterServer({ distRoot: root, maxMediaBytes: 8, maxCacheBytes: 8 });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await unlink(path.join(root, 'index.html')); await rmdir(root);
  });
  const zip = new JSZip();
  zip.file('Audio.md', '![[Media/one.aac]]\n\n![[Media/two.aac]]');
  zip.file('Media/one.aac', new Uint8Array(6));
  zip.file('Media/two.aac', new Uint8Array(6));
  const { plugin, rems } = sdk();
  const transferUrls = [];
  plugin.rem.createSingleRemWithMarkdown = async markdown => {
    const url = markdown.slice(4, -1);
    transferUrls.push(url);
    const rem = await plugin.rem.createRem();
    await rem.setText([{ i: 'i', url: `%LOCAL_FILE%${rem._id}.aac` }]);
    return rem;
  };
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
  const originalFetch = globalThis.fetch;
  const html = await (await originalFetch(base + '/index.html', { headers: { Origin: 'app://js' } })).text();
  const key = /name="obsidian-bridge-key" content="([A-Za-z\d_-]+)"/.exec(html)[1];
  const previousDocument = globalThis.document;
  globalThis.document = { querySelector: selector => selector === 'meta[name="obsidian-bridge-key"]' ? { getAttribute: () => key } : null };
  globalThis.fetch = (url, options) => {
    assert.equal(options.headers['X-Obsidian-Bridge-Key'], key, 'POST and DELETE both authenticate the opaque widget');
    return originalFetch(String(url).replace('http://127.0.0.1:8081', base), { ...options, headers: { ...options.headers, Origin: 'null' } });
  };
  try {
    const result = await migrate(plugin, plan);
    assert.equal(result.done, true);
    assert.equal(Object.keys(result.media).length, 2);
    assert.equal(transferUrls.length, 2);
    for (const url of transferUrls) assert.equal((await originalFetch(url)).status, 404, 'owned native copies no longer need a bridge copy');
    assert.ok([...rems.values()].filter(rem => rem.text.some(part => part.i === 'a')).length >= 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});
