// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkedVenue } from "@/sanity/content/venues";
import type { GigNotice } from "./editor-notice";
import type { GigEventDraft, GigVenueDraft } from "./gig-documents";
import {
  GIG_MESSAGES,
  MAX_PHOTO_BYTES,
  PENDING_VENUE_EVENTS_MAX,
  VENUE_EVENT_MESSAGES,
} from "./gig-state";
import type { MyGig } from "./my-gigs-state";

const MEMBER_ID = "00000000-0000-4000-8100-000000000019";
const OTHER_ID = "00000000-0000-4000-8100-000000000018";
const DAY = 24 * 60 * 60 * 1000;

// A stand-in for Supabase as the signed-in member (their own profile and venue links, as row level
// security allows), for Sanity (sanity/content/gig-submissions.ts and venues.ts) and for the pace's
// record in the database (./gig-limits). Every call is recorded in `calls`.
const world = vi.hoisted(() => ({
  signedIn: true,
  open: true,
  profile: null as object | null,
  profileError: null as { code: string; message: string } | null,
  /** The venues an administrator linked the member to (public.venue_directors). */
  links: [] as string[],
  linksError: null as { code: string; message: string } | null,
  /** What Sanity says has become of a linked venue: deleted unless it's here. */
  linked: {} as Record<string, LinkedVenue>,
  venues: ["venue-old-mill"] as string[],
  /** The member's gigs in Sanity. */
  gigs: [] as MyGig[],
  sanityDown: false,
  uploadFails: false,
  saveFails: false,
  /** What the pace's record says: recorded, or the limit that refused the gig. */
  pace: "recorded" as "recorded" | "too-soon" | "day-full",
  paceDown: false,
  calls: [] as unknown[][],
  saved: [] as { event: GigEventDraft; venue: GigVenueDraft | null }[],
  // What the Server Function left for after the answer (next/server's after()), and the emails to
  // the editors those tasks asked for (./editor-notice.ts).
  afterTasks: [] as (() => unknown)[],
  notices: [] as GigNotice[],
}));

vi.mock("next/server", () => ({ after: (task: () => unknown) => world.afterTasks.push(task) }));
vi.mock("./editor-notice", () => ({
  emailEditorsAboutGig: async (notice: GigNotice) => {
    world.notices.push(notice);
    return 1;
  },
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        world.signedIn
          ? { data: { claims: { sub: MEMBER_ID, email: "marcus.lane@example.com" } }, error: null }
          : { data: null, error: null },
    },
    from: (table: string) => {
      const builder = {
        select: (columns: string) => {
          world.calls.push(["select", table, columns]);
          return builder;
        },
        eq: (column: string, value: unknown) => {
          world.calls.push(["eq", table, column, value]);
          return builder;
        },
        maybeSingle: async () => ({ data: world.profile, error: world.profileError }),
        // Awaited as it is, for the member's venue links.
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({
            data: world.links.map((venue_id) => ({ venue_id })),
            error: world.linksError,
          }).then(resolve),
      };
      return builder;
    },
  }),
}));
vi.mock("@/sanity/content/gig-submissions", () => ({
  get gigSubmissionsOpen() {
    return world.open;
  },
  findVenue: async (id: string) => {
    world.calls.push(["findVenue", id]);
    if (world.sanityDown) throw new Error("Sanity can't be reached");
    return world.venues.includes(id) ? { id, name: "Old Mill Music Hall" } : null;
  },
  listMemberGigs: async (profileId: string) => {
    world.calls.push(["gigs", profileId]);
    if (world.sanityDown) throw new Error("Sanity can't be reached");
    return world.gigs;
  },
  uploadGigPhoto: async (bytes: Uint8Array, type: string) => {
    world.calls.push(["upload", bytes.length, type]);
    if (world.uploadFails) throw new Error("Sanity refused the photo");
    return "image-0a1b2c3d-1x1-png";
  },
  saveGigDrafts: async (drafts: { event: GigEventDraft; venue: GigVenueDraft | null }) => {
    world.calls.push(["save"]);
    if (world.sanityDown || world.saveFails) throw new Error("Sanity can't be reached");
    world.saved.push(drafts);
  },
}));
vi.mock("@/sanity/content/venues", () => ({
  lookUpVenues: async (ids: string[]) => {
    world.calls.push(["lookUp", ids]);
    if (world.sanityDown) throw new Error("Sanity can't be reached");
    const gone = (id: string): LinkedVenue => ({ id, status: "deleted", name: null });
    return new Map(ids.map((id) => [id, world.linked[id] ?? gone(id)]));
  },
}));
vi.mock("./gig-limits", () => ({
  recordGigSubmission: async (profileId: string, directorOf: string | null) => {
    world.calls.push(["record", profileId, directorOf]);
    if (world.paceDown) throw new Error("The database can't be reached");
    return world.pace === "recorded" ? { recorded: 7 } : { refused: world.pace };
  },
  forgetGigSubmission: async (id: number) => {
    world.calls.push(["forget", id]);
  },
}));

