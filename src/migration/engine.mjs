import { clozeSpans, codeRanges, flashcardSyntax, hasFlashcardsTag, outline, references, richTableHtml, linkSyntax } from './model.mjs';
import { childCard, INLINE_MARKERS, SUFFIX_MARKERS } from './flashcards.mjs';
import { configureMetadata, dateValue, fieldsForNote, metadataSchemaCode, noteReference, propertyCode, propertyText } from './metadata.mjs';
import { analyseLinks, resolveLink, standaloneEmbed } from './linking.mjs';
import { dailyNoteDate, dailyDateObject } from './daily-notes.mjs';
import { confirmedAliasId, aliasIdForLabel } from './aliases.mjs';
export { propertyText } from './metadata.mjs';

const key = (path, offset) => `${path}:${offset}`;
const own = (object, name) => Object.hasOwn(object ?? {}, name) ? object[name] : undefined;
const put = (object, name, value) => Object.defineProperty(object, name, { value, enumerable: true, writable: true, configurable: true });
const literalCardMarkers = new RegExp([...new Set([...INLINE_MARKERS, ...SUFFIX_MARKERS].map(item => item.marker))]
  .sort((a, b) => b.length - a.length).map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
const answersFor = block => block.children.filter(child => !['footnoteDefinition', 'thematicBreak'].includes(child.type));

export async function bindPlanToKnowledgeBase(plugin, plan) {
  if (!plan.metadata) plan = configureMetadata(plan);
  plan = analyseFlashcards(plan);
  plan = analyseLinks(plan);
  const kb = await plugin.kb.getCurrentKnowledgeBaseData();
  if (!kb?._id) throw new Error('Could not identify the destination knowledge base.');
  const layoutIssues = [];
  for (const note of plan.notes) if (!note.flashcards) forBlocks(note.blocks ?? [], block => {
    if (block.type !== 'blockquote' || block.callout || inlineContainer(note, block)) return;
    layoutIssues.push({ path: note.path, offset: block.offset, kind: 'formatting', detail:
      'Complex quotation keeps separate blocks to preserve code, tables, headings, callouts, or note embeds.' });
  });
  return { ...plan, knowledgeBaseId: kb._id, knowledgeBaseName: kb.name,
    issues: [...(plan.issues ?? []), ...layoutIssues] };
}

export const DEFAULT_IMPORT_OPTIONS = Object.freeze({ timestampSource: 'yaml-or-file', createdKey: 'created', modifiedKey: 'modified', flashcardMode: 'tagged' });

export async function prepareImportPlan(plugin, source, options = {}) {
  const { flashcardMode, ...dates } = { ...DEFAULT_IMPORT_OPTIONS, ...options };
  if (!['tagged', 'off'].includes(flashcardMode)) throw new Error('Choose a valid flashcard behavior.');
  const notes = source.notes.map(note => {
    const flashcards = flashcardMode === 'tagged' && hasFlashcardsTag(note.properties);
    return flashcards === note.flashcards ? note : { ...note, flashcards, blocks: outline(note.body, { nestHeadings: flashcards, flashcardLines: flashcards }) };
  });
  return bindPlanToKnowledgeBase(plugin, configureMetadata({ ...source, notes, flashcardMode }, dates));
}

async function checkDestination(plugin, plan) {
  const kb = await plugin.kb.getCurrentKnowledgeBaseData();
  if (!plan.knowledgeBaseId || kb?._id !== plan.knowledgeBaseId)
    throw new Error('The knowledge base changed. Choose the source again in the intended destination.');
}

async function readDocument(plugin, plan, state, note, stage) {
  const id = state.docs[note.path];
  const rem = await plugin.rem.findOne(id);
  if (rem) return rem;
  await checkDestination(plugin, plan);
  throw new Error(`RemNote's API could not read document ${note.path} ${stage} (ID ${id ?? 'none'}). This does not confirm deletion. No replacement was created.`);
}

const flashcardCache = new WeakMap();
function blockFlashcard(note, block) {
  if (!note.flashcards || ['code', 'html', 'table', 'thematicBreak'].includes(block.type)) return null;
  if (!flashcardCache.has(block)) flashcardCache.set(block, flashcardSyntax(block.text));
  return flashcardCache.get(block);
}

function analyseFlashcards(plan) {
  const issues = (plan.issues ?? []).filter(issue => issue.kind !== 'flashcard');
  const flashcardAnalysis = { cards: 0, clozeGroups: 0, clusters: 0, errors: 0 };
  for (const note of plan.notes) forBlocks(note.blocks, block => {
    const parsed = blockFlashcard(note, block);
    if (!parsed) return;
    const diagnostics = [...parsed.diagnostics];
    if (parsed.card) flashcardAnalysis.cards++;
    if (parsed.hasCloze) flashcardAnalysis.clozeGroups++;
    if (parsed.cluster) flashcardAnalysis.clusters++;
    if (childCard(parsed.card) && !answersFor(block).length)
      diagnostics.push({ code: 'card-without-items', severity: 'error', detail: `Card marker ${parsed.card.marker} requires at least one indented answer.` });
    if (parsed.cluster && !block.children.length)
      diagnostics.push({ code: 'empty-cluster', severity: 'warning', detail: 'Card Cluster marker has no descendants.' });
    for (const diagnostic of diagnostics) {
      if (diagnostic.severity === 'error') flashcardAnalysis.errors++;
      issues.push({ ...diagnostic, path: note.path, offset: block.offset, kind: 'flashcard' });
    }
  });
  return { ...plan, issues, flashcardAnalysis };
}
const mediaType = path => /\.(png|jpe?g|webp|gif|svg)$/i.test(path) ? 'image'
  : /\.(m4a|mp3|aac|3gp)$/i.test(path) ? 'audio' : /\.pdf$/i.test(path) ? 'pdf' : 'other';
const mimeType = path => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  svg: 'image/svg+xml', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', '3gp': 'audio/3gpp' })[path.split('.').at(-1).toLowerCase()];
const array = value => Array.isArray(value) ? value : value == null ? [] : [value];
const ownedUrl = url => typeof url === 'string' &&
  (url.startsWith('%LOCAL_FILE%') || /^https:\/\/remnote-user-data\.s3\.amazonaws\.com\//i.test(url));
const imageUrls = text => text.filter(part => part && typeof part === 'object' && part.i === 'i')
  .map(part => part.url).filter(Boolean);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const webUrl = url => url.startsWith('%LOCAL_FILE%')
  ? `https://remnote-user-data.s3.amazonaws.com/${url.slice('%LOCAL_FILE%'.length)}` : url;
const nativeFileUrl = url => url.replace(/^https:\/\/remnote-user-data\.s3\.amazonaws\.com\//i, '%LOCAL_FILE%');
export async function dataUrl(entry, path) {
  const bytes = await entry.async('uint8array');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mimeType(path) ?? 'application/octet-stream'};base64,${btoa(binary)}`;
}

export function attachmentBridgeEndpoint(bundleUrl = import.meta.url) {
  try {
    const url = new URL(bundleUrl);
    if (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      return new URL('/bridge', url).href;
  } catch { /* Native/blob widgets do not always expose an HTTP module URL. */ }
  return 'http://127.0.0.1:8081/bridge';
}

function bridgeHeaders(headers = {}) {
  const key = globalThis.document?.querySelector('meta[name="obsidian-bridge-key"]')?.getAttribute('content');
  return { ...headers, ...(key ? { 'X-Obsidian-Bridge-Key': key } : {}) };
}

async function bridgeUrl(entry, path) {
  const bytes = await entry.async('uint8array');
  const endpoint = `${attachmentBridgeEndpoint()}?name=${encodeURIComponent(`attachment.${path.split('.').at(-1)}`)}`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST', headers: bridgeHeaders({ 'Content-Type': mimeType(path) ?? 'application/octet-stream' }), body: bytes,
    });
  } catch (error) {
    throw new Error(`Local attachment transfer failed for ${path} at ${attachmentBridgeEndpoint()} (security origin: ${globalThis.origin ?? 'unavailable'}, page origin: ${globalThis.location?.origin ?? 'unavailable'}): ${String(error)}`);
  }
  if (!response.ok) throw new Error(`Local media bridge rejected ${path} (${bytes.length} bytes): HTTP ${response.status}. ${await response.text()}`);
  return (await response.json()).url;
}

async function storeThroughImporter(plugin, url) {
  const temp = await plugin.rem.createSingleRemWithMarkdown(`![](${url})`);
  if (!temp) return null;
  // This plugin has no delete scope. Keep the importer Rem as a media receipt.
  for (let elapsed = 0; elapsed < 30_000; elapsed += 500) {
    await sleep(500);
    const current = await plugin.rem.findOne(temp._id);
    const hosted = current && imageUrls(current.text ?? []).find(ownedUrl);
    if (hosted) return hosted;
  }
  return null;
}

async function storeMedia(plugin, entry, path, onWarning = () => {}) {
  if (mediaType(path) === 'image') {
    let rich;
    try { rich = await plugin.richText.parseFromMarkdown(`![](${await dataUrl(entry, path)})`); }
    catch (error) { throw new Error(`RemNote image parsing failed for ${path}: ${String(error)}`); }
    const hosted = imageUrls(rich).find(ownedUrl);
    if (hosted) return hosted;
  }
  const url = await bridgeUrl(entry, path);
  let stored;
  try { stored = await storeThroughImporter(plugin, url); }
  catch (error) { throw new Error(`RemNote attachment import failed for ${path}: ${String(error)}`); }
  if (ownedUrl(stored)) {
    try {
      const released = await fetch(url, { method: 'DELETE', headers: bridgeHeaders() });
      if (!released.ok && released.status !== 404) throw new Error(`HTTP ${released.status}`);
    } catch (error) { onWarning(`Temporary attachment copy for ${path} could not be released; it will expire automatically. ${String(error)}`); }
  }
  return stored;
}

async function configureNativePdf(plugin, rem, name, url) {
  await rem.setText([name.replace(/\.pdf$/i, '')]);
  await rem.setIsDocument(true);
  await rem.addPowerup('f');
  await rem.setPowerupProperty('f', 'Name', [name]);
  await rem.setPowerupProperty('f', 'URL', [nativeFileUrl(url)]);
}

async function getOrCreateRem(plugin, state, group, id, parent, label, kind = 'rem') {
  state[group] ??= {};
  const recorded = own(state[group], id);
  if (recorded) {
    const rem = await plugin.rem.findOne(recorded);
    if (!rem) throw new Error(`Import destination disappeared: ${kind} ${id}.`);
    return rem;
  }
  let rem;
  const create = async () => {
    rem = kind === 'portal' ? await plugin.rem.createPortal() : await plugin.rem.createRem();
    if (!rem) throw new Error(`Could not create ${kind} ${id}`);
    // Convert content after attachment upload; never put raw data URLs here.
    if (kind !== 'portal') await rem.setText([group === 'blocks' ? 'Importing content…' : label]);
    if (parent) await rem.setParent(parent);
    if (kind === 'folder') await rem.setIsFolder(true);
    if (kind === 'document') await rem.setIsDocument(true);
  };
  // Popup widgets must not depend on a host-dispatched transaction callback.
  // If the host returns without invoking it, no Rem exists to record below.
  // Await creation and configuration directly; stop on failure without retrying.
  try { await create(); }
  catch (error) { throw new Error(`Could not create ${kind} ${id}: ${String(error)}`, { cause: error }); }
  put(state[group], id, rem._id);
  return rem;
}

async function ensureMediaStored(plugin, plan, state, path) {
  if (!ownedUrl(state.media[path])) {
    const url = await storeMedia(plugin, plan.files.get(path), path, message => warn(state, message));
    if (!ownedUrl(url)) throw new Error(`RemNote did not store ${path}; import stopped before inserting the attachment.`);
    state.media[path] = url;
  }
  return state.media[path];
}

function warn(state, message) {
  state.warnings ??= [];
  if (!state.warnings.includes(message)) state.warnings.push(message);
}

async function noteRem(plugin, plan, target, state) {
  if (['internal', 'anchor-problem'].includes(target.kind) && state.docs[target.path]) {
    let id = state.docs[target.path];
    if (target.selection?.blocks[0]) id = state.blocks[key(target.path, target.selection.blocks[0].offset)] ?? id;
    return { id, sourcePath: target.path };
  }
  if (target.kind === 'internal' && plan.selection) {
    state.linkedDocs ??= {};
    const folder = await getOrCreateRem(plugin, state, 'folders', '__linked_notes__', null, 'Referenced Obsidian notes', 'folder');
    const rem = await getOrCreateRem(plugin, state, 'linkedDocs', target.path, folder._id, target.path.replace(/\.md$/i, '').split('/').at(-1));
    return { id: rem._id, sourcePath: target.path };
  }
  if (target.kind !== 'missing' || target.media || !target.key) return null;
  state.stubs ??= {};
  const root = await getOrCreateRem(plugin, state, 'folders', '__unwritten__', null, 'Unwritten notes', 'folder');
  let parent = root._id;
  const dirs = target.canonical.split('/').slice(0, -1);
  for (let i = 0; i < dirs.length; i++) {
    const folder = await getOrCreateRem(plugin, state, 'folders', `__unwritten__/${dirs.slice(0, i + 1).join('/')}`, parent, dirs[i], 'folder');
    parent = folder._id;
  }
  const rem = await getOrCreateRem(plugin, state, 'stubs', target.key, parent, target.title);
  await rem.setIsDocument(false);
  // The runtime API accepts the symbolic default, despite SDK 0.0.46's numeric declaration.
  await rem.setType('DEFAULT_TYPE');
  if (!state.tags.__stub__) {
    const existing = await plugin.rem.findByName(['Stub'], null);
    state.tags.__stub__ = existing?._id ?? (await getOrCreateRem(plugin, state, 'tags', '__stub__', null, 'Stub'))._id;
  }
  await rem.addTag(state.tags.__stub__);
  await rem.setPracticeDirection('none');
  return { id: rem._id };
}

async function declaredAliases(plugin, note, doc, state) {
  state.aliases ??= {};
  state.aliases[note.path] ??= {};
  const values = Object.entries(note.properties).filter(([name]) => /^(aliases|alias)$/i.test(name)).flatMap(([, value]) => array(value));
  for (const value of [...new Set(values.filter(Boolean).map(String))]) {
    try {
      const aliasId = await confirmedAliasId(doc, value);
      put(state.aliases[note.path], value, aliasId);
    } catch (error) {
      warn(state, `${note.path}: alias “${value}” was not confirmed (${String(error)}). Link labels are preserved with native internal links.`);
    }
  }
}

async function nativePdfFor(plugin, state, path, url) {
  state.pdfs ??= {};
  const folder = await getOrCreateRem(plugin, state, 'folders', '__imported_pdfs__', null, 'Imported PDFs', 'folder');
  const name = path.split('/').at(-1);
  const rem = await getOrCreateRem(plugin, state, 'pdfs', path, folder._id, name, 'document');
  await configureNativePdf(plugin, rem, name, url);
  return rem;
}

async function parseMarkdown(plugin, note, text) {
  // Card syntax is interpreted by our parser. Remaining delimiters are literal
  // Markdown content, including delimiters inside a card answer or code span.
  const tokens = [];
  let marker = '\uE010';
  while (text.includes(marker)) marker += '\uE010';
  const source = text.replace(literalCardMarkers, value => {
    tokens.push(value); return `${marker}${tokens.length - 1}\uE011`;
  });
  const parsed = await plugin.richText.parseFromMarkdown(source);
  const restore = value => value.replace(new RegExp(`${marker}(\\d+)\uE011`, 'g'), (_, index) => tokens[Number(index)]);
  return parsed.map(part => typeof part === 'string' ? restore(part)
    : typeof part?.text === 'string' ? { ...part, text: restore(part.text) } : part);
}

export async function richTextWithReferences(plugin, plan, note, text, state) {
  const refs = references(text).map(ref => plan.embeddedMedia?.has(ref.target)
    ? { ...ref, target: plan.embeddedMedia.get(ref.target), embeddedData: true } : ref);
  if (!refs.length) return parseMarkdown(plugin, note, text);
  // Parse the whole Markdown span once. Splitting at a wiki link leaves emphasis
  // markers on opposite sides of separate parse calls, exposing literal ** or _.
  const markerStart = text.includes('\uE000') ? '\uE002' : '\uE000';
  const markerEnd = text.includes('\uE001') ? '\uE003' : '\uE001';
  const markers = refs.map((_, index) => `${markerStart}${index}${markerEnd}`);
  let source = '', cursor = 0;
  for (let index = 0; index < refs.length; index++) {
    source += text.slice(cursor, refs[index].start) + markers[index];
    cursor = refs[index].end;
  }
  source += text.slice(cursor);
  const parsed = await parseMarkdown(plugin, note, source);
  const replacements = [];
  for (const ref of refs) {
    const parts = [];
    if (ref.kind === 'footnote') {
      const definition = findBlock(note.blocks, block => block.footnoteId === ref.target);
      const remId = definition && state.blocks[key(note.path, definition.offset)];
      replacements.push(remId ? [{ i: 'q', _id: remId, pin: true }] : [ref.raw]);
      continue;
    }
    const target = resolveLink(plan, note, ref);
    const isMedia = target.media;
    if (target.kind === 'internal' && isMedia) {
      const url = state.media[target.path];
      if (url === '__EMPTY_SOURCE__') { replacements.push([ref.raw]); continue; }
      if (!ownedUrl(url)) throw new Error(`Media has not been stored in RemNote: ${target.path}`);
      if (!ref.embed && mediaType(target.path) !== 'pdf') {
        parts.push({ i: 'm', text: ref.alias ?? target.path.split('/').at(-1), url: webUrl(url) });
      } else if (mediaType(target.path) === 'image') {
        const dimensions = ref.embed && /^(\d+)(?:x(\d+))?$/.exec(ref.alias ?? '');
        parts.push(...(await plugin.richText.image(url).value()).map(part => part?.i === 'i' && dimensions
          && Number(dimensions[1]) > 0 && (!dimensions[2] || Number(dimensions[2]) > 0)
          ? { ...part, width: Number(dimensions[1]), ...(dimensions[2] ? { height: Number(dimensions[2]) } : {}) } : part));
      }
      else if (mediaType(target.path) === 'audio') parts.push(...await plugin.richText.audio(url).value());
      else if (mediaType(target.path) === 'pdf') {
        const file = await nativePdfFor(plugin, state, target.path, url);
        parts.push(...await plugin.richText.rem(file._id).value());
      } else parts.push(...await plugin.richText.parseFromMarkdown(`[${ref.alias || target.path}](${webUrl(url)})`));
    } else if (['internal', 'missing', 'anchor-problem'].includes(target.kind) && !isMedia) {
      const destination = await noteRem(plugin, plan, target, state);
      if (!destination) { replacements.push([ref.raw]); continue; }
      const rawName = ref.target.split('#')[0].replace(/\.md$/i, '');
      const aliasName = plan.aliases?.get(rawName.toLocaleLowerCase())?.includes(target.path) ? rawName : null;
      const markdownLink = linkSyntax(ref) === 'markdown';
      // A wiki heading/block reference can display its target's native text.
      // A synthetic "Note#Heading" label unnecessarily downgraded it to an
      // inline link. Explicit one-off wording keeps the established fallback.
      const label = ref.alias ?? aliasName;
      const aliasId = label && !target.anchor && aliasIdForLabel(state.aliases?.[destination.sourcePath], label);
      parts.push(markdownLink ? { i: 'm', text: label ?? rawName, qId: destination.id }
        : aliasId ? { i: 'q', _id: destination.id, aliasId }
        : label ? { i: 'm', text: label, qId: destination.id } : { i: 'q', _id: destination.id });
    } else if (['missing', 'ambiguous', 'invalid', 'unsupported', 'anchor-problem'].includes(target.kind)) parts.push(ref.raw);
    else if (target.kind === 'external' && /^\[[^\]]+\]$/.test(ref.alias ?? ''))
      parts.push({ i: 'm', text: ref.alias, url: target.path });
    else parts.push(...await plugin.richText.parseFromMarkdown(ref.raw));
    replacements.push(parts);
  }
  const markerPattern = new RegExp(`${markerStart}(\\d+)${markerEnd}`, 'g');
  const result = [];
  let replaced = 0;
  for (const part of parsed) {
    const value = typeof part === 'string' ? part : part?.i === 'm' ? part.text : null;
    if (typeof value !== 'string' || !value.includes(markerStart)) { result.push(part); continue; }
    const withStyle = chunk => typeof part === 'string' ? chunk : { ...part, text: chunk };
    let position = 0;
    for (const match of value.matchAll(markerPattern)) {
      if (match.index > position) result.push(withStyle(value.slice(position, match.index)));
      for (const replacement of replacements[Number(match[1])]) {
        result.push(typeof part === 'object' && typeof replacement === 'string' ? { ...part, text: replacement }
          : replacement && typeof replacement === 'object' && replacement.i === 'm' && typeof part === 'object'
            ? { ...part, ...replacement } : replacement);
      }
      position = match.index + match[0].length;
      replaced++;
    }
    if (position < value.length) result.push(withStyle(value.slice(position)));
  }
  if (replaced !== refs.length) throw new Error(`Markdown placeholder mismatch in ${note.path}`);
  return result;
}

function clozeGroup(note, block, state) {
  if (!note.flashcards || !clozeSpans(block.text, true).length) return undefined;
  state.clozeGroups ??= new Map();
  const id = key(note.path, block.offset);
  if (!state.clozeGroups.has(id)) state.clozeGroups.set(id, `obsidian-cloze-${crypto.randomUUID()}`);
  return state.clozeGroups.get(id);
}

export async function richTextWithClozes(plugin, plan, note, text, state, groupId) {
  const matches = clozeSpans(text, note.flashcards);
  if (!matches.length) return richTextWithReferences(plugin, plan, note, text, state);
  if (note.flashcards) groupId ??= `obsidian-cloze-${crypto.randomUUID()}`;
  const start = text.includes('\uE004') ? '\uE006' : '\uE004';
  const end = text.includes('\uE005') ? '\uE007' : '\uE005';
  let source = '', cursor = 0;
  for (const [index, match] of matches.entries()) {
    source += text.slice(cursor, match.index) + `${start}${index}${end}`;
    cursor = match.index + match.raw.length;
  }
  source += text.slice(cursor);
  const parsed = await richTextWithReferences(plugin, plan, note, source, state);
  const content = [];
  for (const match of matches) content.push(await richTextWithReferences(plugin, plan, note, match.content, state));
  const hints = [];
  for (const match of matches) hints.push(match.hint != null && note.flashcards
    ? await richTextWithReferences(plugin, plan, { ...note, flashcards: false }, match.hint, state) : []);
  const pattern = new RegExp(`${start}(\\d+)${end}`, 'g');
  const result = [];
  let replaced = 0;
  for (const part of parsed) {
    const value = typeof part === 'string' ? part : part?.i === 'm' ? part.text : null;
    if (typeof value !== 'string' || !value.includes(start)) { result.push(part); continue; }
    const styled = chunk => typeof part === 'string' ? chunk : { ...part, text: chunk };
    let position = 0;
    for (const match of value.matchAll(pattern)) {
      if (match.index > position) result.push(styled(value.slice(position, match.index)));
      const index = Number(match[1]);
      if (!note.flashcards) result.push(styled('{{'));
      for (const item of content[index]) {
        const merged = item && typeof item === 'object' && item.i === 'm' && typeof part === 'object'
          ? { ...part, ...item } : item;
        result.push(note.flashcards
          ? typeof merged === 'string' ? { i: 'm', text: merged, cId: groupId }
            : merged && ['m', 'q', 'x'].includes(merged.i) ? { ...merged, cId: groupId } : merged
          : merged);
      }
      if (!note.flashcards) result.push(styled('}}' + matches[index].hintRaw));
      else for (const hint of hints[index]) {
        result.push(typeof hint === 'string'
          ? { ...(typeof part === 'object' ? part : {}), i: 'm', text: hint, 'cloze-hint': true }
          : { ...(typeof part === 'object' ? part : {}), ...hint, 'cloze-hint': true });
      }
      position = match.index + match[0].length;
      replaced++;
    }
    if (position < value.length) result.push(styled(value.slice(position)));
  }
  if (replaced !== matches.length) throw new Error(`Cloze placeholder mismatch in ${note.path}`);
  return result;
}

export function inlineContainer(note, block) {
  if (note.flashcards || block.type !== 'blockquote' || block.callout) return false;
  const supported = children => children.every(child =>
    ['paragraph', 'item', 'blockquote'].includes(child.type) && !child.callout &&
    !(/^!\[\[[^\]]+\]\]$/.test(child.text.trim()) && !/\.(?:png|jpe?g|webp|gif|svg|pdf|m4a|mp3|aac|3gp|docx)(?:\||\]\])/i.test(child.text)) &&
    supported(child.children));
  return supported(block.children ?? []);
}

// Parse each paragraph separately, then insert literal rich-text newlines. Feeding
// blank lines back through the Markdown parser can fold them or create blocks.
function containerLines(block) {
  const rows = [{ text: block.text || ' ', prefix: '', separator: '' }];
  const walk = (children, indent = '', quote = '') => {
    for (const [index, child] of children.entries()) {
      const marker = child.type === 'item' ? child.checked != null ? child.checked ? '☑ ' : '☐ '
        : child.number != null ? `${child.number}. ` : '• ' : '';
      const quoted = child.type === 'blockquote' ? `${quote}│ ` : quote;
      rows.push({ text: child.text || ' ', prefix: indent + quoted + marker,
        separator: child.softLineStart || (child.type === 'item' && (indent || (index > 0 && children[index - 1].type === 'item'))) ? '\n' : '\n\n' });
      walk(child.children, indent + (child.type === 'item' ? '\u00a0\u00a0\u00a0\u00a0' : ''), quoted);
    }
  };
  walk(block.children ?? []);
  return rows;
}

const sourceText = (note, block) => inlineContainer(note, block)
  ? containerLines(block).map(row => row.separator + row.prefix + row.text).join('') : block.text;

export async function formatBlockquote(plugin, plan, note, block, state, rem, { writeContent = true } = {}) {
  if (block.callout) {
    await rem.addPowerup('clo');
    const icons = { success: '✅', tip: '💡', note: '📝', info: 'ℹ️', warning: '⚠️', danger: '🚨',
      question: '❓', example: '📋', quote: '❝', abstract: '📄', failure: '❌', bug: '🐛' };
    await rem.setPowerupProperty('clo', 'BulletIcon', [icons[block.callout.type] ?? '📝']);
    await rem.setIsCollapsed(block.callout.collapsed, state.docs[note.path]);
  } else {
    await rem.setIsQuote(true);
  }
  if (!writeContent) return;
  if (inlineContainer(note, block)) {
    const rich = [];
    for (const row of containerLines(block)) {
      if (row.separator) rich.push(row.separator);
      if (row.prefix) rich.push(row.prefix);
      rich.push(...await richTextWithClozes(plugin, plan, note, row.text, state));
    }
    await rem.setText(rich);
  } else await rem.setText(await richTextWithClozes(plugin, plan, note, block.text || ' ', state, clozeGroup(note, block, state)));
}

export async function blockRichText(plugin, plan, note, block, state) {
  const rich = await richTextWithClozes(plugin, plan, note, block.text, state, clozeGroup(note, block, state));
  // Ordinary document root leaves have their native bullets hidden. Preserve an
  // actual Markdown bullet there without adding duplicate markers to parents.
  const hiddenLeaf = !note.flashcards && (note.blocks ?? []).some(root => root.offset === block.offset) && !block.children.length;
  const prefix = block.footnoteId ? `[${block.footnoteId}] `
    : block.number != null ? block.listStart != null && block.listStart !== 1 ? `${block.number}. ` : ''
    : block.type === 'item' && block.checked == null && hiddenLeaf ? '• ' : '';
  return prefix ? [prefix, ...rich] : rich;
}

export async function configureDocumentLayout(rem, note) {
  await rem.setPowerupProperty('o', 'HideBullets', [note.flashcards ? 'false' : 'true']);
  if ((await rem.getPowerupProperty('o', 'HideBullets')) !== (note.flashcards ? 'false' : 'true'))
    throw new Error(`Could not verify document layout for ${note.path}.`);
}

function findBlock(blocks, predicate) {
  for (const block of blocks) {
    if (predicate(block)) return block;
    const child = findBlock(block.children, predicate);
    if (child) return child;
  }
  return null;
}

function forBlocks(blocks, callback) {
  for (const block of blocks) { callback(block); forBlocks(block.children, callback); }
}

function flatBlocks(notes) {
  const items = [];
  for (const note of notes) {
    const walk = (blocks, parentOffset = null) => {
      for (const block of blocks) {
        items.push({ note, block, parentOffset });
        if (!inlineContainer(note, block)) walk(block.children, block.offset);
      }
    };
    walk(note.blocks);
  }
  return items;
}

function inlineHashtags(block, note) {
  if (block.type === 'code' || block.type === 'html') return [];
  const parsed = blockFlashcard(note ?? {}, block);
  const text = parsed ? [parsed.text, parsed.card?.back].filter(Boolean).join('\n') : note ? sourceText(note, block) : block.text;
  const protectedRanges = [...codeRanges(text), ...references(text).map(ref => [ref.start, ref.end])];
  return [...new Set([...text.matchAll(/(^|\s)#([\p{L}\p{N}_/-]+)/gu)]
    .filter(match => !protectedRanges.some(([from, to]) => match.index + match[1].length >= from && match.index + match[1].length < to))
    .map(match => match[2]).filter(name => /[\p{L}_/-]/u.test(name)))];
}

export async function migrate(plugin, plan, { onProgress = (_message) => {} } = {}) {
  await checkDestination(plugin, plan);
  plan = analyseFlashcards(plan);
  if (plan.flashcardAnalysis.errors) throw new Error(`Fix ${plan.flashcardAnalysis.errors} flashcard errors in the preview before importing.`);
  if (!plan.notes.length) throw new Error('The source contains no notes to import.');
  const dailySources = new Map();
  for (const note of plan.notes) {
    const date = dailyNoteDate(note);
    if (!date) continue;
    if (dailySources.has(date)) throw new Error(`Two source daily notes use ${date}: ${dailySources.get(date)} and ${note.path}. Choose one before importing.`);
    dailySources.set(date, note.path);
  }
  if (!plan.metadata) plan = configureMetadata(plan);
  const state = { docs: {}, folders: {}, blocks: {}, portals: {}, tags: {}, media: {}, pdfs: {} };
  let batchItems = 0;
  const progress = async message => {
    onProgress(message);
    if (++batchItems % 50 === 0) {
      await new Promise(resolve => setTimeout(resolve, 0));
      await checkDestination(plugin, plan);
    }
  };
  await plugin.app.waitForInitialSync();
  await checkDestination(plugin, plan);
  {
    for (let index = 0; index < plan.usedMedia.length; index++) {
      const path = plan.usedMedia[index];
      if (plan.emptyMedia?.includes(path)) {
        state.media[path] = '__EMPTY_SOURCE__';
        await progress(`Empty source media ${index + 1}/${plan.usedMedia.length}: ${path}`);
        continue;
      }
      onProgress(`Uploading attachment ${index + 1}/${plan.usedMedia.length}: ${path}`);
      await ensureMediaStored(plugin, plan, state, path);
      await progress(`Media ${index + 1}/${plan.usedMedia.length}: ${path}`);
    }
  }
  const schemas = new Map();
  const schemaFor = async note => {
    const fields = fieldsForNote(plan, note);
    if (!fields.length) return { fields, metadataCode: null };
    const metadataCode = await metadataSchemaCode(fields);
    if (!schemas.has(metadataCode)) {
      // Each shape contains only fields actually present on that note. Registering
      // the vault-wide union made unrelated empty fields appear on every document.
      await plugin.app.registerPowerup({ name: 'Obsidian properties', code: metadataCode,
        description: 'Source properties present on this Obsidian note', options: {
          slots: fields.map(field => ({ name: field.name, code: field.code, propertyType: field.type,
            // The installed app uses undefined for Options, despite SDK
            // 0.0.46 declaring Enum = 0. Omit the argument for that mode.
            ...(['multi_select', 'single_select'].includes(field.type) ? field.selectSourceType === 0
              ? { enumValues: Object.fromEntries(field.options.map(value => [propertyCode(value), value])) }
              : { selectSourceType: 'any' } : {}),
            propertyLocation: 'only_document' })),
        } });
      if (!await plugin.powerup.getPowerupByCode(metadataCode)) throw new Error('Could not register source properties.');
      for (const field of fields) {
        const property = await plugin.powerup.getPowerupSlotByCode(metadataCode, field.code);
        if (!property) throw new Error(`Could not register property ${field.name}.`);
      }
      schemas.set(metadataCode, true);
    }
    return { fields, metadataCode };
  };
  const selectValue = async (metadataCode, field, value) => {
    const property = await plugin.powerup.getPowerupSlotByCode(metadataCode, field.code);
    if (!property) throw new Error(`Property missing: ${field.name}.`);
    if (field.selectSourceType === 0) {
      const option = (await property.getChildrenRem()).find(rem =>
        (rem.text ?? []).map(part => typeof part === 'string' ? part : part.text ?? '').join('') === value);
      if (!option) throw new Error(`RemNote did not confirm option “${value}” for ${field.name}.`);
      return { i: 'q', _id: option._id };
    }
    // A property has one source setting. Plain members of a mixed list are
    // ordinary Rems under its property; note links still target their source Rems.
    const option = await getOrCreateRem(plugin, state, 'options', `${metadataCode}:${field.code}:${value}`, property._id, value);
    await option.setPracticeDirection('none');
    return { i: 'q', _id: option._id };
  };
  {
    for (let index = 0; index < plan.notes.length; index++) {
      await schemaFor(plan.notes[index]);
      await progress(`Property setup ${index + 1}/${plan.notes.length}`);
    }
  }
  for (let noteIndex = 0; noteIndex < plan.notes.length; noteIndex++) {
    const note = plan.notes[noteIndex];
    const dailyDate = dailyNoteDate(note);
    if (dailyDate) {
      await checkDestination(plugin, plan);
      const daily = await plugin.date.getDailyDoc(dailyDateObject(dailyDate));
      if (!daily?._id) throw new Error(`Could not open the native daily note for ${note.path}.`);
      put(state.docs, note.path, daily._id);
      await readDocument(plugin, plan, state, note, 'after opening its native daily note');
      await progress(`Daily notes: ${note.path}`);
      continue;
    }
    const dirs = note.path.split('/').slice(0, -1);
    let parent = null;
    for (let index = 0; index < dirs.length; index++) {
      const path = dirs.slice(0, index + 1).join('/');
      const folder = await getOrCreateRem(plugin, state, 'folders', `source:${path}`, parent, dirs[index], 'folder');
      parent = folder._id;
    }
    await getOrCreateRem(plugin, state, 'docs', note.path, parent, note.title, 'document');
    await readDocument(plugin, plan, state, note, 'immediately after creation');
    await progress(`Documents ${noteIndex + 1}/${plan.notes.length}: ${note.path}`);
  }
  
  {
    const targets = plan.linkAnalysis?.missingTargets ?? [];
    for (let i = 0; i < targets.length; i++) {
      await noteRem(plugin, plan, { ...targets[i], kind: 'missing' }, state);
      await progress(`Unwritten notes ${i + 1}/${targets.length}`);
    }
  }
  const blocks = flatBlocks(plan.notes);
  {
    for (let index = 0; index < blocks.length; index++) {
      const { note, block, parentOffset } = blocks[index];
      const parentId = parentOffset == null ? state.docs[note.path] : state.blocks[key(note.path, parentOffset)];
      if (!parentId) throw new Error(`Missing parent for ${note.path}:${block.offset}`);
      try {
        const embed = standaloneEmbed(plan, note, block);
        const rem = await getOrCreateRem(plugin, state, 'blocks', key(note.path, block.offset), parentId,
          block.text || ' ', embed ? 'portal' : 'rem');
        if (inlineContainer(note, block)) forBlocks(block.children, child => {
          // Links to a source sub-block now land on its containing multiline Rem.
          state.blocks[key(note.path, child.offset)] = rem._id;
        });
        if (block.type === 'heading') await rem.setPowerupProperty('r', 'Size', [`H${block.depth}`]);
      } catch (error) {
        throw new Error(`Structure creation failed in ${note.path}, ${block.type} at offset ${block.offset}: ${String(error)}`);
      }
      await progress(`Structure ${index + 1}/${blocks.length}: ${note.path}`);
    }
  }
  const tables = blocks.filter(({ block }) => block.type === 'table');
  {
    state.tables ??= {}; state.tableReceipts ??= {}; state.tableLocations ??= {}; state.tableExpectedRefs ??= {};
    for (let i = 0; i < tables.length; i++) {
      const { note, block } = tables[i], id = key(note.path, block.offset);
      state.tableReceipts[id] ??= state.blocks[id];
      const receipt = await plugin.rem.findOne(state.tableReceipts[id]);
      if (!receipt) throw new Error(`Table receipt missing: ${note.path}:${block.offset}`);
      if (!state.tableLocations[id]) {
        const parent = await receipt.getParentRem();
        if (!parent) throw new Error(`Table parent missing: ${note.path}`);
        state.tableLocations[id] = { parent: parent._id, position: (await parent.getChildrenRem()).findIndex(r => r._id === receipt._id) };
      }
      if (!state.tables[id] && !(await receipt.getChildrenRem()).length) {
        state.tableExpectedRefs[id] = [];
        try {
          const html = await richTableHtml(block.text, async text => {
            const rich = await richTextWithClozes(plugin, plan, note, text, state);
            for (const p of rich) if (p?.i === 'q' || p?.qId) state.tableExpectedRefs[id].push(p._id ?? p.qId);
            return plugin.richText.toHTML(rich);
          });

          await plugin.richText.parseAndInsertHtml(html, receipt);
          if (!(await receipt.getChildrenRem()).length) throw new Error('RemNote returned no table result.');
        } catch (error) {
          throw new Error(`Table import failed in ${note.path}:${block.offset}: ${String(error)}`);
        }
      }
      state.tables[id] ??= (await receipt.getChildrenRem()).map(r => r._id);
      if (!state.tables[id].length) throw new Error(`Native table was not created: ${note.path}:${block.offset}`);

      const location = state.tableLocations[id];
      for (const [offset, childId] of state.tables[id].entries()) {
        const child = await plugin.rem.findOne(childId);
        if (!child) throw new Error(`Native table missing: ${note.path}`);
        await child.setParent(location.parent, location.position + offset);
      }
      const receipts = await getOrCreateRem(plugin, state, 'folders', '__receipts__', null, 'Import receipts', 'folder');
      await receipt.setText([`Table import receipt: ${note.title}`]);
      await receipt.setParent(receipts._id);
      state.blocks[id] = state.tables[id][0];
      await progress(`Tables ${i + 1}/${tables.length}: ${note.path}`);
    }
    // Table cells can link to tables created later in this phase. Rebind those
    // references from the temporary receipt IDs to the native table IDs.
    const replacements = Object.fromEntries(Object.keys(state.tables).map(id => [state.tableReceipts[id], state.tables[id][0]]));
    const rebind = async (rem, seen, depth = 0) => {
      if (depth > 12) throw new Error('Unexpected native table nesting.');
      for (const field of ['text', 'backText']) {
        const rich = (rem[field] ?? []).map(p => p?.i === 'q' && replacements[p._id] ? { ...p, _id: replacements[p._id] }
          : p?.i === 'm' && replacements[p.qId] ? { ...p, qId: replacements[p.qId] } : p);
        if (rem[field]?.some(p => replacements[p?._id] || replacements[p?.qId])) await (field === 'text' ? rem.setText(rich) : rem.setBackText(rich));
        for (const p of rich) if (p?.i === 'q' || p?.qId) seen.add(p._id ?? p.qId);
      }
      for (const child of await rem.getChildrenRem()) await rebind(child, seen, depth + 1);
    };
    for (const [id, roots] of Object.entries(state.tables)) {
      const seen = new Set();
      for (const root of roots) await rebind(await plugin.rem.findOne(root), seen);
      if ((state.tableExpectedRefs[id] ?? []).some(ref => !seen.has(replacements[ref] ?? ref))) warn(state, `${id}: native table import did not confirm every cell reference. Review this table.`);
    }
  }
  for (let index = 0; index < plan.notes.length; index++) {
    const note = plan.notes[index];
    const doc = await readDocument(plugin, plan, state, note, 'before metadata, after structure and tables');
    // A native daily note can already contain content with its own layout.
    if (!dailyNoteDate(note)) await configureDocumentLayout(doc, note);
    const { fields, metadataCode } = await schemaFor(note);
    if (metadataCode) await doc.addPowerup(metadataCode);
    // Explicit property links should remain references, including Obsidian's
    // links to pages with no file yet. Ambiguous targets still remain readable.
    const propertyRichText = text => richTextWithReferences(plugin, { ...plan, selection: true }, { ...note, flashcards: false }, text, state);
    for (const field of fields) {
      const value = note.properties[field.name];
      let rich = [];
      if (value != null && value !== '') {
        if (field.type === 'date') {
          const [year, month, day] = dateValue(value).split('-').map(Number);
          const daily = await plugin.date.getDailyDoc(new Date(year, month - 1, day));
          if (!daily) throw new Error(`Could not create date value for ${field.name}.`);
          rich = [{ i: 'q', _id: daily._id }];
        } else if (field.type === 'single_select') {
          rich = noteReference(value) ? await propertyRichText(value) : [await selectValue(metadataCode, field, String(value))];
        } else if (field.type === 'multi_select') {
          for (const item of [...new Set(array(value).map(String))].filter(item => item.trim())) {
            if (noteReference(item)) {
              rich.push(...await propertyRichText(item));
            } else {
              rich.push(await selectValue(metadataCode, field, item));
            }
          }
        } else if (field.type === 'checkbox') rich = [value ? 'Yes' : 'No'];
        else if (field.type === 'url') rich = [{ i: 'm', text: value, url: value }];
        else if (field.type === 'text')
          rich = await propertyRichText(propertyText(value));
        else rich = [propertyText(value)];
      }
      await doc.setPowerupProperty(metadataCode, field.code, rich);
    }
    await declaredAliases(plugin, note, doc, state);
    for (const tag of [...new Set(Object.entries(note.properties).filter(([name]) => /^tags?$/i.test(name)).flatMap(([, v]) => array(v)))]) {
      const name = String(tag).replace(/^#/, '');
      if (!name) continue;
      const tagRem = await getOrCreateRem(plugin, state, 'tags', `tag:${name}`, null, name);
      await doc.addTag(tagRem._id);
    }
    await progress(`Metadata ${index + 1}/${plan.notes.length}: ${note.path}`);
  }
  
  for (let index = 0; index < blocks.length; index++) {
    const { note, block } = blocks[index];
    const populate = async () => {
        const rem = await plugin.rem.findOne(state.blocks[key(note.path, block.offset)]);
        if (!rem) throw new Error(`Block missing: ${note.path}:${block.offset}`);
        if (block.type === 'table') return;
        const embed = standaloneEmbed(plan, note, block);
        if (embed) {
          const destination = await noteRem(plugin, plan, embed.target, state);
          if (!destination) throw new Error(`Portal target missing: ${note.path}:${block.offset}`);
          const ids = embed.target.selection?.blocks.map(b => state.blocks[key(embed.target.path, b.offset)]) ?? [destination.id];
          for (const id of [...new Set(ids)]) {
            const target = await plugin.rem.findOne(id);
            if (!target) throw new Error(`Portal source Rem missing: ${note.path}:${block.offset}`);
            const included = await rem.getPortalDirectlyIncludedRem();
            if (!included.some(item => item._id === id)) await target.addToPortal(rem);
            await target.expand(rem, true);
          }
          state.portals[key(note.path, block.offset)] = rem._id;
          await rem.setPracticeDirection('none');
          return;
        }
        if (block.type === 'thematicBreak') {
          await rem.setText([' ']);
          await rem.addPowerup('dv');
          await rem.setPracticeDirection('none');
          return;
        }
        if (block.type === 'blockquote' && !note.flashcards) {
          await formatBlockquote(plugin, plan, note, block, state, rem);
          if (!note.flashcards) await rem.setPracticeDirection('none');
          return;
        }
        if (block.checked != null) await rem.setTodoStatus(block.checked ? 'Finished' : 'Unfinished');
        if (block.number != null && (block.listStart ?? 1) === 1) await rem.setIsListItem(true);
        if (block.type === 'code') {
          await rem.setText(await plugin.richText.code(block.codeText ?? block.text, block.language ?? '').value());
          await rem.setPracticeDirection('none');
          return;
        }
        const parsed = blockFlashcard(note, block);
        const syntax = parsed?.card;
        if (syntax?.kind === 'basic') {
          const groupId = clozeGroup(note, block, state);
          await rem.setText(await richTextWithClozes(plugin, plan, note, syntax.front, state, groupId));
          await rem.setBackText(await richTextWithClozes(plugin, plan, note, syntax.back, state, groupId));
          await rem.setPracticeDirection(syntax.direction);
        } else {
          const text = parsed?.text ?? block.text;
          await rem.setText(await blockRichText(plugin, plan, note, { ...block, text }, state));
          if (childCard(syntax)) {
            await rem.addPowerup(syntax.kind === 'multiple-choice' ? 'mc' : 'w');
            await rem.setPracticeDirection(syntax.direction);
            for (const child of answersFor(block)) {
              const item = await plugin.rem.findOne(state.blocks[key(note.path, child.offset)]);
              await item?.setIsCardItem(true);
              if (syntax.kind === 'list') await item?.setIsListItem(true);
            }
          } else if (!note.flashcards) await rem.setPracticeDirection('none');
        }
        if (syntax?.semanticType === 'concept') await rem.setType(1);
        if (syntax?.semanticType === 'descriptor') await rem.setType(2);
        if (parsed?.cluster) await rem.addPowerup('cc');
    };
    try {
      await populate();
    } catch (error) {
      throw new Error(`Content conversion failed in ${note.path}, ${block.type} at offset ${block.offset}: ${String(error)}`);
    }
    await progress(`Content ${index + 1}/${blocks.length}: ${note.path}`);
  }
  
  const formattingBlocks = blocks.filter(({ note, block }) => block.type === 'table' || block.type === 'blockquote' || inlineHashtags(block, note).length);
  for (let index = 0; index < formattingBlocks.length; index++) {
    const { note, block } = formattingBlocks[index];
    const rem = await plugin.rem.findOne(state.blocks[key(note.path, block.offset)]);
    if (!rem) throw new Error(`Formatting block missing: ${note.path}:${block.offset}`);
    if (block.type === 'blockquote') await formatBlockquote(plugin, plan, note, block, state, rem, { writeContent: !note.flashcards });
    for (const name of inlineHashtags(block, note)) {
      const tag = await getOrCreateRem(plugin, state, 'tags', `tag:${name}`, null, name);
      await rem.addTag(tag._id);
    }
    await progress(`Formatting ${index + 1}/${formattingBlocks.length}: ${note.path}`);
  }
  
  const cleanupBlocks = blocks.filter(({ note, block }) => !note.flashcards && !['code', 'table'].includes(block.type) &&
    /\{\{[^{}]+\}\}/.test(block.text));
  for (let index = 0; index < cleanupBlocks.length; index++) {
    const { note, block } = cleanupBlocks[index];
    const rem = await plugin.rem.findOne(state.blocks[key(note.path, block.offset)]);
    if (!rem) throw new Error(`Card cleanup block missing: ${note.path}:${block.offset}`);
    if (block.type === 'blockquote') await formatBlockquote(plugin, plan, note, block, state, rem);
    else await rem.setText(await blockRichText(plugin, plan, note, block, state));
    await rem.setPracticeDirection('none');
    await progress(`Card cleanup ${index + 1}/${cleanupBlocks.length}: ${note.path}`);
  }
  const ordinaryTables = blocks.filter(({ note, block }) => !note.flashcards && block.type === 'table');
  for (let index = 0; index < ordinaryTables.length; index++) {
    const { note, block } = ordinaryTables[index];
    const root = await plugin.rem.findOne(state.blocks[key(note.path, block.offset)]);
    if (!root) throw new Error(`Table card cleanup block missing: ${note.path}:${block.offset}`);
    const visit = async (parent, depth) => {
      if (depth > 8) throw new Error(`Unexpected table nesting: ${note.path}:${block.offset}`);
      for (const child of await parent.getChildrenRem()) {
        await child.setPracticeDirection('none');
        await visit(child, depth + 1);
      }
    };
    await visit(root, 0);
    for (const id of state.tables?.[key(note.path, block.offset)] ?? []) {
      const table = await plugin.rem.findOne(id);
      if (!table) throw new Error(`Imported table missing: ${note.path}`);
      await table.setPracticeDirection('none');
      await visit(table, 0);
    }
    await progress(`Table cards ${index + 1}/${ordinaryTables.length}: ${note.path}`);
  }
  const report = { documents: Object.keys(state.docs).length, dailyNotes: dailySources.size, stubs: Object.keys(state.stubs ?? {}).length,
    portals: Object.keys(state.portals).length, nativeAliases: Object.values(state.aliases ?? {}).reduce((n, a) => n + Object.keys(a).length, 0),
    ambiguous: plan.linkAnalysis?.ambiguous ?? 0, missingAnchors: plan.linkAnalysis?.missingAnchors ?? 0,
    unsupported: plan.linkAnalysis?.unsupported ?? 0, cyclicEmbeds: plan.linkAnalysis?.cyclicEmbeds ?? 0,
    warnings: state.warnings?.length ?? 0,
    resolvedLinks: (plan.linkAnalysis?.resolved ?? 0) + (plan.linkAnalysis?.missingOccurrences ?? 0),
    attachmentIssues: plan.issues?.filter(i => i.kind === 'media').length ?? 0,
    dateIssues: plan.issues?.filter(i => i.kind === 'metadata').length ?? 0 };
  return { ...state, done: true, report };
}
