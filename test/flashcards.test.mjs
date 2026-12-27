import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { basicCases, childCases } from '../testing/flashcard-cases.mjs';
import { sdk } from '../testing/sdk.mjs';
import { flashcardSyntax, inspectMarkdown, inspectZip } from '../src/migration/model.mjs';
import { bindPlanToKnowledgeBase, migrate, prepareImportPlan } from '../src/migration/engine.mjs';

for (const [source, direction, semanticType, marker] of basicCases) test(`previous basic syntax: ${source}`, () => {
  const parsed = flashcardSyntax(source);
  assert.deepEqual(parsed.diagnostics, []);
  assert.equal(parsed.card.kind, 'basic');
  assert.equal(parsed.card.direction, direction);
  assert.equal(parsed.card.semanticType, semanticType);
  assert.equal(parsed.card.marker, marker);
  assert.ok(parsed.card.back);
});

for (const [source, kind, direction, semanticType] of childCases) test(`previous child-card syntax: ${source}`, () => {
  const parsed = flashcardSyntax(source);
  assert.deepEqual(parsed.diagnostics, []);
  assert.equal(parsed.card.kind, kind);
  assert.equal(parsed.card.direction, direction);
  assert.equal(parsed.card.semanticType, semanticType);
});

const text = rich => rich.map(part => typeof part === 'string' ? part : part.text ?? '').join('');
const type = semantic => semantic === 'concept' ? 1 : semantic === 'descriptor' ? 2 : undefined;

test('all previous basic formats write the expected semantic type and direction', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n' + basicCases.map(([line]) => `- ${line}`).join('\n')], 'Basic.md'));
  const plan = await bindPlanToKnowledgeBase(plugin, source), result = await migrate(plugin, plan);
  for (const [index, [line, direction, semantic, marker]] of basicCases.entries()) {
    const block = plan.notes[0].blocks[index], rem = rems.get(result.blocks[`Basic.md:${block.offset}`]);
    assert.equal(rem.type, type(semantic), line);
    assert.equal(rem.direction, direction, line);
    const split = line.indexOf(marker);
    assert.equal(text(rem.text), line.slice(0, split).trim(), line);
    assert.equal(text(rem.backText), line.slice(split + marker.length).trim(), line);
  }
});

test('all previous child-card formats create native powerups and direct answer items', async () => {
  const { plugin, rems } = sdk();
  const body = childCases.map(([line]) => `- ${line}\n  - First answer\n  - Second answer`).join('\n');
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n' + body], 'Children.md'));
  const plan = await bindPlanToKnowledgeBase(plugin, source), result = await migrate(plugin, plan);
  for (const [index, [line, kind, direction, semantic]] of childCases.entries()) {
    const block = plan.notes[0].blocks[index], rem = rems.get(result.blocks[`Children.md:${block.offset}`]);
    assert.ok(rem.powerups.has(kind === 'multiple-choice' ? 'mc' : 'w'), line);
    assert.equal(rem.type, type(semantic), line);
    assert.equal(rem.direction, direction, line);
    assert.equal(rem.children.length, 2);
    assert.equal(rem.backText, undefined, 'child cards use the native powerup, not a fabricated blank answer');
    for (const id of rem.children) {
      const answer = rems.get(id);
      assert.equal(answer.cardItem, true, line);
      if (kind === 'list') assert.equal(answer.numbered, true, line);
    }
  }
});

test('adjacent plain lines and indented answers keep separate Rems in tagged notes', async () => {
  const { plugin, rems } = sdk();
  const body = 'First >> One\nSecond :: Two\nThird >>>\n  Answer A\n  Answer B';
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n' + body], 'Lines.md'));
  const plan = await bindPlanToKnowledgeBase(plugin, source), result = await migrate(plugin, plan);
  const rows = plan.notes[0].blocks.map(b => rems.get(result.blocks[`Lines.md:${b.offset}`]));
  assert.equal(rows.length, 3);
  assert.equal(text(rows[0].text), 'First');
  assert.equal(text(rows[1].backText), 'Two');
  assert.equal(rows[2].children.length, 2);
  const ordinary = await prepareImportPlan(plugin, source, { flashcardMode: 'off', timestampSource: 'yaml' });
  assert.equal(ordinary.notes[0].blocks.length, 1, 'ordinary Markdown paragraph structure remains intact');
});

