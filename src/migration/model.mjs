import { parseFlashcardText } from './flashcards.mjs';
import JSZip from 'jszip';
import YAML from 'yaml';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

const parser = unified().use(remarkParse).use(remarkGfm);
const mediaExtensions = /\.(?:png|jpe?g|webp|gif|svg|pdf|m4a|mp3|aac|3gp|docx)$/i;
const ignored = /(?:^|\/)(?:\.obsidian|\.trash|\.git|node_modules|__MACOSX)\//i;
const normalize = path => path.replace(/\\/g, '/').replace(/^\/+/, '').split('/').reduce((parts, part) => {
  if (part === '..') parts.pop();
  else if (part && part !== '.') parts.push(part);
  return parts;
}, []).join('/');
const stem = path => path.replace(/\.md$/i, '').split('/').at(-1);
const titleKey = value => value.normalize('NFC').trim().toLocaleLowerCase();
const pathIndexes = new WeakMap();
function basenameMatches(paths, name) {
  let cached = pathIndexes.get(paths);
  if (!cached || cached.size !== paths.size) {
    const names = new Map();
    for (const path of paths.values()) { const name = titleKey(stem(path)); if (!names.has(name)) names.set(name, []); names.get(name).push(path); }
    cached = { size: paths.size, names }; pathIndexes.set(paths, cached);
  }
  return cached.names.get(name) ?? [];
}

export function splitFrontmatter(raw) {
  const source = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(source);
  if (!match) return { body: source, properties: {}, error: source.startsWith('---\n') ? 'Unclosed YAML frontmatter' : null };
  try {
    const properties = YAML.parse(match[1]) ?? {};
    if (typeof properties !== 'object' || Array.isArray(properties)) throw new Error('Expected YAML object');
    const active = new WeakSet(), checked = new WeakSet();
    const check = value => {
      if (!value || typeof value !== 'object') return;
      if (active.has(value)) throw new Error('Circular YAML aliases are not supported');
      if (checked.has(value)) return;
      active.add(value);
      for (const item of Object.values(value)) check(item);
      active.delete(value); checked.add(value);
    };
    check(properties);
    return { body: source.slice(match[0].length), properties, error: null };
  } catch (error) { return { body: source, properties: {}, error: String(error) }; }
}

