import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const publicFiles = new Set(['/index.html', '/index.js', '/index-sandbox.js', '/migration.js', '/migration-sandbox.js', '/manifest.json', '/README.md']);
const optionalStyles = new Set(['/App.css', '/snippet.css']);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.3gp': 'audio/3gpp',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const mediaExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.pdf', '.mp3', '.m4a', '.aac', '.3gp', '.docx']);
const remnoteOrigins = new Set(['https://www.remnote.com', 'https://remnote.com', 'https://beta.remnote.com', 'app://js']);

export function createImporterServer({ distRoot = path.resolve('dist'), maxMediaBytes = 50_000_000, maxCacheBytes = 100_000_000, mediaTtlMs = 15 * 60_000 } = {}) {
  const media = new Map();
  const bridgeKey = randomBytes(32).toString('base64url');
  const validKey = value => typeof value === 'string' && Buffer.byteLength(value) === Buffer.byteLength(bridgeKey) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(bridgeKey));
  let cacheBytes = 0, pendingBytes = 0;
  const expire = () => {
    for (const [key, item] of media) if (item.expires <= Date.now()) {
      cacheBytes -= item.bytes.length; media.delete(key);
    }
  };
  const timer = setInterval(expire, Math.min(mediaTtlMs, 60_000));
  timer.unref();
  const server = createServer((request, response) => {
    handle(request, response).catch(() => {
      if (response.writableEnded) return;
      if (!response.headersSent) response.writeHead(500);
      response.end('Local server error');
    });
  });
  server.on('close', () => { clearInterval(timer); media.clear(); cacheBytes = 0; });

  async function handle(request, response) {
    const port = request.socket.localPort;
    const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
    if (!allowedHosts.has(request.headers.host?.toLowerCase())) {
      response.writeHead(403); response.end('Invalid local host'); return;
    }
    const origin = `http://127.0.0.1:${port}`;
    let url, pathname;
    try { url = new URL(request.url, origin); pathname = decodeURIComponent(url.pathname); }
    catch { response.writeHead(400); response.end('Invalid URL'); return; }
    const requestedFile = pathname === '/' ? '/index.html' : pathname;
    const isDocument = requestedFile === '/index.html';
    const publicRequest = !isDocument && (publicFiles.has(requestedFile) || optionalStyles.has(requestedFile)) && ['GET', 'OPTIONS'].includes(request.method);
    const requestOrigin = request.headers.origin;
    const allowedOrigin = !requestOrigin || remnoteOrigins.has(requestOrigin) ||
      requestOrigin === origin || requestOrigin === `http://localhost:${port}`;
    const bridgeRequest = pathname === '/bridge' || pathname.startsWith('/bridge/');
    const sandboxTransfer = bridgeRequest && requestOrigin === 'null';
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Origin');
    // These files are public plugin code, not user data. RemNote desktop and
    // sandbox origins need to fetch them before the plugin can be installed.
    if (!publicRequest && !allowedOrigin && !sandboxTransfer) { response.writeHead(403); response.end('Origin not allowed'); return; }
    if (requestOrigin || publicRequest) response.setHeader('Access-Control-Allow-Origin', requestOrigin ?? '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', publicRequest
      ? request.headers['access-control-request-headers'] ?? 'baggage, sentry-trace, content-type'
      : 'baggage, sentry-trace, content-type, x-obsidian-bridge-key');
    if (request.headers['access-control-request-private-network'] === 'true')
      response.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
    if (sandboxTransfer && ['POST', 'DELETE'].includes(request.method) && !validKey(request.headers['x-obsidian-bridge-key'])) {
      request.resume(); response.writeHead(403); response.end('Missing or expired local upload key. Close and reopen the importer popup.'); return;
    }
    expire();
    if (pathname === '/bridge' && request.method === 'POST') {
      const extension = path.extname(url.searchParams.get('name') ?? '').toLowerCase();
      if (!mediaExtensions.has(extension)) { response.writeHead(415); response.end('Unsupported media type'); return; }
      const limitError = size => size > maxMediaBytes ? `Attachment exceeds the per-file transfer limit of ${maxMediaBytes} bytes.`
        : cacheBytes + pendingBytes + size > maxCacheBytes ? `Local attachment memory is full (${maxCacheBytes} bytes maximum).` : null;
      const declaredBytes = Number(request.headers['content-length']);
      const declaredError = Number.isFinite(declaredBytes) ? limitError(declaredBytes) : null;
      if (declaredError) {
        // Drain the body rather than destroying the socket while the browser is
        // still uploading; the client must receive the actual HTTP 413 response.
        request.resume(); response.writeHead(413); response.end(declaredError); return;
      }
      const chunks = [];
      let size = 0, rejected = false;
      try {
        for await (const chunk of request) {
          if (rejected) continue;
          const error = size + chunk.length > maxMediaBytes ? `Attachment exceeds the per-file transfer limit of ${maxMediaBytes} bytes.`
            : cacheBytes + pendingBytes + chunk.length > maxCacheBytes ? `Local attachment memory is full (${maxCacheBytes} bytes maximum).` : null;
          if (error) {
            rejected = true; chunks.length = 0;
            response.writeHead(413); response.end(error); continue;
          }
          size += chunk.length; pendingBytes += chunk.length; chunks.push(chunk);
        }
        if (rejected) return;
        if (!size) { response.writeHead(400); response.end('Empty media file'); return; }
        const bytes = Buffer.concat(chunks);
        const filename = `${randomUUID()}${extension}`;
        media.set(filename, { bytes, expires: Date.now() + mediaTtlMs });
        cacheBytes += size;
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ url: `${origin}/bridge/${filename}` }));
      } finally { pendingBytes -= size; }
      return;
    }
    if (pathname.startsWith('/bridge/')) {
      const filename = pathname.slice('/bridge/'.length), item = media.get(filename);
      if (!item) { response.writeHead(404); response.end('Not found'); return; }
      if (request.method === 'DELETE') {
        cacheBytes -= item.bytes.length; media.delete(filename);
        response.writeHead(204); response.end(); return;
      }
      if (request.method !== 'GET') { response.writeHead(404); response.end('Not found'); return; }
      response.writeHead(200, { 'Content-Type': types[path.extname(filename)],
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
      response.end(item.bytes); return;
    }
    if (request.method === 'GET' && optionalStyles.has(requestedFile)) {
      response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' }); response.end(); return;
    }
    if (request.method !== 'GET' || !publicFiles.has(requestedFile)) { response.writeHead(404); response.end('Not found'); return; }
    try {
      const data = await readFile(path.join(distRoot, requestedFile.slice(1)));
      if (isDocument) {
        // Only the loaded importer document gets this capability. Its HTML is
        // not cross-origin readable by opaque/unrelated origins, and unrelated
        // pages cannot frame it. The on-disk/release HTML contains no key.
        const meta = `<meta name="obsidian-bridge-key" content="${bridgeKey}">`;
        const html = data.toString('utf8').replace(/^(<!doctype[^>]*>)?/i, '$&' + meta);
        response.writeHead(200, { 'Content-Type': types['.html'],
          'Content-Security-Policy': "frame-ancestors 'self' https://www.remnote.com https://remnote.com https://beta.remnote.com app://js" });
        response.end(html); return;
      }
      response.writeHead(200, { 'Content-Type': types[path.extname(requestedFile)] }); response.end(data);
    } catch { response.writeHead(404); response.end('Not found'); }
  }
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.argv.find(arg => arg.startsWith('--port='))?.slice(7) ?? 8081);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid --port value');
  createImporterServer().listen(port, '127.0.0.1', () => console.log(`RemNote plugin server: http://127.0.0.1:${port}`));
}
