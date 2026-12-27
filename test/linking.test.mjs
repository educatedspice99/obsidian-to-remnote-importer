import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { sdk } from '../testing/sdk.mjs';
import { inspectMarkdown, inspectZip, outline, resolveTarget, selectNotes } from '../src/migration/model.mjs';
import { anchorBlocks } from '../src/migration/linking.mjs';
import { bindPlanToKnowledgeBase, migrate, prepareImportPlan } from '../src/migration/engine.mjs';

const flat = blocks => blocks.flatMap(b => [b, ...flat(b.children)]);
const text = rem => rem.text.map(p => typeof p === 'string' ? p : p.text ?? '').join('');
async function fixture(name = 'Linking test vault.zip') {
  return inspectZip(new Blob([await readFile(new URL(`../fixtures/linking-test-vault/${name}`, import.meta.url))]));
}
async function complete(plugin, plan) {
  const state = await migrate(plugin, plan);
  assert.equal(state.done, true);
  return state;
}

test('literal code creates no Stubs, inline tags or flashcards during import', async () => {
  const source = await inspectMarkdown(new File([
    '---\ntags: [flashcards]\n---\nTitle\n===\n\n~~~md\n[[Future]]\n#fake\n{{code}}\n~~~\n\n``code ` [[Other]] #hidden {{literal}}`` and #real',
  ], 'Code.md'));
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, source);
  assert.equal(plan.linkAnalysis.missingTargets.length, 0);
  const state = await complete(plugin, plan);
  assert.equal(state.report.stubs, 0);
  const names = Object.keys(state.tags);
  assert.ok(names.includes('tag:real'));
  assert.ok(!names.includes('tag:hidden') && !names.includes('tag:fake'));
  assert.ok(![...rems.values()].some(r => r.text.some(p => p?.cId)));
  assert.equal(text(rems.get(state.blocks['Code.md:0'])), 'Title');
});

test('list headings and callouts become the item itself without an empty wrapper', () => {
  const heading = outline('- ### Heading\n  - Child', { nestHeadings: false })[0];
  assert.equal(heading.type, 'heading'); assert.equal(heading.text, 'Heading');
  assert.equal(heading.children[0].text, 'Child');
  const box = outline('- > [!note] Title\n  > Body', { nestHeadings: false })[0];
  assert.equal(box.type, 'blockquote'); assert.equal(box.text, 'Title');
  assert.equal(box.children[0].text, 'Body');
});

test('explicit missing paths cannot fall back to another folder; relative links resolve from their source', () => {
  const paths = new Map([['a/topic.md', 'A/Topic.md'], ['b/topic.md', 'B/Topic.md'], ['root.md', 'Root.md']]);
  assert.equal(resolveTarget('Missing/Topic', 'Note.md', paths).kind, 'missing');
  assert.equal(resolveTarget('Topic', 'Note.md', paths).kind, 'ambiguous');
  assert.equal(resolveTarget('../Topic.md', 'A/Sub/Note.md', paths, new Map(), 'markdown').path, 'A/Topic.md');
  assert.equal(resolveTarget('B/Topic', 'A/Note.md', paths).path, 'B/Topic.md');
});

test('prose around a block embed preserves emphasis across its new block boundaries', () => {
  const blocks = outline('**Before ![[Target]] after**', { nestHeadings: false });
  assert.deepEqual(blocks.map(b => b.text), ['**Before**', '![[Target]]', '**after**']);
  assert.deepEqual(outline('**![[Target]]**', { nestHeadings: false }).map(b => b.text), ['![[Target]]']);
});

test('heading paths and structured block IDs select source ranges and remove visible markers', async () => {
  const plan = await fixture(), note = plan.notes.find(n => n.path === 'Targets/Battery.md');
  const selection = anchorBlocks(note, 'Included section');
  assert.equal(selection.kind, 'heading');
  assert.ok(selection.blocks.some(b => /SUBSECTION INCLUDED/.test(b.text)));
  assert.ok(!selection.blocks.some(b => /OUTSIDE SECTION/.test(b.text)));
  assert.equal(anchorBlocks(note, 'Group B#Details').blocks[1].text.startsWith('DETAILS B'), true);
  assert.equal(anchorBlocks(note, '^battery-list').blocks.length, 2);
  assert.ok(!flat(note.blocks).some(b => /\^battery-/.test(b.text)));
});

