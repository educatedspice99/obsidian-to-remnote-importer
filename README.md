# Obsidian Importer

This is a working obsidian vault importer for RemNote, packaged as a plugin. I worked for quite some while on this project but lost interest when I found out I can't safely import created/modified file's properties. However, anyone is free to continue working on this since there is currently no way to import obsidian vaults in RemNote. I've also created another plugin that creates a workflow for flashcards only if you're interested.

Anyways, of course everything here is completely vibecoded with Codex, but I really tried to make this a plugin instead of a one-time use thing since I figured it would be useful to someone in the end. And I'm pretty sure the data is processed locally so everything stays private. The text above is written by me, and that's pretty much everything I wrote for this completely vibecoded project.

---

**Privacy note.** Preview processes your source files locally. When you import, the plugin sends note content and referenced attachments to RemNote. Your knowledge base's sync settings apply. External images and links may contact their original hosts.

Version 0.9.10. Import one selected Markdown note or a full Obsidian vault ZIP into the current RemNote knowledge base. This is a community plugin for local use with RemNote.

Daily notes with valid `YYYY-MM-DD.md` filenames in `Daily` or `Daily Notes` folders, or tagged `daily-note` / `daily-notes`, import into native RemNote daily notes. Native titles and existing content are kept; imported blocks are appended. Links to these source notes target the native day. Other date-named files remain ordinary documents. Re-importing can duplicate content, including on existing daily notes. Other daily-note filename formats and custom untagged folders are not yet detected.

## Use

For the prebuilt release, extract the local ZIP, open a terminal in the extracted folder and run `node scripts/serve.mjs` with Node.js 24. For a source checkout, run `npm ci` and `npm run dev`. Keep the server running during the import. In RemNote, add the development plugin from `http://127.0.0.1:8081` and run **Import from Obsidian**. The plugin ID is `obsidian2remnote`.

1. Choose **One test note** or **Full vault**. A test note can be a `.md` file or one note selected from a ZIP. Use a ZIP to include local attachments.
2. Review date and flashcard behavior. **YAML, then file dates** is the default. You can use YAML only or file dates only. The **Enable for notes tagged “flashcards”** checkbox controls card behavior.
3. Review the destination, property types, links and Issues. Preview does not create Rems.
4. If attachments are missing or empty, explicitly choose whether to keep readable links.
5. Click **Import test note** or **Import vault** and keep the popup open until it finishes.

Each import starts fresh and creates new content. Importing a source again can create duplicates. The plugin keeps its working IDs in memory only. It does not read or write saved import progress. If an import fails, it stops and reports the error; content already created remains in RemNote.

## Markdown and cards

Ordinary notes preserve source order with native Hide Bullets. Headings do not indent the following content. By default, the flashcard checkbox is checked and notes tagged `flashcards` keep heading-based outlining and card behavior. Uncheck it to import all notes as ordinary documents, preserving card syntax as text. The source tag itself remains imported. Code examples stay literal.

In enabled flashcard notes, `{{blank}}` and paired `==highlight==` spans become clozes. All clozes in the same bullet/Rem share one group and hide together, matching the earlier flashcard importer. Different bullets keep distinct groups. References and formatting inside supported cloze spans are preserved. Inline code is excluded. Unchecking flashcard behavior leaves these delimiters as text.

### Flashcard syntax

Tagged notes support the following flashcard syntax and vault references. Put spaces around inline markers. A single `==` is also a forward basic-card delimiter; paired `==...==` spans are clozes. Unicode `→`, `←`, `↔` and the existing ASCII arrow aliases are supported.

| Card type | Forward | Backward | Both | Disabled |
| --- | --- | --- | --- | --- |
| Basic | `>>` | `<<` | `<>` | `>-` |
| Concept | `:>` | `:<` | `::` | `:-` |
| Descriptor | `;;` | `;<` | `;;<` | `;-` |
| Child answers, suffix | `>>>` | `<<<` | `<><` | — |
| Concept child answers | `;>>` | `:<<` | — | — |
| Descriptor child answers | `;;>` | `;<<` | — | — |
| List answers, suffix | `>>1.` | `<<1.` | `<>1.` | `>-1.` |
| Concept list answers | `;>>1.` | `:<<1.` | `::1.` | `:-1.` |
| Descriptor list answers | `;;>1.` | `;<<1.` | `;;<1.` | `;-1.` |
| Multiple choice, suffix | `>>A)` | — | — | `>-A)` |
| Concept multiple choice | `;>>A)` | — | — | `:-A)` |
| Descriptor multiple choice | `;;>A)` | — | — | `;-A)` |

Suffix cards require indented answers. Child/list cards use the native Multi-Line Card power-up; list answers are numbered. Multiple-choice cards use the native Multiple-Choice power-up with answer order preserved. Review the native correct-answer selection after import. `#cluster` on a context parent applies the native Card Cluster power-up and is removed from its displayed text. Native cloze hints such as `{{answer}}{({hint})}` are retained as hints.

In tagged notes, adjacent nonblank paragraph lines become separate Rems, including indented answer lines. Markdown lists and heading ancestry remain supported. Code, HTML and tables retain their Markdown structure; card markers in code, links or link targets are not interpreted. Multiline inline-code/link constructs are kept intact. Ordinary notes keep ordinary Markdown paragraph structure. Child-card errors are listed in the preview and block import before any writes; turn flashcard behavior off to keep those rows as ordinary text.

Flashcard conversion covers card content only. Scheduling and review history are excluded. Vault links, attachments, footnotes, typed properties and portals use this importer's existing conversion pipeline. Check native review behavior in a test knowledge base.

