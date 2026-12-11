/**
 * A CSV file as ClubExpress, Excel and Google Sheets write it (RFC 4180): fields separated by
 * commas, rows by line breaks (CRLF or LF), and a field in double quotes may hold commas, line
 * breaks and doubled quotes (""). The first row is the header.
 */

export interface CsvRow {
  /**
   * The row's number as a spreadsheet shows it: the header is row 1, so the first member is row 2.
   * A field with a line break in it still makes one row.
   */
  row: number;
  cells: string[];
}

export interface CsvTable {
  header: string[];
  /** Every row after the header but the blank ones, which keep their place in the numbering. */
  rows: CsvRow[];
}

export class CsvError extends Error {}

const BOM = "﻿";

/** Splits CSV text into rows of fields. Throws CsvError for a quote that never closes. */
export function parseCsvRows(text: string): string[][] {
  const input = text.startsWith(BOM) ? text.slice(BOM.length) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let quoteRow = 0;
  let i = 0;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  while (i < input.length) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        field += char;
      }
      i += 1;
      continue;
    }
    if (char === '"' && field === "") {
      quoted = true;
      quoteRow = rows.length + 1;
    } else if (char === ",") {
      endField();
    } else if (char === "\r" || char === "\n") {
      endRow();
      if (char === "\r" && input[i + 1] === "\n") i += 1;
    } else {
      // A quote inside an unquoted field is kept as it is, as spreadsheets do.
      field += char;
    }
    i += 1;
  }
  if (quoted) {
    throw new CsvError(`Row ${quoteRow} opens a quoted field that never closes.`);
  }
  // The last row, unless the text ended with a line break.
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

const isBlank = (cells: readonly string[]) => cells.every((cell) => cell.trim() === "");

/** The header and the rows of a CSV file. Throws CsvError when it has no header. */
export function parseCsv(text: string): CsvTable {
  const [header, ...rest] = parseCsvRows(text);
  if (!header || isBlank(header)) throw new CsvError("The file has no header row.");
  const rows = rest
    .map((cells, index) => ({ row: index + 2, cells }))
    .filter((each) => !isBlank(each.cells));
  return { header, rows };
}
