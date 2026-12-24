import { connection } from "next/server";
import { publicEnv } from "@/lib/env/public";
import { PLACEHOLDER_SANITY_PROJECT_ID, type ServerEnv, type ServerKey } from "@/lib/env/schema";
import { serverEnv } from "@/lib/env/server";
import { welcomesSearchEngines } from "@/lib/site/search-engines";
import { readSupabaseConfig } from "@/lib/supabase/config";

// Which outside services this deploy is set up for, and whether it lets search engines in, so
// whoever sets the variables in Netlify (decision 0027) can check that the deploy sees them: GET
// /api/health answers true or false for each, never a value, part of one or its length. Anyone may
// ask. Netlify applies a changed variable only at the next deploy.
//
// True means the variable is set to a value the site accepts (lib/env/schema.ts). A malformed one
// counts as false here rather than failing the answer, though it stops the build anyway.

/** The answer: one true or false per service setting, nothing else. */
interface Health {
  /** RESEND_API_KEY: the site's own emails go through Resend. */
  resend: boolean;
  /** EMAIL_FROM, unless it's at resend.dev, as Resend's test sender onboarding@resend.dev is. */
  emailFrom: boolean;
  /** NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: sign-in, member data. */
  supabase: boolean;
  /** SUPABASE_SECRET_KEY: the daily jobs, classifieds, payments and sign-in limits. */
  supabaseSecretKey: boolean;
  /** NEXT_PUBLIC_SANITY_PROJECT_ID, other than the placeholder: the site's content. */
  sanity: boolean;
  /** SANITY_API_READ_TOKEN: reads the private dataset. */
  sanityReadToken: boolean;
  /** SANITY_API_WRITE_TOKEN: saves members' gigs as drafts. */
  sanityWriteToken: boolean;
  /** ZEFFY_API_KEY: Zeffy's API. */
  zeffy: boolean;
  /** ZEFFY_WEBHOOK_SECRET: the payment webhook. */
  zeffyWebhookSecret: boolean;
  /** MAILERLITE_API_KEY: newsletter signup and the member groups. */
  mailerlite: boolean;
  /**
   * robots.txt lets search engines in: ALLOW_SEARCH_ENGINES is on, in a production deploy built
   * with SITE_URL. Unlike the others, it's as the site was built, as robots.txt is.
   */
  searchEngines: boolean;
}

const HEADERS = {
  // Always this deploy's settings as they are now: no browser or CDN keeps a copy.
  "Cache-Control": "no-store",
};

export async function GET(): Promise<Response> {
  // Answer each request as it comes: Cache Components would otherwise build the answer once, with
  // the settings the build had, and serve that copy from then on, Cache-Control or not.
  await connection();
  const emailFrom = serverValue("EMAIL_FROM");
  const health: Health = {
    resend: isSet("RESEND_API_KEY"),
    emailFrom: emailFrom !== undefined && !emailFrom.toLowerCase().endsWith("@resend.dev"),
    supabase: accepted(() => readSupabaseConfig() !== null),
    supabaseSecretKey: isSet("SUPABASE_SECRET_KEY"),
    sanity: accepted(
      () =>
        publicEnv("NEXT_PUBLIC_SANITY_PROJECT_ID").NEXT_PUBLIC_SANITY_PROJECT_ID !==
        PLACEHOLDER_SANITY_PROJECT_ID,
    ),
    sanityReadToken: isSet("SANITY_API_READ_TOKEN"),
    sanityWriteToken: isSet("SANITY_API_WRITE_TOKEN"),
    zeffy: isSet("ZEFFY_API_KEY"),
    zeffyWebhookSecret: isSet("ZEFFY_WEBHOOK_SECRET"),
    mailerlite: isSet("MAILERLITE_API_KEY"),
    searchEngines: welcomesSearchEngines(),
  };
  return Response.json(health, { headers: HEADERS });
}

/** A server-only variable's value, or undefined when it's unset or the site refuses it. */
function serverValue<K extends ServerKey>(key: K): ServerEnv[K] | undefined {
  try {
    return serverEnv(key)[key];
  } catch {
    // An EnvError: the value is malformed. Its message names the variable, but isn't needed here.
    return undefined;
  }
}

function isSet(key: ServerKey): boolean {
  return serverValue(key) !== undefined;
}

/** The check's answer, or false when the site refuses one of the values it reads. */
function accepted(check: () => boolean): boolean {
  try {
    return check();
  } catch {
    return false;
  }
}
