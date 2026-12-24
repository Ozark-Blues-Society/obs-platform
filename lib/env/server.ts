// The server-only environment variables, checked by lib/env/schema.ts. They include the secrets,
// so this module is server-only: importing it into browser code fails the build.
import "server-only";
import { parseServerEnv, type ServerEnv, type ServerKey } from "./schema.ts";

/**
 * The given server-only variables (all of them when none is named), checked. Name just the ones
 * the calling code uses, so a mistake in another variable doesn't stop it. Throws an EnvError.
 */
export function serverEnv<K extends ServerKey = ServerKey>(...keys: K[]): Pick<ServerEnv, K> {
  return parseServerEnv(process.env, keys);
}

/**
 * What next.config.ts wrote into the build (its `env`), so every render of this build agrees:
 * - deployContext: Netlify's CONTEXT ("production" for the main branch, "branch-deploy" for
 *   develop) or Vercel's VERCEL_ENV, or "" for a build on this machine. Netlify sets CONTEXT only
 *   while it builds, not for the functions that render pages.
 * - siteOrigin: SITE_URL's origin when the site was built, or "".
 * - searchEnginesAllowed: whether ALLOW_SEARCH_ENGINES was "true" when the site was built.
 * Nobody sets these three, so they aren't in the schema.
 */
export function buildInfo(): {
  deployContext: string;
  siteOrigin: string;
  searchEnginesAllowed: boolean;
} {
  // Spelled out in full, so the build can replace them with their values.
  return {
    deployContext: process.env.DEPLOY_CONTEXT ?? "",
    siteOrigin: process.env.SITE_ORIGIN ?? "",
    searchEnginesAllowed: process.env.SEARCH_ENGINES_ALLOWED === "true",
  };
}
