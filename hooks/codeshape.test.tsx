import { expect, test } from 'claude-code/testing'

const MESSAGE = `The mod redraws Claude's replies, but it doesn't touch the stored transcript, so turning it off brings back the original text (which stays in the session file exactly as written).

## What it keeps

- \`inline code\` stays whole even when a line wraps around it
- [links](https://example.com) keep their target

\`\`\`bash
echo "code blocks are drawn as markdown"
\`\`\`

| a | b |
|---|---|
| 1 | 2 |`

for (const surface of ['terminal', 'desktop'] as const) {
  test(`reshapes prose and passes code and tables through (${surface})`, async ($) => {
    const ui = await $.ui.mount({
      plugin: 'codeshape', surface, component: 'AssistantMessage',
      props: { text: MESSAGE, isFirstOfReply: true },
    })
    const tree = JSON.stringify(await ui.find({ type: 'Box' }))
    expect(tree).toContain('# ')
    expect(tree).toContain('What it keeps')
    expect(tree).toContain('doesn\'t')
    expect(tree).toContain('echo \\"code blocks are drawn as markdown\\"')
    expect(tree).toContain('| a | b |')
    expect(tree).toContain('inline code')
    expect(tree).not.toContain('\\ue000')
    await ui.unmount()
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`a clause is one row the surface wraps, not lines cut by hand (${surface})`, async ($) => {
    const long = 'This clause is far longer than any line could be, with many words in it, going on and on past every width a window might have'
    const ui = await $.ui.mount({
      plugin: 'codeshape', surface, component: 'AssistantMessage',
      props: { text: `${long} because the surface wraps it.`, isFirstOfReply: true },
    })
    const tree = JSON.stringify(await ui.find({ type: 'Box' }))
    expect(tree).toContain('"flexDirection":"row"')
    expect(tree).toContain('going on and on past every width a window might have') // never cut mid-clause
    expect(tree).toContain('│ ') // the indented "because" clause has its guide
    expect(tree).toContain('"alignItems":"flex-start"') // guides sit on a wrapped row's first line
    await ui.unmount()
  })
}

test('summaries are left alone', async ($) => {
  const ui = await $.ui.mount({
    plugin: 'codeshape', surface: 'desktop', component: 'AssistantMessage',
    props: { text: 'Ran 3 commands.', isFirstOfReply: true, isSummary: true },
  })
  expect(JSON.stringify(await ui.find({ type: 'Box' }) ?? null)).not.toContain('│')
  await ui.unmount()
})
