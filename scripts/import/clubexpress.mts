/**
 * The ClubExpress import (backlog G-1): `pnpm import:clubexpress <export.csv>`, a dry run, then
 * the same with --write. See docs/clubexpress-import.md. Node runs these TypeScript modules
 * directly (type stripping): hence the .mts files and the extensions in the imports.
 */
import { runCli } from "./cli.mts";

process.exitCode = await runCli({
  argv: process.argv.slice(2),
  env: process.env,
  print: (text) => process.stdout.write(text),
});
