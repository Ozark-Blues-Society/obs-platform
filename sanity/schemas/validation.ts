// Custom validation rules for the Content Studio. Each returns true when the value is fine, or a
// message for the editor that says what to change. Unit tests: validation.test.ts.
import {
  getPublishedId,
  type ArrayRule,
  type CustomValidatorResult,
  type SlugValue,
  type ValidationContext,
} from "sanity";
import { payPalLink } from "@/lib/donate/paypal-link";
import { zeffyForm } from "@/lib/join/zeffy-form";
import { isFileId } from "@/lib/members/files";
import { videoEmbed, type VideoProvider } from "@/lib/pages/video";
import { dateInSocietyTimeZone } from "@/lib/society-time";
import { isZeffyId } from "@/lib/zeffy/ids";
import { isOnZeffy, isTicketSaleUrl } from "@/lib/zeffy/ticket-sale-link";
import { apiVersion } from "@/sanity/env";
import { MEMBERSHIP_LEVELS, optionTitle, RETIRED_LEVELS } from "./options";

export type RuleResult = true | string;

// The Society's calendar date of an instant (lib/society-time.ts), for the rules below and tests.
export { dateInSocietyTimeZone };

/** "2026-11-26" → "November 26, 2026". */
function longDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${isoDate}T12:00:00Z`),
  );
}

function listOf(items: string[]): string {
  return items.length <= 1
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** A repeating event's last date: needed, and after the first date (in Central Time). */
export function recurrenceUntilRule(
  until: string | undefined,
  context: ValidationContext,
): RuleResult {
  const frequency = (context.parent as { frequency?: string } | undefined)?.frequency;
  if (!frequency || frequency === "none") return true;
  if (!until) return "Choose the last date it repeats on.";
  const start = (context.document as { start?: unknown } | undefined)?.start;
  const startDate = typeof start === "string" ? dateInSocietyTimeZone(start) : undefined;
  if (startDate && until <= startDate) {
    return `The last date must be after the first date (${longDate(startDate)}).`;
  }
  return true;
}

/**
 * "Only some membership levels" needs at least one level ticked. A rule for the whole "Who can see
 * this?" field, as the rules of its list of levels don't run while the list is empty.
 */
export function visibilityLevelsRule(
  visibility: { audience?: string; levels?: string[] } | undefined,
): CustomValidatorResult {
  if (visibility?.audience !== "levels" || visibility.levels?.length) return true;
  return {
    message: "Tick at least one membership level, or choose who can see this above.",
    path: ["levels"],
  };
}

/**
 * The rules of a list of membership levels. skip() leaves out Sanity's own check that every value
 * has a tick box: it's an error, so an editor couldn't publish any change to something saved for
 * Band or Business before decision 0041, even where the list is hidden. Those get a warning.
 */
export function levelListRules(rule: ArrayRule<unknown[]>, { required = false } = {}) {
  const levels = rule.skip().unique().custom(knownLevelsRule);
  return [
    required ? levels.required().min(1) : levels,
    rule.skip().custom(retiredLevelsRule).warning(),
  ];
}

const TICK_AGAIN =
  "Tick the levels again. If the ticks already look right, untick one and tick it again.";

/** Every value is a level the Society has, or had before decision 0041. */
export function knownLevelsRule(levels: string[] | undefined): RuleResult {
  const known: string[] = [...MEMBERSHIP_LEVELS, ...RETIRED_LEVELS].map(({ value }) => value);
  const unknown = (levels ?? []).filter((level) => !known.includes(level));
  return unknown.length === 0 || `Not a membership level: ${unknown.join(", ")}. ${TICK_AGAIN}`;
}

/**
 * A warning, not an error: the site counts Band as Artist and Business as Sponsor
 * (sanity/content/stored-levels.ts), so nothing breaks, but they have no tick box, so the ticks
 * don't show everyone who can see it. Changing any tick drops the old names.
 */
export function retiredLevelsRule(
  levels: string[] | undefined,
  context: ValidationContext,
): RuleResult {
  // Hidden, and without meaning, while everyone or every member can see the item.
  const audience = (context.parent as { audience?: string } | undefined)?.audience;
  if (audience && audience !== "levels") return true;
  const old = RETIRED_LEVELS.filter(({ value }) => levels?.includes(value));
  if (old.length === 0) return true;
  const names = old.map(
    ({ title, now }) => `${title} (counts as ${optionTitle(MEMBERSHIP_LEVELS, now)})`,
  );
  return `This was saved for a level the Society no longer has: ${listOf(names)}. ${TICK_AGAIN}`;
}

/** Whether a Directory entry's Notes have Other ticked, which has a text box of its own. */
export function otherIsTicked(entry: unknown): boolean {
  const features = (entry as { features?: unknown } | undefined)?.features;
  return Array.isArray(features) && features.includes("other");
}

/** Other, once ticked, needs its text. */
export function otherNoteRule(note: string | undefined, context: ValidationContext): RuleResult {
  if (!otherIsTicked(context.parent) || note?.trim()) return true;
  return "Say what Other stands for, or untick it.";
}

/**
 * A warning, not an error: the website shows the text only while Other is ticked. Entries written
 * before the tick boxes (decision 0041) have text and no ticks.
 */
export function untickedNoteRule(note: string | undefined, context: ValidationContext): RuleResult {
  if (!note?.trim() || otherIsTicked(context.parent)) return true;
  return "The website doesn't show this text unless Other is ticked. Tick Other, or clear the box.";
}

/** A members-only file's code, as the website's Members-only files screen shows it. */
export function memberFileCodeRule(code: string | undefined): RuleResult {
  // A missing code is reported by rule.required().
  if (!code || isFileId(code.trim())) return true;
  return "Paste the file's code from the website's Members-only files screen. It looks like 3f2b9c1e-8d4a-4e6f-9b2c-7a1d5e8f0c3b.";
}

/**
 * An event's Zeffy ticket sale: its web address, a full https address. A ticket sale picked from
 * the list always has one. A pasted one can be cleared, which leaves no ticket sale.
 */
export function ticketSaleUrlRule(url: string | undefined, context: ValidationContext): RuleResult {
  const campaignId = (context.parent as { campaignId?: string } | undefined)?.campaignId;
  if (!url) {
    return campaignId
      ? "Remove the ticket sale and pick it from the list again, or paste its web address."
      : true;
  }
  if (isTicketSaleUrl(url)) return true;
  return "Paste the ticket sale's whole web address from Zeffy. It starts with https://.";
}

/**
 * A warning, not an error: every Zeffy ticket sale's page is on zeffy.com, and the event page offers
 * Buy tickets only for one there (lib/zeffy/ticket-sale-link.ts eventTicketSale).
 */
export function ticketSaleOnZeffyRule(url: string | undefined): RuleResult {
  if (!url || !isTicketSaleUrl(url) || isOnZeffy(url)) return true;
  return "This isn't a Zeffy address, so the event page won't offer Buy tickets. Check that you copied the ticket sale's own page on Zeffy: its address starts with https://www.zeffy.com/.";
}

/** The Zeffy campaign code, which picking a ticket sale from the list fills in. */
export function zeffyCampaignIdRule(id: string | undefined): RuleResult {
  if (!id || isZeffyId(id)) return true;
  return "This isn't a Zeffy campaign code. Remove the ticket sale and pick it from the list again.";
}

/** Every uploaded image needs alt text. */
export function imageAltRule(alt: string | undefined, context: ValidationContext): RuleResult {
  const asset = (context.parent as { asset?: unknown } | undefined)?.asset;
  if (!asset || alt?.trim()) return true;
  return "Describe the image for people who can't see it.";
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A web address that works in a URL. Sanity's slug type already rejects one that another document
 * of the same type uses; `reserved` lists addresses that belong to the app's own routes, and
 * `source` is the field Generate makes one from.
 */
export function slugRule(reserved: readonly string[] = [], source: "title" | "name" = "title") {
  return (slug: SlugValue | undefined): RuleResult => {
    const current = slug?.current;
    // A missing web address is reported by rule.required().
    if (!current) return true;
    if (!SLUG_PATTERN.test(current)) {
      return `Use only lowercase letters, numbers and hyphens, like fall-fest-recap. Generate makes one from the ${source}.`;
    }
    if (reserved.includes(current)) {
      return `The website already uses /${current} for something else. Choose a different web address.`;
    }
    return true;
  };
}

/** A link: a page on this site (/events), a web address (https://), mailto: or tel:. */
export function hrefRule(href: string | undefined): RuleResult {
  if (href === undefined || href === "") return true;
  const value = href.trim();
  if (/^\/(?!\/)\S*$/.test(value)) return true;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(value)) return true;
  if (/^tel:\+?[\d\s().-]{7,}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".")) {
      return true;
    }
  } catch {
    // Not a URL: fall through to the message.
  }
  return "Use a web address that starts with https://, a page on this site that starts with / (like /events), or mailto: and an email address.";
}

/** A link object points at exactly one thing: something in the Studio, or a web address. */
export function linkRule(link: { internal?: unknown; href?: string } | undefined): RuleResult {
  if (!link) return true;
  const hasInternal = Boolean(link.internal);
  const hasHref = Boolean(link.href?.trim());
  if (hasInternal && hasHref) return "Choose a page or type a web address, not both.";
  if (!hasInternal && !hasHref) return "Choose a page or type a web address.";
  return true;
}

type TableValue = { source?: string; columns?: string[]; rows?: { cells?: string[] }[] };

/** A table you type needs column headings (the directory table fills its own). */
export function tableColumnsRule(
  columns: string[] | undefined,
  context: ValidationContext,
): RuleResult {
  if ((context.parent as TableValue | undefined)?.source === "directory") return true;
  return columns && columns.length > 0 ? true : "Add at least one column heading.";
}

/** A table you type needs rows, each with one cell per column. */
export function tableRowsRule(rows: TableValue["rows"], context: ValidationContext): RuleResult {
  const table = context.parent as TableValue | undefined;
  if (table?.source === "directory") return true;
  if (!rows || rows.length === 0) return "Add at least one row.";
  const columns = table?.columns?.length ?? 0;
  const index = rows.findIndex((row) => (row.cells?.length ?? 0) !== columns);
  if (index === -1) return true;
  const cells = rows[index].cells?.length ?? 0;
  return `Row ${index + 1} has ${cells} ${cells === 1 ? "cell" : "cells"}, but the table has ${columns} ${columns === 1 ? "column" : "columns"}. Give every row one cell per column.`;
}

export type { VideoProvider } from "@/lib/pages/video";

/**
 * Which player a video link plays in, or null if the site can't embed it. The site embeds the same
 * links (lib/pages/video.ts), so a link the Studio accepts always plays.
 */
export function videoProvider(link: string): VideoProvider | null {
  return videoEmbed(link)?.provider ?? null;
}

export function videoUrlRule(link: string | undefined): RuleResult {
  if (!link || videoProvider(link)) return true;
  return "Paste the link to a YouTube or Vimeo video, or a Bandcamp player link that starts with https://bandcamp.com/EmbeddedPlayer/.";
}

/** The Society's membership form on Zeffy (Site settings), as the Join page can link to it. */
export function zeffyFormRule(link: string | undefined): RuleResult {
  if (!link || zeffyForm(link)) return true;
  return "Paste the form's address from its Share button in Zeffy. It looks like https://www.zeffy.com/en-US/ticketing/your-form-name.";
}

/** The Society's donation form on Zeffy (Site settings), as the Donate page can embed it. */
export function zeffyDonationFormRule(link: string | undefined): RuleResult {
  if (!link || zeffyForm(link)) return true;
  return "Paste the form's address from its Share button in Zeffy. It looks like https://www.zeffy.com/en-US/donation-form/your-form-name.";
}

/**
 * A warning, not an error: the Donate page embeds whichever Zeffy form is in the field, and a
 * donation form's address has /donation-form/ in it. The membership form there would take
 * memberships from donors, and the payment webhook would make each donor a member.
 */
export function donationFormTypeRule(link: string | undefined): RuleResult {
  const form = link ? zeffyForm(link) : null;
  if (!form || form.embedUrl.startsWith("https://www.zeffy.com/embed/donation-form/")) return true;
  return "This doesn't look like a donation form: its address has no /donation-form/ in it. Check that it's the Society's donation form, not the membership form or a ticket sale.";
}

/** The Society's donation link on PayPal (Site settings), as the Donate page can link to it. */
export function payPalLinkRule(link: string | undefined): RuleResult {
  if (!link || payPalLink(link)) return true;
  return "Paste the whole donation link PayPal gives you. It looks like https://www.paypal.com/donate/?hosted_button_id=your-button-id.";
}

/** A featured sponsor needs the spotlight text it shows. */
export function spotlightTextRule(
  text: string | undefined,
  context: ValidationContext,
): RuleResult {
  const featured = (context.document as { featured?: unknown } | undefined)?.featured === true;
  if (!featured || text?.trim()) return true;
  return "Write the spotlight text: it shows while this sponsor is featured.";
}

/**
 * Other published sponsors that are featured and haven't ended. Drafts don't count: they aren't on
 * the website. The Studio runs this check when a draft is opened or edited, and Publish reuses the
 * last result unless the draft has changed since. So two sponsors can still both end up featured,
 * for example when one draft sits open, unedited, while the other is published. The website must
 * therefore pick one (P-4).
 */
export const OTHER_FEATURED_SPONSORS_QUERY = `*[_type == "sponsor" && featured == true
  && _id != $publishedId && !(_id in path("drafts.**")) && !(_id in path("versions.**"))
  && (!defined(endsAt) || endsAt >= $today)].name`;

/** Only one sponsor is featured at a time (an ended sponsorship doesn't count). */
export async function featuredSponsorRule(
  featured: boolean | undefined,
  context: ValidationContext,
): Promise<RuleResult> {
  const id = context.document?._id;
  if (featured !== true || !id) return true;
  const names = await context
    .getClient({ apiVersion })
    .fetch<(string | null)[]>(OTHER_FEATURED_SPONSORS_QUERY, {
      publishedId: getPublishedId(id),
      today: dateInSocietyTimeZone(new Date()),
    });
  if (names.length === 0) return true;
  const who = listOf(names.map((name) => name?.trim() || "another sponsor"));
  const several = names.length > 1;
  return `Only one sponsor can be featured at a time, and ${who} ${several ? "are" : "is"} featured now. Turn off Featured there and publish ${several ? "those sponsors" : "that sponsor"} first.`;
}
