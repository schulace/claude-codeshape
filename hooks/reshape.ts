// The codeshape engine (from codeshape.vercel.app's app_Q5Vn.js), returning rows of tokens
// instead of HTML. Rules are the same as the original; see FORMATTING-RULES.md.
//
// Pipeline: markdown parts -> lines grouped into blocks (headings, lists, prose) -> each
// block's text lexed ONCE into a flat list of tokens -> sentences -> asides -> clauses ->
// wrapped lines -> rows of tokens. Inline `code` and [links](href) are single tokens, so
// nothing downstream can split them, and a link token carries its own href.
//
// The list follows the usual typesetting model (TeX's boxes and glue): every token is a box,
// unbreakable, except glue, the space between two boxes and the only place a line can break.
// Every split below (sentence, clause, wrapped line) happens at a glue and drops it.
//
// Written without `let`, loops or mutation: every function is a fold (reduce), a map/filter,
// or a recursion over a destructured list. Folds that need "the element before" build their
// result back to front, so that element is the head of the accumulator (`[prev, ...older]`),
// and turn it around once at the end.
// Token scans stay folds rather than recursions, because JS has no tail calls and a long
// paragraph would overflow the stack one token per frame.
//
// Every regex is a named constant. The line above each one gives examples:
// ✓ strings it finds a match in, ✗ strings it finds no match in. scripts/check-regex-examples.mjs
// runs every example against its regex: `node scripts/check-regex-examples.mjs`.

function match<T, O>(
  x: T,
  preds: readonly ((x: T) => O | undefined)[],
  def: () => O,
): O {
  const armsRes: O | undefined = preds.reduce<O | undefined>((acc, f) => {
    return acc ?? f(x);
  }, undefined);
  return armsRes ?? def();
}

