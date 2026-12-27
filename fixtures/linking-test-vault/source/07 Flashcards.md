---
tags: [flashcards, importer-test]
---
# Flashcard compatibility

## Basic and semantic cards

- Forward >> Answer
- Backward << Prompt
- Both <> Answer
- Concept :: Definition
- Descriptor ;; Value
- Disabled >- Visible answer, no practice
- Linked concept :> [[Targets/Battery|Battery]]

## Child answers

- Forward children >>>
  - First answer
  - Second answer
- Backward children <<<
  - First answer
  - Second answer
- Ordered answers >>1.
  - First item
  - Second item
- Choice >>A)
  - First option, the native default correct answer
  - Second option
- Concept with children ;>>
  - Definition one
  - Definition two
- Descriptor with list ;;>1.
  - Value one
  - Value two

## Clozes and clusters

- The {{first blank}} and ==second blank== must hide together.
- A separate {{blank}} must have its own group.
- Capital {{Example City}}{({city name})} keeps a native hint.
- Context #cluster
  - Clustered question >> Clustered answer
  - Linked answer >> [[Targets/Battery]] and ![[Media/marker.svg]]

## Adjacent lines

First adjacent question >> First answer
Second adjacent question >> Second answer

## Literal code

- Inline code `front >> back`, `{{literal}}`, and `#cluster` stays code.

~~~text
This :: stays code
{{not a cloze}}
#cluster
~~~

> [!note] Native callout
> Callout question >> Callout answer
