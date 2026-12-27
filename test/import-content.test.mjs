import { sdk } from '../testing/sdk.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { inspectMarkdown, inspectZip, selectNotes } from '../src/migration/model.mjs';
import { bindPlanToKnowledgeBase, migrate, richTextWithReferences } from '../src/migration/engine.mjs';

test('tagged clozes share an ID within each bullet, including highlights, references and card answers', async () => {
  const zip = new JSZip();
  zip.file('Cards.md', '---\ntags: [flashcards]\n---\n- Sentence {{one}} and ==two==.\n- Separate {{three}} and {{four}}.\n- {{prompt}} >> {{answer}}\n- A {{[[Target|label]]}} with {{text}}.\n- Code `{{literal}} ==literal==` then {{actual}} and ==second==.');
  zip.file('Target.md', 'Destination');
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
  const result = await migrate(plugin, plan);
  const note = plan.notes.find(n => n.path === 'Cards.md');
  const rows = note.blocks.map(block => rems.get(result.blocks[`Cards.md:${block.offset}`]));
  const ids = row => [...row.text, ...(row.backText ?? [])].filter(p => p?.cId).map(p => p.cId);
  for (const row of rows) {
    assert.equal(ids(row).length, 2);
    assert.equal(new Set(ids(row)).size, 1);
  }
  assert.equal(new Set(rows.map(row => ids(row)[0])).size, rows.length);
  assert.equal(rows[2].text.find(p => p?.cId).cId, rows[2].backText.find(p => p?.cId).cId);
  assert.ok(rows[3].text.some(p => p.qId === result.docs['Target.md'] && p.cId));
  assert.ok(rows[4].text.some(p => typeof p === 'string' && p.includes('`{{literal}} ==literal==`')));
});

test('disabled flashcard behavior preserves both cloze syntaxes as text', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n- {{one}} and ==two=='], 'Ordinary.md'));
  const { prepareImportPlan } = await import('../src/migration/engine.mjs');
  const plan = await prepareImportPlan(plugin, source, { flashcardMode: 'off', timestampSource: 'yaml' });
  const result = await migrate(plugin, plan);
  const rem = rems.get(result.blocks[`Ordinary.md:${plan.notes[0].blocks[0].offset}`]);
  assert.equal(rem.text.join(''), '• {{one}} and ==two==');
  assert.ok(!rem.text.some(p => p?.cId));
});

test('formatting a callout keeps its original cloze group', async () => {
  const { plugin, rems } = sdk();
  const writes = new Map(), create = plugin.rem.createRem;
  plugin.rem.createRem = async () => {
    const rem = await create(), setText = rem.setText;
    rem.setText = async text => {
      const ids = text.filter(part => part?.cId).map(part => part.cId);
      if (ids.length) writes.set(rem._id, [...(writes.get(rem._id) ?? []), ids]);
      await setText(text);
    };
    return rem;
  };
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n> [!note] {{one}} and ==two==\n> Body'], 'Callout.md'));
  const plan = await bindPlanToKnowledgeBase(plugin, source), result = await migrate(plugin, plan);
  const rem = rems.get(result.blocks['Callout.md:0']);
  assert.equal(writes.get(rem._id).length, 1, 'callout styling must not rewrite the parsed flashcard title');
  assert.equal(new Set(writes.get(rem._id).flat()).size, 1);
});

test('plain list properties use native Options and mixed lists preserve linked targets', async () => {
  const zip = new JSZip();
  zip.file('One.md', '---\nlabels: [Ready, Draft]\nauthors: ["[[Writer]]", Guest]\neditor: "[[Writer]]"\n---\nBody');
  zip.file('Two.md', '---\nlabels: [Published, Ready]\n---\nBody');
  zip.file('Writer.md', 'Biography');
  const { plugin, rems, slots } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
  const state = await migrate(plugin, plan);
  const source = rems.get(state.docs['One.md']);
  const slot = name => {
    const field = plan.metadata.fields.find(f => f.name === name);
    return [...source.powerups].map(code => slots.get(`${code}:${field.code}`)).find(Boolean);
  };
  const labels = slot('labels'), authors = slot('authors'), editor = slot('editor');
  assert.equal(Object.hasOwn(labels.schema, 'selectSourceType'), false, 'Options must omit the source parameter at the runtime API boundary');
  assert.deepEqual(Object.values(labels.schema.enumValues).sort(), ['Draft', 'Published', 'Ready']);
  assert.deepEqual(source.properties[labels._id].map(p => rems.get(p._id).text[0]), ['Ready', 'Draft']);
  assert.ok(source.properties[labels._id].every(p => rems.get(p._id).parent === labels._id));
  assert.equal(authors.schema.selectSourceType, 'any');
  assert.equal(source.properties[authors._id][0]._id, state.docs['Writer.md']);
  assert.equal(rems.get(source.properties[authors._id][1]._id).text[0], 'Guest');
  assert.equal(rems.get(source.properties[authors._id][1]._id).parent, authors._id);
  assert.equal(editor.schema.selectSourceType, 'any');
  assert.equal(source.properties[editor._id][0]._id, state.docs['Writer.md']);
  assert.ok(!Object.hasOwn(state.folders, '__property_values__'));
});

