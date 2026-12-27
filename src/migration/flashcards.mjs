// Flashcard grammar shared with the earlier importer. Vault references stay intact.
export const SUFFIX_MARKERS = ([
  { marker: ';>>A)', kind: 'multiple-choice', direction: 'forward', semanticType: 'concept' },
  { marker: ';;>A)', kind: 'multiple-choice', direction: 'forward', semanticType: 'descriptor' },
  { marker: ':-A)', kind: 'multiple-choice', direction: 'none', semanticType: 'concept' },
  { marker: ';-A)', kind: 'multiple-choice', direction: 'none', semanticType: 'descriptor' },
  { marker: '>>A)', kind: 'multiple-choice', direction: 'forward', semanticType: 'default' },
  { marker: '>-A)', kind: 'multiple-choice', direction: 'none', semanticType: 'default' },
  { marker: ';>>1.', kind: 'list', direction: 'forward', semanticType: 'concept' },
  { marker: ':<<1.', kind: 'list', direction: 'backward', semanticType: 'concept' },
  { marker: '::1.', kind: 'list', direction: 'both', semanticType: 'concept' },
  { marker: ':-1.', kind: 'list', direction: 'none', semanticType: 'concept' },
  { marker: ';;>1.', kind: 'list', direction: 'forward', semanticType: 'descriptor' },
  { marker: ';<<1.', kind: 'list', direction: 'backward', semanticType: 'descriptor' },
  { marker: ';;<1.', kind: 'list', direction: 'both', semanticType: 'descriptor' },
  { marker: ';-1.', kind: 'list', direction: 'none', semanticType: 'descriptor' },
  { marker: '>>1.', kind: 'list', direction: 'forward', semanticType: 'default' },
  { marker: '<<1.', kind: 'list', direction: 'backward', semanticType: 'default' },
  { marker: '<>1.', kind: 'list', direction: 'both', semanticType: 'default' },
  { marker: '>-1.', kind: 'list', direction: 'none', semanticType: 'default' },
  { marker: ';>>', kind: 'multiline', direction: 'forward', semanticType: 'concept' },
  { marker: ':<<', kind: 'multiline', direction: 'backward', semanticType: 'concept' },
  { marker: ';;>', kind: 'multiline', direction: 'forward', semanticType: 'descriptor' },
  { marker: ';<<', kind: 'multiline', direction: 'backward', semanticType: 'descriptor' },
  { marker: '>>>', kind: 'multiline', direction: 'forward', semanticType: 'default' },
  { marker: '<<<', kind: 'multiline', direction: 'backward', semanticType: 'default' },
  { marker: '<><', kind: 'multiline', direction: 'both', semanticType: 'default' },
]).sort((a, b) => b.marker.length - a.marker.length);

export const INLINE_MARKERS = ([
  { marker: ';;<', kind: 'inline', direction: 'both', semanticType: 'descriptor' },
  { marker: ':>', kind: 'inline', direction: 'forward', semanticType: 'concept' },
  { marker: ':<', kind: 'inline', direction: 'backward', semanticType: 'concept' },
  { marker: '::', kind: 'inline', direction: 'both', semanticType: 'concept' },
  { marker: ':-', kind: 'inline', direction: 'none', semanticType: 'concept' },
  { marker: ';;', kind: 'inline', direction: 'forward', semanticType: 'descriptor' },
  { marker: ';<', kind: 'inline', direction: 'backward', semanticType: 'descriptor' },
  { marker: ';-', kind: 'inline', direction: 'none', semanticType: 'descriptor' },
  { marker: '>>', kind: 'inline', direction: 'forward', semanticType: 'default' },
  { marker: '<<', kind: 'inline', direction: 'backward', semanticType: 'default' },
  { marker: '<>', kind: 'inline', direction: 'both', semanticType: 'default' },
  { marker: '>-', kind: 'inline', direction: 'none', semanticType: 'default' },
  { marker: '→', kind: 'inline', direction: 'forward', semanticType: 'default' },
  { marker: '←', kind: 'inline', direction: 'backward', semanticType: 'default' },
  { marker: '↔', kind: 'inline', direction: 'both', semanticType: 'default' },
  { marker: '==', kind: 'inline', direction: 'forward', semanticType: 'default' },
]).sort((a, b) => b.marker.length - a.marker.length);

// Retain the vault importer's existing ASCII arrow aliases too.
INLINE_MARKERS.push(...[
  ['<->', 'both'], ['->', 'forward'], ['<-', 'backward'],
].map(([marker, direction]) => ({ marker, kind: 'inline', direction, semanticType: 'default' })));
INLINE_MARKERS.sort((a, b) => b.marker.length - a.marker.length);

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const childCard = card => card && ['multiline', 'list', 'multiple-choice'].includes(card.kind);

export function parseFlashcardText(raw, { rangesFor, clozesFor }) {
  const diagnostics = [];
  let text = raw, cluster = false;
  const originalRanges = rangesFor(raw);
  text = raw.replace(/(^|\s)#cluster(?=\s|$)/gi, (match, prefix, offset) => {
    const start = offset + prefix.length;
    if (originalRanges.some(([from, to]) => start >= from && start < to)) return match;
    cluster = true; return prefix;
  }).trimEnd();
  const protectedRanges = rangesFor(text);
  const protectedAt = index => protectedRanges.some(([from, to]) => index >= from && index < to);
  let card;
  for (const definition of SUFFIX_MARKERS) {
    const match = new RegExp(`(?:^|\\s)${escapeRegExp(definition.marker)}\\s*$`).exec(text);
    if (!match) continue;
    const markerIndex = match.index + (match[0].startsWith(definition.marker) ? 0 : 1);
    if (protectedAt(markerIndex)) continue;
    const front = text.slice(0, match.index).trim();
    if (!front) diagnostics.push({ code: 'empty-card-front', severity: 'error', detail: `Card marker ${definition.marker} requires text before it.` });
    card = { ...definition, front };
    text = front; break;
  }
  if (!card) for (const definition of INLINE_MARKERS) {
    const expression = new RegExp(`\\s${escapeRegExp(definition.marker)}\\s`, 'g');
    for (const match of text.matchAll(expression)) {
      const index = match.index + 1;
      if (protectedAt(index)) continue;
      const front = text.slice(0, index).trim(), back = text.slice(index + definition.marker.length).trim();
      if (!front || !back) continue;
      card = { ...definition, kind: 'basic', front, back };
      text = front; break;
    }
    if (card) break;
  }
  const hasCloze = clozesFor(text).length > 0 || Boolean(card?.back && clozesFor(card.back).length);
  if (!card && hasCloze) card = { kind: 'cloze', marker: '{{...}}', direction: 'forward', semanticType: 'default', front: text };
  for (const source of [text, card?.back ?? '']) {
    const ranges = rangesFor(source);
    for (const match of source.matchAll(/\{\{/g)) if (!ranges.some(([from, to]) => match.index >= from && match.index < to) && !source.slice(match.index + 2).includes('}}')) {
      diagnostics.push({ code: 'unclosed-cloze', severity: 'warning', detail: 'Unclosed cloze marker remains readable text.' });
      break;
    }
  }
  if (!text.trim() && cluster && !card) diagnostics.push({ code: 'empty-cluster', severity: 'warning', detail: 'A cluster marker requires parent text; this line is kept as readable text.' });
  return { text: text.trim() || raw, card, cluster: cluster && Boolean(text.trim()), hasCloze, diagnostics };
}
