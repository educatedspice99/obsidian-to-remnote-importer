import { isMediaTarget, linkSyntax, missingTargetKey, references, referenceSources, resolveTarget } from './model.mjs';

const normal = text => text.normalize('NFC').trim().toLocaleLowerCase();
const indexes = new WeakMap();
export function indexNote(note) {
  if (indexes.has(note)) return indexes.get(note);
  const rows = [];
  const walk = (blocks, parent = null) => { for (const block of blocks) { rows.push({ block, parent }); walk(block.children, block.offset); } };
  walk(note.blocks);
  rows.sort((a, b) => a.block.offset - b.block.offset);
  const stack = [];
  for (const row of rows) if (row.block.type === 'heading') {
    while (stack.length && stack.at(-1).block.depth >= row.block.depth) stack.pop();
    row.headingPath = [...stack.map(r => normal(r.block.headingLabel ?? r.block.text)), normal(row.block.headingLabel ?? row.block.text)];
    stack.push(row);
  }
  indexes.set(note, rows);
  return rows;
}

export function anchorBlocks(note, anchor) {
  const rows = indexNote(note);
  if (anchor.startsWith('^')) {
    const found = rows.filter(r => r.block.blockIds?.includes(anchor.slice(1)));
    if (found.length !== 1) return { kind: found.length ? 'ambiguous' : 'missing', blocks: [] };
    const offsets = found[0].block.anchorOffsets ?? [found[0].block.offset];
    return { kind: 'block', blocks: rows.filter(r => offsets.includes(r.block.offset)).map(r => r.block) };
  }
  const parts = anchor.split('#').map(normal);
  const found = rows.filter(r => r.headingPath && r.headingPath.slice(-parts.length).join('#') === parts.join('#'));
  if (found.length !== 1) return { kind: found.length ? 'ambiguous' : 'missing', blocks: [] };
  const start = rows.indexOf(found[0]);
  let end = start + 1;
  while (end < rows.length && !(rows[end].block.type === 'heading' && rows[end].block.depth <= found[0].block.depth)) end++;
  const range = rows.slice(start, end), offsets = new Set(range.map(r => r.block.offset));
  return { kind: 'heading', blocks: range.filter(r => !offsets.has(r.parent)).map(r => r.block) };
}

