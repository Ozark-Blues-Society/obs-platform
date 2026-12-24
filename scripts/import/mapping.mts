/**
 * The mapping config: which column of the ClubExpress export holds what, how its dates are
 * written, and which ClubExpress member type is which membership level. The default is
 * clubexpress-mapping.json, next to this file; a copy with other column names can be passed
 * with --mapping (docs/clubexpress-import.md).
 */
import { z } from "zod";
import { MEMBERSHIP_LEVELS, type MembershipLevel } from "../../sanity/schemas/options.ts";

const LEVELS = MEMBERSHIP_LEVELS.map((level) => level.value) as [
  MembershipLevel,
  ...MembershipLevel[],
];

export const DATE_FORMATS = ["MM/DD/YYYY", "DD/MM/YYYY", "YYYY-MM-DD"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

/** What the importer can take from a row, and whether a row needs it. */
export const FIELDS = {
  memberNumber: { required: false, label: "ClubExpress member number" },
  firstName: { required: false, label: "first name" },
  lastName: { required: false, label: "last name" },
  email: { required: true, label: "email address" },
  phone: { required: false, label: "phone" },
  memberType: { required: true, label: "member type" },
  household: { required: false, label: "primary or secondary household member" },
  expiresOn: { required: true, label: "expiration date" },
  joinedOn: { required: false, label: "date joined" },
  autoRenew: { required: false, label: "automatic renewal" },
} as const;
export type Field = keyof typeof FIELDS;

const columnName = z.string().trim().min(1, "a column name can't be blank");

// Strict objects: a misspelled key ("colums", "expiresOM") is an error, not a column quietly left
// out. There is deliberately no field for ClubExpress's notes: a member can read their own
// profile's notes, so staff notes never go there.
const mappingSchema = z.strictObject({
  $comment: z.string().optional(),
  columns: z.strictObject({
    memberNumber: columnName.optional(),
    firstName: columnName.optional(),
    lastName: columnName.optional(),
    email: columnName,
    // The first of these columns with a usable number wins (home, cell, work...).
    phone: z.union([columnName, z.array(columnName).min(1).max(5)]).optional(),
    memberType: columnName,
    // ClubExpress calls this column "level". It isn't the membership level, which `levels` gives.
    household: columnName.optional(),
    expiresOn: columnName,
    joinedOn: columnName.optional(),
    autoRenew: columnName.optional(),
  }),
  dateFormat: z.enum(DATE_FORMATS),
  // ClubExpress member type (as the export writes it) → membership level, or null while nobody has
  // decided it: that type's members aren't imported.
  levels: z
    .record(columnName, z.enum(LEVELS).nullable())
    .refine((levels) => Object.keys(levels).length > 0, "map at least one member type"),
  // The values in the automatic-renewal column that mean yes. Anything else means no.
  yes: z.array(z.string().trim().min(1)).default(["Yes", "Y", "True", "1"]),
});

export type Mapping = z.infer<typeof mappingSchema>;

export class MappingError extends Error {}

/** Reads a mapping config. Throws MappingError saying what's wrong with it. */
export function parseMapping(json: string): Mapping {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (cause) {
    throw new MappingError(`The mapping config isn't valid JSON: ${(cause as Error).message}`);
  }
  const result = mappingSchema.safeParse(value);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join(".") || "(top)"}: ${issue.message}`,
    );
    throw new MappingError(`The mapping config has problems:\n  ${problems.join("\n  ")}`);
  }
  return result.data;
}

/** A column or member type name as the file and the config are compared: case and spacing aside. */
export const sameName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

export interface ResolvedColumns {
  /** Where each field's column is in a row. Phone may have several, in the config's order. */
  index: Partial<Record<Exclude<Field, "phone">, number>> & { phone: number[] };
  /** The file's columns the import reads, in the file's order. */
  read: string[];
  /** Mapped columns the file doesn't have. A required one stops the import. */
  missing: { field: Field; column: string }[];
  /** The file's columns the config doesn't use: nothing in them is imported. */
  unmapped: string[];
  /** Column names the file has more than once, which the config can't tell apart. */
  duplicated: string[];
}

/** Finds the config's columns in the file's header. */
export function resolveColumns(header: readonly string[], mapping: Mapping): ResolvedColumns {
  const positions = new Map<string, number[]>();
  header.forEach((name, i) => {
    const key = sameName(name);
    if (key) positions.set(key, [...(positions.get(key) ?? []), i]);
  });

  const resolved: ResolvedColumns = {
    index: { phone: [] },
    read: [],
    missing: [],
    unmapped: [],
    duplicated: [],
  };
  const used = new Set<string>();
  for (const field of Object.keys(FIELDS) as Field[]) {
    const configured = mapping.columns[field];
    if (configured === undefined) continue;
    for (const column of Array.isArray(configured) ? configured : [configured]) {
      const key = sameName(column);
      used.add(key);
      const at = positions.get(key);
      if (!at) {
        resolved.missing.push({ field, column });
        continue;
      }
      if (at.length > 1) resolved.duplicated.push(column);
      if (field === "phone") resolved.index.phone.push(at[0]);
      else resolved.index[field] = at[0];
    }
  }
  resolved.read = header.filter((name) => used.has(sameName(name)));
  resolved.unmapped = header.filter((name) => sameName(name) && !used.has(sameName(name)));
  return resolved;
}
