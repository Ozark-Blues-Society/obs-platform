// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ZEFFY_LEVEL_MAPPING } from "@/lib/zeffy/level-mapping";
import {
  LISTING_CATEGORIES,
  LISTING_DAYS as SITE_LISTING_DAYS,
} from "@/lib/listings/listing-state";
import { isActiveArtist, isFilledIn } from "@/lib/artists/artist-listing-state";
import { membershipStanding } from "@/lib/members/membership";
import { ARTIST_LISTINGS } from "./artist-listings.mts";
import { EVENT_CATEGORIES, EVENTS, VENUES } from "./events.mts";
import { LISTING_DAYS, LISTING_STATUSES, LISTINGS } from "./listings.mts";
import {
  EXPIRING_WITHIN_DAYS,
  LEVELS,
  memberByEmail,
  MEMBERS,
  ROLES,
  STATUSES,
} from "./members.mts";
import {
  ARTIST_LISTINGS_SECTION_START,
  buildSeedSql,
  LISTINGS_SECTION_START,
  SEED_SQL_PATH,
  sqlString,
  VENUE_DIRECTORS_SECTION_START,
  ZEFFY_LEVEL_MAPPING_SECTION_START,
} from "./seed-sql.mts";
import { VENUE_DIRECTORS } from "./venue-directors.mts";

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;

describe("members", () => {
  it("has 40 members covering every level and status", () => {
    expect(MEMBERS).toHaveLength(40);
    for (const level of LEVELS) {
      for (const status of STATUSES) {
        expect(
          MEMBERS.some((m) => m.level === level && m.status === status),
          `${level} / ${status}`,
        ).toBe(true);
      }
    }
  });

  it("keeps each status consistent with the expiry date", () => {
    for (const m of MEMBERS) {
      const expected =
        m.expiresInDays <= 0
          ? "lapsed"
          : m.expiresInDays <= EXPIRING_WITHIN_DAYS
            ? "expiring"
            : "active";
      expect(m.status, m.email).toBe(expected);
    }
  });

  it("uses unique ids and only synthetic contact details", () => {
    expect(unique(MEMBERS.map((m) => m.id))).toBe(true);
    expect(unique(MEMBERS.map((m) => m.email))).toBe(true);
    for (const m of MEMBERS) {
      expect(m.email).toMatch(/^[a-z]+\.[a-z]+@example\.com$/);
      if (m.phone !== null) expect(m.phone).toMatch(/^\(479\) 555-01\d\d$/);
    }
  });

  it("fills in plausible membership history", () => {
    for (const m of MEMBERS) {
      expect(Number.isInteger(m.years) && m.years >= 1, m.email).toBe(true);
      // A lapsed member can't still be on auto-renew.
      if (m.status === "lapsed") expect(m.autoRenew, m.email).toBe(false);
    }
  });

  it("gives every staff role to an active member", () => {
    for (const role of ROLES) {
      expect(
        MEMBERS.some((m) => m.roles.includes(role) && m.status === "active"),
        role,
      ).toBe(true);
    }
  });
});

describe("listings", () => {
  const memberById = new Map(MEMBERS.map((m) => [m.id, m]));

  it("covers every category and status", () => {
    expect(unique(LISTINGS.map((l) => l.id))).toBe(true);
    for (const { value } of LISTING_CATEGORIES) {
      expect(
        LISTINGS.some((l) => l.category === value),
        value,
      ).toBe(true);
    }
    for (const status of LISTING_STATUSES) {
      expect(
        LISTINGS.some((l) => l.status === status),
        status,
      ).toBe(true);
    }
  });

  it("keeps each status consistent with approval and expiry", () => {
    for (const l of LISTINGS) {
      const approved = l.approvedDaysAgo !== null;
      expect(approved, l.title).toBe(l.status === "live" || l.status === "expired");
      expect(l.rejectReason !== null, l.title).toBe(l.status === "rejected");
      if (l.approvedDaysAgo !== null) {
        expect(l.approvedDaysAgo).toBeLessThanOrEqual(l.createdDaysAgo);
        expect(l.expiresInDays).toBe(LISTING_DAYS - l.approvedDaysAgo);
        expect(l.expiresInDays! > 0, l.title).toBe(l.status === "live");
      }
    }
  });

  it("has one created the day the seed loads, which seed_test.sql takes as the load time", () => {
    expect(Math.min(...LISTINGS.map((l) => l.createdDaysAgo))).toBe(0);
  });

  it("uses the site's listing length", () => {
    expect(LISTING_DAYS).toBe(SITE_LISTING_DAYS);
  });

  it("is posted by fixture members, with current listings from current members", () => {
    for (const l of LISTINGS) {
      const poster = memberById.get(l.profileId);
      expect(poster, l.title).toBeDefined();
      if (l.status === "pending" || l.status === "live") {
        expect(poster!.status, l.title).not.toBe("lapsed");
      }
    }
  });
});

