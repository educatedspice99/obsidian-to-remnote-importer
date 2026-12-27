import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { cardSyntax, hasFlashcardsTag, inspectZip, outline, references, resolveTarget, splitFrontmatter, tableHtml, richTableHtml } from '../src/migration/model.mjs';
import { richTextWithClozes, richTextWithReferences } from '../src/migration/engine.mjs';

test('YAML tag gates cards while arrows retain direction', () => {
  assert.equal(hasFlashcardsTag({ tags: ['#note', 'flashcards'] }), true);
  assert.equal(hasFlashcardsTag({ tags: ['#note'] }), false);
  assert.equal(hasFlashcardsTag({ TAG: ' #Flashcards ' }), true);
  assert.equal(cardSyntax('A → B', false), null);
  assert.deepEqual(cardSyntax('A ← B', true).direction, 'backward');
  assert.deepEqual(cardSyntax('A ↔ B', true).direction, 'both');
  assert.equal(cardSyntax('word == highlight', true).kind, 'basic');
  assert.equal(cardSyntax('`A → B` stays code', true), null);
  assert.equal(cardSyntax('[[A → B]] stays a link', true), null);
  assert.equal(cardSyntax('Text ==left -> right== stays a cloze', true).kind, 'cloze');
});

test('headings own paragraphs and nested lists', () => {
  const tree = outline('## Section\nOne paragraph\n\n- First\n  - Nested\n### Subsection\nMore');
  assert.equal(tree.length, 1);
  assert.equal(tree[0].children[1].children[0].text, 'Nested');
  assert.equal(tree[0].children[2].text, 'Subsection');
});

test('setext headings retain inline Markdown without importing the underline', () => {
  const blocks = outline('**Title**\n===\n\nBody\n\nSubtitle\n---', { nestHeadings: false });
  assert.equal(blocks[0].text, '**Title**');
  assert.equal(blocks[0].depth, 1);
  assert.equal(blocks[2].text, 'Subtitle');
  assert.equal(blocks[2].depth, 2);
  assert.equal(blocks[1].text, 'Body');
});

test('code fences, indented code and multi-backtick spans do not generate links or cards', () => {
  for (const text of ['~~~md\n[[Future]]\nA -> B\n~~~', '    [[Future]]\n    A -> B', '``a ` [[Future]] A -> B``']) {
    assert.deepEqual(references(text), []);
    assert.equal(cardSyntax(text, true), null);
  }
  assert.equal(references(String.raw`\[[Literal]]`).length, 0);
  assert.equal(references(String.raw`\\[[Actual]]`)[0].target, 'Actual');
});

test('cloze syntax in code and escaped braces stays literal while real clozes become cards', async () => {
  const plugin = { richText: { parseFromMarkdown: async text => [text] } };
  const plan = { paths: new Map(), aliases: new Map(), media: new Map(), notes: [] };
  const result = await richTextWithClozes(plugin, plan, { path: 'Card.md', flashcards: true },
    '\\{{escaped}} and ``code ` {{literal}}`` then {{answer}}', { docs: {} }, 'test-group');
  assert.equal(result.filter(p => p?.cId).length, 1);
  assert.deepEqual(result.find(p => p?.cId), { i: 'm', text: 'answer', cId: 'test-group' });
});

test('executable and local-file link targets never reach the native Markdown importer', async () => {
  const plugin = { richText: { parseFromMarkdown: async text => {
    assert.doesNotMatch(text, /javascript:|file:|data:text/i);
    return [text];
  } } };
  const source = '[run](javascript:alert(1)) ![local](file:///private.png) [page](data:text/html,hello)';
  const result = await richTextWithReferences(plugin, {}, { path: 'Note.md' }, source, {});
  assert.equal(result.join(''), source);
});