export function hasFlashcardsTag(properties) {
  return Object.entries(properties).filter(([name]) => /^tags?$/i.test(name))
    .flatMap(([, value]) => Array.isArray(value) ? value : [value])
    .some(tag => String(tag).trim().replace(/^#/, '').toLowerCase() === 'flashcards');
}

function createBlock(type, text, offset, depth = 0) {
  return { type, text, offset, depth, children: [] };
}

export function outline(body, { nestHeadings = true, flashcardLines = false } = {}) {
  const tree = parser.parse(body);
  const source = node => body.slice(node.position.start.offset, node.position.end.offset)
    .replace(/^\s*(?:>\s?)+/gm, '');
  const convert = nodes => {
    const roots = [], headings = [];
    let produced = [], previous = [];
    const add = block => { (headings.at(-1)?.children ?? roots).push(block); produced.push(block); };
    for (const child of nodes) {
      const marker = child.type === 'paragraph' && /^\^([A-Za-z0-9-]+)$/.exec(source(child).trim());
      if (marker && previous.length) {
        previous[0].blockIds ??= [];
        previous[0].blockIds.push(marker[1]);
        previous[0].anchorOffsets = previous.map(b => b.offset);
        continue;
      }
      produced = [];
      if (child.type === 'list') {
        for (const [index, item] of child.children.entries()) {
          const first = item.children[0];
          const mergeFirst = first?.type === 'paragraph';
          const promoted = !mergeFirst && ['heading', 'blockquote'].includes(first?.type) ? convert(item.children) : null;
          const block = promoted?.[0] ?? createBlock('item', mergeFirst ? source(first) : '', item.position.start.offset);
          if (promoted) {
            block.offset = item.position.start.offset;
            block.children.push(...promoted.slice(1));
            block.listItem = true;
          }
          if (child.ordered) { block.number = (child.start ?? 1) + index; block.listStart = child.start ?? 1; }
          if (item.checked != null) block.checked = item.checked;
          if (!promoted) block.children = convert(item.children.slice(mergeFirst ? 1 : 0));
          add(block);
        }
      } else if (child.type === 'blockquote') {
        const first = child.children[0];
        const text = first?.type === 'paragraph' ? source(first) : '';
        const callout = /^\[!([^\]]+)\]([+-])?[^\S\n]*([^\n]*)(?:\n|$)/i.exec(text);
        const block = createBlock('blockquote', callout ? callout[3].trim() || callout[1] : text,
          child.position.start.offset);
        if (callout) {
          block.callout = { type: callout[1].toLowerCase(), collapsed: callout[2] === '-' };
          const rest = text.slice(callout[0].length);
          if (rest) block.children.push({ ...createBlock('paragraph', rest,
            first.position.start.offset + callout[0].length), softLineStart: true });
        }
        block.children.push(...convert(child.children.slice(first?.type === 'paragraph' ? 1 : 0)));
        add(block);
      } else if (child.type === 'heading') {
        while (headings.length && headings.at(-1).depth >= child.depth) headings.pop();
        const heading = source(child);
        const block = createBlock('heading', /^\s{0,3}#{1,6}\s/.test(heading)
          ? heading.replace(/^\s*#{1,6}\s+/, '').replace(/\s+#+\s*$/, '')
          : heading.replace(/\n[^\S\n]*[=-]+[^\S\n]*$/, ''),
          child.position.start.offset, child.depth);
        const plain = node => node.value ?? (node.children ?? []).map(plain).join('');
        block.headingLabel = plain(child).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => label ?? target);
        add(block); if (nestHeadings) headings.push(block);
      } else if (child.type === 'table') {
        // Row positions exclude enclosing list/quote prefixes. A whole-table
        // slice retains those prefixes after its first line and can reparse as
        // indented code. Keep the original cells and reconstruct the separator.
        const rows = child.children.map(row => body.slice(row.position.start.offset, row.position.end.offset));
        const separator = `| ${child.align.map(align => align === 'center' ? ':---:' : align === 'left' ? ':---' : align === 'right' ? '---:' : '---').join(' | ')} |`;
        add(createBlock('table', [rows[0], separator, ...rows.slice(1)].join('\n'), child.position.start.offset));
      } else if (child.type === 'code') {
        add({ ...createBlock('code', source(child), child.position.start.offset), codeText: child.value, language: child.lang ?? '' });
      } else if (child.type === 'footnoteDefinition') {
        const first = child.children[0];
        const mergeFirst = first?.type === 'paragraph';
        const block = createBlock('footnoteDefinition', mergeFirst ? source(first) : '', child.position.start.offset);
        block.footnoteId = child.identifier;
        block.children = convert(child.children.slice(mergeFirst ? 1 : 0));
        add(block);
      } else add(createBlock(child.type, source(child), child.position.start.offset));
      previous = produced;
    }
    return roots;
  };
  let blocks = convert(tree.children);
  for (const block of flatten(blocks)) if (!['code', 'html', 'table'].includes(block.type)) {
    const id = /\s+\^([A-Za-z0-9-]+)\s*$/.exec(block.text);
    if (id) {
      block.blockIds ??= []; block.blockIds.push(id[1]); block.text = block.text.slice(0, id.index);
      if (block.headingLabel) block.headingLabel = block.headingLabel.replace(/\s+\^[A-Za-z0-9-]+\s*$/, '');
    }
  }
  if (flashcardLines) {
    const splitLines = nodes => nodes.flatMap(block => {
      const children = splitLines(block.children);
      if (!['paragraph', 'item', 'footnoteDefinition'].includes(block.type) || !block.text.includes('\n') ||
        codeRanges(block.text).some(([from, to]) => block.text.slice(from, to).includes('\n')) ||
        references(block.text).some(ref => ref.raw.includes('\n'))) return [{ ...block, children }];
      const roots = [], stack = [];
      let offset = block.offset;
      for (const [index, line] of block.text.split('\n').entries()) {
        if (index) { const next = body.indexOf('\n', offset); offset = next < 0 ? offset + line.length + 1 : next + 1; }
        if (!line.trim()) continue;
        const indent = index ? (line.match(/^[\t ]*/)?.[0] ?? '').replace(/\t/g, '    ').length : 0;
        const next = index === 0 ? { ...block, text: line.trim(), children: [] }
          : createBlock('paragraph', line.trim(), offset);
        while (stack.length && stack.at(-1).indent >= indent) stack.pop();
        (stack.at(-1)?.block.children ?? roots).push(next);
        stack.push({ indent, block: next });
      }
      if (!roots.length) return [{ ...block, children }];
      roots[0].children.push(...children);
      if (block.blockIds?.length) roots[0].anchorOffsets = roots.map(part => part.offset);
      return roots;
    });
    blocks = splitLines(blocks);
  }
  if (!nestHeadings) {
    const splitEmbeds = nodes => nodes.flatMap(block => {
      block.children = splitEmbeds(block.children);
      if (block.type !== 'paragraph') return [block];
      const embeds = references(block.text).filter(ref => ref.embed && !isMediaTarget(ref.target) && !/^[a-z][a-z\d+.-]*:/i.test(ref.target));
      if (!embeds.length || (embeds.length === 1 && embeds[0].raw.trim() === block.text.trim())) return [block];
      const styles = [];
      const findStyles = node => {
        if (['strong', 'emphasis', 'delete'].includes(node.type)) {
          const start = node.position.start.offset, end = node.position.end.offset;
          styles.push({ start, end, marker: block.text.slice(start, start + (node.type === 'emphasis' ? 1 : 2)) });
        }
        for (const child of node.children ?? []) findStyles(child);
      };
      findStyles(parser.parse(block.text));
      const pieces = []; let cursor = 0;
      const part = (text, start, embed = false) => {
        if (!text.trim()) return;
        const end = start + text.length;
        if (!embed && !text.replace(/[*_~]/g, '').trim() && styles.some(s => s.start < end && s.end > start)) return;
        const before = embed ? '' : styles.filter(s => s.start < start && s.end > start).map(s => s.marker).join('');
        const after = embed ? '' : styles.filter(s => s.start < end && s.end > end).reverse().map(s => s.marker).join('');
        pieces.push({ ...block, blockIds: undefined, anchorOffsets: undefined, text: before + text.trim() + after, offset: block.offset + start, children: [] });
      };
      for (const ref of embeds) { part(block.text.slice(cursor, ref.start), cursor); part(ref.raw, ref.start, true); cursor = ref.end; }
      part(block.text.slice(cursor), cursor);
      if (pieces.length) { pieces[0].blockIds = block.blockIds; if (block.blockIds?.length) pieces[0].anchorOffsets = pieces.map(p => p.offset); }
      return pieces;
    });
    blocks = splitEmbeds(blocks);
  }
  return blocks;
}

export function tableHtml(markdown) {
  const node = parser.parse(markdown).children[0];
  if (node?.type !== 'table') throw new Error('Expected a Markdown table.');
  const cellHtml = cell => {
    if (!cell.children.length) return '';
    const start = cell.children[0].position.start.offset;
    const end = cell.children.at(-1).position.end.offset;
    return micromark(markdown.slice(start, end), { extensions: [gfm()], htmlExtensions: [gfmHtml()] })
      .trim().replace(/^<p>/, '').replace(/<\/p>$/, '');
  };
  const rows = node.children.map((row, index) => `<tr>${row.children.map(cell =>
    `<${index === 0 ? 'th' : 'td'}>${cellHtml(cell)}</${index === 0 ? 'th' : 'td'}>`).join('')}</tr>`);
  return `<table><thead>${rows[0]}</thead><tbody>${rows.slice(1).join('')}</tbody></table>`;
}

export async function richTableHtml(markdown, render) {
  const node = parser.parse(markdown).children[0];
  if (node?.type !== 'table') throw new Error('Expected a Markdown table.');
  const rows = [];
  for (const [index, row] of node.children.entries()) {
    const cells = [];
    for (const cell of row.children) {
      const source = cell.children.length ? markdown.slice(cell.children[0].position.start.offset, cell.children.at(-1).position.end.offset) : '';
      const tag = index === 0 ? 'th' : 'td';
      cells.push(`<${tag}>${source ? await render(source) : ''}</${tag}>`);
    }
    rows.push(`<tr>${cells.join('')}</tr>`);
  }
  return `<table><thead>${rows[0]}</thead><tbody>${rows.slice(1).join('')}</tbody></table>`;
}

export function codeRanges(text) {
  if (!/`|~{3,}|^(?: {4}|\t)/m.test(text)) return [];
  const ranges = [];
  const walk = node => {
    if (node.type === 'code' || node.type === 'inlineCode')
      ranges.push([node.position.start.offset, node.position.end.offset]);
    else for (const child of node.children ?? []) walk(child);
  };
  walk(parser.parse(text));
  return ranges;
}

export function isEscaped(text, offset) {
  let backslashes = 0;
  while (offset > 0 && text[--offset] === '\\') backslashes++;
  return backslashes % 2 === 1;
}

export function clozeSpans(text, highlights = false) {
  const protectedRanges = [...codeRanges(text), ...references(text).map(ref => [ref.start, ref.end])];
  const pattern = highlights ? /\{\{([^{}]+)\}\}|==([^\n]+?)==/g : /\{\{([^{}]+)\}\}/g;
  const spans = [];
  let match;
  while ((match = pattern.exec(text))) {
    if (isEscaped(text, match.index) || protectedRanges.some(([from, to]) => match.index >= from && match.index < to) ||
      (match[1] == null && isEscaped(text, match.index + match[0].length - 2))) continue;
    const end = match.index + match[0].length;
    const hint = /^\{\(\{([\s\S]*?)\}\)\}/.exec(text.slice(end));
    if (hint) pattern.lastIndex += hint[0].length;
    spans.push({ index: match.index, raw: match[0] + (hint?.[0] ?? ''), content: match[1] ?? match[2],
      hint: hint?.[1], hintRaw: hint?.[0] ?? '' });
  }
  return spans;
}

export function flashcardSyntax(text, enabled = true) {
  if (!enabled) return { text, card: null, cluster: false, hasCloze: false, diagnostics: [] };
  return parseFlashcardText(text, {
    rangesFor: value => [...codeRanges(value), ...references(value).filter(ref => ref.kind !== 'footnote').map(ref => [ref.start, ref.end]),
      ...clozeSpans(value, true).map(span => [span.index, span.index + span.raw.length])],
    clozesFor: value => clozeSpans(value, true),
  });
}

export function cardSyntax(text, enabled) {
  return flashcardSyntax(text, enabled).card ?? null;
}

export function references(text) {
  const result = [];
  const protectedRanges = codeRanges(text);
  for (let start = 0; start < text.length; start++) {
    if (protectedRanges.some(([from, to]) => start >= from && start < to)) continue;
    const embed = text[start] === '!' && text[start + 1] === '[';
    const open = embed ? start + 1 : start;
    if (text[open] !== '[' || isEscaped(text, start)) continue;
    const footnote = /^\[\^([^\]]+)\]/.exec(text.slice(open));
    if (!embed && footnote && text[open + footnote[0].length] !== ':') {
      result.push({ kind: 'footnote', raw: footnote[0], target: footnote[1].toLowerCase(),
        start, end: open + footnote[0].length });
      start = open + footnote[0].length - 1;
      continue;
    }
    // Markdown citations such as [[1]](url) have a bracketed label, not a wiki target.
    const wikiClose = text[open + 1] === '[' ? text.indexOf(']]', open + 2) : -1;
    const bracketedMarkdown = wikiClose >= 0 && text[wikiClose + 2] === '(';
    const wiki = wikiClose >= 0 && !bracketedMarkdown;
    const close = bracketedMarkdown ? wikiClose + 1 : text.indexOf(wiki ? ']]' : ']', open + (wiki ? 2 : 1));
    if (close < 0) continue;
    let target, alias, end;
    if (wiki) {
      const value = text.slice(open + 2, close);
      const split = value.indexOf('|');
      // Obsidian escapes the alias/size pipe inside Markdown table cells.
      const targetEnd = split - (value.charCodeAt(split - 1) === 92 ? 1 : 0);
      target = split < 0 ? value : value.slice(0, targetEnd);
      alias = split < 0 ? null : value.slice(split + 1).split(String.fromCharCode(92) + '|').join('|');
      end = close + 2;
    } else {
      if (text[close + 1] !== '(') continue;
      alias = text.slice(open + 1, close);
      let depth = 1, cursor = close + 2;
      for (; cursor < text.length && depth; cursor++) {
        if (text[cursor] === '\\') { cursor++; continue; }
        if (text[cursor] === '(') depth++;
        else if (text[cursor] === ')') depth--;
      }
      if (depth) continue;
      target = text.slice(close + 2, cursor - 1);
      end = cursor;
    }
    result.push({ raw: text.slice(start, end), target: target.trim(), alias: alias?.trim() || null,
      embed, start, end });
    start = end - 1;
  }
  return result;
}

export function resolveTarget(target, fromPath, paths, aliases = new Map(), syntax = 'wiki') {
  if (/^[a-z][a-z\d+.-]*:/i.test(target)) return { kind: 'external', path: target };
  const split = target.indexOf('#');
  const path = split < 0 ? target : target.slice(0, split);
  let anchor = split < 0 ? null : target.slice(split + 1);
  try { if (anchor) anchor = decodeURIComponent(anchor); } catch { /* Literal percent. */ }
  if (!path && anchor) return { kind: 'internal', path: fromPath, anchor };
  let decoded = path;
  try { decoded = decodeURIComponent(path); } catch { /* Preserve literal percent signs. */ }
  const clean = decoded.replace(/\.md$/i, '');
  const dir = fromPath.split('/').slice(0, -1).join('/');
  const relative = /^\.{1,2}\//.test(clean);
  const candidates = relative ? [normalize(`${dir}/${clean}`)]
    : syntax === 'markdown' || !clean.includes('/') ? [normalize(`${dir}/${clean}`), normalize(clean)]
      : [normalize(clean)];
  for (const candidate of candidates) {
    const found = paths.get(titleKey(candidate)) ?? paths.get(titleKey(`${candidate}.md`));
    if (found) return { kind: 'internal', path: found, anchor: anchor || null };
  }
  if (clean.includes('/')) return { kind: 'missing', candidates: [] };
  const name = titleKey(clean.split('/').at(-1));
  const matches = basenameMatches(paths, name);
  const aliasMatches = aliases.get(name) ?? [];
  const distinct = [...new Set([...matches, ...aliasMatches])];
  return distinct.length === 1 ? { kind: 'internal', path: distinct[0], anchor: anchor || null }
    : { kind: distinct.length ? 'ambiguous' : 'missing', candidates: distinct };
}

export const linkSyntax = ref => ref.raw.startsWith(ref.embed ? '![[' : '[[') ? 'wiki' : 'markdown';
export const isMediaTarget = target => mediaExtensions.test(target.split('#')[0]);
export function missingTargetKey(target, fromPath = '') {
  let value = target.split('#')[0];
  try { value = decodeURIComponent(value); } catch { /* Keep literal percent. */ }
  if (/^\.{1,2}\//.test(value)) value = `${fromPath.split('/').slice(0, -1).join('/')}/${value}`;
  return normalize(value.replace(/\.md$/i, '')).normalize('NFC').trim();
}

function flatten(nodes, output = []) {
  for (const node of nodes) { output.push(node); flatten(node.children, output); }
  return output;
}

export function referenceSources(note) {
  const sources = flatten(note.blocks).map(block => ({ text: block.text, offset: block.offset, type: block.type }));
  const seen = new Set();
  const add = (value, name) => {
    if (typeof value === 'string') sources.push({ text: value, property: name });
    else if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value);
      for (const item of Object.values(value)) add(item, name);
    }
  };
  for (const [name, value] of Object.entries(note.properties)) if (!/^(tags?|aliases|alias)$/i.test(name)) add(value, name);
  return sources;
}

export function selectNotes(plan, selectedPaths) {
  const selected = new Set(selectedPaths);
  const notes = plan.notes.filter(note => selected.has(note.path));
  const usedMedia = new Set();
  for (const note of notes) for (const block of referenceSources(note)) for (const ref of references(block.text)) {
    const embedded = plan.embeddedMedia?.get(ref.target);
    if (embedded) { usedMedia.add(embedded); continue; }
    if (ref.kind === 'footnote' || !isMediaTarget(ref.target)) continue;
    const target = resolveTarget(ref.target, note.path, plan.media, plan.aliases, linkSyntax(ref));
    if (target.kind === 'internal') usedMedia.add(target.path);
  }
  return { ...plan, notes, notePaths: notes.map(note => note.path), selection: true,
    fingerprint: `${plan.fingerprint}:selected:${[...selected].sort().join('|')}`,
    usedMedia: [...usedMedia], emptyMedia: plan.emptyMedia.filter(path => usedMedia.has(path)),
    issues: plan.issues.filter(issue => selected.has(issue.path) || usedMedia.has(issue.path)) };
}

export async function inspectZip(file) {
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const fingerprint = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  const zip = await JSZip.loadAsync(bytes);
  const entries = [...Object.values(zip.files)].filter(entry => !entry.dir && !ignored.test(entry.name));
  // Accept either the vault contents or one enclosing folder of any name.
  // Never drop sibling folders merely because one happens to match a name.
  const top = entries[0]?.name.split('/')[0];
  const prefix = top && entries.every(entry => entry.name.startsWith(`${top}/`)) ? `${top}/` : '';
  const files = new Map(entries
    .map(entry => [normalize(entry.name.slice(prefix.length)), entry]));
  let sourceDates = {};
  const dateManifest = files.get('.obsidian-import-metadata.json');
  if (dateManifest) {
    const manifest = JSON.parse(await dateManifest.async('string'));
    if (manifest.version !== 1 || !manifest.files || typeof manifest.files !== 'object')
      throw new Error('Invalid source timestamp manifest.');
    sourceDates = manifest.files;
  }
  const notePaths = [...files.keys()].filter(path => /\.md$/i.test(path));
  const mediaPaths = [...files.keys()].filter(path => mediaExtensions.test(path));
  const paths = new Map(notePaths.map(path => [titleKey(path), path]));
  const media = new Map(mediaPaths.map(path => [titleKey(path), path]));
  const notes = [];
  const aliases = new Map();
  const issues = [];
  for (const path of notePaths) {
    const raw = await files.get(path).async('string');
    const { body, properties, error } = splitFrontmatter(raw);
    if (error) issues.push({ path, kind: 'yaml', detail: error });
    const flashcards = hasFlashcardsTag(properties);
    const note = { path, title: stem(path), properties, flashcards,
      fileDates: { modified: files.get(path).date?.toISOString(), ...sourceDates[path] },
      blocks: outline(body, { nestHeadings: flashcards, flashcardLines: flashcards }), body };
    notes.push(note);
    for (const block of flatten(note.blocks)) if (block.listStart != null && block.number === block.listStart && block.listStart !== 1)
      issues.push({ path, kind: 'formatting', detail: `Ordered list starts at ${block.listStart}. Its explicit numbers are preserved as text; native bullets may also appear on nested items.` });
    const names = Object.entries(properties).filter(([name]) => /^(aliases|alias)$/i.test(name))
      .flatMap(([, value]) => Array.isArray(value) ? value : [value]);
    for (const name of names) {
      if (!name) continue;
      const key = titleKey(String(name));
      aliases.set(key, [...(aliases.get(key) ?? []), path]);
    }
  }
  const usedMedia = new Set();
  const embeddedMedia = new Map();
  for (const note of notes) for (const block of referenceSources(note)) for (const ref of references(block.text)) {
    if (ref.kind === 'footnote') continue;
    const dimensions = ref.embed && /^(\d+)(?:x(\d+))?$/.exec(ref.alias ?? '');
    if (dimensions && (!Number(dimensions[1]) || (dimensions[2] && !Number(dimensions[2]))))
      issues.push({ path: note.path, offset: block.offset, kind: 'formatting', detail: `Zero embed dimensions (${ref.alias}) ignored; using native default sizing.` });
    if (ref.embed && /^data:image\//i.test(ref.target)) {
      let path = embeddedMedia.get(ref.target);
      if (!path) {
        const match = /^data:(image\/(?:png|jpe?g|webp|gif|svg\+xml))(;base64)?,([\s\S]*)$/i.exec(ref.target);
        if (!match) throw new Error(`Unsupported embedded image in ${note.path}. Expected PNG, JPEG, WebP, GIF, or SVG data URL.`);
        let bytes;
        try {
          const payload = match[3];
          bytes = match[2] ? Uint8Array.from(atob(payload.replace(/\s/g, '')), c => c.charCodeAt(0))
            : new TextEncoder().encode(decodeURIComponent(payload));
        } catch { throw new Error(`Invalid embedded image data in ${note.path}.`); }
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
        const extension = ({ 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/svg+xml': 'svg' })[match[1].toLowerCase()] ?? match[1].split('/')[1].toLowerCase();
        const base = `__embedded_images__/${hash}`;
        path = `${base}.${extension}`;
        let suffix = 0;
        while (files.has(path)) path = `${base}-${++suffix}.${extension}`;
        zip.file(path, bytes);
        files.set(path, zip.file(path));
        media.set(titleKey(path), path);
        embeddedMedia.set(ref.target, path);
      }
      usedMedia.add(path);
      continue;
    }
    if (/^(?:https?:|zotero:|mailto:)/i.test(ref.target)) continue;
    const isMedia = isMediaTarget(ref.target);
    const target = resolveTarget(ref.target, note.path, isMedia ? media : paths, aliases, linkSyntax(ref));
    if (isMedia && target.kind === 'internal') usedMedia.add(target.path);
    else if (target.kind === 'missing' || target.kind === 'ambiguous') issues.push({ path: note.path, offset: block.offset,
      kind: isMedia ? 'media' : 'link', detail: `${block.property ? `Property ${block.property}: ` : ''}${ref.target}: ${target.kind}` });
  }
  const emptyMedia = [];
  for (const path of usedMedia) if ((await files.get(path).async('uint8array')).length === 0) {
    emptyMedia.push(path);
    issues.push({ path, kind: 'media', detail: 'The source file is empty.' });
  }
  return { fingerprint, notes, files, notePaths, mediaPaths, usedMedia: [...usedMedia], embeddedMedia, emptyMedia, issues, paths, media, aliases };
}

export async function inspectMarkdown(file) {
  const zip = new JSZip();
  // Keep source inspection deterministic for a selected Markdown file.
  zip.file(file.name, await file.arrayBuffer(), { date: new Date('1980-01-01T00:00:00Z') });
  const plan = await inspectZip(new Blob([await zip.generateAsync({ type: 'uint8array' })]));
  const modified = Number.isFinite(file.lastModified) ? new Date(file.lastModified).toISOString() : undefined;
  plan.notes[0].fileDates = { modified };
  return plan;
}