test('basic vault orchestration writes shared ordinary Stubs, alias IDs, labels, and portal IDs', async () => {
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await fixture());
  const state = await complete(plugin, plan);
  assert.equal(plan.issues.length, 0, 'planned Stub destinations are informational, not import errors');
  assert.deepEqual(state.report, { documents: 15, dailyNotes: 0, stubs: 3, portals: 8, nativeAliases: 3, ambiguous: 0, missingAnchors: 0, unsupported: 0, cyclicEmbeds: 0, warnings: 0,
    resolvedLinks: plan.linkAnalysis.resolved + plan.linkAnalysis.missingOccurrences, attachmentIssues: 0, dateIssues: 0 });
  for (const id of Object.values(state.stubs)) {
    const rem = rems.get(id);
    assert.equal(rem.document, false); assert.equal(rem.type, 0);
    assert.ok(rem.tags.has(state.tags.__stub__)); assert.equal(rem.direction, 'none');
  }
  assert.notEqual(state.stubs['a/planned topic'], state.stubs['b/planned topic']);
  assert.equal(rems.get(state.docs['Targets/Empty.md']).document, true);
  const links = plan.notes.find(n => n.path === '01 Links.md');
  const remFor = phrase => rems.get(state.blocks[`01 Links.md:${flat(links.blocks).find(b => b.text.includes(phrase)).offset}`]);
  assert.ok(remFor('One-off label').text.some(p => p.text === 'the battery mentioned here' && p.qId === state.docs['Targets/Battery.md']));
  assert.ok(remFor('Declared alias').text.some(p => p.aliasId === state.aliases['Targets/Battery.md'].Cell));
  assert.ok(remFor('Alias-only lookup').text.some(p => p.aliasId === state.aliases['Targets/Battery.md'].Cell));
  assert.deepEqual(rems.get(state.docs['Targets/Battery.md']).aliases.map(a => a.text[0]), ['Cell', 'Energy unit']);
  assert.equal(typeof state.aliases['Targets/Battery.md'].Cell, 'string');
  assert.equal(state.aliases['Targets/Battery.md'].Cell,
    rems.get(state.docs['Targets/Battery.md']).aliases.find(alias => alias.text[0] === 'Cell').aliasId);
  const embeds = plan.notes.find(n => n.path === '02 Embeds.md');
  const section = flat(embeds.blocks).find(b => b.text === '![[Targets/Battery#Included section]]');
  const portal = rems.get(state.blocks[`02 Embeds.md:${section.offset}`]);
  assert.equal(portal.portal, true);
  const included = portal.included.map(id => text(rems.get(id))).join('\n');
  assert.match(included, /SECTION START/); assert.match(included, /SUBSECTION INCLUDED/); assert.doesNotMatch(included, /OUTSIDE SECTION/);
  for (const id of portal.included) assert.equal(rems.get(id).parent, state.docs['Targets/Battery.md']);
  const source = rems.get(portal.included[1]); await source.setText(['Edited source']);
  assert.equal(text((await portal.getPortalDirectlyIncludedRem())[1]), 'Edited source');
  const future = state.stubs['future idea'];
  const allRefs = [...rems.values()].flatMap(r => r.text).filter(p => p && typeof p === 'object' && (p._id === future || p.qId === future));
  assert.equal(allRefs.length, 4);
  assert.equal([...rems.values()].flatMap(r => Object.values(r.properties).flat()).filter(p => p?._id === future || p?.qId === future).length, 1);
  assert.equal([...rems.values()].filter(r => r.included.includes(future)).length, 1);
});

test('missing names that match JavaScript object keys remain ordinary named Stubs', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File(['[[constructor]] and [[__proto__]]'], 'Names.md'));
  const plan = await bindPlanToKnowledgeBase(plugin, source), state = await complete(plugin, plan);
  assert.equal(Object.keys(state.stubs).length, 2);
  assert.equal(text(rems.get(state.stubs.constructor)), 'constructor');
  assert.equal(text(rems.get(state.stubs.__proto__)), '__proto__');
});

