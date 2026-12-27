import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sdk } from '../testing/sdk.mjs';
import { inspectZip } from '../src/migration/model.mjs';
import { prepareImportPlan, migrate } from '../src/migration/engine.mjs';

test('wiki note, alias, heading and block references remain native; Markdown syntax remains links', async () => {
  const zip = new JSZip();
  zip.file('Target.md', '---\naliases: [Cell]\n---\n## Details\n\nA fact. ^fact');
  const cases = ['[[Target]]', '[[Target|Cell]]', '[[Cell]]', '[[Target#Details]]', '[[Target#^fact]]',
    '[[Target|one-off phrase]]', '[Cell](Target.md)', '[Target](Target.md)', '[section](Target.md#Details)',
    '[[Target#Details|custom section wording]]'];
  zip.file('Source.md', cases.join('\n\n'));
  const { plugin, rems } = sdk();
  const plan = await prepareImportPlan(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])), { timestampSource: 'yaml' });
  const state = await migrate(plugin, plan);
  const source = rems.get(state.docs['Source.md']);
  const rows = source.children.map(id => rems.get(id).text);
  for (let i = 0; i < 5; i++) {
    assert.ok(rows[i].some(p => p?.i === 'q'), cases[i]);
    assert.ok(!rows[i].some(p => p?.qId || p?.url), cases[i]);
  }
  const target = plan.notes.find(n => n.path === 'Target.md');
  const headingId = state.blocks[`Target.md:${target.blocks.find(b => b.type === 'heading').offset}`];
  const factId = state.blocks[`Target.md:${target.blocks.find(b => b.text.includes('A fact')).offset}`];
  assert.equal(rows[3].find(p => p?.i === 'q')._id, headingId);
  assert.equal(rows[4].find(p => p?.i === 'q')._id, factId);
  for (const i of [5, 6, 7, 8, 9]) {
    assert.ok(rows[i].some(p => p?.i === 'm' && p.qId), cases[i]);
    assert.ok(!rows[i].some(p => p?.i === 'q'), cases[i]);
  }
  assert.equal(rows[8].find(p => p?.qId).qId, headingId);
  assert.equal(rows[9].find(p => p?.qId).qId, headingId);
  assert.deepEqual(rems.get(state.docs['Target.md']).aliases.map(a => a.text[0]), ['Cell']);
});
