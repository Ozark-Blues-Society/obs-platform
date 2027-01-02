// The calendar's search (decision 0041): it looks for each word someone types in an event's title,
// its category, its venue's name and the venue's address, which has the town. It runs on the events
// the viewer already has. A members-only event comes without its venue for a viewer who may not see
// it (./load.ts), so searching for a place never tells them that one is there.
import type { EventOccurrence } from "./load";

/**
 * Text as the search compares it: lowercase words without accents, one space apart. Apostrophes and
 * periods go without leaving a space, so "moranos" finds "Morano’s" (phones type a curly one) and
 * "bb king" finds "B.B. King". An "&" on its own is "and"; "R&B" stays one word, or it would find
 * every "band". A preview's edit markers become spaces, like any other punctuation.
 */
function plain(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\p{M}'‘’.]+/gu, "")
    .toLowerCase()
    .replace(/(^|\s)&(?=\s|$)/g, "$1and")
    .replace(/[^\p{L}\p{N}&]+/gu, " ")
    .trim();
}

/** The words to look for in what someone typed: none in "?" or a blank. */
export function searchWords(query: string): string[] {
  const text = plain(query);
  return text ? text.split(" ") : [];
}

/** Whether an event has every word, anywhere in it: "fest" finds "Bluesfest". */
export function matchesSearch(
  event: Pick<EventOccurrence, "title" | "categoryTitle" | "venue" | "address">,
  words: readonly string[],
): boolean {
  const { title, categoryTitle, venue, address } = event;
  const text = plain([title, categoryTitle, venue, address].filter(Boolean).join(" "));
  return words.every((word) => text.includes(word));
}
