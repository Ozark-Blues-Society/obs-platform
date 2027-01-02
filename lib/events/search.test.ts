import { describe, expect, it } from "vitest";
import { matchesSearch, searchWords } from "./search";

const revue = {
  title: "Winter Blues Revue",
  categoryTitle: "Concert",
  venue: "Morano’s Supper Club",
  address: "20 Spring Street, Eureka Springs, AR",
};
const titled = (title: string) => ({ title, categoryTitle: null, venue: null, address: null });
const finds = (query: string, event: Parameters<typeof matchesSearch>[0] = revue) =>
  matchesSearch(event, searchWords(query));

describe("the calendar's search", () => {
  it("looks in the title, the category, the venue and the venue's address", () => {
    for (const query of ["winter", "CONCERT", "supper club", "eureka springs", "spring street"]) {
      expect(finds(query), query).toBe(true);
    }
    expect(finds("fayetteville")).toBe(false);
  });

  it("needs every word, wherever each one is", () => {
    expect(finds("eureka blues")).toBe(true);
    expect(finds("eureka jam")).toBe(false);
  });

  it("reads past capitals, accents, apostrophes and other punctuation", () => {
    for (const query of ["moranos", "Morano's", "morano’s", "springs,  ar"]) {
      expect(finds(query), query).toBe(true);
    }
    expect(finds("cafe", titled("Café Blues"))).toBe(true);
    expect(finds("bb king", titled("B.B. King Tribute"))).toBe(true);
    expect(finds("b.b.", titled("BB King Tribute"))).toBe(true);
  });

  it("reads & as and, but keeps R&B one word", () => {
    expect(finds("ruth and the", titled("Sister Ruth & the Backbeat"))).toBe(true);
    expect(finds("ruth &", titled("Sister Ruth and the Backbeat"))).toBe(true);
    expect(finds("r&b", titled("R&B Night"))).toBe(true);
    expect(finds("r&b", titled("Riverbend Blues Band"))).toBe(false);
  });

  it("finds everything when there is no word to look for", () => {
    expect(searchWords(" ?! ")).toEqual([]);
    expect(matchesSearch(titled("Anything"), [])).toBe(true);
  });

  it("can't find a locked event by its place, which it comes without", () => {
    const locked = { ...revue, venue: null, address: null };
    expect(finds("winter", locked)).toBe(true);
    expect(finds("eureka", locked)).toBe(false);
  });

  it("reads past a preview's edit markers", () => {
    // next-sanity writes them after the text, in characters with no width.
    const marker = String.fromCharCode(0x200b, 0x200c, 0x200d, 0xfeff).repeat(2);
    const event = { ...revue, venue: `The Tap${marker}`, address: `8 Main Street${marker}` };
    expect(finds("tap 8", event)).toBe(true);
  });
});
