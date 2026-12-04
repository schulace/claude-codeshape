# codeshape

A Claude Code plugin that draws Claude's replies the way code is drawn: one sentence per
line, clauses that start with *because*, *which* or *but* indented under the sentence they
belong to, long parenthetical asides on lines of their own, and colors for the words that
steer a sentence (negations like *not* and *never* in red, connectives in purple, names,
acronyms, numbers, quotes and inline code each in their own color).

It only changes how replies are drawn. The stored transcript, `/copy` and exports keep
Claude's text as written, and code blocks, tables, blockquotes and HTML are drawn as usual.

The formatting rules are adapted from [codeshape](https://codeshape.vercel.app), a web page
that reshapes pasted prose the same way. This plugin is an independent reimplementation for
Claude Code and is not affiliated with that site.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install codeshape --marketplace schulace/codeshape
```

From a shell:

```bash
claude plugin install codeshape --marketplace schulace/codeshape
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then
**Plugins**, **Add marketplace** with `schulace/codeshape`, then **Add plugin**.

You can also install from a clone: `git clone https://github.com/schulace/codeshape` and
then `claude plugin install codeshape --marketplace ./codeshape`.

## Options

- **Line width** (40, 56, 76 or 100 characters, default 76): how long a line may get before
  a sentence is split into clauses and wrapped. Lines never get wider than the window.

## Developing

- `hooks/reshape.ts` is the engine: markdown parts, a lexer, sentences, asides, clauses
  and line breaking, over a flat list of tokens with glue between them.
- `hooks/register.tsx` draws the rows into the transcript.
- `claude plugin validate .` and `claude plugin test .` check the plugin;
  `node --experimental-strip-types scripts/check-regex-examples.mjs` checks the example
  comment above every regex.
- To see changes live while editing, start Claude Code with `claude --plugin-dir .`.

## License

MIT; see [LICENSE](LICENSE).