describe("artist listings", () => {
  const artist = (profileId: string) => {
    const member = MEMBERS.find((m) => m.id === profileId);
    expect(member, profileId).toBeDefined();
    return member!;
  };

  it("belong to different Artist members, and are filled in with made-up details", () => {
    expect(unique(ARTIST_LISTINGS.map((l) => l.id))).toBe(true);
    expect(unique(ARTIST_LISTINGS.map((l) => l.profileId))).toBe(true);
    for (const l of ARTIST_LISTINGS) {
      expect(artist(l.profileId).level, l.actName).toBe("artist");
      expect(isFilledIn({ ...l, photoPath: null }), l.actName).toBe(true);
      if (l.contactEmail !== null) expect(l.contactEmail).toMatch(/^[a-z.]+@example\.com$/);
      if (l.contactPhone !== null) expect(l.contactPhone).toMatch(/^\(479\) 555-01\d\d$/);
      for (const address of [l.website, ...l.socialLinks]) {
        if (address !== null) expect(address).toMatch(/^https:\/\/[a-z]+\.example\.(com|org)\//);
      }
    }
  });

  it("have some in the directory, and one kept out by each thing that keeps one out", () => {
    const now = new Date();
    const outcomes = ARTIST_LISTINGS.map((l) => {
      const { level, expiresInDays, autoRenew } = artist(l.profileId);
      const expiresAt = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);
      const membership = { level, expiresAt: expiresAt.toISOString(), autoRenew };
      return [
        l.optedOut && "opted out",
        l.hidden && "hidden",
        !isActiveArtist(membershipStanding(membership, now)) && "lapsed",
      ].filter(Boolean);
    });
    expect(outcomes.filter((reasons) => reasons.length === 0).length).toBeGreaterThan(1);
    for (const reason of ["opted out", "hidden", "lapsed"]) {
      expect(outcomes, reason).toContainEqual([reason]);
    }
  });
});

describe("events", () => {
  const venueIds = new Set(VENUES.map((v) => v.id));

  it("uses known venues and categories", () => {
    expect(unique([...VENUES.map((v) => v.id), ...EVENTS.map((e) => e.id)])).toBe(true);
    for (const e of EVENTS) {
      expect(EVENT_CATEGORIES, e.title).toContain(e.category);
      if (e.venueId === null) expect(e.membersOnly, e.title).toBe(true);
      else expect(venueIds.has(e.venueId), e.title).toBe(true);
      expect(e.startTime).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      if (e.recurrence) expect(e.recurrence.untilInDays).toBeGreaterThan(e.startsInDays);
    }
  });

  it("covers repeats, members-only events, member pricing and past events", () => {
    expect(EVENTS.some((e) => e.recurrence?.frequency === "weekly")).toBe(true);
    expect(EVENTS.some((e) => e.recurrence?.frequency === "monthly")).toBe(true);
    expect(EVENTS.some((e) => e.membersOnly)).toBe(true);
    expect(EVENTS.some((e) => e.memberPrice !== null)).toBe(true);
    expect(EVENTS.some((e) => e.startsInDays < 0)).toBe(true);
  });

  it("uses only synthetic contact details for venues", () => {
    for (const { booking } of VENUES) {
      if (booking.phone !== null) expect(booking.phone).toMatch(/^\(479\) 555-01\d\d$/);
    }
  });
});

describe("venue directors", () => {
  it("are active members, each linked once to a fixture venue", () => {
    expect(VENUE_DIRECTORS.length).toBeGreaterThan(0);
    for (const { email, venueId } of VENUE_DIRECTORS) {
      const member = memberByEmail(email);
      expect(member.status, email).toBe("active");
      expect(
        VENUES.map((v) => v.id),
        venueId,
      ).toContain(venueId);
    }
    expect(unique(VENUE_DIRECTORS.map((d) => `${d.email} ${d.venueId}`))).toBe(true);
  });
});

