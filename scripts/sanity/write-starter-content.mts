/**
 * `pnpm content:starter`: writes the starter content (./starter-content.mts) to a file for
 * `sanity datasets import`. docs/launch/starter-content.md has the whole procedure. It only writes
 * the file: it needs no Sanity token and never talks to Sanity. Exit code 0 when the file was
 * written, 1 otherwise.
 */
import { writeFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { zeffyForm } from "../../lib/join/zeffy-form.ts";
import { importFile, starterDocuments } from "./starter-content.mts";

/** Git ignores this file (./.gitignore): it holds the two values kept out of the repository. */
const DEFAULT_FILE = fileURLToPath(new URL("./starter-content.ndjson", import.meta.url));

const USAGE =
  "Usage: pnpm content:starter --email <the Society's email> --membership-form <its Zeffy " +
  "membership form's Share address> [--out <file>]\nSee docs/launch/starter-content.md.";

function fail(message: string): never {
  console.error(`${message} Nothing was written.\n\n${USAGE}`);
  process.exit(1);
}

let values: { email?: string; "membership-form"?: string; out?: string };
try {
  ({ values } = parseArgs({
    options: {
      email: { type: "string" },
      "membership-form": { type: "string" },
      out: { type: "string" },
    },
  }));
} catch (error) {
  fail(`${(error as Error).message}.`);
}

const email = values.email?.trim() ?? "";
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  fail("--email needs the Society's email address.");
}
const form = zeffyForm(values["membership-form"] ?? "");
if (!form) {
  fail(
    "--membership-form needs the form's address from its Share button in Zeffy, like " +
      "https://www.zeffy.com/en-US/ticketing/your-form-name.",
  );
}

const documents = starterDocuments({ email, membershipFormUrl: form.url });
const file = values.out ?? DEFAULT_FILE;
writeFileSync(file, importFile(documents));
console.log(
  `Wrote ${documents.length} documents to ${relative(process.cwd(), file)}: Site settings and ` +
    `${documents.length - 1} samples. Next, import them: docs/launch/starter-content.md.`,
);
