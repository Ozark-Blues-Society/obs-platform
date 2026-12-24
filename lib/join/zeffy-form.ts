// The Society's forms on Zeffy (decision 0007): which addresses Site settings accepts for them, the
// address the Join page links to for the membership form (backlog M-4), and the address the Donate
// page embeds for the donation form (backlog P-6). The Studio's checks on those fields
// (sanity/schemas/validation.ts) use the same rules, so editors can only save an address the pages
// can use. No server code, so the Studio, pages and tests share it.
//
// Zeffy's form addresses are www.zeffy.com/<language>/<form type>/<form name> (a membership form is
// a ticketing form; its levels are its rates), and an embed's is www.zeffy.com/embed/<form
// type>/<form name>. The pages build both from those parts, never copying the editor's text, so
// they can only ever lead to a form on Zeffy.

export type ZeffyForm = {
  /** The form's page on Zeffy, where the Join buttons go. */
  url: string;
  /** The form as Zeffy embeds it in another site's page, in a frame (the Donate page's). */
  embedUrl: string;
};

const LANGUAGE = /^[a-z]{2}-[A-Za-z]{2}$/;
const FORM_TYPE = /^[a-z]+(?:-[a-z]+)*$/;
const FORM_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,198}[A-Za-z0-9])?$/;

/**
 * The form a Zeffy link points to, or null if it isn't one: the https address of a form on
 * zeffy.com, as Zeffy's Share button gives it (https://www.zeffy.com/en-US/ticketing/<form name>),
 * or its embed address (https://www.zeffy.com/embed/ticketing/<form name>). Anything after the form
 * name, such as tracking parameters, is left off. The embed's address has no language in it, as in
 * the code Zeffy's Share button gives, so Zeffy shows the form in its default language.
 */
export function zeffyForm(link: string): ZeffyForm | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (url.hostname !== "www.zeffy.com" && url.hostname !== "zeffy.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 3) return null;
  const [first, type, name] = parts as [string, string, string];
  if (first !== "embed" && !LANGUAGE.test(first)) return null;
  if (!FORM_TYPE.test(type) || type === "embed" || !FORM_NAME.test(name)) return null;
  const language = first === "embed" ? "en-US" : first;
  return {
    url: `https://www.zeffy.com/${language}/${type}/${name}`,
    embedUrl: `https://www.zeffy.com/embed/${type}/${name}`,
  };
}
