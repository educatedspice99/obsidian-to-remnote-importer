import React, { useEffect, useRef, useState } from 'react';
import { renderWidget, usePlugin } from '@remnote/plugin-sdk';
import '../sdk-compat';
import { inspectMarkdown, inspectZip, selectNotes } from '../migration/model.mjs';
import { DEFAULT_IMPORT_OPTIONS, prepareImportPlan, migrate } from '../migration/engine.mjs';
import { dailyNoteDate } from '../migration/daily-notes.mjs';
import styles from './importer-style.mjs';

type ImportOptions = { timestampSource: string; createdKey: string; modifiedKey: string; flashcardMode: string };
const initialMessage = 'Choose a source to preview your import.';

export function Importer() {
  const plugin = usePlugin();
  const [mode, setMode] = useState<'note' | 'vault'>('note');
  const [source, setSource] = useState<any>(null);
  const [filename, setFilename] = useState('');
  const [notePath, setNotePath] = useState('');
  const [plan, setPlan] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [missingAccepted, setMissingAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const [status, setStatus] = useState(initialMessage);
  const [error, setError] = useState(false);
  const [options, setOptions] = useState<ImportOptions>({ ...DEFAULT_IMPORT_OPTIONS });
  const [names, setNames] = useState<{ createdKey: string; modifiedKey: string }>({ createdKey: DEFAULT_IMPORT_OPTIONS.createdKey, modifiedKey: DEFAULT_IMPORT_OPTIONS.modifiedKey });
  const revision = useRef(0);
  const running = useRef(false);
  const mounted = useRef(true);
  const scroll = useRef<HTMLElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => { mounted.current = false; revision.current++; }, []);

  function clear() {
    revision.current++;
    setSource(null); setFilename(''); setNotePath(''); setPlan(null); setResult(null);
    setMissingAccepted(false); setError(false); setStarted(false); setStatus(initialMessage);
  }

  async function preview(nextSource: any, selectedPath: string, settings = options) {
    const request = ++revision.current;
    setBusy(true); setPlan(null); setResult(null); setMissingAccepted(false); setStarted(false); setError(false);
    setStatus('Preparing your preview…');
    try {
      const selected = mode === 'note' ? selectNotes(nextSource, [selectedPath]) : nextSource;
      const next = await prepareImportPlan(plugin, selected, settings);
      if (request !== revision.current) return;
      setPlan(next); setStatus('Preview ready. Review the destination and import options.');
    } catch (cause) {
      if (request === revision.current) { setError(true); setStatus(String(cause)); }
    } finally { if (request === revision.current) setBusy(false); }
  }

  async function changeOptions(next: ImportOptions) {
    setOptions(next);
    if (source && (mode === 'vault' || notePath)) await preview(source, notePath, next);
  }

  async function load(file: File) {
    clear();
    const request = ++revision.current;
    setBusy(true); setStatus('Reading your source…');
    try {
      const zip = /\.zip$/i.test(file.name);
      if (!zip && (mode !== 'note' || !/\.md$/i.test(file.name)))
        throw new Error(mode === 'vault' ? 'Choose a vault ZIP.' : 'Choose a Markdown file or a ZIP.');
      const next = zip ? await inspectZip(file) : await inspectMarkdown(file);
      if (request !== revision.current) return;
      if (!next.notes.length) throw new Error('No Markdown notes were found in the source.');
      setFilename(file.name); setSource(next);
      if (mode === 'vault' || next.notes.length === 1) {
        const path = next.notes[0].path;
        setNotePath(path); await preview(next, path);
      } else setStatus('Choose the one note to preview from this ZIP.');
    } catch (cause) {
      if (request === revision.current) { setError(true); setStatus(String(cause)); }
    } finally { if (request === revision.current) setBusy(false); }
  }

  async function chooseNote(path: string) {
    setNotePath(path);
    if (path) await preview(source, path);
    else { revision.current++; setPlan(null); setResult(null); setStarted(false); setStatus('Choose one note to preview.'); }
  }

  const pendingNames = names.createdKey !== options.createdKey || names.modifiedKey !== options.modifiedKey;
  async function run() {
    if (!plan || busy || started || running.current || pendingNames) return;
    running.current = true;
    setBusy(true); setStarted(true); setError(false); setStatus('Starting import…');
    scroll.current?.scrollTo?.({ top: 0 });
    try {
      const imported = await migrate(plugin, plan, { onProgress: message => { if (mounted.current) setStatus(message); } });
      if (!mounted.current) return;
      setResult(imported); setStatus('Import complete. Your notes are ready to review in RemNote.');
    } catch (cause) {
      if (mounted.current) { setError(true); setStatus(`Import stopped: ${String(cause)} Content created before the error remains in RemNote.`); }
    } finally {
      running.current = false;
      if (mounted.current) { setBusy(false); scroll.current?.scrollTo?.({ top: 0 }); }
    }
  }

  const missing = plan?.issues.filter((issue: any) => issue.kind === 'media') ?? [];
  const ready = Boolean(plan && !busy && !started && !pendingNames && !plan.flashcardAnalysis?.errors && (!missing.length || missingAccepted));
  const cardNotes = plan?.notes.filter((note: any) => note.flashcards).length ?? 0;
  const report = result?.report;
  return <main className="obsidian-importer" ref={scroll} aria-busy={busy}>
    <style>{styles}</style>
    <header className="oi-header">
      <div className="oi-mark" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M5 3h9l5 5v5M14 3v6h5M5 3v18h8M13 18h8m-3-3 3 3-3 3" /></svg></div>
      <div><h1>Import from Obsidian</h1><p>Your notes, with their links and structure.</p></div>
      <span className="oi-version">0.9.10</span>
    </header>
    {(busy || error || result) && <div className={`oi-status${error ? ' error' : result ? ' success' : ' busy'}`} role={error ? 'alert' : 'status'} aria-live="polite">
      {status}{busy && <div className="oi-progress" aria-hidden="true" />}
    </div>}
    <fieldset disabled={busy}>
      <legend><span className="oi-step">1</span>Choose your source</legend>
      <div className="oi-modes">
        <label className={`oi-mode${mode === 'note' ? ' active' : ''}`}><input type="radio" name="import-mode" checked={mode === 'note'} onChange={() => { clear(); setMode('note'); }} /><span><strong>One test note</strong><small>A Markdown file or a note from a ZIP</small></span></label>
        <label className={`oi-mode${mode === 'vault' ? ' active' : ''}`}><input type="radio" name="import-mode" checked={mode === 'vault'} onChange={() => { clear(); setMode('vault'); }} /><span><strong>Full vault</strong><small>All Markdown notes in a ZIP</small></span></label>
      </div>
      <div className="oi-file-row">
        <button type="button" onClick={() => fileInput.current?.click()}>{filename ? 'Change file' : 'Choose file'}</button>
        <div className="oi-file-info"><div className="oi-file-name" title={filename}>{filename || (mode === 'note' ? 'Markdown file or vault ZIP' : 'Obsidian vault ZIP')}</div><span className="oi-hint">{filename ? 'Source selected. Original files stay unchanged.' : 'Include attachments in the ZIP to import local media.'}</span></div>
        <input ref={fileInput} type="file" hidden aria-label={mode === 'note' ? 'Markdown file or ZIP' : 'Vault ZIP'} accept={mode === 'note' ? '.md,.zip' : '.zip'} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file); }} />
      </div>
      {source && mode === 'note' && source.notes.length > 1 && <label className="oi-names"><span className="oi-label">Note to import</span>
        <select value={notePath} onChange={event => void chooseNote(event.target.value)}><option value="">Choose one note…</option>{[...source.notes].sort((a: any, b: any) => a.path.localeCompare(b.path)).map((note: any) => <option key={note.path} value={note.path}>{note.path}</option>)}</select>
      </label>}
    </fieldset>
    <fieldset disabled={busy}>
      <legend><span className="oi-step">2</span>Set import behavior</legend>
      <div className="oi-options">
        <label><span className="oi-label">Created &amp; modified dates</span><select value={options.timestampSource} onChange={event => void changeOptions({ ...options, timestampSource: event.target.value })}>
          <option value="yaml-or-file">YAML, then file dates</option><option value="yaml">YAML properties only</option><option value="file">File dates only</option>
        </select><span className="oi-hint">{options.timestampSource === 'yaml-or-file' ? 'File dates fill missing YAML values. Invalid dates are reported.' : options.timestampSource === 'file' ? 'Use source file dates where available.' : 'Use only the dates written in YAML properties.'}</span></label>
        <div><span className="oi-label">Flashcards</span>
          <label className="oi-toggle"><input type="checkbox" checked={options.flashcardMode === 'tagged'}
            onChange={event => void changeOptions({ ...options, flashcardMode: event.target.checked ? 'tagged' : 'off' })} />
            <span>Enable for notes tagged “flashcards”</span>
          </label>
          <span className="oi-hint">{options.flashcardMode === 'off' ? 'All notes import as ordinary documents. Card syntax stays as text.' : 'Tagged notes use card syntax and outlining. Clozes in the same bullet hide together.'}</span>
        </div>
      </div>
      <details><summary>Date property names</summary>
        <div className="oi-options oi-names">
          <label><span className="oi-label">Created</span><input type="text" value={names.createdKey} onChange={event => setNames({ ...names, createdKey: event.target.value })} /></label>
          <label><span className="oi-label">Modified</span><input type="text" value={names.modifiedKey} onChange={event => setNames({ ...names, modifiedKey: event.target.value })} /></label>
        </div>
        {pendingNames && <div className="oi-apply"><button type="button" onClick={() => void changeOptions({ ...options, ...names })}>Apply names</button><span className="oi-hint">Update the preview before importing.</span></div>}
        <p className="oi-hint">Native Date properties store the calendar day. RemNote’s internal timestamps stay unchanged. File creation dates require a timestamp manifest.</p>
      </details>
    </fieldset>
    {plan ? <section className="oi-review" aria-label="Review import">
      <div className="oi-destination"><div><span className="oi-eyebrow">Destination knowledge base</span><strong>{plan.knowledgeBaseName}</strong></div>
        <button className="oi-primary" disabled={!ready} onClick={() => void run()}>{result ? 'Import complete' : started ? busy ? 'Importing…' : 'Import stopped' : mode === 'note' ? 'Import note' : 'Import vault'}</button>
      </div>
      <div className="oi-stats"><span className="oi-chip">{plan.notes.length} {plan.notes.length === 1 ? 'note' : 'notes'}</span><span className="oi-chip">{plan.usedMedia.length} attachments</span><span className="oi-chip">{cardNotes} flashcard {cardNotes === 1 ? 'note' : 'notes'}</span><span className={`oi-chip${plan.issues.length ? ' warn' : ''}`}>{plan.issues.length} issues</span></div>
      {busy && started && <p className="oi-hint">Import is running. Keep this popup open until it finishes.</p>}
      {!!missing.length && !started && <div className="oi-warning">{missing.length} attachment {missing.length === 1 ? 'issue needs' : 'issues need'} your review.
        <label><input type="checkbox" disabled={busy} checked={missingAccepted} onChange={event => setMissingAccepted(event.target.checked)} /><span>Import with missing or empty attachments kept as readable links.</span></label>
      </div>}
      {pendingNames && <p className="oi-warning">Apply the date property names to update this preview.</p>}
      {!!plan.flashcardAnalysis?.errors && <p className="oi-warning" role="alert">Fix {plan.flashcardAnalysis.errors} flashcard {plan.flashcardAnalysis.errors === 1 ? 'error' : 'errors'} in Issues before importing. A child-answer card needs indented answers.</p>}
      <p className="oi-hint">Creates new content each time. Importing this source again can create duplicates.</p>
      {plan.notes.some(dailyNoteDate) && <p className="oi-hint">{plan.notes.filter(dailyNoteDate).length} daily notes will use native RemNote dates. Existing daily-note content is kept; imported content is appended.</p>}
      <details><summary>Issues ({plan.issues.length})</summary>{plan.issues.length ? <ul>{plan.issues.map((issue: any, index: number) => <li key={index}><strong>{issue.path}</strong>: {issue.detail}</li>)}</ul> : <p className="oi-muted">No source issues found.</p>}</details>
      <details><summary>Property types ({plan.metadata.fields.length})</summary>{plan.metadata.fields.map((field: any) => <div className="oi-property" key={field.code}><span>{field.name}</span><span>{field.type.replace('_', ' ')}{field.selectSourceType != null ? ` · ${field.selectSourceType === 0 ? 'Options' : 'Any Bullet Reference'}` : ''}</span></div>)}</details>
      {plan.linkAnalysis && <details><summary>Links &amp; embeds</summary><p className="oi-muted">{plan.linkAnalysis.references} link occurrences · {plan.linkAnalysis.missingTargets.length} named missing targets · {plan.linkAnalysis.ambiguous} ambiguous · {plan.linkAnalysis.missingAnchors} unresolved anchors.</p><p className="oi-hint">Wiki links use native references, including declared aliases and heading/block targets. Markdown links remain links. One-off wording without a declared alias uses an inline link to preserve its text; no extra global aliases are created. Native heading/block references display the target's text.</p><p className="oi-hint">Missing notes become ordinary Stubs. Supported standalone note embeds become native portals.</p></details>}
      {cardNotes > 0 && plan.flashcardAnalysis && <details><summary>Flashcard preview</summary><p className="oi-muted">{plan.flashcardAnalysis.cards} card rows · {plan.flashcardAnalysis.clozeGroups} cloze groups · {plan.flashcardAnalysis.clusters} clusters.</p><p className="oi-hint">Includes basic, Concept/Descriptor, child-answer, list-answer and multiple-choice syntax. A row can generate more than one review card. Hints and same-bullet cloze grouping are preserved.</p></details>}
      <details><summary>Source preview · {plan.notes[0].title}</summary><pre>{plan.notes[0].body}</pre></details>
    </section> : !busy && !error && <p className="oi-muted" role="status">{status}</p>}
    {report && <section className="oi-review"><h2>Imported into {plan?.knowledgeBaseName}</h2><div className="oi-stats"><span className="oi-chip">{report.documents} documents</span><span className="oi-chip">{report.stubs} Stubs</span><span className="oi-chip">{report.portals} portals</span><span className="oi-chip">{report.nativeAliases} aliases</span></div>
      <p className="oi-hint">{report.ambiguous} ambiguous links · {report.missingAnchors} unresolved anchors · {report.unsupported} unsupported links · {report.cyclicEmbeds} recursive embeds kept as references.</p>
      {!!result.warnings?.length && <details open><summary>Import warnings ({result.warnings.length})</summary><ul>{result.warnings.map((warning: string) => <li key={warning}>{warning}</li>)}</ul></details>}
    </section>}
    <footer className="oi-footer">Preview is read-only. Import writes to the RemNote knowledge base shown above.
      <details><summary>Privacy &amp; limitations</summary><p>Note content and referenced attachments are sent to RemNote when you import. This importer adds no analytics and saves no import history. It has broad read/create/modify permissions, with no delete permission.</p><p>The local attachment bridge holds fallback uploads only in memory; attachment links expire after 15 minutes. External images and links may contact their original hosts when rendered or opened. Obsidian settings, Canvases and Bases are skipped.</p><p>Source files stay unchanged. Attachments, tables, aliases and portals still need review in RemNote. Keep this popup open throughout the import.</p></details>
    </footer>
  </main>;
}

renderWidget(Importer);
