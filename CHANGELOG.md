# Release notes

## 0.9.10

Import a single Markdown note or an Obsidian vault ZIP into RemNote. Preview links, properties, attachment issues and optional flashcard conversion before importing.

- Map recognized daily notes to native RemNote days and append imported blocks.
- Preserve supported note references, aliases, heading and block links, and standalone embeds.
- Convert supported YAML properties and source dates. Flashcard conversion is optional for notes tagged `flashcards`.

Use the local release with Node.js 24 and the RemNote development plugin loader. Repeated imports can create duplicates. Attachment transfer is experimental and may require the local helper. Review the [security advisory](SECURITY.md) before trying the importer on a test knowledge base.