test('synthetic document writes typed metadata without duplicate timestamps, source list markers, and sibling tables', async () => {
  const { plugin, rems, slots } = sdk();
  const bytes = await readFile(new URL('../fixtures/Markdown rendering test.md', import.meta.url));
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectMarkdown(new File([bytes], 'Markdown rendering test.md')));
  const state = await migrate(plugin, plan);
  assert.equal(state.done, true);
  const note = plan.notes[0], doc = rems.get(state.docs[note.path]);
  const property = name => [...slots.values()].find(rem => rem.schema.name === name);
  assert.equal(property('reviewed').schema.propertyType, 'checkbox');
  assert.deepEqual(doc.properties[property('reviewed')._id], ['Yes']);
  assert.deepEqual(doc.properties[property('archived')._id], ['No']);
  assert.equal(property('rating').schema.propertyType, 'number');
  assert.deepEqual(doc.properties[property('rating')._id], ['4.5']);
  assert.equal(property('published').schema.propertyType, 'date');
  assert.equal(rems.get(doc.properties[property('published')._id][0]._id).text[0], '2026-01-02');
  assert.equal(doc.properties[property('website')._id][0].url, 'https://example.com/markdown-test');
  assert.equal(rems.get(doc.properties[property('created')._id][0]._id).text[0], '2025-04-03');
  assert.equal(property('created').schema.propertyType, 'date');
  assert.equal(property('created (ISO timestamp)'), undefined);
  assert.equal(property('empty_value'), undefined);
  const get = block => rems.get(state.blocks[`${note.path}:${block.offset}`]);
  const leaf = note.blocks.find(b => b.type === 'item' && b.number == null && b.checked == null && !b.children.length);
  assert.equal(get(leaf).text[0], '• ');
  const parent = note.blocks.find(b => b.type === 'item' && b.number == null && b.children.length);
  assert.ok(!get(parent).text.join('').startsWith('• '));
  const numbered = note.blocks.find(b => b.number === 1);
  assert.equal(get(numbered).numbered, true);
  assert.ok(!get(numbered).text.join('').startsWith('1. '));
  const callout = note.blocks.find(b => b.callout && !b.callout.collapsed);
  const calloutText = get(callout).text.join('');
  assert.equal(get(callout).children.length, 3);
  assert.equal(calloutText, 'A callout title');
  assert.match(get(callout.children[0]).text.join(''), /The callout body/);
  const collapsed = note.blocks.find(b => b.callout?.collapsed);
  assert.ok(get(collapsed).children.length, 'collapsed callout retains a real collapsible body');
  const quote = note.blocks.find(b => b.type === 'blockquote' && !b.callout);
  assert.deepEqual(get(quote).children, []);
  assert.match(get(quote).text.join(''), /\n\nA second paragraph/);
  assert.match(get(quote).text.join(''), /│ A nested quotation/);
  const block = note.blocks.find(b => b.type === 'table'), receipt = rems.get(state.tableReceipts[`${note.path}:${block.offset}`]);
  const tableId = state.tables[`${note.path}:${block.offset}`][0];
  assert.equal(rems.get(tableId).parent, doc._id);
  assert.deepEqual(receipt.children, []);
  assert.equal(get(block)._id, tableId);
  assert.ok(!doc.children.includes(receipt._id));
  assert.equal(rems.get(receipt.parent).text[0], 'Import receipts');

});

test('native callout children keep references, footnotes, hashtags, and missing-link handling', async () => {
  const zip = new JSZip();
  zip.file('Note.md', '> [!note] Title\n> Body [[Target]] and [^one].\n>\n> More [[Missing]] #inside-callout\n\n[^one]: Footnote text');
  zip.file('Target.md', 'Target body');
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
  const state = await migrate(plugin, plan);
  const note = plan.notes.find(n => n.path === 'Note.md'), box = note.blocks[0];
  const rem = rems.get(state.blocks[`Note.md:${box.offset}`]);
  const definition = note.blocks.find(b => b.footnoteId === 'one');
  assert.equal(rem.children.length, 2);
  const first = rems.get(rem.children[0]), second = rems.get(rem.children[1]);
  assert.ok(first.text.some(p => p.i === 'q' && p._id === state.docs['Target.md']));
  assert.ok(first.text.some(p => p.i === 'q' && p._id === state.blocks[`Note.md:${definition.offset}`] && p.pin));
  assert.equal(rems.get(second.tag).text[0], 'inside-callout');
  assert.ok(second.text.some(p => p.i === 'q' && p._id === state.stubs.missing));
});

