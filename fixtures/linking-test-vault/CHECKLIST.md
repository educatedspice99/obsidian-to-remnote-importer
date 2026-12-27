# Linking test vault

This fixture is entirely synthetic. It defines acceptance criteria for 0.9.0. Automated stub-SDK checks cover the fixture; the manual RemNote checks below are still NOT TESTED until an actual fresh-KB import. Source folders can be opened directly in Obsidian. The checklist stays outside the ZIPs and will not become an imported note.

## Files and import sequence

1. Start with **Linking test vault.zip**: 15 Markdown notes, one SVG, and a synthetic timestamp manifest. In a fresh test KB, select Full vault and leave Source dates on YAML. Use the whole ZIP so referenced content is included.
2. Test **Linking test vault - edge cases.zip** in another fresh test KB after the basic cases work. It contains the same vault plus three diagnostic notes. Problems here should be reported without corrupting valid destinations or valid date fields.
3. Test **Linking test vault - cycles.zip** separately, last. It contains only three notes with self/reciprocal embeds. It must not recurse indefinitely, hang the import, or duplicate content. A safe reported fallback is acceptable.

Rebuild the three ZIPs from their editable source folders with:

```powershell
node scripts/build-linking-test-vault.mjs
```

The archives have fixed dates and contents. Use a fresh test KB when comparing counts: each import creates new content.

## Basic acceptance checks

| Check | Where to look | Expected result |
| --- | --- | --- |
| Counts | Whole KB | 15 source documents. Exactly 3 named missing destinations become ordinary Stub Rems, with the Document flag off |
| Flashcard syntax | 07 Flashcards | Basic, Concept/Descriptor, disabled, child-answer, ordered-list and multiple-choice examples use native card behavior. Inspect directions and the first correct choice in RemNote |
| Clozes and hints | 07 Flashcards | Same-bullet blanks hide together, a separate bullet has its own group, and the city hint appears as a hint |
| Card Cluster | 07 Flashcards | Context has the native Card Cluster power-up. Its descendants stay under it and no literal cluster marker remains on the parent |
| Adjacent card lines | 07 Flashcards | The two adjacent questions are separate cards. Literal code stays code. The final callout question still has its answer |
| Flashcard toggle | 07 Flashcards, separate import | Unchecking the flashcard checkbox preserves all markers as ordinary text and creates no card/cluster behavior |
| Real empty source | Targets/Empty | A document with no body, distinct from a missing-note Stub |
| Canonical destinations | 01 Links | Wiki, short-name, and Markdown references to Battery reach the same imported Battery document |
| Native aliases | Battery, Example Author | Battery has exactly Cell and Energy unit; Example Author has Writer. Native aliases must actually exist, not merely display as text in a custom field |
| Label fidelity | 01 Links | Cell, the one-off wording, and the Markdown label remain visible exactly as written; one-off phrases do not become extra global aliases |
| Alias-only compatibility | 01 Links | `[[Cell]]` reaches Battery and displays Cell |
| Alias hover behavior | 01 Links | Declared Cell, alias-only Cell, and uppercase CELL all use full native references with hover previews. Uppercase CELL reuses and displays the declared Cell alias; Battery still has exactly two aliases |
| Encoded/Unicode paths | 01 Links | Space note and Café note both resolve correctly |
| Folder specificity | 01 Links | A/Topic reaches DESTINATION A; B/Topic reaches DESTINATION B |
| Heading/block links | 01 Links | Local destination, Group A/Details, and battery-fact are native references to the precise source Rems, displaying the target's native text; verify hover previews |
| Markdown syntax | 01 Links | Both Markdown label and Markdown label matching a declared alias remain inline links; matching Cell does not turn Markdown syntax into a native reference |
| Whole-note portal | 02 Embeds | Shows WHOLE NOTE START through WHOLE NOTE END, with no duplicate content copy or synthetic empty wrapper |
| Section portal | 02 Embeds | Included section includes SECTION START and SUBSECTION INCLUDED, but excludes OUTSIDE SECTION |
| Nested heading portal | 02 Embeds | Group B/Details shows DETAILS B, not DETAILS A |
| Block/group portals | 02 Embeds | Paragraph embed includes its fact; structured-list embed includes both list items. `^id` markers are not displayed as note content |
| Markdown/prose embeds | 02 Embeds | Markdown note embed is treated consistently. Surrounding prose keeps its order around the embedded content; unsupported layouts are explicitly reported |
| Portal identity | Battery and 02 Embeds | Edit the battery-fact sentence in one location; the other location shows the edit. This must use the same underlying Rem |
| Stub deduplication | 01 Links, 02 Embeds, 03 Unwritten notes, 06 Properties | Every Future idea mention, including `.md`, custom label, author property, and embed, uses the same ordinary Stub Rem |
| Distinct future paths | 03 Unwritten notes | A/Planned topic and B/Planned topic use two different ordinary Stub Rems |
| Backlinks | Battery and Future idea | References are visible from their destinations |
| List heading wrapper | 04 Structure | Heading is the list-item Rem with its two children. There is no Empty Bullet above it |
| List callout wrapper | 04 Structure | Callout is the list-item Rem; no Empty Bullet parent |
| Native callouts | 04 Structure | Expanded and folded callouts both have real child Rems for their paragraphs/lists; folding works. Body is not flattened into Shift+Enter text |
| Property links | 06 Properties | Author/editor links reuse the real author document and the shared Future idea Stub |
| Select sources | 06 Properties | Labels uses Options with Draft and Reviewed. Authors/editor use Any Bullet Reference. Contributors uses Any Bullet Reference, preserving the author link and the plain Guest value |
| Property clutter | 06 Properties | No duplicate custom tags/aliases fields, no empty_value field, and no created/modified inherited from 05 Dates in YAML mode |
| Created type | 05 Dates | **Date**, showing 29 February 2024. Clicking it opens a date picker. Text that looks like a date does not pass |
| Modified type | 05 Dates | **Date**, showing 3 April 2025. One field; no text companion. Time of day is not retained |

