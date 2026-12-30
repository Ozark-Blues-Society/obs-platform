// @vitest-environment node
// The MailerLite group sync against a stand-in for MailerLite's API (./fake-api.ts) and a store
// kept in memory that works like the database: a run takes a member before working on them, and
// a member another run has taken can't be taken. supabase/tests/mailerlite_subscribers_test.sql
// tests the database's side; e2e/mailerlite-sync.spec.ts runs the sync against it.
import { describe, expect, it, vi } from "vitest";
import { createMailerLiteClient } from "./client";
import { FAKE_API_KEY, fakeMailerLite, type FakeMailerLite } from "./fake-api";
import { TOPIC_GROUPS } from "./topics";
import {
  MEMBER_GROUPS,
  syncMailerLite,
  type MailerLiteStore,
  type MailerLiteSyncOptions,
  type Member,
  type SyncedMember,
} from "./sync";

const ACTIVE = MEMBER_GROUPS.active;
const EXPIRING = MEMBER_GROUPS.expiring;
const LAPSED = MEMBER_GROUPS.lapsed;
const INDIVIDUAL = MEMBER_GROUPS.individual;
const ARTIST = MEMBER_GROUPS.artist;
const SPONSOR = MEMBER_GROUPS.sponsor;
const NEWSLETTER = TOPIC_GROUPS.newsletter;
const EVENTS = TOPIC_GROUPS.events;
/** A group that's neither the site's nor a list, such as one a volunteer made. */
const VOLUNTEERS = "Volunteers";

const ADA = "profile-ada";
const BO = "profile-bo";
const CY = "profile-cy";
const DI = "profile-di";

/** Four members: active, expiring, lapsed, and one who has never paid. */
function profiles(): Record<string, Member> {
  return {
    [ADA]: {
      email: "ada.quinn@example.com",
      firstName: "Ada",
      lastName: "Quinn",
      level: "artist",
      status: "active",
    },
    [BO]: {
      email: "bo.reyes@example.com",
      firstName: "Bo",
      lastName: null,
      level: "sponsor",
      status: "expiring",
    },
    [CY]: {
      email: "cy.okafor@example.com",
      firstName: null,
      lastName: "Okafor",
      level: "individual",
      status: "lapsed",
    },
    [DI]: {
      email: "di.mercer@example.com",
      firstName: "Di",
      lastName: "Mercer",
      level: null,
      status: null,
    },
  };
}

/** A store in memory, over these profiles (change them to change the members). */
function memoryStore(members: Record<string, Member>) {
  const rows = new Map<string, { synced: SyncedMember | null; taken: boolean }>();
  const copy = <T>(value: T): T => structuredClone(value);
  const store = {
    members,
    rows,
    list: vi.fn<MailerLiteStore["list"]>(async (profileIds) => {
      const wanted = (id: string) => !profileIds || profileIds.includes(id);
      return {
        members: new Map(
          Object.entries(members)
            .filter(([id, m]) => wanted(id) && m.level && m.status)
            .map(([id, m]) => [id, copy(m)]),
        ),
        synced: new Map(
          [...rows].filter(([id]) => wanted(id)).map(([id, row]) => [id, copy(row.synced)]),
        ),
      };
    }),
    claim: vi.fn<MailerLiteStore["claim"]>(async (profileId) => {
      const row = rows.get(profileId);
      if (row?.taken) return null;
      if (row) row.taken = true;
      else rows.set(profileId, { synced: null, taken: true });
      return {
        member: copy(members[profileId] ?? null),
        synced: copy(rows.get(profileId)!.synced),
      };
    }),
    finish: vi.fn<MailerLiteStore["finish"]>(async (profileId, synced) => {
      if (synced) rows.set(profileId, { synced: copy(synced), taken: false });
      else rows.delete(profileId);
      return copy(members[profileId] ?? null);
    }),
    release: vi.fn<MailerLiteStore["release"]>(async (profileId) => {
      const row = rows.get(profileId);
      if (row) row.taken = false;
    }),
  };
  return store satisfies MailerLiteStore;
}

function sync(
  api: FakeMailerLite,
  store: MailerLiteStore,
  extra: Partial<MailerLiteSyncOptions> = {},
) {
  return syncMailerLite({
    client: createMailerLiteClient({ apiKey: FAKE_API_KEY, fetch: api.fetch }),
    store,
    ...extra,
  });
}

