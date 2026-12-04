# Codeshape

A Claude Code plugin that draws Claude's replies the way code is drawn: one sentence per
line, clauses that start with _because_, _which_ or _but_ indented under the sentence they
belong to, long parenthetical asides on lines of their own, and colors for the words that
steer a sentence (negations like _not_ and _never_ in red, connectives in purple, names,
acronyms, numbers, quotes and inline code each in their own color).

It only changes how replies are drawn. The stored transcript, `/copy` and exports keep
Claude's text as written, and code blocks, tables, blockquotes and HTML are drawn as usual.

The formatting rules are adapted from [codeshape](https://codeshape.vercel.app), a web page
that reshapes pasted prose the same way. This plugin is an independent reimplementation for
Claude Code and is not affiliated with that site.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin marketplace add schulace/claude-codeshape
/plugin install codeshape@codeshape
```

From a shell:

```bash
claude plugin marketplace add schulace/claude-codeshape
claude plugin install codeshape@codeshape
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then
**Plugins**, **Add marketplace** with `schulace/claude-codeshape`, then **Add plugin**.

You can also install from a clone: `git clone https://github.com/schulace/claude-codeshape`,
then `claude plugin marketplace add ./claude-codeshape` and
`claude plugin install codeshape@codeshape`.

## Options

- **Clause split length** (40, 56, 76 or 100 characters, default 76): sentences longer than
  this are split into clauses; shorter ones stay on one line. Lines wrap at the window's
  width, with wrapped lines hanging under the start of their clause.
- **Text size** (caption, footnote or body, default footnote): the size of the reshaped
  text on the app's own type scale; body is the app's normal text size. The terminal has
  one size and ignores this.

## Developing

- `hooks/reshape.ts` is the engine: markdown parts, a lexer, sentences, asides and
  clauses, over a flat list of tokens with glue between them, giving one row per clause.
- `hooks/register.tsx` draws each row as a Box (indent guides and list marker on the left,
  wrapping text on the right) and lets Claude Code lay it out.
- `claude plugin validate .` and `claude plugin test .` check the plugin;
  `node --experimental-strip-types scripts/check-regex-examples.mjs` checks the example
  comment above every regex.
- To see changes live while editing, start Claude Code with `claude --plugin-dir .`.

## License

MIT; see [LICENSE](LICENSE).
