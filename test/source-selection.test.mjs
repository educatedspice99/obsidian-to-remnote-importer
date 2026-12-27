import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { inspectMarkdown, inspectZip, selectNotes } from '../src/migration/model.mjs';

test('standalone Markdown previews without writes and reads the selected source deterministically', async () => {
  const file = new File(['# A note\n\nBody\n\n![[missing.png]]'], 'Example.md');
  const first = await inspectMarkdown(file), second = await inspectMarkdown(file);
  assert.equal(first.fingerprint, second.fingerprint);
  assert.equal(first.notes[0].title, 'Example');
  assert.equal(first.notes.length, 1);
  assert.equal(first.issues[0].kind, 'media');
  assert.equal(await file.text(), '# A note\n\nBody\n\n![[missing.png]]');
});

test('vault archives accept arbitrary wrapper names and preserve sibling note folders', async () => {
  const zip = new JSZip();
  zip.file('Any vault/Notes/A.md', '[[../Other/B]]\n\n![[../Assets/photo.png]]');
  zip.file('Any vault/Other/B.md', 'Body');
  zip.file('Any vault/Assets/photo.png', new Uint8Array([1]));
  zip.file('Any vault/.obsidian/workspace.json', '{}');
  zip.file('__MACOSX/sidecar', 'ignored');
  const plan = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  assert.deepEqual(plan.notePaths, ['Notes/A.md', 'Other/B.md']);
  assert.deepEqual(plan.usedMedia, ['Assets/photo.png']);
  assert.deepEqual(plan.issues, []);
  assert.ok(![...plan.files.keys()].some(path => path.includes('.obsidian')));
  const one = selectNotes(plan, ['Notes/A.md']);
  assert.equal(one.notes.length, 1);
  assert.deepEqual(one.usedMedia, ['Assets/photo.png']);
  assert.equal(plan.notes.length, 2);
  assert.notEqual(one.fingerprint, plan.fingerprint);
});

test('unrelated archive folders are not silently discarded', async () => {
  const zip = new JSZip();
  zip.file('One/A.md', 'A'); zip.file('Two/B.md', 'B');
  const plan = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  assert.deepEqual(plan.notePaths, ['One/A.md', 'Two/B.md']);
});

