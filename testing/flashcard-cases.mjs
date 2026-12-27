// Independent expectations from the previous importer's parser tests.
export const basicCases = [
  [
    "front >> back",
    "forward",
    "default",
    ">>"
  ],
  [
    "front → back",
    "forward",
    "default",
    "→"
  ],
  [
    "back << front",
    "backward",
    "default",
    "<<"
  ],
  [
    "back ← front",
    "backward",
    "default",
    "←"
  ],
  [
    "front <> back",
    "both",
    "default",
    "<>"
  ],
  [
    "front ↔ back",
    "both",
    "default",
    "↔"
  ],
  [
    "concept :: definition",
    "both",
    "concept",
    "::"
  ],
  [
    "concept :> definition",
    "forward",
    "concept",
    ":>"
  ],
  [
    "definition :< concept",
    "backward",
    "concept",
    ":<"
  ],
  [
    "concept :- definition",
    "none",
    "concept",
    ":-"
  ],
  [
    "descriptor ;; value",
    "forward",
    "descriptor",
    ";;"
  ],
  [
    "value ;< descriptor",
    "backward",
    "descriptor",
    ";<"
  ],
  [
    "descriptor ;;< value",
    "both",
    "descriptor",
    ";;<"
  ],
  [
    "descriptor ;- value",
    "none",
    "descriptor",
    ";-"
  ],
  [
    "disabled >- value",
    "none",
    "default",
    ">-"
  ]
];
export const childCases = [
  [
    "Question >>>",
    "multiline",
    "forward",
    "default"
  ],
  [
    "Question <<<",
    "multiline",
    "backward",
    "default"
  ],
  [
    "Question <><",
    "multiline",
    "both",
    "default"
  ],
  [
    "Concept ;>>",
    "multiline",
    "forward",
    "concept"
  ],
  [
    "Concept :<<",
    "multiline",
    "backward",
    "concept"
  ],
  [
    "Descriptor ;;>",
    "multiline",
    "forward",
    "descriptor"
  ],
  [
    "Descriptor ;<<",
    "multiline",
    "backward",
    "descriptor"
  ],
  [
    "Question >>1.",
    "list",
    "forward",
    "default"
  ],
  [
    "Question <<1.",
    "list",
    "backward",
    "default"
  ],
  [
    "Question <>1.",
    "list",
    "both",
    "default"
  ],
  [
    "Question >-1.",
    "list",
    "none",
    "default"
  ],
  [
    "Concept ;>>1.",
    "list",
    "forward",
    "concept"
  ],
  [
    "Concept :<<1.",
    "list",
    "backward",
    "concept"
  ],
  [
    "Concept ::1.",
    "list",
    "both",
    "concept"
  ],
  [
    "Concept :-1.",
    "list",
    "none",
    "concept"
  ],
  [
    "Descriptor ;;>1.",
    "list",
    "forward",
    "descriptor"
  ],
  [
    "Descriptor ;<<1.",
    "list",
    "backward",
    "descriptor"
  ],
  [
    "Descriptor ;;<1.",
    "list",
    "both",
    "descriptor"
  ],
  [
    "Descriptor ;-1.",
    "list",
    "none",
    "descriptor"
  ],
  [
    "Choice >>A)",
    "multiple-choice",
    "forward",
    "default"
  ],
  [
    "Choice >-A)",
    "multiple-choice",
    "none",
    "default"
  ],
  [
    "Concept ;>>A)",
    "multiple-choice",
    "forward",
    "concept"
  ],
  [
    "Concept :-A)",
    "multiple-choice",
    "none",
    "concept"
  ],
  [
    "Descriptor ;;>A)",
    "multiple-choice",
    "forward",
    "descriptor"
  ],
  [
    "Descriptor ;-A)",
    "multiple-choice",
    "none",
    "descriptor"
  ]
];