const { submitGig, submitVenueEvent } = await import("./gig-actions");

const membership = (level: string | null, expiresInDays: number | null) => ({
  first_name: "Marcus",
  last_name: "Lane",
  level,
  expires_at:
    expiresInDays === null ? null : new Date(Date.now() + expiresInDays * DAY).toISOString(),
});

/** A date a week from now, on the Society's calendar. */
function nextWeek(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date(Date.now() + 7 * DAY),
  );
}

// A 1x1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function gigForm(changes: Record<string, string | File | null> = {}): FormData {
  const fields: Record<string, string | File | null> = {
    title: "The Mavis Crane Band",
    date: nextWeek(),
    time: "20:00",
    venue: "venue-old-mill",
    price: "$10 at the door",
    description: "Hill-country grooves and slide guitar.",
    photoAlt: "",
    ...changes,
  };
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) form.append(name, value);
  }
  return form;
}

const sanityCalls = () =>
  world.calls.filter((call) => ["findVenue", "gigs", "upload", "save"].includes(String(call[0])));
const paceCalls = () =>
  world.calls.filter((call) => ["record", "forget"].includes(String(call[0])));

const gig = (id: string, status: MyGig["status"], directorOf: string | null = null): MyGig => ({
  id,
  title: `Gig ${id}`,
  start: new Date(Date.now() + 3 * DAY).toISOString(),
  status,
  path: null,
  directorOf,
});

