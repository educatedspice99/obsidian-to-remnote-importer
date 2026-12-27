import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { get } from 'node:http';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createImporterServer } from '../scripts/serve.mjs';

async function fixture(t, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'obsidian-importer-server-'));
  await writeFile(path.join(root, 'index.html'), '<p>Runtime only</p>');
  await writeFile(path.join(root, 'manifest.json'), '{"id":"test-plugin"}');
  const server = createImporterServer({ distRoot: root, ...options });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await unlink(path.join(root, 'index.html')); await unlink(path.join(root, 'manifest.json')); await rmdir(root);
  });
  const upload = (body = 'attachment', headers = {}) => fetch(`${origin}/bridge?name=attachment.png`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'image/png', ...headers }, body,
  });
  return { origin, upload };
}

test('local server rejects unrelated origins and exposes no source or old cache paths', async t => {
  const { origin, upload } = await fixture(t);
  assert.equal((await upload('private', { Origin: 'https://unrelated.example' })).status, 403);
  assert.equal((await upload('private', { Origin: 'null' })).status, 403);
  for (const route of ['/README-private.md', '/fixtures/example.md', '/.migration-media-cache/example.png', '/bridge/' + 'a'.repeat(64) + '.png'])
    assert.equal((await fetch(origin + route)).status, 404);
  const allowed = await fetch(origin, { headers: { Origin: 'https://www.remnote.com' } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://www.remnote.com');
  assert.notEqual(allowed.headers.get('Access-Control-Allow-Origin'), '*');
  const invalidHost = await new Promise((resolve, reject) => {
    get(origin, { headers: { Host: 'unrelated.example' } }, response => {
      response.resume(); resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(invalidHost, 403);
});

test('public manifest loads from desktop and opaque origins while attachment routes remain restricted', async t => {
  const { origin, upload } = await fixture(t);
  for (const source of ['app://remnote', 'null', 'https://unrelated.example']) {
    const response = await fetch(`${origin}/manifest.json`, { headers: { Origin: source } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), source);
    assert.equal((await upload('private', { Origin: source })).status, 403);
  }
  const response = await fetch(`${origin}/manifest.json`, { method: 'OPTIONS', headers: {
    Origin: 'app://remnote', 'Access-Control-Request-Method': 'GET',
    'Access-Control-Request-Headers': 'x-requested-with', 'Access-Control-Request-Private-Network': 'true',
  } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'x-requested-with');
  assert.equal(response.headers.get('Access-Control-Allow-Private-Network'), 'true');
});

test('the installed desktop origin can upload while unauthenticated opaque writes are rejected', async t => {
  const { origin, upload } = await fixture(t);
  const preflight = await fetch(`${origin}/bridge?name=attachment.png`, { method: 'OPTIONS', headers: {
    Origin: 'app://js', 'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type', 'Access-Control-Request-Private-Network': 'true',
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'app://js');
  assert.equal(preflight.headers.get('Access-Control-Allow-Private-Network'), 'true');
  const response = await upload('synthetic attachment', { Origin: 'app://js' });
  assert.equal(response.status, 200);
  const file = await response.json();
  assert.equal(await (await fetch(file.url)).text(), 'synthetic attachment');
  assert.equal((await upload('private', { Origin: 'null' })).status, 403);
});

test('opaque RemNote widgets can transfer with a document capability, not just a null Origin header', async t => {
  const { origin, upload } = await fixture(t);
  const document = await fetch(`${origin}/index.html?widgetName=migration`, { headers: { Origin: 'app://js' } });
  assert.equal(document.status, 200);
  assert.match(document.headers.get('Content-Security-Policy'), /frame-ancestors.*app:\/\/js/);
  const key = /name="obsidian-bridge-key" content="([A-Za-z\d_-]+)"/.exec(await document.text())[1];
  assert.ok(key.length >= 40);
  for (const source of ['null', 'https://unrelated.example']) {
    const blocked = await fetch(`${origin}/index.html`, { headers: { Origin: source } });
    assert.equal(blocked.status, 403);
    assert.ok(!(await blocked.text()).includes(key));
  }
  const preflight = await fetch(`${origin}/bridge?name=attachment.png`, { method: 'OPTIONS', headers: {
    Origin: 'null', 'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type,x-obsidian-bridge-key',
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'null');
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /x-obsidian-bridge-key/);
  assert.equal((await upload('private', { Origin: 'null' })).status, 403);
  assert.equal((await upload('private', { Origin: 'null', 'X-Obsidian-Bridge-Key': 'ü'.repeat(43) })).status, 403);
  const response = await upload('synthetic sandbox data', { Origin: 'null', 'X-Obsidian-Bridge-Key': key });
  assert.equal(response.status, 200);
  const file = await response.json();
  assert.equal(await (await fetch(file.url, { headers: { Origin: 'null' } })).text(), 'synthetic sandbox data');
  assert.equal((await fetch(file.url, { method: 'DELETE', headers: { Origin: 'null' } })).status, 403);
  assert.equal((await fetch(file.url, { method: 'DELETE', headers: { Origin: 'null', 'X-Obsidian-Bridge-Key': key } })).status, 204);
});

test('the SDK optional styles are public, empty and sandbox-readable', async t => {
  const { origin } = await fixture(t);
  for (const name of ['App.css', 'snippet.css']) {
    const response = await fetch(`${origin}/${name}`, { headers: { Origin: 'null' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'null');
    assert.equal(response.headers.get('Content-Type'), 'text/css; charset=utf-8');
    assert.equal(await response.text(), '');
  }
});

test('attachment URLs are unguessable, temporary and not based on source content or filenames', async t => {
  const { origin, upload } = await fixture(t, { mediaTtlMs: 100 });
  const first = await (await upload()).json(), second = await (await upload()).json();
  assert.notEqual(first.url, second.url);
  assert.match(first.url, /\/bridge\/[a-f\d-]{36}\.png$/);
  const stored = await fetch(first.url);
  assert.equal(await stored.text(), 'attachment');
  assert.equal(stored.headers.get('Cache-Control'), 'no-store');
  assert.equal(stored.headers.get('X-Content-Type-Options'), 'nosniff');
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal((await fetch(first.url)).status, 404);
  assert.equal((await fetch(`${origin}/%E0%A4%A`)).status, 400);
  assert.equal((await fetch(origin)).status, 200, 'malformed paths do not crash the server');
});

test('upload file and total memory limits are enforced without dropping earlier uploads', async t => {
  const { upload } = await fixture(t, { maxMediaBytes: 8, maxCacheBytes: 10 });
  const oversize = await upload('123456789');
  assert.equal(oversize.status, 413);
  assert.match(await oversize.text(), /per-file/);
  const first = await (await upload('12345678')).json();
  const full = await upload('123');
  assert.equal(full.status, 413);
  assert.match(await full.text(), /memory is full/);
  assert.equal(await (await fetch(first.url)).text(), '12345678');
  assert.equal((await upload('')).status, 400);
  assert.equal((await fetch(first.url, { method: 'DELETE', headers: { Origin: 'https://unrelated.example' } })).status, 403);
  assert.equal((await fetch(first.url, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(first.url)).status, 404);
  assert.equal((await upload('12345678')).status, 200, 'completed uploads release capacity for the next file');
});

test('large rejected bodies receive a readable HTTP error rather than a destroyed connection', async t => {
  const { upload, origin } = await fixture(t, { maxMediaBytes: 32_768, maxCacheBytes: 262_144 });
  const response = await upload(new Uint8Array(2_000_000));
  assert.equal(response.status, 413);
  assert.match(await response.text(), /per-file/);
  assert.equal((await fetch(origin)).status, 200);
});
