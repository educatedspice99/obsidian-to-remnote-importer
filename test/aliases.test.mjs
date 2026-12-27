import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { confirmedAliasId, aliasIdForLabel } from '../src/migration/aliases.mjs';
import { sdk } from '../testing/sdk.mjs';
import JSZip from 'jszip';
import { inspectZip } from '../src/migration/model.mjs';
import { prepareImportPlan, migrate } from '../src/migration/engine.mjs';

globalThis.self ??= globalThis;
const { PluginRem } = createRequire(import.meta.url)('@remnote/plugin-sdk');

test('actual installed SDK loses aliasId; compatibility reader preserves and confirms it', async () => {
  const calls = [];
  const rem = new PluginRem({ _id: 'target' }, async (method, args) => {
    calls.push({ method, args });
    assert.equal(args.remId, 'target');
    if (method === 'getOrCreateAliasWithText') {
      assert.deepEqual(args.aliasText, ['Cell']);
      return { aliasId: 'alias-cell', text: ['Cell'] };
    }
    if (method === 'getAliases') return [{ aliasId: 'alias-cell', text: ['Cell'] }];
    throw new Error(`Unexpected SDK method ${method}`);
  });
  const wrapped = await rem.getOrCreateAliasWithText(['Cell']);
  assert.equal(wrapped.aliasId, undefined, 'reproduces the live SDK wrapper mismatch');
  assert.equal(wrapped._id, undefined);
  assert.equal(await confirmedAliasId(rem, 'Cell'), 'alias-cell');
  assert.equal(calls.length, 3);
});

test('unconfirmed alias IDs are rejected and legacy Rem-shaped responses still work', async () => {
  const rem = { getOrCreateAliasWithText: async () => ({ _id: 'old-alias' }), getAliases: async () => [{ _id: 'old-alias' }] };
  assert.equal(await confirmedAliasId(rem, 'Cell'), 'old-alias');
  rem.getAliases = async () => [];
  await assert.rejects(confirmedAliasId(rem, 'Cell'), /did not confirm/);
});

test('alias lookup handles capitalization without inventing aliases or choosing ambiguous matches', () => {
  const aliases = { Yalom: 'yalom-alias', Cell: 'cell-alias' };
  assert.equal(aliasIdForLabel(aliases, 'YALOM'), 'yalom-alias');
  assert.equal(aliasIdForLabel(aliases, 'the battery mentioned here'), undefined);
  assert.equal(aliasIdForLabel({ Cell: 'a', CELL: 'b' }, 'cell'), undefined);
  assert.equal(aliasIdForLabel({ Cell: 'a', CELL: 'b' }, 'Cell'), 'a');
  assert.deepEqual(Object.keys(aliases), ['Yalom', 'Cell']);
});

test('real SDK alias responses produce native references for declared and alias-only links', async () => {
  const { plugin, rems } = sdk(), create = plugin.rem.createRem;
  plugin.rem.createRem = async () => {
    const rem = await create();
    const real = new PluginRem({ _id: rem._id }, async (method, args) => {
      if (method === 'getOrCreateAliasWithText') return rem.getOrCreateAliasWithText(args.aliasText);
      if (method === 'getAliases') return rem.getAliases();
      throw new Error(`Unexpected alias method ${method}`);
    });
    rem.call = real.call;
    return rem;
  };
  const zip = new JSZip();
  zip.file('Target.md', '---\naliases: [Cell, Yalom]\n---\nDestination');
  zip.file('Source.md', '[[Target|Cell]]\n\n[[Cell]]\n\n[[Target|YALOM]]\n\n[[Target|one-off phrase]]');
  const plan = await prepareImportPlan(plugin, await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })])), { timestampSource: 'yaml' });
  const state = await migrate(plugin, plan);
  const source = rems.get(state.docs['Source.md']);
  const rows = source.children.map(id => rems.get(id).text);
  for (let i = 0; i < 3; i++) {
    const ref = rows[i].find(part => part?.i === 'q');
    assert.equal(ref?._id, state.docs['Target.md']);
    assert.ok(ref.aliasId);
    assert.ok(!rows[i].some(part => part?.qId || part?.url));
  }
  assert.equal(rows[0].find(p => p?.i === 'q').aliasId, rows[1].find(p => p?.i === 'q').aliasId);
  assert.deepEqual(rems.get(state.docs['Target.md']).aliases.map(a => a.text[0]), ['Cell', 'Yalom']);
  assert.ok(rows[3].some(part => part?.qId === state.docs['Target.md']), 'one-off behavior is unchanged');
  assert.equal(state.warnings?.length ?? 0, 0);
});