test('ZIP preview resolves aliases and referenced media', async () => {
  const zip = new JSZip();
  zip.file('Example vault/Main.md', '---\ntags: [flashcards]\naliases: [Alias]\n---\n# Heading\nA → B\n\n![[Media/photo.png]]');
  zip.file('Example vault/Other.md', '[[Alias#Heading]]');
  zip.file('Example vault/Media/photo.png', new Uint8Array([1, 2, 3]));
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const file = { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  const plan = await inspectZip(file);
  assert.equal(plan.notes.length, 2);
  assert.deepEqual(plan.usedMedia, ['Media/photo.png']);
  assert.equal(plan.issues.length, 0);
  assert.equal(resolveTarget('Alias#Heading', 'Other.md', plan.paths, plan.aliases).path, 'Main.md');
});

test('bad YAML is reported', () => {
  assert.ok(splitFrontmatter('---\ntags: [\n---\nBody').error);
});

test('circular YAML stays readable source and ordinary shared aliases are accepted', () => {
  const circular = '---\nloop: &loop [*loop]\n---\nBody';
  const invalid = splitFrontmatter(circular);
  assert.match(invalid.error, /Circular YAML/);
  assert.equal(invalid.body, circular);
  assert.deepEqual(splitFrontmatter('---\na: &values [One, Two]\nb: *values\n---\nBody').properties.b, ['One', 'Two']);
});

test('escaped wiki alias/size pipes in table cells do not become part of the destination', () => {
  const [image] = references(String.raw`![[Media/pic.png\|96]]`);
  assert.equal(image.target, 'Media/pic.png'); assert.equal(image.alias, '96');
  const [note] = references(String.raw`[[Note#^fact\|a label]]`);
  assert.equal(note.target, 'Note#^fact'); assert.equal(note.alias, 'a label');
});

test('preview checks property links and includes referenced property attachments', async () => {
  const zip = new JSZip();
  zip.file('Note.md', '---\nauthors: ["[[Missing author]]"]\ncover: "![[Media/cover.png]]"\n---\nBody');
  zip.file('Media/cover.png', new Uint8Array([1]));
  const plan = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  assert.deepEqual(plan.usedMedia, ['Media/cover.png']);
  assert.ok(plan.issues.some(i => i.detail === 'Property authors: Missing author: missing'));
});

test('local anchors and nested parentheses in links resolve', () => {
  const paths = new Map([['note.md', 'Note.md']]);
  assert.deepEqual(resolveTarget('#Section', 'Note.md', paths),
    { kind: 'internal', path: 'Note.md', anchor: 'Section' });
  assert.deepEqual(references('[source](Media/File (draft).pdf)'), [{
    raw: '[source](Media/File (draft).pdf)', target: 'Media/File (draft).pdf',
    alias: 'source', embed: false, start: 0, end: 32,
  }]);
});

test('bracketed citation labels are Markdown links, not missing wiki pages', () => {
  const [citation] = references('See [[25]](https://example.org/reference).');
  assert.equal(citation.target, 'https://example.org/reference');
  assert.equal(citation.alias, '[25]');
  assert.equal(resolveTarget(citation.target, 'Note.md', new Map()).kind, 'external');
});

test('emphasis spanning a wiki reference is parsed as one Markdown span', async () => {
  const calls = [];
  const plugin = { richText: { parseFromMarkdown: async source => {
    calls.push(source);
    assert.match(source, /^\*\*Before .+ after\*\*$/);
    return [{ i: 'm', text: source.slice(2, -2), b: true }];
  } } };
  const plan = { paths: new Map([['target.md', 'Target.md']]), aliases: new Map(), media: new Map(), notes: [] };
  const result = await richTextWithReferences(plugin, plan, { path: 'Source.md' },
    '**Before [[Target]] after**', { docs: { 'Target.md': 'target-id' } });
  assert.equal(calls.length, 1);
  assert.deepEqual(result, [{ i: 'm', text: 'Before ', b: true }, { i: 'q', _id: 'target-id' },
    { i: 'm', text: ' after', b: true }]);
});

test('emphasis spanning a cloze retains formatting on both sides', async () => {
  const plugin = { richText: { parseFromMarkdown: async source => source.startsWith('**')
    ? [{ i: 'm', text: source.slice(2, -2), b: true }] : [{ i: 'm', text: source }] } };
  const plan = { paths: new Map(), aliases: new Map(), media: new Map(), notes: [] };
  const result = await richTextWithClozes(plugin, plan, { path: 'Card.md', flashcards: true },
    '**Before {{answer}} after**', { docs: {} }, 'test-group');
  assert.deepEqual(result, [{ i: 'm', text: 'Before ', b: true },
    { i: 'm', text: 'answer', b: true, cId: 'test-group' }, { i: 'm', text: ' after', b: true }]);
});

test('Markdown table becomes an HTML grid with inline formatting', () => {
  const html = tableHtml('| **Term** | Meaning |\n| --- | --- |\n| alpha | [first](Doc.md) |');
  assert.match(html, /<th><strong>Term<\/strong><\/th>/);
  assert.match(html, /<td><a href="Doc\.md">first<\/a><\/td>/);
  assert.match(html, /^<table><thead>/);
});

test('nested tables remain standalone tables with cell references and alignment intact', async () => {
  const table = '| **Term** | Reference |\n| :--- | ---: |\n| alpha | [[Target\\|Label]] |';
  const cases = [
    table,
    '- Parent\n\n' + table.split('\n').map(line => '    ' + line).join('\n'),
    '- Parent\n    - Child\n\n' + table.split('\n').map(line => '        ' + line).join('\n'),
    '> [!note] Table\n>\n' + table.split('\n').map(line => '> ' + line).join('\n'),
    '- Parent\n\n    > [!note] Table\n    >\n' + table.split('\n').map(line => '    > ' + line).join('\n'),
  ];
  const flatten = nodes => nodes.flatMap(node => [node, ...flatten(node.children)]);
  for (const source of cases) {
    const blocks = flatten(outline(source)).filter(block => block.type === 'table');
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].text, table);
    assert.match(tableHtml(blocks[0].text), /<strong>Term<\/strong>/);
    const cells = [];
    const html = await richTableHtml(blocks[0].text, async text => { cells.push(text); return text; });
    assert.deepEqual(cells, ['**Term**', 'Reference', 'alpha', '[[Target\\|Label]]']);
    assert.match(html, /<td>alpha<\/td>/);
  }
});

test('ZIP preview reports referenced empty media', async () => {
  const zip = new JSZip();
  zip.file('Example vault/Note.md', '![[Recording.m4a]]');
  zip.file('Example vault/Recording.m4a', new Uint8Array());
  const plan = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  assert.deepEqual(plan.emptyMedia, ['Recording.m4a']);
  assert.ok(plan.issues.some(issue => issue.kind === 'media' && /empty/i.test(issue.detail)));
});