Callout titles use native callouts with paragraphs and lists as child Rems, expanded or folded. Simple quotations use line breaks in a Quote Rem; complex quotations keep child blocks and are reported. List-wrapped headings and callouts do not get an empty wrapper. Footnotes use pinned references.

Tables use the SDK's native HTML import. Temporary table wrappers are moved under **Import receipts** because the plugin has no delete permission. Numbered lists starting at 1 use native numbering; other starts keep explicit textual numbers and are reported. Obsidian settings, Canvases and Bases are skipped. Query and code blocks are not executed.

## Links and properties

Body and YAML links share a resolver for paths, aliases, heading anchors and block IDs. Ambiguous destinations and missing anchors are reported. Missing named notes become ordinary Rems tagged Stub under **Unwritten notes**, with Document disabled. Missing attachments and literal empty links do not become Stubs. A real empty Markdown file remains a document.

Wiki links use native references, including heading/block targets, declared-alias links and alias-only lookups. Native heading/block references display their target's text instead of a generated `Note#Heading` label. YAML aliases use native aliases when RemNote confirms their creation. The alias compatibility reader preserves IDs discarded by SDK 0.0.46's Rem wrapper; an unambiguous capitalization variant reuses the declared alias and displays its native spelling. Explicit one-off wording without a declared alias uses an inline link to preserve its text without adding global aliases. Markdown `[label](destination)` syntax remains links, even when its label matches a declared alias. External links and attachment handling are unchanged. Supported standalone note, heading and block embeds become native portals using the imported source Rems. Recursive embeds remain references and are reported. Other unsupported layouts remain readable and are reported.

Only populated custom properties appear on a note. Tags and aliases use native features without duplicate custom fields. Numbers, booleans, dates, URLs and explicit note references use supported native types. Mixed or structured values remain Text.

Select properties containing note links use **Any Bullet Reference**. Plain list properties use **Options**, populated from the distinct source values across selected notes. Mixed lists use Any Bullet Reference for the whole property: note links keep their destinations and plain members become ordinary values under that property. Plain scalar strings remain Text because YAML does not identify them as fixed-choice fields. The property preview shows the inferred source mode.

Created/modified become native Date properties holding the source calendar day. Invalid dates are reported and omitted. RemNote's internal timestamps cannot be changed through the installed SDK. A selected Markdown file provides modification time only. Ordinary ZIPs usually provide modification time only, with limited precision. `node scripts/package-vault.mjs <vault-directory> <output.zip>` includes a manifest with filesystem creation/modification dates; creation time may reflect copying.

## Attachments and permissions

Referenced attachments are transferred through RemNote's Markdown parsing/import behavior. This upload path is experimental. Import stops unless it receives a RemNote-owned URL. Raw base64 images are not written into structure Rems. Native text and media limits still apply.

Source files stay unchanged. Imported content and attachments enter the selected KB and its normal RemNote sync. Permissions are **All: ReadCreateModify** and **KnowledgeBaseInfo: Read**. Broad access is used to create documents, properties, aliases, Stubs and portals and to read back their results. The plugin has no delete permission, adds no analytics, and stores no import history.

Preview reads source content in the plugin and requests the destination KB identity; it does not upload the source. On import, note content and referenced local attachments are sent to RemNote. External image/link destinations remain in the content and may contact their original hosts when rendered or opened.

The local server binds to loopback and serves only an explicit runtime-file allowlist. The manifest, JavaScript, README and empty optional SDK styles allow cross-origin reads. The importer HTML instead carries a per-server upload key: unrelated and opaque origins cannot fetch that document with CORS, and its framing policy allows only the local origin and the listed RemNote web/desktop hosts. No upload key is written to release files or disk.

RemNote sandboxes its widget with an opaque (`null`) security origin even though the page URL says localhost. Opaque-origin uploads and cache deletions must present the key from their loaded importer page. Preflights support the key header. A null Origin header alone grants no write access. Media reads use unguessable temporary URLs; a holder of a valid URL can read that copy, including from a sandbox. Other allowed transfer clients are localhost, the listed RemNote web origins and desktop `app://js`.

The plugin targets the loopback bridge explicitly rather than resolving a relative path against the RemNote application. Fallback attachments use random temporary URLs and a bounded memory cache, with no new disk copies. Once RemNote returns an owned URL, the plugin releases that temporary copy so completed files do not fill the cache during a full-vault import. Unreleased links expire after 15 minutes; expired bytes are removed at least once per minute or when another request arrives. The server does not read or expose any cache files from older builds. Local software with access to the process or a temporary URL is outside this isolation boundary. Restarting the helper invalidates its key; load a fresh importer page after a restart.

The fallback requires the local server; this is not a general hosted upload API. Attachment storage, native Options, aliases and portal rendering still need live RemNote verification. The broad SDK permissions and external-content behavior remain material privacy considerations.

## Development

- `npm test`: synthetic parser and stub-SDK import regressions.
- `npm run check`: TypeScript checks.
- `npm run build`: generates `dist/` and `PluginZip.zip` with runtime files, documentation and license notices.

Synthetic fixtures are in `fixtures/`. The linking test vault includes a manual checklist. Automated tests do not establish actual RemNote rendering, backlink behavior, portal editing or cross-device attachment availability; these require live testing.

The test command regenerates the synthetic ZIPs from their editable source folders. Use a fresh test KB for manual checks. See [SECURITY.md](https://github.com/educatedspice99/obsidian-to-remnote-importer/blob/main/SECURITY.md) for the dependency advisory and LICENSE for project licensing. Bundled dependencies have separate notices in the build output.
