/**
 * The ClubExpress import's command (clubexpress.mts runs it): reads the export and the mapping,
 * prints the report, and with --write imports. docs/clubexpress-import.md says how to use it.
 */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CsvError, decodeCsv, parseCsv } from "./csv.mts";
import { MappingError, parseMapping } from "./mapping.mts";
import { planImport } from "./plan.mts";
import { formatReport } from "./report.mts";
import { runImport, type ImportStore } from "./run.mts";
import { supabaseImportStore } from "./supabase-store.mts";

export const DEFAULT_MAPPING = fileURLToPath(
  new URL("./clubexpress-mapping.json", import.meta.url),
);

const USAGE = `Usage: pnpm import:clubexpress <export.csv> [--mapping <config.json>] [--write] [--allow-host <host>]

Without --write it's a dry run: it checks the export and reports what an import would do, and
writes nothing. docs/clubexpress-import.md explains the report and when to use --write.`;

/** Hosts of a Supabase stack on this computer (supabase start). */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export interface CliOptions {
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  print: (text: string) => void;
  now?: Date;
  /** For the tests: the store to use instead of the Supabase project in the environment. */
  store?: (url: string, secretKey: string) => ImportStore;
}

/** Runs the command. Returns its exit code: 0 done, 1 something to fix, 2 wrong arguments. */
export async function runCli({
  argv,
  env,
  print,
  now = new Date(),
  store = supabaseImportStore,
}: CliOptions): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        mapping: { type: "string" },
        write: { type: "boolean", default: false },
        "allow-host": { type: "string" },
        help: { type: "boolean", default: false },
      },
    });
  } catch (cause) {
    print(`${(cause as Error).message}\n\n${USAGE}\n`);
    return 2;
  }
  const { values, positionals } = args;
  if (values.help) {
    print(`${USAGE}\n`);
    return 0;
  }
  if (positionals.length !== 1) {
    print(`${USAGE}\n`);
    return 2;
  }
  const [file] = positionals;
  const mappingFile = values.mapping ?? DEFAULT_MAPPING;
  const mappingName = values.mapping ?? `${relative(process.cwd(), DEFAULT_MAPPING)} (the default)`;
  const write = values.write;

  let plan;
  let rowCount;
  try {
    const mapping = parseMapping(readFileSync(mappingFile, "utf8"));
    const table = parseCsv(decodeCsv(readFileSync(file)));
    rowCount = table.rows.length;
    plan = planImport(table, mapping, now);
  } catch (cause) {
    if (cause instanceof MappingError || cause instanceof CsvError) {
      print(`${cause.message}\n`);
      return 1;
    }
    const { code, message } = cause as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "EISDIR" || code === "EACCES") {
      print(`${message}\n`);
      return 1;
    }
    throw cause;
  }

  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim() || undefined;
  const secretKey = env.SUPABASE_SECRET_KEY?.trim() || undefined;
  if (write && (!url || !secretKey)) {
    print("--write needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY set.\n");
    return 1;
  }
  if (url && secretKey) {
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      print(`NEXT_PUBLIC_SUPABASE_URL isn't an address: ${url}\n`);
      return 1;
    }
    // Reading or writing a real project's members is a human step (backlog G-2): the person
    // running it names the project's host, so a leftover setting can't send it there.
    if (!LOCAL_HOSTS.has(host) && values["allow-host"] !== host) {
      print(
        `NEXT_PUBLIC_SUPABASE_URL is ${host}, not a Supabase stack on this computer. Importing the ` +
          `real member export is a step only Parker approves (backlog G-2). To use that project, ` +
          `pass --allow-host ${host}.\n`,
      );
      return 1;
    }
  }

  const report = { plan, rowCount, file, mapping: mappingName, write };
  if (plan.blocked || !url || !secretKey) {
    print(formatReport(report));
    return plan.blocked ? 1 : 0;
  }

  if (write) print(`Importing ${plan.members.length} members...\n`);
  const results = await runImport(plan.members, store(url, secretKey), { write });
  print(formatReport({ ...report, results }));
  return results.some((result) => result.outcome === "failed") ? 1 : 0;
}
