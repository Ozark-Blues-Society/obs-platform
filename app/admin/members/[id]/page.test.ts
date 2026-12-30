import { afterEach, describe, expect, it, vi } from "vitest";
import { NOT_FOUND_TITLE } from "@/components/layout/not-found-content";
import { getMemberWithPayments } from "@/lib/admin/member-payments";
import { seesMemberList } from "@/lib/admin/members";
import { generateMetadata } from "./page";

// The member page's title (op-3ad.22): "Page not found" when the address is no member's, as the
// page itself is then; e2e/admin-member-payments.spec.ts checks it in the browser. The session and
// the database are stand-ins here: a signed-in member, their role and the member read.
vi.mock("@/lib/auth/user", () => ({
  requireUser: vi.fn(async () => ({ id: "00000000-0000-4000-8000-0000000000aa", email: null })),
}));
vi.mock("@/lib/admin/members", () => ({ seesMemberList: vi.fn() }));
vi.mock("@/lib/admin/member-payments", () => ({ getMemberWithPayments: vi.fn() }));
vi.mock("@/lib/admin/member-payment-actions", () => ({ recordPayment: vi.fn() }));

const MEMBER_ID = "00000000-0000-4000-8000-000000000001";
const MEMBER_TITLE = "Member · Ozark Blues Society";
const MEMBER = {
  member: {
    id: MEMBER_ID,
    firstName: "Ada",
    lastName: "Zz",
    email: "ada@example.com",
    phone: null,
    level: "artist" as const,
    expiresAt: "2027-06-01T05:00:00.000Z",
    autoRenew: false,
    joinedAt: "2025-06-01T05:00:00.000Z",
  },
  payments: [],
};

const titleFor = async (id: string) =>
  (await generateMetadata({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }))
    .title;

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("a member's page's title", () => {
  it("is Member for a member's page", async () => {
    vi.mocked(seesMemberList).mockResolvedValue(true);
    vi.mocked(getMemberWithPayments).mockResolvedValue(MEMBER);

    expect(await titleFor(MEMBER_ID)).toBe(MEMBER_TITLE);
    expect(getMemberWithPayments).toHaveBeenCalledWith(MEMBER_ID);
  });

  it("says Page not found when no member has the id", async () => {
    vi.mocked(seesMemberList).mockResolvedValue(true);
    vi.mocked(getMemberWithPayments).mockResolvedValue(null);

    expect(await titleFor(MEMBER_ID)).toBe(NOT_FOUND_TITLE);
  });

  it("and when the address can't be a member's, with nothing read", async () => {
    expect(await titleFor("not-a-member")).toBe(NOT_FOUND_TITLE);
    expect(seesMemberList).not.toHaveBeenCalled();
    expect(getMemberWithPayments).not.toHaveBeenCalled();
  });

  it("tells staff without the role nothing: Member, and no member read", async () => {
    vi.mocked(seesMemberList).mockResolvedValue(false);

    expect(await titleFor(MEMBER_ID)).toBe(MEMBER_TITLE);
    expect(getMemberWithPayments).not.toHaveBeenCalled();
  });

  it("stays Member when the member can't be read, as the page says so", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(seesMemberList).mockResolvedValue(true);
    vi.mocked(getMemberWithPayments).mockRejectedValue(new Error("Reading profile failed"));

    expect(await titleFor(MEMBER_ID)).toBe(MEMBER_TITLE);
    expect(logged).toHaveBeenCalledOnce();
  });
});
