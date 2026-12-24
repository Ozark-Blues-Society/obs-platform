// The Sanity CLI's settings (`pnpm exec sanity ...`). Its `documents` commands stop with "No CLI
// config found" without this file. It names no project or dataset on purpose: each command says
// which ones it's for with --project and --dataset, so none reaches the live content by default
// (docs/launch/starter-content.md).
import { defineCliConfig } from "sanity/cli";

export default defineCliConfig({});