export function resolveLink(plan, note, ref) {
  if (!ref.target.trim()) return { kind: 'invalid', detail: 'Empty link target.' };
  if (/^(?:javascript|vbscript|file|data):/i.test(ref.target))
    return { kind: 'unsupported', detail: 'Executable, local-file and unsupported data URLs are kept as readable text.' };
  const media = isMediaTarget(ref.target);
  if (/^[a-z][a-z\d+.-]*:/i.test(ref.target)) return { kind: 'external', path: ref.target, media };
  if (!media && /\.(?:canvas|base|url|txt|html?|csv|json|epub|zip|doc|xlsx?|pptx?)(?:#|$)/i.test(ref.target)) return { kind: 'unsupported', detail: 'Unsupported source file type.' };
  const target = resolveTarget(ref.target, note.path, media ? plan.media : plan.paths, plan.aliases, linkSyntax(ref));
  if (target.kind === 'internal' && !media && target.anchor) {
    const source = plan.notes.find(n => n.path === target.path);
    if (!source) return { ...target, outOfScope: true };
    const selection = anchorBlocks(source, target.anchor);
    if (['missing', 'ambiguous'].includes(selection.kind)) return { ...target, kind: 'anchor-problem', detail: `${selection.kind} anchor`, media };
    return { ...target, selection, media };
  }
  if (target.kind === 'missing' && !media) {
    const canonical = missingTargetKey(ref.target, note.path);
    if (!canonical || /<%|\[\[|link_generated_on_download/i.test(canonical) || canonical === 'undefined')
      return { kind: 'invalid', detail: 'Target is empty or contains unresolved template syntax.' };
    return { ...target, canonical, key: normal(canonical), title: canonical.split('/').at(-1), media };
  }
  return { ...target, media };
}

export function analyseLinks(plan) {
  const issues = plan.issues.filter(i => i.kind !== 'link');
  const report = { references: 0, resolved: 0, missingOccurrences: 0, missingTargets: [], ambiguous: 0, missingAnchors: 0, unsupported: 0, cyclicEmbeds: 0 };
  const missing = new Map(), embeds = [];
  for (const note of plan.notes) for (const span of referenceSources(note)) for (const ref of references(span.text)) {
    if (ref.kind === 'footnote' || plan.embeddedMedia?.has(ref.target)) continue;
    const target = resolveLink(plan, note, ref);
    if (target.kind === 'external') continue;
    report.references++;
    if (target.kind === 'internal') report.resolved++;
    if (target.kind === 'missing' && !target.media) {
      missing.set(target.key, { key: target.key, canonical: target.canonical, title: target.title });
      report.missingOccurrences++;
    }
    if (target.kind === 'internal' && target.outOfScope && target.anchor) {
      report.missingAnchors++;
      issues.push({ path: note.path, offset: span.offset, kind: 'link', detail: `${ref.target}: anchor is outside the selected content; opens an empty reference Rem.` });
    }
    if (target.media && target.kind === 'internal' && target.anchor) {
      report.unsupported++;
      issues.push({ path: note.path, offset: span.offset, kind: 'link', detail: `${ref.target}: attachment fragment is not implemented; opens the attachment without that page/region selection.` });
    }
    if (target.kind === 'ambiguous') report.ambiguous++;
    if (target.kind === 'anchor-problem') report.missingAnchors++;
    if (['invalid', 'unsupported'].includes(target.kind)) report.unsupported++;
    if (['ambiguous', 'anchor-problem', 'invalid', 'unsupported'].includes(target.kind))
      issues.push({ path: note.path, offset: span.offset, kind: 'link', detail: `${span.property ? `Property ${span.property}: ` : ''}${ref.target || '(empty)'}: ${target.detail ?? target.kind}` });
    if (ref.embed && target.kind === 'internal' && !target.media && !span.property &&
        ['paragraph', 'item', 'footnoteDefinition'].includes(span.type) && span.text.trim() === ref.raw.trim()) {
      let included = null;
      if (target.selection) {
        included = new Set();
        const add = blocks => { for (const b of blocks) { included.add(b.offset); add(b.children); } };
        add(target.selection.blocks);
      }
      embeds.push({ from: note.path, to: target.path, offset: span.offset, included });
    } else if (ref.embed && !target.media && target.kind === 'internal' && !span.property) {
      report.unsupported++;
      issues.push({ path: note.path, offset: span.offset, kind: 'link', detail: `${ref.target}: this embed layout is retained as a reference.` });
    }
  }
  const next = embeds.map(embed => embeds.map((candidate, i) => candidate.from === embed.to && (!embed.included || embed.included.has(candidate.offset)) ? i : -1).filter(i => i >= 0));
  const reaches = (from, goal, seen = new Set()) => {
    if (seen.has(from)) return false;
    seen.add(from);
    return next[from].some(n => n === goal || reaches(n, goal, seen));
  };
  const cyclicEdges = new Set();
  for (const [i, embed] of embeds.entries()) if (reaches(i, i)) {
    cyclicEdges.add(`${embed.from}\0${embed.offset}`);
    issues.push({ path: embed.from, offset: embed.offset, kind: 'link', detail: `Recursive embed of ${embed.to}: retained as a reference instead of a portal.` });
    report.cyclicEmbeds++;
  }
  report.missingTargets = [...missing.values()].sort((a, b) => a.key.localeCompare(b.key));
  return { ...plan, issues, linkAnalysis: report, cyclicEdges };
}

export function standaloneEmbed(plan, note, block) {
  if (!['paragraph', 'item', 'footnoteDefinition'].includes(block.type)) return null;
  const refs = references(block.text);
  if (refs.length !== 1 || !refs[0].embed || refs[0].raw.trim() !== block.text.trim() || isMediaTarget(refs[0].target) || /^\w+:/.test(refs[0].target)) return null;
  const target = resolveLink(plan, note, refs[0]);
  if (!['internal', 'missing'].includes(target.kind)) return null;
  if (plan.cyclicEdges?.has(`${note.path}\0${block.offset}`)) return null;
  return { ref: refs[0], target };
}