test('vault links, attachments, portals, cloze hints and clusters survive card conversion', async () => {
  const zip = new JSZip();
  zip.file('Cards.md', '---\ntags: [flashcards]\n---\n- Context #cluster\n  - Author :: [[Target|Name]] #answer-tag\n  - Items ;>>1.\n    - See [[Target]] and ![[Media/mark.svg]].\n    - {{Capital}}{({city})} and ==Other=={({hint})}\n    - ![[Target#Section]]\n- > [!note] Callout\n  > Descriptor ;; [[Target]]');
  zip.file('Target.md', '# Section\n\nShared body');
  zip.file('Media/mark.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
  assert.equal(plan.flashcardAnalysis.errors, 0);
  const result = await migrate(plugin, plan);
  const root = rems.get(result.blocks['Cards.md:0']);
  assert.ok(root.powerups.has('cc'));
  assert.equal(text(root.text), 'Context');
  assert.ok(!result.tags['tag:cluster']);
  const author = [...rems.values()].find(r => text(r.text) === 'Author');
  assert.equal(author.type, 1);
  assert.ok(author.backText.some(p => p.qId === result.docs['Target.md']));
  assert.ok(author.tags.has(result.tags['tag:answer-tag']));
  assert.ok([...rems.values()].some(r => r.text.some(p => p.i === 'i' && p.url.startsWith('%LOCAL_FILE%'))));
  const hintRow = [...rems.values()].find(r => r.text.some(p => p.text === 'Capital' && p.cId));
  assert.deepEqual(hintRow.text.filter(p => p?.['cloze-hint']).map(p => p.text), ['city', 'hint']);
  assert.equal(new Set(hintRow.text.filter(p => p?.cId).map(p => p.cId)).size, 1);
  assert.ok(hintRow.text.filter(p => p?.['cloze-hint']).every(p => !p.cId));
  assert.equal(result.report.portals, 1);
  const descriptor = [...rems.values()].find(r => text(r.text) === 'Descriptor');
  assert.equal(descriptor.type, 2);
  assert.ok(descriptor.backText.some(p => p._id === result.docs['Target.md']));
});

test('invalid child cards fail during preview and cannot create partial imports', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n- Empty >>>\n- Empty list >>1.\n- Empty choice >>A)'], 'Invalid.md'));
  const plan = await prepareImportPlan(plugin, source);
  assert.equal(plan.flashcardAnalysis.errors, 3);
  await assert.rejects(migrate(plugin, plan), /Fix 3 flashcard errors/);
  assert.equal(rems.size, 0);
  const ordinary = await prepareImportPlan(plugin, source, { flashcardMode: 'off' });
  assert.equal(ordinary.flashcardAnalysis.errors, 0);
});

test('block embeds still include a whole source paragraph after flashcard line splitting', async () => {
  const zip = new JSZip();
  zip.file('Cards.md', '---\ntags: [flashcards]\n---\nFirst >> One\nSecond >> Two\n\n^set');
  zip.file('Embed.md', '![[Cards#^set]]');
  const { plugin, rems } = sdk();
  const plan = await bindPlanToKnowledgeBase(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
  const result = await migrate(plugin, plan);
  const cards = plan.notes.find(n => n.path === 'Cards.md');
  const ids = cards.blocks.map(block => result.blocks[`Cards.md:${block.offset}`]);
  assert.equal(ids.length, 2);
  const portal = rems.get(Object.values(result.portals)[0]);
  assert.deepEqual(portal.included, ids);
  assert.equal(text(rems.get(ids[0]).backText), 'One');
  assert.equal(text(rems.get(ids[1]).backText), 'Two');
});

test('code, references, escaped delimiters and literal cluster markers stay untouched', () => {
  for (const source of ['`Front >> Back`', '``value ` :: other``', '[[A >> B]]', '[A](https://example.com/a;;b)', 'A \\>> B'])
    assert.equal(flashcardSyntax(source).card, undefined, source);
  for (const source of ['`#cluster`', '[[Target|#cluster]]', '{{#cluster}}'])
    assert.equal(flashcardSyntax(source).cluster, false, source);
  assert.equal(flashcardSyntax('Question == Answer').card.kind, 'basic');
  assert.equal(flashcardSyntax('Text ==one== and ==two==').card.kind, 'cloze');
  assert.equal(flashcardSyntax('[[Target {{literal}}]]').hasCloze, false);
});

test('tilde fences and indented code cannot create cards in tagged notes', async () => {
  const { plugin, rems } = sdk();
  const source = await inspectMarkdown(new File(['---\ntags: [flashcards]\n---\n~~~text\nFront >> Back\n{{literal}} #cluster\n~~~\n\n    Other :: Definition'], 'Code.md'));
  const plan = await prepareImportPlan(plugin, source), result = await migrate(plugin, plan);
  assert.equal(plan.flashcardAnalysis.cards, 0);
  for (const block of plan.notes[0].blocks) {
    const rem = rems.get(result.blocks[`Code.md:${block.offset}`]);
    assert.ok(rem.text[0].code != null);
    assert.equal(rem.direction, 'none');
    assert.equal(rem.backText, undefined);
    assert.ok(!rem.powerups.has('cc'));
  }
});
