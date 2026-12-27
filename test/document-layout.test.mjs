import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inspectMarkdown, outline, references } from '../src/migration/model.mjs';
import { configureDocumentLayout, formatBlockquote, inlineContainer } from '../src/migration/engine.mjs';

test('ordinary Markdown headings do not introduce indentation; actual nested lists still do', () => {
  const blocks = outline('# Section\n\nParagraph\n\n## Subsection\n\n- Parent\n  - Child\n\nLast paragraph', { nestHeadings: false });
  assert.deepEqual(blocks.map(b => b.type), ['heading', 'paragraph', 'heading', 'item', 'paragraph']);
  assert.equal(blocks[3].children[0].text, 'Child');
  assert.equal(blocks[0].children.length, 0);
  assert.equal(blocks[2].children.length, 0);
});

test('the flashcards tag keeps heading-based outlining', async () => {
  const body = '# Section\n\nParagraph\n\n## Subsection\n\nMore text';
  const ordinary = await inspectMarkdown(new File([body], 'Ordinary.md'));
  const cards = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n' + body], 'Cards.md'));
  assert.equal(ordinary.notes[0].blocks.length, 4);
  assert.equal(cards.notes[0].blocks.length, 1);
  assert.equal(cards.notes[0].blocks[0].children[1].text, 'Subsection');
});

test('the dummy document covers flat headings, nested lists, callouts, code, a table, divider, and footnotes', async () => {
  const source = await readFile(new URL('../fixtures/Markdown rendering test.md', import.meta.url));
  const plan = await inspectMarkdown(new File([source], 'Markdown rendering test.md'));
  const note = plan.notes[0], all = note.blocks.flatMap(function walk(b) { return [b, ...b.children.flatMap(walk)]; });
  for (const type of ['heading', 'paragraph', 'item', 'blockquote', 'code', 'table', 'thematicBreak', 'footnoteDefinition'])
    assert.ok(all.some(b => b.type === type), `Missing scenario: ${type}`);
  for (const level of [1, 2, 3, 4, 5, 6]) assert.ok(note.blocks.some(b => b.type === 'heading' && b.depth === level));
  assert.equal(note.flashcards, false);
  assert.equal(all.filter(b => b.footnoteId).length, 2);
  assert.equal(plan.issues.length, 0);
  assert.equal(plan.usedMedia.length, 0);
});

test('native document layout is set and read back, with ordinary notes hidden and cards visible', async () => {
  let stored;
  const rem = { setPowerupProperty: async (code, slot, value) => {
    assert.equal(code, 'o'); assert.equal(slot, 'HideBullets'); stored = value[0];
  }, getPowerupProperty: async () => stored };
  await configureDocumentLayout(rem, { path: 'Ordinary.md', flashcards: false });
  assert.equal(stored, 'true');
  await configureDocumentLayout(rem, { path: 'Cards.md', flashcards: true });
  assert.equal(stored, 'false');
});

test('callout collapse includes the required document context', async () => {
  let context;
  const rem = { addPowerup: async () => {}, setPowerupProperty: async () => {},
    setIsCollapsed: async (_, portalId) => { assert.ok(portalId); context = portalId; }, setText: async () => {} };
  const plugin = { richText: { parseFromMarkdown: async text => [text] } };
  await formatBlockquote(plugin, {}, { path: 'Sample.md' }, { text: 'A title', callout: { type: 'note', collapsed: false } },
    { docs: { 'Sample.md': 'document-id' } }, rem);
  assert.equal(context, 'document-id');
});

test('footnote-looking text inside inline code stays code', () => {
  assert.deepEqual(references('`[^one]` and [^two]').map(r => r.target), ['two']);
});

test('expanded callouts retain native paragraph/list children, like folded callouts', async () => {
  const block = outline('> [!note] Title\n> First **body**.\n>\n> Next paragraph.\n>\n> 1. One\n> 2. Two\n>    - Nested', { nestHeadings: false })[0];
  const note = { path: 'N.md', flashcards: false };
  assert.equal(inlineContainer(note, block), false);
  const calls = [];
  let text;
  const plugin = { richText: { parseFromMarkdown: async source => { calls.push(source); return [source]; } } };
  const rem = { addPowerup: async () => {}, setPowerupProperty: async () => {}, setIsCollapsed: async () => {}, setText: async rich => { text = rich; } };
  await formatBlockquote(plugin, {}, note, block, { docs: { 'N.md': 'doc' } }, rem);
  assert.equal(text.join(''), 'Title');
  assert.equal(block.children.length, 4);
  assert.equal(block.children[0].text, 'First **body**.');
  assert.ok(calls.every(source => !source.includes('\n\n')), 'paragraph separation bypasses the Markdown parser');
  assert.equal(inlineContainer({ ...note, flashcards: true }, block), false, 'flashcard hierarchy remains unchanged');
});

test('collapsed callouts and complex containers retain real child blocks', () => {
  const note = { flashcards: false };
  const collapsed = outline('> [!tip]- Title\n> Body')[0];
  const code = outline('> [!note] Code\n>\n> ```js\n> console.log(1);\n> ```')[0];
  assert.equal(inlineContainer(note, collapsed), false);
  assert.equal(inlineContainer(note, code), false);
});

test('ordinary quotes merge paragraphs with a visible marker for nested quoted text', async () => {
  const block = outline('> First\n>\n> Second\n>\n> > Nested')[0];
  let text;
  const rem = { setIsQuote: async () => {}, setText: async value => { text = value; } };
  await formatBlockquote({ richText: { parseFromMarkdown: async value => [value] } }, {}, { flashcards: false }, block, {}, rem);
  assert.equal(text.join(''), 'First\n\nSecond\n\n│ Nested');
});
