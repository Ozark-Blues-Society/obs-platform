// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CsvError, decodeCsv, parseCsv, parseCsvRows } from "./csv.mts";

describe("parseCsvRows", () => {
  it("splits fields on commas and rows on CRLF, LF or CR", () => {
    expect(parseCsvRows("a,b\r\nc,d\ne,f\rg,h")).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
      ["g", "h"],
    ]);
  });

  it("keeps commas, line breaks and doubled quotes inside a quoted field", () => {
    expect(parseCsvRows('"Smith, Jo","line one\r\nline two","say ""hi"""\n')).toEqual([
      ["Smith, Jo", "line one\r\nline two", 'say "hi"'],
    ]);
  });

  it("keeps empty fields, a quoted empty field and a trailing empty field", () => {
    expect(parseCsvRows('a,,""\n,b,\n')).toEqual([
      ["a", "", ""],
      ["", "b", ""],
    ]);
  });

  it("drops a byte order mark and a final line break, but not a last row without one", () => {
    expect(parseCsvRows("﻿a,b\r\n")).toEqual([["a", "b"]]);
    expect(parseCsvRows("a,b\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("keeps a quote inside an unquoted field as it is", () => {
    expect(parseCsvRows('5" speaker,x\n')).toEqual([['5" speaker', "x"]]);
  });

  it("refuses a quoted field that never closes, naming its row", () => {
    expect(() => parseCsvRows('a,b\nc,"never closed\nd,e\n')).toThrow(
      new CsvError("Row 2 opens a quoted field that never closes."),
    );
  });
});

describe("parseCsv", () => {
  it("numbers rows as a spreadsheet does, blank rows counted but left out", () => {
    const table = parseCsv('Email,Name\nx@example.com,"Two\nlines"\n\n , \ny@example.com,Y\n');
    expect(table.header).toEqual(["Email", "Name"]);
    expect(table.rows).toEqual([
      { row: 2, cells: ["x@example.com", "Two\nlines"] },
      { row: 5, cells: ["y@example.com", "Y"] },
    ]);
  });

  it("refuses a file without a header", () => {
    expect(() => parseCsv("")).toThrow(new CsvError("The file has no header row."));
    expect(() => parseCsv("\n\nEmail\n")).toThrow(CsvError);
  });
});

describe("decodeCsv", () => {
  it("reads UTF-8, byte order mark or not", () => {
    const text = "First Name\nJosé\n";
    const bytes = new TextEncoder().encode(text);
    expect(decodeCsv(bytes)).toBe(text);
    expect(decodeCsv(Uint8Array.from([0xef, 0xbb, 0xbf, ...bytes]))).toBe(text);
  });

  it("refuses another encoding, which would garble accented letters in names", () => {
    // "José" as Windows-1252 writes it: é is the one byte 0xE9.
    const bytes = Uint8Array.from([...new TextEncoder().encode("First Name\nJos"), 0xe9, 0x0a]);
    expect(() => decodeCsv(bytes)).toThrow(CsvError);
    expect(() => decodeCsv(bytes)).toThrow(/^The file isn't UTF-8 text/);
  });
});