test('edge cases report ambiguity, invalid dates, missing anchors, and missing media without wrong destinations', async () => {
  const { plugin, rems, slots } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await fixture('Linking test vault - edge cases.zip'));
  const state = await complete(plugin, plan);
  assert.equal(state.report.ambiguous, 1); assert.equal(state.report.missingAnchors, 2);
  assert.equal(state.report.stubs, 4);
  assert.ok(state.stubs['missing/topic']); assert.ok(!state.stubs.topic);
  assert.ok(!Object.keys(state.stubs).some(k => k.endsWith('.png') || !k));
  assert.equal(plan.notes.find(n => n.path === '09 Invalid date.md').properties.created, undefined);
  assert.equal(plan.metadata.fields.find(f => f.name === 'created').type, 'date');
  const doc = rems.get(state.docs['05 Dates.md']);
  const created = [...slots.values()].find(r => r.schema.name === 'created');
  assert.equal(created.schema.propertyType, 'date');
  assert.ok(doc.properties[created._id][0]._id);
  assert.ok(plan.issues.some(i => i.kind === 'media' && i.detail.includes('not-supplied.png')));
});

test('recursive and self embeds finish as references with explicit diagnostics', async () => {
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await fixture('Linking test vault - cycles.zip'));
  const state = await complete(plugin, plan);
  assert.equal(state.report.cyclicEmbeds, 3); assert.equal(state.report.portals, 0);
  assert.equal([...rems.values()].filter(r => r.portal).length, 0);
});

test('alias rejection preserves labels through native internal links and reports the failure', async () => {
  const { plugin, rems } = sdk(), create = plugin.rem.createRem;
  plugin.rem.createRem = async () => { const rem = await create(); rem.getOrCreateAliasWithText = async () => undefined; return rem; };
  const plan = await bindPlanToKnowledgeBase(plugin, await fixture());
  const state = await complete(plugin, plan);
  assert.equal(state.report.nativeAliases, 0); assert.equal(state.warnings.length, 3);
  assert.ok([...rems.values()].some(r => r.text.some(p => p.qId === state.docs['Targets/Battery.md'] && p.text === 'Cell')));
});

test('table anchors and forward cell links target native tables, not the removed receipt wrappers', async () => {
  const zip = new JSZip();
  zip.file('One.md', '[[#^one]]\n\n![[#^one]]\n\n| Link |\n| --- |\n| [[Two#^two]] |\n\n^one');
  zip.file('Two.md', '| Value |\n| --- |\n| Destination |\n\n^two');
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
  const state = await complete(plugin, plan);
  const one = plan.notes.find(n => n.path === 'One.md'), two = plan.notes.find(n => n.path === 'Two.md');
  const a = one.blocks.find(b => b.type === 'table'), b = two.blocks.find(b => b.type === 'table');
  const aid = state.blocks[`One.md:${a.offset}`], bid = state.blocks[`Two.md:${b.offset}`];
  assert.ok(rems.get(aid).html); assert.ok(rems.get(bid).html);
  assert.ok(rems.get(aid).children.some(id => rems.get(id).text.some(p => p.i === 'q' && p._id === bid)));
  const portal = [...rems.values()].find(r => r.portal);
  assert.deepEqual(portal.included, [aid]);
  assert.equal(rems.get(aid).parent, state.docs['One.md']);
  assert.ok(!rems.get(state.docs['One.md']).children.includes(state.tableReceipts[`One.md:${a.offset}`]));
  assert.equal(state.warnings?.length ?? 0, 0);
});


test('each import ignores old storage and starts from its selected source', async () => {
  const { plugin, rems, local } = sdk();
  const source = await inspectMarkdown(new File(['[[Future]]'], 'Note.md'));
  const plan = await prepareImportPlan(plugin, source);
  local.set(`migration:${plan.fingerprint}`, { folders: { __unwritten__: 'deleted-rem' }, phase: 'stubs' });
  plugin.storage = { getLocal: async () => { throw Error('Import must not read storage'); }, setLocal: async () => { throw Error('Import must not write storage'); } };
  const first = await migrate(plugin, plan);
  const secondPlan = await prepareImportPlan(plugin, source);
  const second = await migrate(plugin, secondPlan);
  assert.notEqual(first.docs['Note.md'], second.docs['Note.md']);
  assert.notEqual(first.stubs.future, second.stubs.future);
  assert.ok(rems.has(second.folders.__unwritten__));
  assert.equal(local.size, 1);
});