test('flashcard callouts keep child Rems and basic card behavior', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n> [!note] Context\n> Front >> Back'], 'Cards.md'));
  const plan = await bindPlanToKnowledgeBase(plugin, source);
  const state = await migrate(plugin, plan);
  const box = plan.notes[0].blocks[0];
  const rem = rems.get(state.blocks[`Cards.md:${box.offset}`]);
  assert.equal(rem.children.length, 1);
  const child = rems.get(rem.children[0]);
  assert.equal(child.text[0], 'Front');
  assert.equal(child.backText[0], 'Back');
  assert.equal(child.direction, 'forward');
});

test('large embedded images are uploaded instead of writing base64 into a Rem', async () => {
  const { plugin, rems } = sdk();
  const create = plugin.rem.createRem;
  plugin.rem.createRem = async () => {
    const rem = await create(), write = rem.setText;
    rem.setText = async text => {
      assert.ok(JSON.stringify(text).length * 2 < 921600, 'native size limit must not be reached');
      assert.ok(!JSON.stringify(text).includes('data:image/'), 'raw image data must never become Rem text');
      await write(text);
    };
    return rem;
  };
  const uri = `data:image/png;base64,${'A'.repeat(480000)}`;
  const source = await inspectMarkdown(new File([`Caption\n![embedded](${uri})`], 'Embedded.md'));
  const plan = await bindPlanToKnowledgeBase(plugin, source);
  assert.equal(plan.usedMedia.length, 1);
  const state = await migrate(plugin, plan);
  assert.equal(state.done, true);
  const block = plan.notes[0].blocks[0], rem = rems.get(state.blocks[`Embedded.md:${block.offset}`]);
  assert.ok(rem.text.includes('Caption\n'));
  assert.ok(rem.text.some(p => p.i === 'i' && p.url.startsWith('%LOCAL_FILE%')));
});

test('ordinary literal card delimiters survive a parser that would otherwise convert them', async () => {
  const plugin = { richText: { parseFromMarkdown: async text => [{ i: 'm', text: text.replaceAll('>>', '↔'), b: true }] } };
  const rich = await richTextWithReferences(plugin, {}, { path: 'N.md', flashcards: false }, 'front >> back and left -> right', {});
  assert.deepEqual(rich, [{ i: 'm', text: 'front >> back and left -> right', b: true }]);
});

test('YAML author links reuse imported pages; missing pages get references, not literal wiki-name options', async () => {
  const zip = new JSZip();
  zip.file('Book.md', '---\ntags: [book]\naliases: [Example book]\nauthors: ["[[People/Jane|Jane]]", "[[Missing writer]]"]\neditor: "[Jane](People/Jane.md)"\n---\nBook content');
  zip.file('People/Jane.md', '---\nreviewed: false\n---\nJane biography');
  zip.file('Native only.md', '---\nTags: [example]\nAliases: [Other name]\n---\nBody');
  const source = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  assert.ok(source.issues.some(i => /Property authors: Missing writer: missing/.test(i.detail)));
  const { plugin, rems, slots, schemas } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, source);
  const state = await migrate(plugin, plan);
  const book = rems.get(state.docs['Book.md']);
  const authors = [...slots.values()].find(r => r.schema.name === 'authors');
  const editor = [...slots.values()].find(r => r.schema.name === 'editor');
  assert.equal(authors.schema.propertyType, 'multi_select');
  assert.equal(editor.schema.propertyType, 'single_select');
  assert.equal(book.properties[authors._id][0].qId, state.docs['People/Jane.md']);
  assert.ok(!book.properties[authors._id][0].aliasId);
  assert.equal(book.properties[editor._id][0].qId, state.docs['People/Jane.md']);
  assert.equal(rems.get(book.properties[authors._id][1]._id).text[0], 'Missing writer');
  assert.ok(![...rems.values()].some(r => /^\[\[/.test(r.text[0] ?? '')));
  const shape = doc => [...doc.powerups].flatMap(code => schemas.get(code)?.options.slots ?? []).map(f => f.name).sort();
  assert.deepEqual(shape(book), ['authors', 'editor']);
  assert.deepEqual(shape(rems.get(state.docs['People/Jane.md'])), ['reviewed']);
  assert.deepEqual(shape(rems.get(state.docs['Native only.md'])), []);
});

test('a selected note links to an unselected author page without importing that page content', async () => {
  const zip = new JSZip();
  zip.file('Book.md', '---\nauthor: "[[Jane]]"\n---\nBook');
  zip.file('Jane.md', 'Biography outside the selected scope');
  const source = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  const { plugin, rems, slots } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, selectNotes(source, ['Book.md']));
  const state = await migrate(plugin, plan);
  const author = [...slots.values()].find(r => r.schema.name === 'author');
  const ref = rems.get(state.docs['Book.md']).properties[author._id][0];
  assert.equal(ref._id, state.linkedDocs['Jane.md']);
  assert.equal(rems.get(ref._id).text[0], 'Jane');
  assert.ok(![...rems.values()].some(r => r.text.includes('Biography outside the selected scope')));
});