beforeEach(() => {
  Object.assign(world, {
    signedIn: true,
    open: true,
    profile: membership("band", 120),
    profileError: null,
    links: [],
    linksError: null,
    linked: {},
    venues: ["venue-old-mill"],
    gigs: [],
    sanityDown: false,
    uploadFails: false,
    saveFails: false,
    pace: "recorded",
    paceDown: false,
    calls: [],
    saved: [],
    afterTasks: [],
    notices: [],
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

/** Runs what the Server Function left for after the answer, as Next.js does. */
async function runAfterTasks() {
  for (const task of world.afterTasks.splice(0)) await task();
}

describe("submitGig", () => {
  it("sends a visitor to sign in, and back to the form", async () => {
    world.signedIn = false;
    await expect(submitGig(gigForm())).rejects.toThrow(
      "redirect /sign-in?next=%2Faccount%2Fgigs%2Fnew",
    );
    expect(sanityCalls()).toEqual([]);
  });

  it.each([
    ["an active Individual member", membership("individual", 120), GIG_MESSAGES.level],
    ["a member who never paid", membership(null, null), GIG_MESSAGES.join],
    ["a Band member whose membership ended", membership("band", -1), GIG_MESSAGES.renew],
    ["a Sponsor member whose membership ended", membership("sponsor", -30), GIG_MESSAGES.renew],
    ["a level without an expiry", membership("business", null), GIG_MESSAGES.join],
    ["a member with no profile row", null, GIG_MESSAGES.join],
  ])("refuses %s, and writes nothing to Sanity", async (_who, profile, message) => {
    world.profile = profile;
    expect(await submitGig(gigForm())).toEqual({ status: "error", field: null, message });
    expect(sanityCalls()).toEqual([]);
    expect(paceCalls()).toEqual([]);
  });

  it.each(["band", "business", "sponsor"])(
    "saves an active %s member's gig as an unpublished draft, waiting for an editor",
    async (level) => {
      world.profile = membership(level, 120);
      expect(await submitGig(gigForm())).toEqual({
        status: "submitted",
        title: "The Mavis Crane Band",
      });
      expect(world.saved).toHaveLength(1);
      const [{ event, venue }] = world.saved;
      expect(venue).toBeNull();
      expect(event._id).toMatch(/^drafts\.[0-9a-f-]{36}$/);
      expect(event.submittedBy).toEqual({ profileId: MEMBER_ID, name: "Marcus Lane" });
      expect(event).toMatchObject({
        _type: "event",
        submissionStatus: "pending",
        title: "The Mavis Crane Band",
        venue: { _type: "reference", _ref: "venue-old-mill" },
        priceText: "$10 at the door",
      });
      expect(event).not.toHaveProperty("image");
      // The venue was checked with Sanity first, as published, then the member's limits.
      expect(sanityCalls()).toEqual([
        ["findVenue", "venue-old-mill"],
        ["gigs", MEMBER_ID],
        ["save"],
      ]);
      expect(paceCalls()).toEqual([["record", MEMBER_ID, null]]);
    },
  );

  it("reads the member from the session, never from the form", async () => {
    const form = gigForm();
    form.append("profileId", OTHER_ID);
    form.append("submittedBy", OTHER_ID);
    await submitGig(form);
    expect(world.calls).toContainEqual(["eq", "profiles", "id", MEMBER_ID]);
    expect(world.saved[0].event.submittedBy.profileId).toBe(MEMBER_ID);
  });

  it("gives each gig its own draft", async () => {
    await submitGig(gigForm());
    await submitGig(gigForm());
    expect(new Set(world.saved.map(({ event }) => event._id)).size).toBe(2);
  });

  it("saves a new venue as a draft too, with the event pointing at it", async () => {
    const result = await submitGig(
      gigForm({
        venue: "new",
        venueName: "The Blue Room",
        venueAddress: "12 Main Street\nEureka Springs",
        venueMapUrl: "",
      }),
    );
    expect(result.status).toBe("submitted");
    const [{ event, venue }] = world.saved;
    expect(venue).toMatchObject({
      _type: "venue",
      name: "The Blue Room",
      address: "12 Main Street\nEureka Springs",
    });
    expect(venue?._id).toMatch(/^drafts\./);
    expect(event.venue).toEqual({
      _type: "reference",
      _ref: venue?._id.slice("drafts.".length),
      _weak: true,
      _strengthenOnPublish: { type: "venue" },
    });
    expect(sanityCalls()).toEqual([["gigs", MEMBER_ID], ["save"]]);
  });

  it("refuses a venue that isn't on the list, such as one an editor removed", async () => {
    world.venues = [];
    expect(await submitGig(gigForm())).toEqual({
      status: "error",
      field: "venue",
      message: GIG_MESSAGES.venueUnknown,
    });
    expect(world.saved).toEqual([]);
    // Nothing counts against the member's pace: they can choose another venue and send it.
    expect(paceCalls()).toEqual([]);
  });

  it("checks every field on the server, and saves nothing when one is wrong", async () => {
    expect(await submitGig(gigForm({ title: "  " }))).toEqual({
      status: "error",
      field: "title",
      message: GIG_MESSAGES.titleMissing,
    });
    expect(await submitGig(gigForm({ date: "2020-01-01" }))).toMatchObject({ field: "date" });
    expect(await submitGig(gigForm({ venue: "drafts.venue-old-mill" }))).toMatchObject({
      field: "venue",
    });
    expect(await submitGig(gigForm({ description: null }))).toMatchObject({
      field: "description",
    });
    expect(sanityCalls()).toEqual([]);
  });

  describe("with a photo", () => {
    const png = (bytes: Uint8Array = PNG, type = "image/png", name = "IMG_0042.png") =>
      new File([new Uint8Array(bytes)], name, { type });

    it("uploads the photo and adds it to the draft with its description", async () => {
      const result = await submitGig(gigForm({ photo: png(), photoAlt: "The band on stage" }));
      expect(result.status).toBe("submitted");
      expect(sanityCalls()).toEqual([
        ["findVenue", "venue-old-mill"],
        ["gigs", MEMBER_ID],
        ["upload", PNG.length, "image/png"],
        ["save"],
      ]);
      expect(world.saved[0].event.image).toEqual({
        _type: "image",
        asset: { _type: "reference", _ref: "image-0a1b2c3d-1x1-png" },
        alt: "The band on stage",
      });
    });

    it("goes by the photo's bytes, not the type the browser names", async () => {
      // A PNG named as a JPEG is uploaded as the PNG it is.
      await submitGig(gigForm({ photo: png(PNG, "image/jpeg", "x.jpg"), photoAlt: "Band" }));
      expect(world.calls).toContainEqual(["upload", PNG.length, "image/png"]);

      world.calls = [];
      const fake = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
      expect(await submitGig(gigForm({ photo: png(fake), photoAlt: "Band" }))).toEqual({
        status: "error",
        field: "photo",
        message: GIG_MESSAGES.photoType,
      });
      expect(sanityCalls()).toEqual([]);
    });

    it("refuses a photo that's too big or of another type, before reading it", async () => {
      const big = png(new Uint8Array(MAX_PHOTO_BYTES + 1));
      expect(await submitGig(gigForm({ photo: big, photoAlt: "Band" }))).toMatchObject({
        field: "photo",
        message: GIG_MESSAGES.photoTooBig,
      });
      const gif = png(new TextEncoder().encode("GIF89a"), "image/gif", "x.gif");
      expect(await submitGig(gigForm({ photo: gif, photoAlt: "Band" }))).toMatchObject({
        field: "photo",
        message: GIG_MESSAGES.photoType,
      });
      expect(sanityCalls()).toEqual([]);
    });

    it("needs the photo described", async () => {
      expect(await submitGig(gigForm({ photo: png() }))).toMatchObject({
        field: "photoAlt",
        message: GIG_MESSAGES.photoAltMissing,
      });
      expect(sanityCalls()).toEqual([]);
    });

    it("treats an empty file input as no photo", async () => {
      const empty = new File([], "", { type: "application/octet-stream" });
      expect((await submitGig(gigForm({ photo: empty }))).status).toBe("submitted");
      expect(world.saved[0].event).not.toHaveProperty("image");
    });
  });

  describe("the limits (N-3)", () => {
    const photoForm = () =>
      gigForm({
        photo: new File([new Uint8Array(PNG)], "IMG_0042.png", { type: "image/png" }),
        photoAlt: "The band on stage",
      });

    it("refuses a sixth gig while five wait for an editor, before recording or uploading anything", async () => {
      world.gigs = ["1", "2", "3", "4", "5"].map((id) => gig(id, "pending"));
      expect(await submitGig(photoForm())).toEqual({
        status: "error",
        field: null,
        message: GIG_MESSAGES.pendingFull,
      });
      expect(sanityCalls()).toEqual([
        ["findVenue", "venue-old-mill"],
        ["gigs", MEMBER_ID],
      ]);
      expect(paceCalls()).toEqual([]);
    });

    it("counts only gigs waiting: published and declined ones leave room", async () => {
      world.gigs = [
        ...["1", "2", "3", "4"].map((id) => gig(id, "pending")),
        gig("5", "published"),
        gig("6", "declined"),
      ];
      expect(await submitGig(gigForm())).toEqual({
        status: "submitted",
        title: "The Mavis Crane Band",
      });
      expect(world.saved).toHaveLength(1);
    });

    it.each([
      ["too-soon", GIG_MESSAGES.tooSoon],
      ["day-full", GIG_MESSAGES.dayFull],
    ] as const)(
      "refuses a gig the pace refuses (%s), uploading nothing",
      async (refusal, message) => {
        world.pace = refusal;
        expect(await submitGig(photoForm())).toEqual({ status: "error", field: null, message });
        expect(paceCalls()).toEqual([["record", MEMBER_ID, null]]);
        expect(sanityCalls()).toEqual([
          ["findVenue", "venue-old-mill"],
          ["gigs", MEMBER_ID],
        ]);
      },
    );

    it.each([
      ["the photo's upload", "uploadFails"],
      ["saving the drafts", "saveFails"],
    ] as const)(
      "takes the pace's record back when %s fails, so the member can send the gig again",
      async (_step, failure) => {
        world[failure] = true;
        expect(await submitGig(photoForm())).toEqual({
          status: "error",
          field: null,
          message: GIG_MESSAGES.unavailable,
        });
        expect(paceCalls()).toEqual([
          ["record", MEMBER_ID, null],
          ["forget", 7],
        ]);
        expect(world.saved).toEqual([]);
      },
    );

    it("asks the member to try again when the pace can't be recorded, and saves nothing", async () => {
      world.paceDown = true;
      expect(await submitGig(photoForm())).toEqual({
        status: "error",
        field: null,
        message: GIG_MESSAGES.unavailable,
      });
      expect(paceCalls()).toEqual([["record", MEMBER_ID, null]]);
      expect(sanityCalls()).toEqual([
        ["findVenue", "venue-old-mill"],
        ["gigs", MEMBER_ID],
      ]);
    });

    it("checks the fields before the limits, so a gig with a mistake costs the member nothing", async () => {
      world.gigs = ["1", "2", "3", "4", "5"].map((id) => gig(id, "pending"));
      expect(await submitGig(gigForm({ title: "" }))).toMatchObject({ field: "title" });
      expect(sanityCalls()).toEqual([]);
      expect(paceCalls()).toEqual([]);
    });

    it("counts the member's own gigs, from the session", async () => {
      const form = gigForm();
      form.append("profileId", OTHER_ID);
      await submitGig(form);
      expect(world.calls).toContainEqual(["gigs", MEMBER_ID]);
      expect(world.calls).toContainEqual(["record", MEMBER_ID, null]);
      expect(JSON.stringify(world.calls)).not.toContain(OTHER_ID);
    });
  });

  it("needs a name on the profile, for the editors", async () => {
    world.profile = { ...membership("band", 120), first_name: " ", last_name: null };
    expect(await submitGig(gigForm())).toEqual({
      status: "error",
      field: null,
      message: GIG_MESSAGES.nameMissing,
    });
    expect(sanityCalls()).toEqual([]);
  });

  it("uses the first name alone, or the last name alone, when that's all there is", async () => {
    world.profile = { ...membership("band", 120), last_name: null };
    await submitGig(gigForm());
    expect(world.saved[0].event.submittedBy.name).toBe("Marcus");
  });

  it("says gig submissions aren't open while the website can't write to Sanity", async () => {
    world.open = false;
    expect(await submitGig(gigForm())).toEqual({
      status: "error",
      field: null,
      message: GIG_MESSAGES.closed,
    });
    expect(world.calls).toEqual([]);
  });

  it("asks the member to try again when the profile or Sanity can't be reached", async () => {
    world.profileError = { code: "PGRST000", message: "down" };
    expect(await submitGig(gigForm())).toEqual({
      status: "error",
      field: null,
      message: GIG_MESSAGES.unavailable,
    });

    world.profileError = null;
    world.sanityDown = true;
    expect(await submitGig(gigForm())).toMatchObject({ message: GIG_MESSAGES.unavailable });
    world.venues = [];
    expect(
      await submitGig(gigForm({ venue: "new", venueName: "X", venueAddress: "Y" })),
    ).toMatchObject({ message: GIG_MESSAGES.unavailable });
    expect(world.saved).toEqual([]);
  });
});

describe("submitGig, telling the editors", () => {
  it("emails the editors about a saved gig once the member has their answer", async () => {
    expect(await submitGig(gigForm())).toMatchObject({ status: "submitted" });
    // Nothing goes out before the answer...
    expect(world.notices).toEqual([]);
    expect(world.afterTasks).toHaveLength(1);

    // ...then the editors hear about this gig: its draft, its venue and who sent it.
    await runAfterTasks();
    const [{ event }] = world.saved;
    expect(world.notices).toEqual([
      {
        eventId: event._id.slice("drafts.".length),
        title: "The Mavis Crane Band",
        start: event.start,
        venueName: "Old Mill Music Hall",
        newVenue: false,
        memberName: "Marcus Lane",
        fromDirector: false,
      },
    ]);
  });

  it("emails them about each gig of a member's own, whatever else of theirs waits", async () => {
    world.gigs = [gig("1", "pending"), gig("2", "pending", "venue-riverside")];
    await submitGig(gigForm());
    await runAfterTasks();
    expect(world.notices).toHaveLength(1);
  });

  it("names a new venue as the member entered it, for the editor to publish first", async () => {
    await submitGig(
      gigForm({ venue: "new", venueName: "The Blue Room", venueAddress: "12 Main Street" }),
    );
    await runAfterTasks();
    expect(world.notices).toEqual([
      expect.objectContaining({ venueName: "The Blue Room", newVenue: true }),
    ]);
    expect(world.notices[0].eventId).toBe(world.saved[0].event._id.slice("drafts.".length));
  });

  it("emails nobody when the gig isn't saved", async () => {
    world.profile = membership("individual", 120);
    await submitGig(gigForm());
    world.profile = membership("band", 120);
    await submitGig(gigForm({ title: "" }));
    world.venues = [];
    await submitGig(gigForm());
    world.venues = ["venue-old-mill"];
    world.sanityDown = true;
    await submitGig(gigForm({ venue: "new", venueName: "X", venueAddress: "Y" }));

    expect(world.saved).toEqual([]);
    expect(world.afterTasks).toEqual([]);
  });
});

describe("submitVenueEvent", () => {
  const RIVERSIDE = "venue-riverside";
  const ATTIC = "venue-attic";
  const published = (id: string, name: string): LinkedVenue => ({
    id,
    status: "published",
    name,
    slug: null,
  });

  const eventForm = (changes: Record<string, string | File | null> = {}) =>
    gigForm({ venue: RIVERSIDE, ...changes });
  const refusal = (message: string) => ({ status: "error", field: null, message });
  /** Whether anything was written, uploaded or counted. */
  const wrote = () =>
    world.calls.some((call) => ["gigs", "upload", "save", "record"].includes(String(call[0])));

  // Marcus directs the Riverside Tap, as an active Business member. The Attic Room is on the
  // website too, with a director of its own.
  beforeEach(() => {
    world.profile = membership("business", 120);
    world.links = [RIVERSIDE];
    world.linked = {
      [RIVERSIDE]: published(RIVERSIDE, "The Riverside Tap"),
      [ATTIC]: published(ATTIC, "Attic Room"),
    };
    world.venues = [RIVERSIDE, ATTIC];
  });

  it.each(["business", "sponsor"])(
    "saves an active %s member's event at their venue as a draft, marked as its director's",
    async (level) => {
      world.profile = membership(level, 120);
      expect(await submitVenueEvent(eventForm())).toEqual({
        status: "submitted",
        title: "The Mavis Crane Band",
      });
      expect(world.saved).toHaveLength(1);
      const [{ event, venue }] = world.saved;
      expect(venue).toBeNull();
      expect(event._id).toMatch(/^drafts\.[0-9a-f-]{36}$/);
      expect(event).toMatchObject({
        submissionStatus: "pending",
        venue: { _type: "reference", _ref: RIVERSIDE },
        visibility: { audience: "everyone" },
      });
      expect(event.submittedBy).toEqual({
        profileId: MEMBER_ID,
        name: "Marcus Lane",
        directorOf: { _type: "reference", _ref: RIVERSIDE, _weak: true },
      });
      // It counts against the limits at that venue, and the member's links come from the session.
      expect(paceCalls()).toEqual([["record", MEMBER_ID, RIVERSIDE]]);
      expect(world.calls).toContainEqual(["eq", "venue_directors", "profile_id", MEMBER_ID]);
    },
  );

  it("refuses another venue's id, though that venue is on the website: a director adds events at their own", async () => {
    expect(await submitVenueEvent(eventForm({ venue: ATTIC }))).toEqual(
      refusal(VENUE_EVENT_MESSAGES.notDirector),
    );
    expect(wrote()).toBe(false);
  });

  it.each([
    ["a venue that doesn't exist", "venue-nowhere"],
    ["a new venue", "new"],
    ["their venue's draft", `drafts.${RIVERSIDE}`],
    ["an empty venue", ""],
    ["no venue", null],
    ["a file in place of the venue", new File(["x"], RIVERSIDE)],
  ])("refuses %s", async (_what, venue) => {
    expect(
      await submitVenueEvent(
        eventForm({ venue, venueName: "The Blue Room", venueAddress: "12 Main Street" }),
      ),
    ).toEqual(refusal(VENUE_EVENT_MESSAGES.notDirector));
    expect(wrote()).toBe(false);
  });

  it("refuses a member once an administrator has removed their link", async () => {
    world.links = [];
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(VENUE_EVENT_MESSAGES.notDirector));
    expect(wrote()).toBe(false);
  });

  it.each([
    ["ended", membership("business", -1), VENUE_EVENT_MESSAGES.renew],
    ["ended at the Sponsor level", membership("sponsor", -30), VENUE_EVENT_MESSAGES.renew],
    ["is now at the Band level", membership("band", 120), VENUE_EVENT_MESSAGES.level],
    ["is now at the Individual level", membership("individual", 120), VENUE_EVENT_MESSAGES.level],
    ["was never paid", membership(null, null), VENUE_EVENT_MESSAGES.level],
    ["has no profile", null, VENUE_EVENT_MESSAGES.level],
  ])("refuses a linked member whose membership %s", async (_what, profile, message) => {
    world.profile = profile;
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(message));
    expect(wrote()).toBe(false);
  });

  it("refuses an event at a venue an editor has unpublished or deleted", async () => {
    world.linked[RIVERSIDE] = { id: RIVERSIDE, status: "unpublished", name: "The Riverside Tap" };
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(VENUE_EVENT_MESSAGES.notDirector));
    delete world.linked[RIVERSIDE];
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(VENUE_EVENT_MESSAGES.notDirector));
    expect(wrote()).toBe(false);
  });

  it("takes who sent it and what for from the session and the links, never from the form", async () => {
    const form = eventForm({ profileId: OTHER_ID, submittedBy: OTHER_ID, directorOf: ATTIC });
    await submitVenueEvent(form);
    expect(world.saved[0].event.submittedBy).toMatchObject({
      profileId: MEMBER_ID,
      directorOf: { _ref: RIVERSIDE },
    });
    expect(JSON.stringify([world.calls, world.saved])).not.toContain(OTHER_ID);
    expect(JSON.stringify([world.calls, world.saved])).not.toContain(ATTIC);
  });

  it("sends a visitor to sign in, and back to that venue's form", async () => {
    world.signedIn = false;
    await expect(submitVenueEvent(eventForm())).rejects.toThrow(
      `redirect /sign-in?next=${encodeURIComponent("/account/venues/venue-riverside/events/new")}`,
    );
    // An id no venue could have never reaches the address.
    await expect(submitVenueEvent(eventForm({ venue: "../../admin?x=1" }))).rejects.toThrow(
      /^redirect \/sign-in\?next=%2Faccount$/,
    );
    expect(world.calls).toEqual([]);
  });

  it("checks the fields and the photo as a member's gig, before the limits", async () => {
    world.pace = "day-full";
    expect(await submitVenueEvent(eventForm({ title: " " }))).toEqual({
      status: "error",
      field: "title",
      message: GIG_MESSAGES.titleMissing,
    });
    expect(await submitVenueEvent(eventForm({ date: "2020-01-01" }))).toMatchObject({
      field: "date",
    });
    const gif = new File(["GIF89a"], "x.gif", { type: "image/gif" });
    expect(await submitVenueEvent(eventForm({ photo: gif, photoAlt: "Band" }))).toMatchObject({
      field: "photo",
    });
    expect(wrote()).toBe(false);
  });

  describe("the limits (V-4)", () => {
    const waiting = (count: number, directorOf: string | null) =>
      Array.from({ length: count }, (_, n) => gig(`${directorOf}-${n}`, "pending", directorOf));

    it("allows 20 waiting at the venue, and refuses the next one", async () => {
      expect(PENDING_VENUE_EVENTS_MAX).toBe(20);
      world.gigs = waiting(19, RIVERSIDE);
      expect(await submitVenueEvent(eventForm())).toMatchObject({ status: "submitted" });

      world.calls = [];
      world.gigs = waiting(20, RIVERSIDE);
      expect(await submitVenueEvent(eventForm())).toEqual(
        refusal(VENUE_EVENT_MESSAGES.pendingFull),
      );
      expect(world.calls).toContainEqual(["gigs", MEMBER_ID]);
      expect(paceCalls()).toEqual([]);
      expect(world.saved).toHaveLength(1);
    });

    it("counts them apart from the member's own gigs, and from another venue's events", async () => {
      // Five gigs of their own wait, and 20 events at another venue they direct: still room here.
      world.gigs = [...waiting(5, null), ...waiting(20, ATTIC)];
      expect(await submitVenueEvent(eventForm())).toMatchObject({ status: "submitted" });

      // And 20 events at their venues leave their own gigs all their places.
      world.gigs = [...waiting(4, null), ...waiting(20, RIVERSIDE)];
      expect(await submitGig(gigForm({ venue: ATTIC }))).toMatchObject({ status: "submitted" });
      world.gigs = [...waiting(5, null), ...waiting(20, RIVERSIDE)];
      expect(await submitGig(gigForm({ venue: ATTIC }))).toEqual(refusal(GIG_MESSAGES.pendingFull));
    });

    it.each([
      ["too-soon", VENUE_EVENT_MESSAGES.tooSoon],
      ["day-full", VENUE_EVENT_MESSAGES.dayFull],
    ] as const)("refuses an event the pace refuses (%s)", async (pace, message) => {
      world.pace = pace;
      expect(await submitVenueEvent(eventForm())).toEqual(refusal(message));
      expect(world.saved).toEqual([]);
    });

    it("takes the pace's record back when the event can't be saved", async () => {
      world.saveFails = true;
      expect(await submitVenueEvent(eventForm())).toEqual(refusal(GIG_MESSAGES.unavailable));
      expect(paceCalls()).toEqual([
        ["record", MEMBER_ID, RIVERSIDE],
        ["forget", 7],
      ]);
    });
  });

  describe("telling the editors, once per sitting", () => {
    it("emails them about the first event, naming the sender as the venue's director", async () => {
      await submitVenueEvent(eventForm());
      expect(world.notices).toEqual([]);
      await runAfterTasks();
      const [{ event }] = world.saved;
      expect(world.notices).toEqual([
        {
          eventId: event._id.slice("drafts.".length),
          title: "The Mavis Crane Band",
          start: event.start,
          venueName: "The Riverside Tap",
          newVenue: false,
          memberName: "Marcus Lane",
          fromDirector: true,
        },
      ]);
    });

    it("emails nobody about another one while the first is waiting", async () => {
      world.gigs = [gig("first", "pending", RIVERSIDE)];
      expect(await submitVenueEvent(eventForm())).toMatchObject({ status: "submitted" });
      expect(world.saved).toHaveLength(1);
      expect(world.afterTasks).toEqual([]);
    });

    it("emails them again once they've published or declined the others", async () => {
      world.gigs = [gig("first", "published", RIVERSIDE), gig("second", "declined", RIVERSIDE)];
      await submitVenueEvent(eventForm());
      await runAfterTasks();
      expect(world.notices).toHaveLength(1);
    });

    it("isn't kept quiet by the member's own gigs, or by events at another venue", async () => {
      world.gigs = [gig("own", "pending"), gig("attic", "pending", ATTIC)];
      await submitVenueEvent(eventForm());
      await runAfterTasks();
      expect(world.notices).toHaveLength(1);
    });
  });

  it("leaves a gig a director sends with Submit a gig a member's own, even at their venue", async () => {
    world.gigs = [gig("event", "pending", RIVERSIDE)];
    await submitGig(gigForm({ venue: RIVERSIDE }));
    await runAfterTasks();
    expect(world.saved[0].event.submittedBy).toEqual({
      profileId: MEMBER_ID,
      name: "Marcus Lane",
    });
    expect(paceCalls()).toEqual([["record", MEMBER_ID, null]]);
    expect(world.notices).toMatchObject([{ fromDirector: false }]);
  });

  it("needs a name on the profile, for the editors", async () => {
    world.profile = { ...membership("business", 120), first_name: " ", last_name: null };
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(VENUE_EVENT_MESSAGES.nameMissing));
    expect(wrote()).toBe(false);
  });

  it("says adding events isn't open while the website can't write to Sanity", async () => {
    world.open = false;
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(VENUE_EVENT_MESSAGES.closed));
    expect(world.calls).toEqual([]);
  });

  it("asks the director to try again when their links or the venue can't be read", async () => {
    world.linksError = { code: "57014", message: "statement timeout" };
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(GIG_MESSAGES.unavailable));
    world.linksError = null;
    world.sanityDown = true;
    expect(await submitVenueEvent(eventForm())).toEqual(refusal(GIG_MESSAGES.unavailable));
    expect(wrote()).toBe(false);
  });
});
