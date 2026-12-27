import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { configureMetadata, dateValue, fieldsForNote, metadataSchemaCode } from '../src/migration/metadata.mjs';
import { inspectMarkdown, inspectZip } from '../src/migration/model.mjs';

const plan = notes => ({ fingerprint: 'source', issues: [], notes });

test('select sources distinguish note links, plain options and mixed lists across notes', () => {
  const p = configureMetadata(plan([
    { properties: { labels: ['Ready', 'Draft'], authors: ['[[Jane]]'], mixed: ['Plain', '[[Jane]]'], related: '[[Jane]]', status: 'Ready' } },
    { properties: { labels: ['Published', 'Ready'], authors: ['[[Jim]]'], mixed: ['Other'], related: ['[[Jim]]'] } },
  ]));
  const field = name => p.metadata.fields.find(f => f.name === name);
  assert.equal(field('labels').selectSourceType, 0);
  assert.deepEqual(field('labels').options, ['Draft', 'Published', 'Ready']);
  assert.equal(field('authors').selectSourceType, 'any');
  assert.equal(field('mixed').selectSourceType, 'any');
  assert.deepEqual(field('mixed').options, ['Other', 'Plain']);
  assert.equal(field('related').type, 'multi_select');
  assert.equal(field('related').selectSourceType, 'any');
  assert.equal(field('status').type, 'text');
});
test('date field names are trimmed and cannot overwrite tags or aliases', () => {
  const source = plan([{ properties: { tags: ['flashcards'], aliases: ['Alias'], created: '2026-01-02' } }]);
  for (const name of ['tags', 'TAG', 'aliases', 'Alias'])
    assert.throws(() => configureMetadata(source, { createdKey: name }), /cannot be tags or aliases/);
  assert.throws(() => configureMetadata(source, { createdKey: 'created', modifiedKey: ' created ' }), /two different/);
  assert.equal(configureMetadata(source, { createdKey: ' created ' }).metadata.createdKey, 'created');
  assert.deepEqual(source.notes[0].properties.tags, ['flashcards']);
});

test('file-date names cannot mutate object prototypes or read inherited fields', () => {
  const result = configureMetadata(plan([{ properties: {}, fileDates: { created: '2024-01-02', modified: '2025-03-04' } }]), {
    timestampSource: 'file', createdKey: '__proto__', modifiedKey: 'constructor',
  });
  const properties = result.notes[0].properties;
  assert.equal(Object.getPrototypeOf(properties), Object.prototype);
  assert.equal(Object.hasOwn(properties, '__proto__'), true);
  assert.equal(properties.__proto__, '2024-01-02');
  assert.equal(properties.constructor, '2025-03-04');
});
test('property inference considers every selected value and retains mixed values as Text', () => {
  const configured = configureMetadata(plan([
    { properties: { count: 3, ready: false, due: '2026-02-28', site: 'https://example.com', authors: ['A', 'B'], mixed: 7, object: { x: 1 }, empty: null } },
    { properties: { count: 4, ready: true, due: '2026-03-01', mixed: 'unknown' } },
  ]));
  const types = Object.fromEntries(configured.metadata.fields.map(f => [f.name, f.type]));
  assert.deepEqual(types, { authors: 'multi_select', count: 'number', due: 'date', mixed: 'text', object: 'text', ready: 'checkbox', site: 'url' });
  assert.equal(configured.notes[1].properties.mixed, 'unknown');
});

test('created timestamps use one native Date property with no generated companion fields', () => {
  const p = configureMetadata(plan([{ properties: { created: '2025-04-03T10:20:30+03:00' } }]));
  assert.equal(p.metadata.fields[0].type, 'date');
  assert.equal(p.metadata.fields.length, 1);
  assert.equal(p.notes[0].properties.created, '2025-04-03T10:20:30+03:00');
  assert.equal(dateValue('2026-02-30'), null);
  assert.equal(dateValue('yesterday'), null);
});

