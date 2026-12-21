import Link from "next/link";
import type { TableColumn } from "@/components/ui/table";

/**
 * A row of a table typed in the Studio: one string per column, and the page its first cell links
 * to, if it has one (a venue in the venue directory, say).
 */
export type StringRow = { key: string; cells: readonly string[]; href?: string };

/** Table columns for rows of strings. The first column names each row, linked to its page. */
export function stringColumns(headers: readonly string[]): TableColumn<StringRow>[] {
  return headers.map((header, index) => ({
    key: String(index),
    header,
    cell: (row) =>
      index === 0 && row.href ? <Link href={row.href}>{row.cells[index]}</Link> : row.cells[index],
    rowHeader: index === 0,
  }));
}

/** Rows of strings, keyed by their position. `links` holds each row's page, if it has one. */
export function stringRows(
  rows: readonly (readonly string[])[],
  links?: readonly (string | undefined)[],
): StringRow[] {
  return rows.map((cells, index) => {
    const href = links?.[index];
    return { key: String(index), cells, ...(href && { href }) };
  });
}
