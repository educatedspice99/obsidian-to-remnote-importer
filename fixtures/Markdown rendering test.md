---
tags:
  - markdown-test
aliases:
  - Markdown layout sample
author:
  - Example Author
  - Second Author
published: 2026-01-02
created: 2025-04-03T10:20:30+03:00
modified: 2026-11-12T18:45:00+02:00
rating: 4.5
reviewed: true
archived: false
website: https://example.com/markdown-test
empty_value:
---

# Markdown rendering test

This self-contained document tests ordinary Markdown import. Headings and the paragraphs below them should share the same document level. Only actual Markdown lists and containers should introduce nesting.

This paragraph is deliberately longer than one hundred characters. Its final sentence must remain visible after import: THE COMPLETE PARAGRAPH REACHED ITS END.

## Inline formatting

Here is **bold**, *italic*, ***bold and italic***, ~~struck-through text~~, and `inline code`. This text contains literal card-like syntax: front >> back, left → right, and {{ordinary braces}}. It must not generate flashcards.

First line with an explicit Markdown break.  
Second line after the break.

### Level three

This paragraph belongs visually to the section, without being indented under its heading.

#### Level four

Normal body text after heading four.

##### Level five

Normal body text after heading five.

###### Level six

Normal body text after heading six.

## Lists

- First unordered item
- Second unordered item
  - Nested unordered item
  - Another nested item
- Final unordered item

1. First numbered item
2. Second numbered item
   1. Nested numbered item
   2. Another nested numbered item
3. Final numbered item

- [ ] An unfinished task
- [x] A finished task

## Quotes

> This is an ordinary quotation with **bold words**.
>
> A second paragraph belongs to the same quotation.
>
> > A nested quotation.

## Callouts

> [!note] A callout title
> The callout body is a separate paragraph with *italic words*.
>
> 1. First callout list item
> 2. Second callout list item

> [!tip]- A collapsed callout
> Expanding this callout should reveal this sentence.

## Code

```javascript
const message = "**This is code, not bold text**";
const literal = "{{not a cloze}} and [^not-a-footnote]";
console.log(message, literal);
```

## Table

| Feature | Expected value |
| --- | --- |
| Bold | **A bold table cell** |
| Italic | *An italic table cell* |
| Plain text | A complete sentence in the final cell. |

## Footnotes

This sentence refers to the first footnote.[^one] This sentence refers to the second.[^two] The first footnote is referenced again here.[^one]

## Divider

The next line is a horizontal rule, not a text bullet containing three dashes.

---

This is the final body paragraph. FINAL BODY MARKER.

## Footnote definitions

[^one]: This is the first footnote, including **bold footnote text**.

[^two]: This is the second footnote.

    A second paragraph remains part of the second footnote.

    - A list item inside the footnote.

