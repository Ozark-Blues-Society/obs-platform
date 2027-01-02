// The emails' copy of the design tokens (backlog D-1, docs/design/tokens.md). Email clients can't
// read the site's CSS variables, so the templates use these literal values instead.
// theme.test.ts fails when a color here no longer matches its token in app/globals.css, so a brand
// change shows up here too.

/** Token colors, named like the tokens in app/globals.css (camelCase for kebab-case). */
export const colors = {
  primaryDark: "#111743",
  accent: "#f3c443",
  canvas: "#111743",
  surface: "#1f2962",
  white: "#ffffff",
  ink: "#eef1fc",
  link: "#c9d4ff",
  muted: "#b5bfe3",
  line: "#37427e",
} as const;

/**
 * Font stacks. Most email clients don't load web fonts, and loading them from Google would tell
 * Google who opened the email, so the brand fonts are used only where they're installed; Georgia
 * and Arial stand in for them elsewhere.
 */
export const fonts = {
  serif: 'Besley, Georgia, "Times New Roman", serif',
  sans: "Figtree, Arial, Helvetica, sans-serif",
} as const;