const SUBORDINATING = new Set(
  "because since although though while whereas unless until if when whenever which who whom whose where before after once".split(
    " ",
  ),
);
const COORDINATING = new Set("and but or so yet nor".split(" "));
const ADVERBS = new Set(
  "however therefore thus also instead otherwise meanwhile then still besides moreover furthermore anyway".split(
    " ",
  ),
);
const NEGATIONS = new Set(
  "not no never nor none nothing nobody nowhere cannot can't won't don't doesn't didn't isn't aren't wasn't weren't shouldn't wouldn't couldn't haven't hasn't hadn't without".split(
    " ",
  ),
);
const SOFT_BREAK = new Set(
  "that to of in on for with about from into by as than like".split(" "),
);
// ✓ "Dr." "e.g." "see Fig." "U.S."   ✗ "Dr" "Drew." "the end."
const ABBREVIATION =
  /(?:\b(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|st|jr|sr|inc|ltd|co|approx|fig|no|vol|u\.s|a\.m|p\.m|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.)$/i;

const isKeyword = (w: string) =>
  SUBORDINATING.has(w) || COORDINATING.has(w) || ADVERBS.has(w);
// ✓ "don’t" "’tis"   ✗ "don't" "dont"
const CURLY_APOSTROPHE = /’/g;
// ✓ "\"but," "(and" "or..."   ✗ "but" "don't" "it's"
const NON_LETTERS_AT_EDGES = /^[^a-z]+|[^a-z']+$/g;
const normalizeWord = (w: string) =>
  w
    .toLowerCase()
    .replace(CURLY_APOSTROPHE, "'")
    .replace(NON_LETTERS_AT_EDGES, "");

/* ---------------- text-wide patterns ---------------- */

// ✓ "a\r\nb" "a\rb"   ✗ "a\nb" "ab"
const CARRIAGE_RETURN = /\r\n?/g;
// ✓ "one\n\ntwo" "one\n  \ntwo"   ✗ "one\ntwo" "one two"
export const PARAGRAPH_BREAK = /\n\s*\n/;
// ✓ "a b" "a\n\tb"   ✗ "ab" "a-b"
const WHITESPACE_RUN = /\s+/g;

/* ---------------- tokens ---------------- */

export type TokenClass =
  | ""
  | "url"
  | "link"
  | "code"
  | "string"
  | "number"
  | "negation"
  | "keyword"
  | "acronym"
  | "name"
  | "punct"
  | "glue";
// `text` is what is drawn: a code token without its backticks, a link token its label.
// `quoted` marks the tokens of a "quote", quote marks included, which are drawn as a string.
export type Token = {
  readonly text: string;
  readonly cls: TokenClass;
  readonly href?: string;
  readonly quoted?: true;
};

export type Row = {
  readonly kind: "blank" | "heading" | "list" | "prose" | "comment";
  readonly indent: number;
  readonly tokens: readonly Token[];
  readonly marker?: string;
};

const GLUE: Token = { text: " ", cls: "glue" };
const isGlue = (t: Token) => t.cls === "glue";
const isAtomic = (t: Token) => t.cls === "code" || t.cls === "link";
const textOf = (tokens: readonly Token[]) => tokens.map((t) => t.text).join("");
const lengthOf = (tokens: readonly Token[]) => textOf(tokens).length;
export const rowText = (row: Row) => textOf(row.tokens);

/* ---------------- list helpers ---------------- */

const reversed = <T>(xs: readonly T[]): T[] => xs.toReversed();

// Replace the head of a back-to-front accumulator, or start one.
const withHead = <T>(
  [head, ...older]: readonly T[],
  f: (head: T) => T,
  fresh: T,
): T[] => (head === undefined ? [fresh] : [f(head), ...older]);

/* ---------------- 1. lexing ---------------- */

// One alternative per kind of token, tried in this order; the capture group's position says
// which kind matched.
// ✓ "[rules](a/b.md)" "![img](x.png)" "[x](https://e.com \"title\")"   ✗ "[rules]" "[a] (b)" "[](x)"
const MD_LINK_TOKEN = /(!?\[[^\]\n]+\]\([^)\s]+(?:\s+"[^"]*")?\))/;
// ✓ "`ui.render`" "run `npm test` now"   ✗ "``" "`multi\nline`"
const INLINE_CODE_TOKEN = /(`[^`\n]+`)/;
// ✓ "https://e.com/a" "see http://x.io"   ✗ "e.com" "ftp://e.com"
const URL_TOKEN = /(https?:\/\/[^\s)]+)/;
// ✓ "“quoted”" "\"quoted\"" "‘quoted’"   ✗ "\"unclosed" "“”" "it's"
const QUOTE_TOKEN = /(“[^”]{1,240}”|"[^"\n]{1,240}"|‘[^’]{1,240}’)/;
// ✓ "120" "3.5%" "$3.5bn" "1,000" "2nd" "1990s"   ✗ "one" "percent" "$"
const NUMBER_TOKEN =
  /([$€£]?\d+(?:[.,:]\d+)*(?:%|k|K|m|M|bn|B|x|st|nd|rd|th|s)?)/;
// ✓ "word" "don't" "post-quantum" "ADHD*" "café"   ✗ "123" "—" "'"
const WORD_TOKEN = /([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9'’\-]*\*?)/;
// ✓ " " "\t\n" " "   ✗ "word" "-"
const WHITESPACE_TOKEN = /(\s+)/;
// ✓ "," "—" "()" "`" "[x]"   ✗ "word" "123" " "
const PUNCT_TOKEN = /([^\sA-Za-zÀ-ÖØ-öø-ÿ0-9]+)/;

// Matches every non-empty string, one token at a time.
// ✓ "word" "," " " "[a](b)"   ✗ ""
const TOKEN = new RegExp(
  [
    MD_LINK_TOKEN,
    INLINE_CODE_TOKEN,
    URL_TOKEN,
    QUOTE_TOKEN,
    NUMBER_TOKEN,
    WORD_TOKEN,
    WHITESPACE_TOKEN,
    PUNCT_TOKEN,
  ]
    .map((r) => r.source)
    .join("|"),
  "g",
);
// The label and target of a markdown link the lexer matched.
// ✓ "[rules](a/b.md)" "![img](x.png)"   ✗ "rules" "[rules]"
const LINK_PARTS = /^!?\[([^\]\n]+)\]\(([^)\s]+)/;

// ✓ "SSH" "HTTP" "ADHD*"   ✗ "S" "Ssh" "SSH's"
const ALL_CAPS = /^[A-Z]{2,}\*?$/;
// ✓ "SSH's" "Tailscale’s"   ✗ "its" "SSH"
const POSSESSIVE_S = /['’]s$/;
// ✓ "Tailscale" "Curve25519"   ✗ "SSH" "tailscale" "I"
const CAPITALIZED = /^[A-Z][a-z]/;

// A capitalized word is a "name" here; the first word of a sentence loses that in startSentence.
const wordClass = (word: string): TokenClass => {
  const key = normalizeWord(word);
  return match<string, TokenClass>(
    key,
    [
      (k) => (NEGATIONS.has(k) ? "negation" : undefined), // first: "nor" is pink, not purple
      (k) => (isKeyword(k) ? "keyword" : undefined),
      () =>
        ALL_CAPS.test(word.replace(POSSESSIVE_S, "")) ? "acronym" : undefined, // SSH, SSH's, ADHD*
      () => (CAPITALIZED.test(word) && word !== "I" ? "name" : undefined),
    ],
    () => "",
  );
};

// A quote is lexed like any text, quote marks included, and its tokens marked: they keep their
// classes, so a keyword in a quote still breaks a clause and a "(" in one still opens an aside.
const quoted = (t: Token): Token => (isGlue(t) ? t : { ...t, quoted: true });

const tokensOf = (m: RegExpMatchArray): Token[] => {
  const [, link, code, url, quote, num, word, ws, punct] = m;
  if (link) {
    const [, label, href] = link.match(LINK_PARTS) ?? [];
    return [{ text: label ?? link, cls: "link", href }];
  }
  return match<RegExpMatchArray, Token[]>(
    m,
    [
      () => (code ? [{ text: code.slice(1, -1), cls: "code" }] : undefined),
      () => (url ? [{ text: url, cls: "url" }] : undefined),
      () =>
        quote
          ? [
              ...lex(quote.slice(0, 1)),
              ...lex(quote.slice(1, -1)),
              ...lex(quote.slice(-1)),
            ].map(quoted)
          : undefined,
      () => (num ? [{ text: num, cls: "number" }] : undefined),
      () => (word ? [{ text: word, cls: wordClass(word) }] : undefined),
      () => (ws ? [GLUE] : undefined),
      // one token per character, so a "(" or ")" inside "),", "(“" is a token of its own
      () =>
        punct
          ? [...punct].map((c): Token => ({ text: c, cls: "punct" }))
          : undefined,
    ],
    () => [],
  );
};

// The text's boxes with exactly one glue between two of them, and none at either end.
export const lex = (text: string): Token[] =>
  normalizeGlue([...text.matchAll(TOKEN)].flatMap(tokensOf));

/* ---------------- 2. glue ---------------- */

const dropLeadingGlue = (tokens: readonly Token[]): Token[] => {
  const first = tokens.findIndex((t) => !isGlue(t));
  return first < 0 ? [] : tokens.slice(first);
};
const trimGlue = (tokens: readonly Token[]): Token[] =>
  reversed(dropLeadingGlue(reversed(dropLeadingGlue(tokens))));

// A run of glue becomes one glue.
const normalizeGlue = (tokens: readonly Token[]): Token[] =>
  trimGlue(
    reversed(
      tokens.reduce<readonly Token[]>((acc, t) => {
        const [prev] = acc;
        return isGlue(t) && prev !== undefined && isGlue(prev)
          ? acc
          : [t, ...acc];
      }, []),
    ),
  );

// The boxes on either side of the glue at `i`, out to the next glue: the word before the break
// and the word after it. In `don't, (and` the glue's neighbours are [don't ,] and [( and].
const wordBefore = (tokens: readonly Token[], i: number): Token[] =>
  tokens.slice(tokens.slice(0, i).findLastIndex(isGlue) + 1, i);
const wordAfter = (tokens: readonly Token[], i: number): Token[] => {
  const rest = tokens.slice(i + 1);
  const end = rest.findIndex(isGlue);
  return end < 0 ? rest : rest.slice(0, end);
};

// A word as the clause and wrap rules see it; code and links are never keywords.
const wordKey = (word: readonly Token[]) =>
  word.some(isAtomic) ? "" : normalizeWord(textOf(word));

/* ---------------- 3. sentences ---------------- */

// ✓ "J." "Tolkien, J."   ✗ "JR." "end." "J. R"
const ENDS_WITH_INITIAL = /\b[A-Z]\.$/;
const isFalseStop = (s: string) =>
  ABBREVIATION.test(s) || ENDS_WITH_INITIAL.test(s);
// ✓ "done." "it!\"" "here.)" "so…"   ✗ "done" "e.g" "a.b,"
const ENDS_A_SENTENCE = /[.!?…]["”’')\]]*$/;
// ✓ "Then" "2nd" "\"Next" "(But"   ✗ "then" "-Then" "“then"
const STARTS_A_SENTENCE = /^["“‘(\[]?[A-Z0-9]/;

const lastToken = (tokens: readonly Token[]) =>
  tokens.reduceRight<Token | undefined>((found, t) => found ?? t, undefined);

// At a glue between `before` and `after`, given the sentence so far: after . ! ? … (and any
// closing quotes or brackets), before a capital or digit, and not after an abbreviation.
const isSentenceBreak = (
  sentence: readonly Token[],
  before: readonly Token[],
  after: readonly Token[],
): boolean => {
  const prevLast = lastToken(before);
  const [nextFirst] = after;
  return (
    prevLast !== undefined &&
    nextFirst !== undefined &&
    !isAtomic(prevLast) &&
    !isAtomic(nextFirst) &&
    ENDS_A_SENTENCE.test(textOf(before)) &&
    STARTS_A_SENTENCE.test(textOf(after)) &&
    !isFalseStop(textOf(sentence))
  );
};

const splitSentences = (tokens: readonly Token[]): (readonly Token[])[] =>
  reversed(
    tokens.reduce<readonly (readonly Token[])[]>((acc, t, i) => {
      const [current = [], ...older] = acc;
      return isGlue(t) &&
        isSentenceBreak(current, wordBefore(tokens, i), wordAfter(tokens, i))
        ? [[], ...acc]
        : [[...current, t], ...older];
    }, []),
  ).filter((sentence) => sentence.length > 0);

/* ---------------- 4. parenthetical asides ---------------- */

type Chunk = { readonly tokens: readonly Token[]; readonly isAside: boolean };
type Pair = readonly [open: number, closeEnd: number];

const isPunct = (c: string) => (t: Token) => t.cls === "punct" && t.text === c;

type ParenScan = {
  readonly open: readonly number[];
  readonly pairs: readonly Pair[];
};

// Every ")" paired with the nearest unclosed "(", by token position.
const parenPairs = (tokens: readonly Token[]): readonly Pair[] =>
  tokens.reduce<ParenScan>(
    ({ open, pairs }, t, i) => {
      const [innermost, ...outer] = open;
      return match<Token, ParenScan>(
        t,
        [
          (c) => (isPunct("(")(c) ? { open: [i, ...open], pairs } : undefined),
          (c) =>
            isPunct(")")(c) && innermost !== undefined
              ? { open: outer, pairs: [...pairs, [innermost, i + 1]] }
              : undefined,
        ],
        () => ({ open, pairs }),
      );
    },
    { open: [], pairs: [] },
  ).pairs;

// Matched pairs never cross, so the outermost ones are those no other pair contains. They are
// disjoint, so ordering by their closing paren (as found) also orders them by their opening one.
const outermost = (pairs: readonly Pair[]): readonly Pair[] =>
  pairs.filter(([a, b]) => !pairs.some(([c, d]) => c < a && d > b));

// ✓ "." "," ";" "?"   ✗ "—" ")" ".."
const CLAUSE_PUNCT_CHAR = /^[.,;:!?]$/;
const isClausePunct = (t: Token) =>
  t.cls === "punct" && CLAUSE_PUNCT_CHAR.test(t.text);
const appendTokens =
  (extra: readonly Token[]) =>
  (c: Chunk): Chunk => ({ ...c, tokens: [...c.tokens, ...extra] });

function splitOutAsides(tokens: readonly Token[]): Chunk[] {
  const { cursor, chunks } = outermost(parenPairs(tokens))
    .filter(([a, b]) => textOf(tokens.slice(a + 1, b - 1)).length >= 14) // short asides stay inline
    .reduce<{ readonly cursor: number; readonly chunks: readonly Chunk[] }>(
      ({ cursor, chunks }, [a, b]) => {
        const before = trimGlue(tokens.slice(cursor, a));
        const aside: Chunk = { tokens: tokens.slice(a, b), isAside: true };
        return {
          cursor: b,
          chunks: [
            aside,
            ...(before.length ? [{ tokens: before, isAside: false }] : []),
            ...chunks,
          ],
        };
      },
      { cursor: 0, chunks: [] },
    );
  const rest = trimGlue(tokens.slice(cursor));
  // (change from the original) punctuation right after an aside, as in "(aside), and more",
  // joins the aside instead of opening the next line with a comma
  const leadLength = Math.max(
    0,
    rest.findIndex((t) => !isClausePunct(t)),
  );
  const [afterLead] = rest.slice(leadLength);
  const lead =
    chunks.length &&
    leadLength > 0 &&
    afterLead !== undefined &&
    isGlue(afterLead)
      ? rest.slice(0, leadLength)
      : [];
  const withLead = lead.length
    ? withHead(chunks, appendTokens(lead), { tokens: lead, isAside: false })
    : chunks;
  const tail = trimGlue(rest.slice(lead.length));
  const all = tail.length
    ? [{ tokens: tail, isAside: false }, ...withLead]
    : withLead;
  // punctuation left alone after an aside joins the chunk before it
  const isPunctOnly = (c: Chunk) =>
    !c.isAside && c.tokens.length > 0 && c.tokens.every(isClausePunct);
  return reversed(
    reversed(all).reduce<readonly Chunk[]>(
      (acc, c) =>
        isPunctOnly(c) && acc.length
          ? withHead(acc, appendTokens(c.tokens), c)
          : [c, ...acc],
      [],
    ),
  );
}

/* ---------------- 5. clauses ---------------- */

type Clause = { readonly tokens: readonly Token[]; readonly depth: number };

type ClauseScan = {
  readonly clauses: readonly Clause[]; // back to front
  readonly line: readonly Token[];
  readonly depth: number;
  readonly nextDepth: number;
};

// ✓ "word," "word;" "word:" "word—" "–"   ✗ "word" "word." "a,b"
const ENDS_WITH_CLAUSE_PUNCT = /[,;:]$|[—–]$/;
// ✓ "—" "–"   ✗ "-" "a—b" "——"
const LONE_DASH = /^[—–]$/;

const endClause = (s: ClauseScan, nextDepth: number): ClauseScan =>
  s.line.length === 0
    ? { ...s, nextDepth }
    : {
        clauses: [{ tokens: s.line, depth: s.depth }, ...s.clauses],
        line: [],
        depth: nextDepth,
        nextDepth,
      };

// Clauses under 10 chars join the clause before them. Runs back to front, so a clause that
// absorbed one is measured again with it, as the original's backward loop does.
const mergeTiny = (clauses: readonly Clause[]): Clause[] =>
  match<readonly Clause[], Clause[]>(
    clauses,
    [
      ([clause, before]) =>
        clause !== undefined && before === undefined ? [clause] : undefined,
      ([clause, before, ...older]) =>
        clause !== undefined &&
        before !== undefined &&
        lengthOf(clause.tokens) < 10
          ? mergeTiny([
              { ...before, tokens: [...before.tokens, GLUE, ...clause.tokens] },
              ...older,
            ])
          : undefined,
      ([clause, before, ...older]) =>
        clause !== undefined && before !== undefined
          ? [clause, ...mergeTiny([before, ...older])]
          : undefined,
    ],
    () => [],
  );

// Each glue either stays inside the clause or ends it, in this order of rules:
// 1. after a word ending in , ; : or a dash, once the clause has 18+ chars and 12+ follow;
// 2. after a dash standing alone ("a — b"), always;
// 3. before a keyword (and, because, however…), once the clause has 14+ chars (24+ before
//    and/or/but/so/yet/nor) and 14+ follow. A subordinate clause steps in one level, max 2.
function splitClauses(tokens: readonly Token[]): Clause[] {
  const step = (s: ClauseScan, t: Token, i: number): ClauseScan => {
    if (!isGlue(t)) return { ...s, line: [...s.line, t] };
    const before = textOf(wordBefore(tokens, i));
    const key = wordKey(wordAfter(tokens, i));
    const lineLength = lengthOf(s.line);
    const remaining = lengthOf(tokens.slice(i + 1));
    return match<Token, ClauseScan>(
      t,
      [
        // rule 1
        () =>
          ENDS_WITH_CLAUSE_PUNCT.test(before) &&
          lineLength >= 18 &&
          remaining >= 12
            ? endClause(s, Math.max(s.depth, 1))
            : undefined,
        // rule 2
        () =>
          LONE_DASH.test(before)
            ? endClause(s, Math.max(s.depth, 1))
            : undefined,
        // rule 3
        () =>
          isKeyword(key) &&
          lineLength >= (COORDINATING.has(key) ? 24 : 14) &&
          remaining >= 14
            ? endClause(
                s,
                SUBORDINATING.has(key)
                  ? Math.min(Math.max(s.depth, 0) + 1, 2)
                  : 1,
              )
            : undefined,
      ],
      () => ({ ...s, line: [...s.line, t] }),
    );
  };
  const scanned = tokens.reduce(step, {
    clauses: [],
    line: [],
    depth: 0,
    nextDepth: 0,
  });
  return reversed(mergeTiny(endClause(scanned, scanned.nextDepth).clauses));
}

/* ---------------- 6. wrapping ---------------- */

// Where a full line breaks: at the rightmost of its last 3 glues that comes before a weak word
// (that, to, of…), so the weak word starts the next line; at its end when none does.
const softBreak = (line: readonly Token[]): number => {
  const pick = ([g, ...earlier]: readonly number[], looked = 0): number =>
    match<number | undefined, number>(
      g,
      [
        (glue) => (glue === undefined || looked >= 3 ? line.length : undefined),
        (glue) =>
          glue !== undefined && SOFT_BREAK.has(wordKey(wordAfter(line, glue)))
            ? glue
            : undefined,
      ],
      () => pick(earlier, looked + 1),
    );
  return pick(reversed(line.flatMap((t, i) => (isGlue(t) ? [i] : []))));
};

type WrapScan = {
  readonly lines: readonly (readonly Token[])[]; // back to front
  readonly line: readonly Token[];
};

// Greedy line breaking: a glue breaks the line when the word after it would not fit.
function wrap(tokens: readonly Token[], width: number): (readonly Token[])[] {
  if (lengthOf(tokens) <= width) return [tokens];
  const { lines, line } = tokens.reduce<WrapScan>(
    ({ lines, line }, t, i) => {
      if (!isGlue(t)) return { lines, line: [...line, t] };
      if (lengthOf(line) + 1 + lengthOf(wordAfter(tokens, i)) <= width)
        return { lines, line: [...line, t] };
      const at = softBreak(line);
      const carried = line.slice(at + 1);
      return {
        lines: [line.slice(0, at), ...lines],
        line: carried.length ? [...carried, GLUE] : [],
      };
    },
    { lines: [], line: [] },
  );
  return reversed(line.length ? [line, ...lines] : lines);
}

/* ---------------- 7. the document ---------------- */

// ✓ "- item" "* item" "• item" "12. item" "3) item"   ✗ "-item" "1.5 cups" "1234. item" "- "
const LIST_LINE = /^\s*(?:[-*•‣▪◦]|\d{1,3}[.)])\s+\S/;
// ✓ "- item" "  2) item"   ✗ "-item" "item - x"
const LIST_MARKER = /^\s*(?:[-*•‣▪◦]|\d{1,3}[.)])\s+/;
// ✓ "2) item" "10. item"   ✗ "- item" "item 2)"
const NUMBER_MARKER = /^\s*(\d{1,3}[.)])/;
// ✓ "# Title" "### Notes"   ✗ "#Title" "####### Too deep" "C# code"
const MARKDOWN_HEADING = /^#{1,6}\s/;
// ✓ "## Notes"   ✗ "Notes" "#Notes"
const HEADING_HASHES = /^#{1,6}\s+/;
// ✓ "done." "a question?" "a list:" "(aside)" "“quoted”"   ✗ "and then the" "a word,"
const ENDS_LIKE_A_SENTENCE = /[.!?:;…"”)\]]$/;
// ✓ "done." "first," "(aside)"   ✗ "What it keeps" "a list]"
const ENDS_WITH_PUNCTUATION = /[.!?,;:…"”)]$/;

type GroupKind = "list" | "md-h" | "prose";
type Group = {
  readonly kind: GroupKind;
  readonly text: string;
  readonly items: readonly string[];
  readonly last: string;
  readonly cont: boolean;
};

const looksHardWrapped = (line: string) =>
  line.length >= 40 && !ENDS_LIKE_A_SENTENCE.test(line);
const lineKind = (l: string): GroupKind =>
  match<string, GroupKind>(
    l,
    [
      (line) => (LIST_LINE.test(line) ? "list" : undefined),
      (line) => (MARKDOWN_HEADING.test(line) ? "md-h" : undefined),
    ],
    () => "prose",
  );

const groupLines = (lines: readonly string[]): Group[] =>
  reversed(
    lines.reduce<readonly Group[]>((acc, l) => {
      const kind = lineKind(l);
      const [g, ...older] = acc;
      return match<GroupKind, readonly Group[]>(
        kind,
        [
          // a hard-wrapped prose line continues the one before
          (k) =>
            k === "prose" && g?.kind === "prose" && looksHardWrapped(g.last)
              ? [{ ...g, text: `${g.text} ${l}`, last: l }, ...older]
              : undefined,
          // list lines gather into one list
          (k) =>
            k === "list" && g?.kind === "list"
              ? [{ ...g, items: [...g.items, l] }, ...older]
              : undefined,
        ],
        () => [
          {
            kind,
            text: l,
            items: [l],
            last: l,
            cont: kind === "prose" && g?.kind === "prose",
          },
          ...acc,
        ],
      );
    }, []),
  );

// The first word of a sentence is not a name, even when capitalized: the first token that is
// not punctuation loses the "name" class.
const startSentence = (tokens: readonly Token[]): Token[] => {
  const first = tokens.findIndex((t) => !isGlue(t) && t.cls !== "punct");
  return tokens.map((t, i) =>
    i === first && t.cls === "name" ? { ...t, cls: "" } : t,
  );
};

// First line of a wrapped piece, then its continuation lines.
const firstAndRest = <R>(
  lines: readonly (readonly Token[])[],
  first: (l: readonly Token[]) => R,
  rest: (l: readonly Token[]) => R,
): R[] => {
  const [head, ...tail] = lines;
  return head === undefined ? [] : [first(head), ...tail.map(rest)];
};

const BLANK: Row = { kind: "blank", indent: 0, tokens: [] };

// Same as the original reshape(), minus HTML. `totalBlocks` lets a caller that splits a message
// into several prose parts keep the "more than one block" heading rule of the whole message.
export function reshape(
  input: string,
  maxLen: number,
  totalBlocks?: number,
): Row[] {
  const blocks = input
    .replace(CARRIAGE_RETURN, "\n")
    .split(PARAGRAPH_BREAK)
    .map((b) => b.trim())
    .filter(Boolean);
  const blockCount = totalBlocks ?? blocks.length;

  const listRows = (raw: string): Row[] => {
    const [, number] = raw.match(NUMBER_MARKER) ?? [];
    return firstAndRest(
      wrap(lex(raw.replace(LIST_MARKER, "")), maxLen - 4),
      (tokens): Row => ({
        kind: "list",
        indent: 1,
        tokens: startSentence(tokens),
        marker: number ?? "-",
      }),
      (tokens): Row => ({ kind: "list", indent: 2, tokens }),
    );
  };

  type SentenceScan = {
    readonly first: boolean;
    readonly lastDepth: number;
    readonly rows: readonly Row[];
  };
  const clauseStep = (s: SentenceScan, clause: Clause): SentenceScan => {
    const indent = s.first ? 0 : Math.max(1, clause.depth);
    const rows = firstAndRest(
      wrap(clause.tokens, maxLen - indent * 2),
      (tokens): Row => ({
        kind: "prose",
        indent,
        tokens: s.first ? startSentence(tokens) : tokens,
      }),
      (tokens): Row => ({ kind: "prose", indent: indent + 1, tokens }),
    );
    return { first: false, lastDepth: indent, rows: [...s.rows, ...rows] };
  };
  const chunkStep = (s: SentenceScan, chunk: Chunk): SentenceScan => {
    if (!chunk.isAside) return splitClauses(chunk.tokens).reduce(clauseStep, s);
    const indent = Math.min(s.lastDepth + 1, 3);
    const rows = wrap(chunk.tokens, maxLen - indent * 2).map((tokens): Row => ({
      kind: "comment",
      indent,
      tokens,
    }));
    return { ...s, rows: [...s.rows, ...rows] };
  };
  const sentenceRows = (tokens: readonly Token[]): readonly Row[] =>
    lengthOf(tokens) <= maxLen
      ? [{ kind: "prose", indent: 0, tokens: startSentence(tokens) }]
      : splitOutAsides(tokens).reduce(chunkStep, {
          first: true,
          lastDepth: 0,
          rows: [],
        }).rows;

  const isHeading = (g: Group, groupCount: number) =>
    g.kind === "md-h" ||
    (!g.cont &&
      groupCount === 1 &&
      g.kind === "prose" &&
      blockCount > 1 &&
      g.text.length <= 70 &&
      !ENDS_WITH_PUNCTUATION.test(g.text) &&
      g.text.split(WHITESPACE_RUN).length <= 10);

  const groupRows = (g: Group, groupCount: number): readonly Row[] =>
    match<Group, readonly Row[]>(
      g,
      [
        (group) =>
          isHeading(group, groupCount)
            ? [
                {
                  kind: "heading",
                  indent: 0,
                  tokens: [
                    { text: group.text.replace(HEADING_HASHES, ""), cls: "" },
                  ],
                },
              ]
            : undefined,
        (group) =>
          group.kind === "list" ? group.items.flatMap(listRows) : undefined,
      ],
      () => splitSentences(lex(g.text)).flatMap(sentenceRows),
    );

  return (
    blocks
      .flatMap((block) => {
        const groups = groupLines(
          block
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean),
        );
        return groups.map((g) => ({
          cont: g.cont,
          rows: groupRows(g, groups.length),
        }));
      })
      // every group draws at least one row, so "any rows before" is "not the first group"
      .flatMap(({ cont, rows }, n) => [
        ...(!cont && n > 0 ? [BLANK] : []),
        ...rows,
      ])
  );
}

/* ---------------- markdown handling ---------------- */

export type Part = {
  readonly kind: "markdown" | "prose";
  readonly text: string;
};
type PartKind = Part["kind"];

// ✓ "**bold**" "__bold__" "a **b c** d"   ✗ "** spaced **" "**" "*it*"
const BOLD = /(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g;
// ✓ "*it*" "an *it*." "(*it*)"   ✗ "a*b*c" "* not *" "2 * 3 * 4"
const ITALIC = /(^|[\s(])\*(?=\S)([^*\n]+?)(?<=\S)\*(?=[\s).,;:!?]|$)/g;
// ✓ "```ts" "~~~" "  ````"   ✗ "``" "text ```"
const FENCE_OPENING = /^\s*(`{3,}|~{3,})/;
// ✓ "| a | b |" "  |---|"   ✗ "a | b"
const TABLE_LINE = /^\s*\|/;
// ✓ "> quote" "  >nested"   ✗ "a > b"
const BLOCKQUOTE_LINE = /^\s*>/;
// ✓ "<div>" "</p>" "<!-- note -->"   ✗ "< 3" "a <b>" "<3"
const HTML_LINE = /^\s*<[a-zA-Z/!]/;

// Bold and italic marks go; `code` and [links](href) stay for the lexer.
const prepareProse = (text: string): Part => ({
  kind: "prose",
  text: text.replace(BOLD, "$2").replace(ITALIC, "$1$2"),
});

type MarkdownScan = {
  readonly parts: readonly Part[];
  readonly buffer: readonly string[];
  readonly kind: PartKind;
  readonly fence: string | null;
};

const flush = (s: MarkdownScan): readonly Part[] =>
  !s.buffer.some((l) => l.trim())
    ? s.parts
    : [
        ...s.parts,
        s.kind === "markdown"
          ? { kind: "markdown", text: s.buffer.join("\n") }
          : prepareProse(s.buffer.join("\n")),
      ];

const put = (
  s: MarkdownScan,
  kind: PartKind,
  line: string,
  fence: string | null,
): MarkdownScan =>
  kind === s.kind
    ? { ...s, buffer: [...s.buffer, line], fence }
    : { parts: flush(s), buffer: [line], kind, fence };

// Fenced code, tables, blockquotes and HTML stay markdown, drawn as the app draws them.
// Everything else is prose for the reshaper.
export const splitMarkdown = (message: string): Part[] => [
  ...flush(
    message
      .replace(CARRIAGE_RETURN, "\n")
      .split("\n")
      .reduce<MarkdownScan>(
        (s, line) => {
          if (s.fence)
            return put(
              s,
              "markdown",
              line,
              line.trim().startsWith(s.fence) ? null : s.fence,
            );
          const [, opening] = line.match(FENCE_OPENING) ?? [];
          if (opening) return put(s, "markdown", line, opening);
          const special =
            TABLE_LINE.test(line) ||
            BLOCKQUOTE_LINE.test(line) ||
            HTML_LINE.test(line);
          return put(s, special ? "markdown" : "prose", line, null);
        },
        { parts: [], buffer: [], kind: "prose", fence: null },
      ),
  ),
];