The native alias check requires RemNote to allow alias creation. If it does not, the importer should report that limitation and preserve labels through its defined fallback; silently discarding labels is a failure.

The November 19 live test confirmed plain references work but aliases fell back to inline links. Version 0.9.9 fixes alias response handling; the user's follow-up screenshot shows aliases without underlining, but hover behavior was not explicitly confirmed. Version 0.9.10 additionally uses native references for wiki heading/block targets and keeps Markdown syntax as links even when the label matches an alias. One-off wording without a declared alias still uses inline links to preserve text without creating global aliases. Clicking the correct destination alone does not pass the native hover checks.

## File/YAML date selection

Use separate fresh test KBs, or test the mode before import. The timestamp manifest deliberately differs from the YAML values:

| Mode | Expected created/modified on 05 Dates |
| --- | --- |
| YAML | 2024-02-29 / 2025-04-03 |
| File dates | 2020-06-01 / 2021-07-02 |
| YAML, then file fallback | YAML values on 05 Dates; manifest values for source notes without YAML dates |

All imported source date fields must be native Date properties. RemNote's internal creation/update timestamps are separate and are not changed by these tests.

## Edge-case acceptance checks

- `[[Topic]]`: two possible files; report ambiguity and do not guess.
- `[[Missing/Topic]]`: must not link to A/Topic or B/Topic. It is a different, explicitly qualified missing target.
- Missing heading/block on Battery: report the unresolved anchor; do not silently claim a precise target or create another Battery document.
- Missing PNG: report a missing attachment; do not create an ordinary note Stub for the filename.
- `[[]]`: do not create an unnamed Stub.
- `09 Invalid date.md` and `10 Template date.md`: do not guess dates or execute template expressions. Report invalid values. Valid dates on 05 Dates must remain Date fields even though these other notes have invalid created/modified values.
- Invalid date handling must not silently downgrade every created/modified field to Text or generate extra companion fields. For an unparseable value, leave the destination Date value unset and report the source problem; do not invent a date or add another Text version of created/modified.

## Results

Record the plugin version and each check as PASS / FAIL / NOT TESTED, with the relevant document name. Use a fresh KB for each comparison.