test('native tags and aliases are excluded and each note receives only its own populated fields', () => {
  const p = configureMetadata(plan([
    { properties: { tags: ['A'], Aliases: ['B'], alias: 'C', author: 'One', empty: null, no_values: [] } },
    { properties: { status: 'Ready', reviewed: false, count: 0, author: '' } },
    { properties: { tags: ['Only native data'] } },
  ]));
  assert.deepEqual(fieldsForNote(p, p.notes[0]).map(f => f.name), ['author']);
  assert.deepEqual(fieldsForNote(p, p.notes[1]).map(f => f.name), ['count', 'reviewed', 'status']);
  assert.deepEqual(fieldsForNote(p, p.notes[2]), []);
  assert.ok(!p.metadata.fields.some(f => /^(tags|aliases|alias|empty|no_values)$/i.test(f.name)));
});

test('lists containing web links or linked prose remain rich Text instead of literal option pages', () => {
  const p = configureMetadata(plan([{ properties: {
    authors: ['[[Jane]]', '[[Jim]]'],
    websites: ['https://example.com', '[Publisher](https://example.org)'],
    description: ['Written by [[Jane]]'],
  } }]));
  assert.deepEqual(Object.fromEntries(p.metadata.fields.map(f => [f.name, f.type])),
    { authors: 'multi_select', description: 'text', websites: 'text' });
});

test('YAML, file, and fallback modes select dates without inventing a birthtime', () => {
  const source = plan([{ path: 'Note.md', properties: { created_on: '2025-01-01', modified_on: '2025-02-01' }, fileDates: { modified: '2026-03-04T15:20:00.000Z' } }]);
  const options = { createdKey: 'created_on', modifiedKey: 'modified_on' };
  const yaml = configureMetadata(source, options);
  const file = configureMetadata(source, { ...options, timestampSource: 'file' });
  const fallback = configureMetadata(source, { ...options, timestampSource: 'yaml-or-file' });
  assert.equal(yaml.notes[0].properties.modified_on, '2025-02-01');
  assert.equal(file.notes[0].properties.modified_on, '2026-03-04T15:20:00.000Z');
  assert.equal(file.notes[0].properties.created_on, undefined);
  assert.match(file.issues[0].detail, /created date unavailable/);
  assert.equal(fallback.notes[0].properties.created_on, '2025-01-01');
  assert.equal(source.notes[0].properties.created_on, '2025-01-01', 'preview leaves source unchanged');
  assert.notEqual(yaml.fingerprint, file.fingerprint);
});

test('fallback mode reports invalid dates and leaves them unset without changing valid Date types', () => {
  const result = configureMetadata(plan([{ path: 'N.md', properties: { created: 'uncertain' } }, { path: 'Valid.md', properties: { created: '2024-02-29' } }]), { timestampSource: 'yaml-or-file' });
  assert.equal(result.notes[0].properties.created, undefined);
  assert.match(result.issues[0].detail, /invalid source date/);
  assert.equal(result.metadata.fields.find(f => f.name === 'created').type, 'date');
});

test('schemas with different types or fields do not reuse old property definitions', async () => {
  const a = configureMetadata(plan([{ properties: { x: 'word' } }])).metadata.fields;
  const b = configureMetadata(plan([{ properties: { x: 1 } }])).metadata.fields;
  assert.notEqual(await metadataSchemaCode(a), await metadataSchemaCode(b));
  assert.equal(await metadataSchemaCode(a), await metadataSchemaCode(a));
});

test('standalone Markdown uses File.lastModified, never the internal fixed ZIP date', async () => {
  const modified = Date.parse('2026-03-04T15:20:00Z');
  const source = await inspectMarkdown(new File(['Body'], 'N.md', { lastModified: modified }));
  assert.deepEqual(source.notes[0].fileDates, { modified: '2026-03-04T15:20:00.000Z' });
  assert.equal(configureMetadata(source, { timestampSource: 'file' }).notes[0].properties.created, undefined);
});

test('ordinary ZIP modification dates and optional exact filesystem dates remain distinct', async () => {
  const zip = new JSZip();
  zip.file('N.md', 'Text', { date: new Date('2026-03-04T00:00:00Z') });
  const plain = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  assert.equal(plain.notes[0].fileDates.created, undefined);
  zip.file('.obsidian-import-metadata.json', JSON.stringify({ version: 1, files: { 'N.md': { created: '2020-01-02T03:04:05Z', modified: '2026-01-02T03:04:05Z' } } }));
  const exact = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  assert.equal(exact.notes[0].fileDates.created, '2020-01-02T03:04:05Z');
  assert.equal(exact.notes[0].fileDates.modified, '2026-01-02T03:04:05Z');
});
