import type { Register } from "claude-code";
import {
  PARAGRAPH_BREAK,
  reshape,
  rowText,
  splitMarkdown,
  type Row,
  type Token,
  type TokenClass,
} from "./reshape";

// Theme keys, so the colors follow the app's light/dark theme.
const COLOR: Partial<Record<TokenClass, string>> = {
  keyword: "permission", // and, but, because, also…
  negation: "error", // not, never, don't…
  name: "suggestion", // Capitalized names
  acronym: "suggestion", // SSH, HTTP
  number: "warning",
  string: "success", // "quoted"
  url: "suggestion",
  link: "suggestion",
  code: "claude", // `inline code`
  punct: "inactive",
};

export const register: Register = (on, options) => {
  const width = Math.max(24, Number(options?.width) || 76);

  on("ui.render", { component: "AssistantMessage" }, ($, e, next) => {
    const text = e.props.text;
    if (e.props.isSummary || !text.trim()) return next(e);

    const { Box, Text, Markdown } = $.ui.resolve(e);
    const parts = splitMarkdown(text);
    if (!parts.some((p) => p.kind === "prose")) return next(e);

    // the heading rule needs the block count of the whole message, not of each prose part
    const totalBlocks = text
      .split(PARAGRAPH_BREAK)
      .filter((b) => b.trim()).length;

    // a quote's tokens are drawn as a string, except code and links inside it
    const colorOf = (t: Token) =>
      t.quoted && t.cls !== "code" && t.cls !== "link"
        ? COLOR.string
        : COLOR[t.cls];

    const span = (t: Token, i: number) => {
      const color = colorOf(t);
      if (t.cls === "glue" || !color) return t.text;
      return (
        <Text
          key={String(i)}
          color={color}
          bold={t.cls === "acronym"}
          weight={
            t.cls === "negation"
              ? "medium"
              : t.cls === "acronym"
                ? "semibold"
                : undefined
          }
          underline={t.cls === "url" || t.cls === "link"}
        >
          {t.text}
        </Text>
      );
    };

    const drawRow = (row: Row, i: number) => {
      const guides = "│ ".repeat(row.indent);
      let body;
      if (row.kind === "blank") body = " ";
      else if (row.kind === "heading")
        body = [
          <Text key="h" color="permission">
            #{" "}
          </Text>,
          <Text key="t" bold>
            {rowText(row)}
          </Text>,
        ];
      else if (row.kind === "comment")
        body = (
          <Text italic color="inactive">
            {rowText(row)}
          </Text>
        );
      else {
        const tokens = row.tokens.map(span);
        body = row.marker
          ? [
              <Text key="m" color="inactive">
                {row.marker + " "}
              </Text>,
              ...tokens,
            ]
          : tokens;
      }
      return (
        <Text key={String(i)} mono>
          <Text color="subtle">{guides}</Text>
          {body}
        </Text>
      );
    };

    return (
      <Box flexDirection="column">
        {parts.map((part, pi) =>
          part.kind === "markdown" ? (
            <Markdown key={`md${pi}`} text={part.text} />
          ) : (
            <Box
              key={`p${pi}`}
              flexDirection="column"
              marginBottom={pi < parts.length - 1 ? 1 : 0}
            >
              {reshape(part.text, width, totalBlocks).map(drawRow)}
            </Box>
          ),
        )}
      </Box>
    );
  });
};