const NOTHING = { synced: 0, removed: 0, claimedElsewhere: 0, deferred: 0, failed: 0, errors: [] };

/** The requests made since `from`, as "METHOD path". */
const requestsSince = (api: FakeMailerLite, from: number) =>
  api.requests.slice(from).map(({ method, path }) => `${method} ${path.split("?")[0]}`);

/** The member groups the subscriber with this address is in, by name. */
const memberGroupsOf = (api: FakeMailerLite, email: string) =>
  Object.values(MEMBER_GROUPS).filter((name) => api.membersOf(name).includes(email));

describe("syncMailerLite", () => {
  it("puts each member in their status's group and, until it lapses, their level's group", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 3 });

    expect([...api.groups.values()].sort()).toEqual(
      [...Object.values(MEMBER_GROUPS), NEWSLETTER, EVENTS].sort(),
    );
    expect(api.membersOf(ACTIVE)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(EXPIRING)).toEqual(["bo.reyes@example.com"]);
    expect(api.membersOf(LAPSED)).toEqual(["cy.okafor@example.com"]);
    expect(api.membersOf(ARTIST)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(SPONSOR)).toEqual(["bo.reyes@example.com"]);
    // Cy's membership lapsed: in the lapsed group only, not the Individual members'.
    expect(api.membersOf(INDIVIDUAL)).toEqual([]);
    expect(api.membersOf(INDIVIDUAL)).toEqual([]);
    // Di has never paid: not sent to MailerLite at all.
    expect(api.subscriber("di.mercer@example.com")).toBeUndefined();
    expect(api.subscriber("ada.quinn@example.com")?.fields).toEqual({
      name: "Ada",
      last_name: "Quinn",
    });
    expect(api.subscriber("bo.reyes@example.com")?.fields).toEqual({ name: "Bo" });
    // What MailerLite was given is recorded, and nobody is left taken.
    expect(store.rows.get(ADA)).toEqual({
      synced: {
        subscriberId: api.subscriber("ada.quinn@example.com")?.id,
        email: "ada.quinn@example.com",
        firstName: "Ada",
        lastName: "Quinn",
        groupIds: [api.groupId(ACTIVE), api.groupId(ARTIST)],
      },
      taken: false,
    });
    expect([...store.rows.keys()].sort()).toEqual([ADA, BO, CY]);
  });

  it("changes nothing when it runs again: its one request lists the groups", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    await sync(api, store);
    const before = api.requests.length;

    expect(await sync(api, store)).toEqual(NOTHING);

    expect(requestsSince(api, before)).toEqual(["GET groups"]);
    expect(store.claim).toHaveBeenCalledTimes(3);
  });

  it("adds each member with two requests, the look-up and the upsert, even one MailerLite has", async () => {
    const api = fakeMailerLite();
    for (const name of [...Object.values(MEMBER_GROUPS), NEWSLETTER, EVENTS]) api.addGroup(name);
    // Bo signed up on the blog before becoming a member.
    api.addSubscriber("bo.reyes@example.com", "active", [NEWSLETTER]);

    expect(await sync(api, memoryStore(profiles()))).toEqual({ ...NOTHING, synced: 3 });

    expect(requestsSince(api, 0)).toEqual([
      "GET groups",
      "GET subscribers/ada.quinn%40example.com",
      // The lists' groups, found once a run.
      "GET groups",
      "POST subscribers",
      "GET subscribers/bo.reyes%40example.com",
      "POST subscribers",
      "GET subscribers/cy.okafor%40example.com",
      "POST subscribers",
    ]);
  });

  it("uses a member group that another run made between listing the groups and making it", async () => {
    const api = fakeMailerLite();
    let artistGroup: string | undefined;
    const client = createMailerLiteClient({
      apiKey: FAKE_API_KEY,
      fetch: async (input, init) => {
        const body = init?.body ? (JSON.parse(String(init.body)) as { name?: unknown }) : {};
        if (!artistGroup && init?.method === "POST" && body.name === ARTIST)
          artistGroup = api.addGroup(ARTIST);
        return api.fetch(input, init);
      },
    });

    // MailerLite refuses the name that's now taken; the run finds the group by it instead.
    expect(await sync(api, memoryStore(profiles()), { client })).toEqual({
      ...NOTHING,
      synced: 3,
    });

    expect(api.groupId(ARTIST)).toBe(artistGroup);
    expect(api.membersOf(ARTIST)).toEqual(["ada.quinn@example.com"]);
    expect([...api.groups.values()].filter((name) => name === ARTIST)).toHaveLength(1);
  });

  it("makes the member groups that are missing and uses the ones that exist", async () => {
    const api = fakeMailerLite();
    const artistGroup = api.addGroup(ARTIST);
    const newsletter = api.addGroup(NEWSLETTER);
    api.addGroup(VOLUNTEERS);

    await sync(api, memoryStore(profiles()));

    expect(api.groupId(ARTIST)).toBe(artistGroup);
    expect(api.groupId(NEWSLETTER)).toBe(newsletter);
    // Five member groups and the Event announcements list.
    expect(api.requests.filter((r) => r.method === "POST" && r.path === "groups")).toHaveLength(6);
    expect(api.groups.size).toBe(9);
    expect(api.membersOf(VOLUNTEERS)).toEqual([]);
  });

  it("puts a member in both lists the first time, unless their membership lapsed, and never again", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());

    await sync(api, store);

    // Ada is active and Bo's membership is expiring; Cy's has lapsed, and Di has never paid.
    expect(api.membersOf(NEWSLETTER)).toEqual(["ada.quinn@example.com", "bo.reyes@example.com"]);
    expect(api.membersOf(EVENTS)).toEqual(["ada.quinn@example.com", "bo.reyes@example.com"]);
    // One upsert each, with the lists in it, and the lists aren't the sync's to keep.
    const ada = api.subscriber("ada.quinn@example.com")!;
    const adaUpserts = api.requests.filter(
      (r) => r.path === "subscribers" && r.body?.email === ada.email,
    );
    expect(adaUpserts).toHaveLength(1);
    expect(adaUpserts[0].body?.groups).toEqual([
      api.groupId(ACTIVE),
      api.groupId(ARTIST),
      api.groupId(NEWSLETTER),
      api.groupId(EVENTS),
    ]);
    expect(store.rows.get(ADA)?.synced?.groupIds).toEqual([
      api.groupId(ACTIVE),
      api.groupId(ARTIST),
    ]);

    // Ada switches Event announcements off on My Account; Bo unsubscribes from the newsletter in
    // MailerLite's preference center. Then their memberships change, and Cy renews.
    ada.groups.delete(api.groupId(EVENTS)!);
    api.subscriber("bo.reyes@example.com")!.groups.delete(api.groupId(NEWSLETTER)!);
    store.members[ADA].status = "expiring";
    store.members[BO].status = "lapsed";
    store.members[CY].status = "active";

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 3 });

    expect(api.membersOf(NEWSLETTER)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(EVENTS)).toEqual(["bo.reyes@example.com"]);
  });

  it("moves members between groups when their status or level changes", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    await sync(api, store);
    const ids = new Map([...api.subscribers.values()].map((s) => [s.email, s.id]));
    store.members[ADA].status = "expiring";
    store.members[BO].status = "lapsed";
    Object.assign(store.members[CY], { status: "active", level: "individual" });
    const before = api.requests.length;

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 3 });

    expect(api.membersOf(ACTIVE)).toEqual(["cy.okafor@example.com"]);
    expect(api.membersOf(EXPIRING)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(LAPSED)).toEqual(["bo.reyes@example.com"]);
    expect(api.membersOf(ARTIST)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(INDIVIDUAL)).toEqual(["cy.okafor@example.com"]);
    expect(api.membersOf(SPONSOR)).toEqual([]);
    // The same subscribers, moved by their MailerLite id: no new ones.
    expect(new Map([...api.subscribers.values()].map((s) => [s.email, s.id]))).toEqual(ids);
    expect(requestsSince(api, before).filter((r) => r === "POST subscribers")).toEqual([]);
  });

  it("takes people out of every member group once they aren't members, and leaves the rest", async () => {
    const api = fakeMailerLite();
    api.addSubscriber("ada.quinn@example.com", "active", [VOLUNTEERS]);
    const store = memoryStore(profiles());
    await sync(api, store);
    // Ada's payment is refunded and Bo's account deleted.
    Object.assign(store.members[ADA], { level: null, status: null });
    delete store.members[BO];

    expect(await sync(api, store)).toEqual({ ...NOTHING, removed: 2 });

    for (const name of Object.values(MEMBER_GROUPS)) {
      expect(api.membersOf(name)).not.toContain("ada.quinn@example.com");
      expect(api.membersOf(name)).not.toContain("bo.reyes@example.com");
    }
    // They stay in MailerLite, as they were, in the groups that aren't the website's, the lists
    // included.
    expect(api.membersOf(VOLUNTEERS)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(NEWSLETTER)).toEqual(["ada.quinn@example.com", "bo.reyes@example.com"]);
    expect(api.membersOf(EVENTS)).toEqual(["ada.quinn@example.com", "bo.reyes@example.com"]);
    expect(api.subscriber("ada.quinn@example.com")?.status).toBe("active");
    expect(api.subscriber("bo.reyes@example.com")).toBeDefined();
    expect([...store.rows.keys()]).toEqual([CY]);
  });

  it("adds members as active, with no email asking them to confirm, though the account uses double opt-in", async () => {
    const api = fakeMailerLite({ doubleOptIn: true });
    // Bo signed up on the blog and never confirmed their address.
    api.addSubscriber("bo.reyes@example.com", "unconfirmed", [NEWSLETTER]);

    expect(await sync(api, memoryStore(profiles()))).toEqual({ ...NOTHING, synced: 3 });

    // Decision 0019: they gave the Society their address when they joined.
    for (const email of [
      "ada.quinn@example.com",
      "bo.reyes@example.com",
      "cy.okafor@example.com",
    ]) {
      expect(api.subscriber(email)?.status, email).toBe("active");
    }
    expect(api.confirmationEmails).toEqual([]);
    expect(api.membersOf(NEWSLETTER)).toEqual(["ada.quinn@example.com", "bo.reyes@example.com"]);
    expect(api.membersOf(EXPIRING)).toEqual(["bo.reyes@example.com"]);
    // Each upsert says so; none asks for a resubscribe.
    const upserts = api.requests.filter((r) => r.method === "POST" && r.path === "subscribers");
    expect(upserts.map((r) => r.body?.status)).toEqual(["active", "active", "active"]);
    for (const { body } of api.requests) expect(body ?? {}).not.toHaveProperty("resubscribe");
  });

  it("never brings back someone who unsubscribed, bounced or marked a campaign as spam", async () => {
    const api = fakeMailerLite({ doubleOptIn: true });
    api.addSubscriber("ada.quinn@example.com", "unsubscribed", [VOLUNTEERS]);
    api.addSubscriber("bo.reyes@example.com", "junk");
    api.addSubscriber("cy.okafor@example.com", "bounced");
    const store = memoryStore(profiles());

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 3 });

    expect(api.subscriber("ada.quinn@example.com")?.status).toBe("unsubscribed");
    expect(api.subscriber("bo.reyes@example.com")?.status).toBe("junk");
    expect(api.subscriber("cy.okafor@example.com")?.status).toBe("bounced");
    // Still in their member groups (a campaign skips them), with their name and other groups.
    expect(api.membersOf(ACTIVE)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(ARTIST)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(SPONSOR)).toEqual(["bo.reyes@example.com"]);
    expect(api.membersOf(LAPSED)).toEqual(["cy.okafor@example.com"]);
    expect(api.membersOf(VOLUNTEERS)).toEqual(["ada.quinn@example.com"]);
    expect(api.subscriber("ada.quinn@example.com")?.fields).toEqual({
      name: "Ada",
      last_name: "Quinn",
    });
    // They chose to get nothing, so the lists leave them out.
    expect(api.membersOf(NEWSLETTER)).toEqual([]);
    expect(api.membersOf(EVENTS)).toEqual([]);

    // Ada moves to an address someone who unsubscribed already has: MailerLite won't move her
    // subscriber there, so she's added under it, and that subscriber stays unsubscribed too.
    api.addSubscriber("ada.q@example.com", "unsubscribed");
    store.members[ADA].email = "ada.q@example.com";
    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 1 });
    expect(api.subscriber("ada.q@example.com")?.status).toBe("unsubscribed");
    expect(api.membersOf(ACTIVE)).toEqual(["ada.q@example.com"]);

    // Not one request sent a status, or asked for a resubscribe.
    for (const { body } of api.requests) {
      expect(body ?? {}).not.toHaveProperty("status");
      expect(body ?? {}).not.toHaveProperty("resubscribe");
    }
    expect(api.confirmationEmails).toEqual([]);
  });

  it("gives MailerLite a member's new address and name", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    await sync(api, store);
    const id = api.subscriber("ada.quinn@example.com")?.id;
    // A new address and name; a first name alone; a last name taken away.
    Object.assign(store.members[ADA], { email: "ada.q@example.com", firstName: "Adaline" });
    Object.assign(store.members[BO], { firstName: "Bonnie" });
    Object.assign(store.members[CY], { lastName: null });

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 3 });

    const ada = api.subscriber("ada.q@example.com");
    expect(ada?.id).toBe(id);
    expect(ada?.fields).toEqual({ name: "Adaline", last_name: "Quinn" });
    expect(api.subscriber("ada.quinn@example.com")).toBeUndefined();
    expect(api.membersOf(ACTIVE)).toEqual(["ada.q@example.com"]);
    expect(api.subscriber("bo.reyes@example.com")?.fields).toEqual({
      name: "Bonnie",
      last_name: null,
    });
    expect(api.subscriber("cy.okafor@example.com")?.fields).toEqual({
      name: null,
      last_name: null,
    });
  });

  it("adds a member under their new address when MailerLite won't move the old subscriber", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    await sync(api, store);
    // The new address is already a subscriber, from MailerLite's own sign-up form, and in a member
    // group that nothing records (a volunteer put them there, say).
    api.addSubscriber("ada.q@example.com", "active", [VOLUNTEERS, SPONSOR]);
    store.members[ADA].email = "ada.q@example.com";

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 1 });

    // In exactly the member groups Ada belongs in.
    expect(memberGroupsOf(api, "ada.q@example.com")).toEqual([ACTIVE, ARTIST]);
    expect(api.membersOf(VOLUNTEERS)).toEqual(["ada.q@example.com"]);
    // Not Ada's first time: that subscriber's lists stay theirs.
    expect(api.membersOf(EVENTS)).not.toContain("ada.q@example.com");
    // The old subscriber is out of the member groups, and otherwise left alone: still on the lists
    // their first sync gave them.
    const old = api.subscriber("ada.quinn@example.com")!;
    expect([...old.groups].map((id) => api.groups.get(id)).sort()).toEqual([EVENTS, NEWSLETTER]);
    expect(store.rows.get(ADA)?.synced?.subscriberId).toBe(api.subscriber("ada.q@example.com")?.id);
  });

  it("adds a member again when their subscriber was deleted in MailerLite", async () => {
    const api = fakeMailerLite({ doubleOptIn: true });
    const store = memoryStore(profiles());
    await sync(api, store);
    api.subscribers.delete(api.subscriber("ada.quinn@example.com")!.id);
    store.members[ADA].status = "expiring";

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 1 });

    expect(api.membersOf(EXPIRING)).toEqual(["ada.quinn@example.com", "bo.reyes@example.com"]);
    expect(api.membersOf(ARTIST)).toEqual(["ada.quinn@example.com"]);
    // Active again, with no email asking her to confirm.
    expect(api.subscriber("ada.quinn@example.com")?.status).toBe("active");
    expect(api.confirmationEmails).toEqual([]);
  });

  it("adds a member again in exactly their groups when another subscriber now has their address", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    await sync(api, store);
    // Ada's subscriber was deleted in MailerLite, and her address came back in an import that a
    // volunteer put in a member group.
    api.subscribers.delete(api.subscriber("ada.quinn@example.com")!.id);
    api.addSubscriber("ada.quinn@example.com", "active", [SPONSOR]);
    store.members[ADA].status = "expiring";

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 1 });

    expect(memberGroupsOf(api, "ada.quinn@example.com")).toEqual([EXPIRING, ARTIST]);
  });

  it("makes a member group again, with its members, when it was deleted in MailerLite", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    await sync(api, store);
    const artistGroup = api.groupId(ARTIST)!;
    api.groups.delete(artistGroup);
    for (const subscriber of api.subscribers.values()) subscriber.groups.delete(artistGroup);

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 1 });

    expect(api.groupId(ARTIST)).not.toBe(artistGroup);
    expect(api.membersOf(ARTIST)).toEqual(["ada.quinn@example.com"]);
  });

  it("syncs only the members it's given, after a change to them", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());

    expect(await sync(api, store, { profileIds: [ADA, DI] })).toEqual({ ...NOTHING, synced: 1 });

    expect([...api.subscribers.values()].map((s) => s.email)).toEqual(["ada.quinn@example.com"]);
    expect(store.list).toHaveBeenCalledWith([ADA, DI]);
  });

  it("leaves a member another run is syncing to that run", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    store.rows.set(BO, { synced: null, taken: true });

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 2, claimedElsewhere: 1 });

    expect(api.subscriber("bo.reyes@example.com")).toBeUndefined();
  });

  it("goes round again when a member changes while it syncs them", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    const finish = store.finish.getMockImplementation()!;
    // Ada renews at a new level just as the first pass records what it did.
    store.finish.mockImplementationOnce(async (profileId, synced) => {
      Object.assign(store.members[ADA], { level: "individual", status: "active" });
      return finish(profileId, synced);
    });

    expect(await sync(api, store, { profileIds: [ADA] })).toEqual({ ...NOTHING, synced: 1 });

    expect(api.membersOf(INDIVIDUAL)).toEqual(["ada.quinn@example.com"]);
    expect(api.membersOf(ARTIST)).toEqual([]);
    expect(store.claim).toHaveBeenCalledTimes(2);
    expect(store.rows.get(ADA)?.taken).toBe(false);
  });

  it("starts no request after the deadline and leaves the rest for the next run", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    // The clock moves one step per request: listing the groups and making them takes 7, then
    // looking Ada up and finding and making the lists' groups 4 more, before her upsert.
    const clock = () => api.requests.length;

    expect(await sync(api, store, { clock, deadline: 12 })).toEqual({
      ...NOTHING,
      synced: 1,
      deferred: 2,
    });
    expect([...api.subscribers.values()].map((s) => s.email)).toEqual(["ada.quinn@example.com"]);
    expect(store.release).toHaveBeenCalledExactlyOnceWith(BO);
    const before = api.requests.length;

    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 2 });
    expect(api.membersOf(LAPSED)).toEqual(["cy.okafor@example.com"]);
    // Bo's first sync stopped before MailerLite had him, so there was nothing to tidy up.
    expect(requestsSince(api, before).filter((r) => r.startsWith("DELETE"))).toEqual([]);
    // Retried, his first sync still put him on the lists.
    expect(api.membersOf(NEWSLETTER)).toContain("bo.reyes@example.com");
    expect(api.membersOf(EVENTS)).toContain("bo.reyes@example.com");
  });

  it("takes a member out of the groups a first sync that stopped partway left them in", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    // MailerLite adds Ada, but its answer comes after the client has given up waiting.
    let answerLost = false;
    const client = createMailerLiteClient({
      apiKey: FAKE_API_KEY,
      fetch: async (input, init) => {
        const response = await api.fetch(input, init);
        if (!answerLost && requestsSince(api, api.requests.length - 1)[0] === "POST subscribers") {
          answerLost = true;
          throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        }
        return response;
      },
    });

    expect(await sync(api, store, { client, profileIds: [ADA] })).toEqual({
      ...NOTHING,
      failed: 1,
      errors: [
        "MailerLite sync: syncing profile profile-ada failed: The operation was aborted due to timeout",
      ],
    });
    expect(memberGroupsOf(api, "ada.quinn@example.com")).toEqual([ACTIVE, ARTIST]);
    // Nothing records them: her record has no subscriber.
    expect(store.rows.get(ADA)).toEqual({ synced: null, taken: false });

    // Her membership is about to end by the time the next run gets to her.
    store.members[ADA].status = "expiring";
    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 3 });

    expect(memberGroupsOf(api, "ada.quinn@example.com")).toEqual([EXPIRING, ARTIST]);
    expect(store.rows.get(ADA)?.synced?.groupIds).toEqual([
      api.groupId(EXPIRING),
      api.groupId(ARTIST),
    ]);
    // So once it ends, she's in the Lapsed members' group only.
    store.members[ADA].status = "lapsed";
    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 1 });
    expect(memberGroupsOf(api, "ada.quinn@example.com")).toEqual([LAPSED]);
  });

  it("does the same for someone who unsubscribed, when the deadline stopped their first sync", async () => {
    const api = fakeMailerLite();
    api.addSubscriber("ada.quinn@example.com", "unsubscribed", [VOLUNTEERS]);
    const store = memoryStore(profiles());
    // The clock moves one step per request: listing and making the groups takes 7, then looking
    // Ada up and adding her to her first group 2 more.
    const clock = () => api.requests.length;

    expect(await sync(api, store, { profileIds: [ADA], clock, deadline: 9 })).toEqual({
      ...NOTHING,
      deferred: 1,
    });
    expect(memberGroupsOf(api, "ada.quinn@example.com")).toEqual([ACTIVE]);
    expect(store.rows.get(ADA)).toEqual({ synced: null, taken: false });

    store.members[ADA].status = "expiring";
    expect(await sync(api, store, { profileIds: [ADA] })).toEqual({ ...NOTHING, synced: 1 });

    expect(memberGroupsOf(api, "ada.quinn@example.com")).toEqual([EXPIRING, ARTIST]);
    // Still unsubscribed, and still in the group that isn't the website's.
    expect(api.subscriber("ada.quinn@example.com")?.status).toBe("unsubscribed");
    expect(api.membersOf(VOLUNTEERS)).toEqual(["ada.quinn@example.com"]);
  });

  it("takes someone out of every member group after an unfinished first sync, once no longer a member", async () => {
    const api = fakeMailerLite();
    // A first sync of Ada's stopped once MailerLite had put her in two member groups and a list.
    api.addSubscriber("ada.quinn@example.com", "active", [ACTIVE, ARTIST, NEWSLETTER]);
    const store = memoryStore(profiles());
    store.rows.set(ADA, { synced: null, taken: false });
    // Then her payment was refunded.
    Object.assign(store.members[ADA], { level: null, status: null });

    expect(await sync(api, store, { profileIds: [ADA] })).toEqual(NOTHING);

    expect(memberGroupsOf(api, "ada.quinn@example.com")).toEqual([]);
    expect(api.membersOf(NEWSLETTER)).toEqual(["ada.quinn@example.com"]);
    expect(store.rows.has(ADA)).toBe(false);
  });

  it("stops without an error when MailerLite asks it to slow down", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    api.fail((r) => r.method === "POST" && r.path === "subscribers", 429);

    expect(await sync(api, store)).toEqual({ ...NOTHING, deferred: 3 });
    expect(await sync(api, store)).toEqual({ ...NOTHING, synced: 3 });
  });

  it("goes on with the others when MailerLite refuses a member, and logs no address", async () => {
    const api = fakeMailerLite();
    const members = profiles();
    members[ADA].email = "ada.quinn@localhost";
    const store = memoryStore(members);

    const summary = await sync(api, store);

    expect(summary).toEqual({
      ...NOTHING,
      synced: 2,
      failed: 1,
      errors: [
        "MailerLite sync: syncing profile profile-ada failed: MailerLite refused to add a subscriber (HTTP 422): The given data was invalid.",
      ],
    });
    // Ada stays due: her row has no subscriber, and nobody holds her.
    expect(store.rows.get(ADA)).toEqual({ synced: null, taken: false });
  });

  it("stops at an error that isn't about one member", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    api.fail((r) => r.method === "POST" && r.path === "subscribers", 503, Infinity);

    expect(await sync(api, store)).toEqual({
      ...NOTHING,
      failed: 1,
      deferred: 2,
      errors: [
        "MailerLite sync: syncing profile profile-ada failed: MailerLite refused to add a subscriber (HTTP 503): Server Error",
      ],
    });

    const refused = await syncMailerLite({
      client: createMailerLiteClient({ apiKey: "a-revoked-key", fetch: api.fetch }),
      store,
    });
    expect(refused).toEqual({
      ...NOTHING,
      errors: [
        "MailerLite sync: finding or making the member groups failed: MailerLite refused to list the groups (HTTP 401): Unauthenticated.",
      ],
    });
  });

  it("calls nobody while there are no members", async () => {
    const api = fakeMailerLite();
    const members = profiles();

    expect(await sync(api, memoryStore({ [DI]: members[DI] }))).toEqual(NOTHING);
    expect(api.requests).toEqual([]);
  });

  it("reports a failure to read the members, without throwing", async () => {
    const api = fakeMailerLite();
    const store = memoryStore(profiles());
    store.list.mockRejectedValueOnce(new Error("Reading profiles: PGRST000 connection refused"));

    expect(await sync(api, store)).toEqual({
      ...NOTHING,
      errors: [
        "MailerLite sync: reading the members failed: Reading profiles: PGRST000 connection refused",
      ],
    });
    expect(api.requests).toEqual([]);
  });
});
