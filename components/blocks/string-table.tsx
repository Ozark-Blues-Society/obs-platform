import Link from "next/link";
import type { TableColumn } from "@/components/ui/table";

/**
 * A row of a table typed in the Studio: one string per column, and the page its first cell links
 * to, if it has one (a venue in the venue directory, say).
 */
export type StringRow = { key: string; cells: readonly string[]; href?: string };

/**
 * Table columns for rows of strings. The first column names each row, linked to its page. The text
 * in the columns headed `oneLine` never breaks onto a second line.
 */
export function stringColumns(
  headers: readonly string[],
  oneLine: readonly string[] = [],
): TableColumn<StringRow>[] {
  return headers.map((header, index) => ({
    key: String(index),
    header,
    cell: ({ cells, href }) => {
      const text = cells[index];
      if (index === 0 && href) return <Link href={href}>{text}</Link>;
      return oneLine.includes(header) ? <span className="whitespace-nowrap">{text}</span> : text;
    },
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
