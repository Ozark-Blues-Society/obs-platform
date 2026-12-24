// @vitest-environment node
// The requests the former member store makes to Supabase's Data API, with a stand-in for fetch.
// e2e/daily-jobs.spec.ts runs the store against the local database.
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { createFormerMemberStore } from "./former-member-store";

const NOW = new Date("2031-12-15T14:00:00Z");
const ADA = "00000000-0000-4000-8100-000000000021";
const BO = "00000000-0000-4000-8100-000000000022";

/** A store whose Data API answers every request with `status` and `body` (none if undefined). */
function storeAnswering(status: number, body: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    body === undefined ? new Response(null, { status }) : Response.json(body, { status }),
  );
  const client = createClient("http://127.0.0.1:54321", "test-service-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch },
  });
  const request = () => {
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0];
    return {
      path: new URL(String(url)).pathname,
      method: init?.method,
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    };
  };
  /** The request's query string, as name and value. */
  const query = () => Object.fromEntries(new URL(String(fetch.mock.calls[0][0])).searchParams);
  return { store: createFormerMemberStore(client), request, query };
}

describe("createFormerMemberStore", () => {
  it("lists the members due as of the run's time", async () => {
    const { store, request } = storeAnswering(200, [ADA, BO]);

    expect(await store.due(NOW)).toEqual([ADA, BO]);
    expect(request()).toEqual({
      path: "/rest/v1/rpc/former_members_to_delete",
      method: "POST",
      body: { p_now: "2031-12-15T14:00:00.000Z" },
    });
  });

  it("deletes one member as of the run's time, and says whether they were still due", async () => {
    const { store, request } = storeAnswering(200, true);

    expect(await store.delete(ADA, NOW)).toBe(true);
    expect(request()).toEqual({
      path: "/rest/v1/rpc/delete_former_member",
      method: "POST",
      body: { p_profile_id: ADA, p_now: "2031-12-15T14:00:00.000Z" },
    });
    expect(await storeAnswering(200, false).store.delete(ADA, NOW)).toBe(false);
  });

  it("deletes the payments with no member due as of the run's time, and counts them", async () => {
    const { store, request } = storeAnswering(200, 3);

    expect(await store.deletePaymentsWithoutMember(NOW)).toBe(3);
    expect(request()).toEqual({
      path: "/rest/v1/rpc/delete_payments_without_member",
      method: "POST",
      body: { p_now: "2031-12-15T14:00:00.000Z" },
    });
  });

  it("reads the deleted members noted for their gigs, the longest noted first, 50 at a time", async () => {
    const { store, request, query } = storeAnswering(200, [
      { profile_id: ADA },
      { profile_id: BO },
    ]);

    expect(await store.notedGigSenders()).toEqual([ADA, BO]);
    expect(request()).toEqual({
      path: "/rest/v1/gig_sender_removals",
      method: "GET",
      body: undefined,
    });
    expect(query()).toEqual({
      select: "profile_id",
      order: "account_deleted_at.asc,profile_id.asc",
      limit: "50",
    });
  });

  it("forgets one of them", async () => {
    const { store, request, query } = storeAnswering(204, undefined);

    await store.forgetGigSender(ADA);
    expect(request()).toEqual({
      path: "/rest/v1/gig_sender_removals",
      method: "DELETE",
      body: undefined,
    });
    expect(query()).toEqual({ profile_id: `eq.${ADA}` });
  });

  it("refuses an answer it can't use, rather than guessing", async () => {
    await expect(storeAnswering(200, null).store.due(NOW)).rejects.toThrow(
      "former_members_to_delete returned something other than profile ids",
    );
    await expect(storeAnswering(200, [{ id: ADA }]).store.due(NOW)).rejects.toThrow(
      "former_members_to_delete returned something other than profile ids",
    );
    await expect(storeAnswering(200, null).store.delete(ADA, NOW)).rejects.toThrow(
      "delete_former_member returned no answer",
    );
    await expect(storeAnswering(200, null).store.deletePaymentsWithoutMember(NOW)).rejects.toThrow(
      "delete_payments_without_member returned no count",
    );
    await expect(
      storeAnswering(200, [{ profile_id: ADA }, { id: BO }]).store.notedGigSenders(),
    ).rejects.toThrow("gig_sender_removals returned something other than profile ids");
  });

  it("throws the database's error code and message, without the row it's about", async () => {
    const denied = (name: string) => ({
      code: "42501",
      message: `permission denied for function ${name}`,
      details: "Key (email)=(ada@example.com)",
    });

    const due = storeAnswering(403, denied("former_members_to_delete")).store.due(NOW);
    await expect(due).rejects.toThrow(
      /^former_members_to_delete: 42501 permission denied for function former_members_to_delete$/,
    );
    const deletion = storeAnswering(403, denied("delete_former_member")).store.delete(ADA, NOW);
    await expect(deletion).rejects.toThrow(
      /^delete_former_member: 42501 permission denied for function delete_former_member$/,
    );
    const payments = storeAnswering(
      403,
      denied("delete_payments_without_member"),
    ).store.deletePaymentsWithoutMember(NOW);
    await expect(payments).rejects.toThrow(
      /^delete_payments_without_member: 42501 permission denied for function delete_payments_without_member$/,
    );

    const tableDenied = {
      code: "42501",
      message: "permission denied for table gig_sender_removals",
      details: "Key (profile_id)=(00000000-0000-4000-8100-000000000021)",
    };
    await expect(storeAnswering(403, tableDenied).store.notedGigSenders()).rejects.toThrow(
      /^Reading gig_sender_removals: 42501 permission denied for table gig_sender_removals$/,
    );
    await expect(storeAnswering(403, tableDenied).store.forgetGigSender(ADA)).rejects.toThrow(
      /^Deleting from gig_sender_removals: 42501 permission denied for table gig_sender_removals$/,
    );
  });
});