describe("seed.sql", () => {
  it("is up to date with the fixtures", () => {
    expect(
      readFileSync(SEED_SQL_PATH, "utf8"),
      "supabase/seed.sql is stale: run `pnpm fixtures:generate`",
    ).toBe(buildSeedSql());
  });

  it("creates every member and escapes quotes", () => {
    const sql = buildSeedSql();
    for (const m of MEMBERS) expect(sql).toContain(sqlString(m.email));
    expect(sqlString("O'Neal")).toBe("'O''Neal'");
    expect(sql).toContain("'O''Neal'");
  });

  it("loads every listing last, in a section that can be loaded again on its own", () => {
    const sql = buildSeedSql();
    const listings = sql.slice(sql.indexOf(LISTINGS_SECTION_START));
    expect(listings).toMatch(/on conflict \(id\) do nothing;\n$/);
    for (const l of LISTINGS) {
      expect(listings, l.title).toContain(
        `(${sqlString(l.id)}::uuid, ${sqlString(l.profileId)}::uuid`,
      );
    }
  });

  it("loads the artist listings, in a section that can be loaded again on its own", () => {
    const sql = buildSeedSql();
    const start = sql.indexOf(ARTIST_LISTINGS_SECTION_START);
    const section = sql.slice(start, sql.indexOf("\n\n", start));
    expect(section).toMatch(/\non conflict do nothing;$/);
    for (const l of ARTIST_LISTINGS) {
      expect(section, l.actName).toContain(
        `(${sqlString(l.id)}::uuid, ${sqlString(l.profileId)}::uuid, ${sqlString(l.actName)}`,
      );
    }
    // Hidden by the administrator, and nobody else's listing is.
    const admin = MEMBERS.find((m) => m.roles.includes("admin"));
    expect(section.split(`now(), ${sqlString(admin?.id ?? "")}::uuid)`)).toHaveLength(
      ARTIST_LISTINGS.filter((l) => l.hidden).length + 1,
    );
  });

  it("maps the Zeffy membership form's rates, in a section that can be loaded on its own", () => {
    const sql = buildSeedSql();
    const start = sql.indexOf(ZEFFY_LEVEL_MAPPING_SECTION_START);
    const section = sql.slice(start, sql.indexOf("\n\n", start));
    expect(section).toMatch(/\non conflict \(campaign_id, rate_id\) do nothing;$/);
    for (const m of ZEFFY_LEVEL_MAPPING) {
      expect(section, m.level).toContain(
        `(${sqlString(m.campaignId)}, ${sqlString(m.rateId)}, ${sqlString(m.level)})`,
      );
    }
    expect(start).toBeGreaterThan(0);
    expect(start).toBeLessThan(sql.indexOf(LISTINGS_SECTION_START));
  });

  it("links each venue director, in a section that can be loaded on its own", () => {
    const sql = buildSeedSql();
    const start = sql.indexOf(VENUE_DIRECTORS_SECTION_START);
    const section = sql.slice(start, sql.indexOf("\n\n", start));
    expect(section).toMatch(/\non conflict \(profile_id, venue_id\) do nothing;$/);
    const admin = MEMBERS.find((m) => m.roles.includes("admin"));
    expect(admin).toBeDefined();
    for (const { email, venueId } of VENUE_DIRECTORS) {
      expect(section, email).toContain(
        `(${sqlString(memberByEmail(email).id)}::uuid, ${sqlString(venueId)}, ${sqlString(admin?.id ?? "")}::uuid)`,
      );
    }
    expect(start).toBeGreaterThan(sql.indexOf("-- Staff roles."));
    expect(start).toBeLessThan(sql.indexOf(LISTINGS_SECTION_START));
  });

  it("fills in every member's profile and gives out the staff roles", () => {
    const sql = buildSeedSql();
    const profiles = sql.slice(
      sql.indexOf("update public.profiles"),
      sql.indexOf("-- Staff roles."),
    );
    for (const m of MEMBERS) {
      expect(profiles, m.email).toContain(`(${sqlString(m.id)}::uuid, `);
      for (const role of m.roles) {
        expect(sql, m.email).toContain(`(${sqlString(m.id)}::uuid, ${sqlString(role)})`);
      }
    }
  });
});
