import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sdk } from '../testing/sdk.mjs';
import { inspectMarkdown, inspectZip } from '../src/migration/model.mjs';
import { prepareImportPlan, migrate } from '../src/migration/engine.mjs';
import { dailyNoteDate, dailyDateObject } from '../src/migration/daily-notes.mjs';

test('daily recognition requires an actual calendar date and a daily folder or tag', () => {
  const daily = (path, properties = {}) => dailyNoteDate({ path, properties });
  assert.equal(daily('Daily/2024-02-29.md'), '2024-02-29');
  assert.equal(daily('Archive/Daily Notes/2026-11-16.md'), '2026-11-16');
  assert.equal(daily('2026-11-16.md', { tags: ['daily-note'] }), '2026-11-16');
  assert.equal(daily('2026-11-16.md', { tags: '#daily-note' }), '2026-11-16');
  assert.equal(daily('Daily/2025-02-29.md'), null);
  assert.equal(daily('Daily/Readme.md'), null);
  assert.equal(daily('References/2026-11-16.md'), null);
  const date = dailyDateObject('2026-11-16');
  assert.deepEqual([date.getFullYear(), date.getMonth(), date.getDate()], [2026, 10, 16]);
});

test('daily imports append to the native day and cross-note links reuse that day', async () => {
  const { plugin, rems } = sdk();
  const native = await plugin.rem.createRem();
  await native.setText(['Native date title']);
  const existing = await plugin.rem.createRem();
  await existing.setText(['Existing content']); await existing.setParent(native._id);
  plugin.date.getDailyDoc = async date => {
    assert.deepEqual([date.getFullYear(), date.getMonth(), date.getDate()], [2026, 10, 16]);
    return native;
  };
  const zip = new JSZip();
  zip.file('Daily/2026-11-16.md', 'Imported content');
  zip.file('Index.md', '[[Daily/2026-11-16]]');
  const source = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  const result = await migrate(plugin, await prepareImportPlan(plugin, source, { timestampSource: 'yaml' }));
  assert.equal(result.docs['Daily/2026-11-16.md'], native._id);
  assert.deepEqual(native.text, ['Native date title']);
  assert.equal(native.children[0], existing._id);
  assert.ok(native.children.some(id => rems.get(id).text.includes('Imported content')));
  assert.equal(result.folders['source:Daily'], undefined);
  assert.equal(result.report.dailyNotes, 1);
  const index = rems.get(result.docs['Index.md']);
  assert.ok(rems.get(index.children[0]).text.some(part => part?._id === native._id));
});

test('a tagged standalone daily note uses the daily API and stops if it returns no Rem', async () => {
  const { plugin, rems } = sdk();
  plugin.date.getDailyDoc = async () => undefined;
  const source = await inspectMarkdown(new File(['---\ntags: [daily-note]\n---\nBody'], '2026-11-16.md'));
  const plan = await prepareImportPlan(plugin, source, { timestampSource: 'yaml' });
  await assert.rejects(migrate(plugin, plan), /Could not open the native daily note/);
  assert.equal(rems.size, 0);
});

test('duplicate sources for the same native day stop before writes', async () => {
  const { plugin, rems } = sdk();
  const zip = new JSZip();
  zip.file('Daily/2026-11-16.md', 'First');
  zip.file('Daily Notes/2026-11-16.md', 'Second');
  const source = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  const plan = await prepareImportPlan(plugin, source, { timestampSource: 'yaml' });
  await assert.rejects(migrate(plugin, plan), /Two source daily notes/);
  assert.equal(rems.size, 0);
});
