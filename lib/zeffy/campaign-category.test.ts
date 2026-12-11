// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isMembershipCategory } from "./campaign-category";
import { paymentSchema } from "./schemas";

describe("isMembershipCategory", () => {
  it.each([
    "MembershipV2",
    "membership",
    "Membership",
    "MEMBERSHIPV2",
    "membershipv2",
    "membership_v3",
  ])("counts %j as the membership form's", (category) => {
    expect(isMembershipCategory(category)).toBe(true);
  });

  it.each(["event", "donation", "fundraiser", "custom", "", "member", "Annual membership"])(
    "doesn't count %j",
    (category) => {
      expect(isMembershipCategory(category)).toBe(false);
    },
  );

  it("counts only the snapshot's membership among a payment's categories", () => {
    expect(paymentSchema.shape.campaign_category.options.filter(isMembershipCategory)).toEqual([
      "membership",
    ]);
  });
});
