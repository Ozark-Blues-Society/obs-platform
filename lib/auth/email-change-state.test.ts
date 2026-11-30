// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkNewEmail, EMAIL_CHANGE_MESSAGES, emailChangeProblem } from "./email-change-state";

const CURRENT = "hazel.monroe@example.com";

describe("checkNewEmail", () => {
  it("takes a new address, trimmed and lowercased as Supabase Auth stores it", () => {
    expect(checkNewEmail("  Hazel.Blues@Example.ORG ", CURRENT)).toEqual({
      ok: true,
      email: "hazel.blues@example.org",
    });
  });

  it.each([
    ["nothing", "", EMAIL_CHANGE_MESSAGES.missing],
    ["only spaces", "   ", EMAIL_CHANGE_MESSAGES.missing],
    ["no form field", null, EMAIL_CHANGE_MESSAGES.missing],
    ["no @", "hazel.example.com", EMAIL_CHANGE_MESSAGES.invalid],
    ["no dot in the domain", "hazel@example", EMAIL_CHANGE_MESSAGES.invalid],
    ["a space inside", "hazel monroe@example.com", EMAIL_CHANGE_MESSAGES.invalid],
    ["the current address", CURRENT, EMAIL_CHANGE_MESSAGES.same],
    [
      "the current address, typed another way",
      " Hazel.Monroe@EXAMPLE.com",
      EMAIL_CHANGE_MESSAGES.same,
    ],
  ])("explains %s", (_case, value, message) => {
    expect(checkNewEmail(value, CURRENT)).toMatchObject({ ok: false, message });
  });

  it("compares with the current address whatever case the profile has it in", () => {
    expect(checkNewEmail(CURRENT, "Hazel.Monroe@Example.com")).toMatchObject({
      ok: false,
      message: EMAIL_CHANGE_MESSAGES.same,
    });
  });
});

describe("emailChangeProblem", () => {
  it.each([
    ["email_exists", EMAIL_CHANGE_MESSAGES.taken],
    ["validation_failed", EMAIL_CHANGE_MESSAGES.invalid],
    ["email_address_invalid", EMAIL_CHANGE_MESSAGES.invalid],
    ["over_email_send_rate_limit", EMAIL_CHANGE_MESSAGES.tooSoon],
    ["over_request_rate_limit", EMAIL_CHANGE_MESSAGES.tooManyAttempts],
    ["email_address_not_authorized", EMAIL_CHANGE_MESSAGES.unavailable],
    ["unexpected_failure", EMAIL_CHANGE_MESSAGES.unavailable],
    [undefined, EMAIL_CHANGE_MESSAGES.unavailable],
  ])("tells a member whose change Supabase Auth refused with %s what to do", (code, message) => {
    expect(emailChangeProblem({ code })).toBe(message);
  });
});

// The page and the email say both addresses get a link, both are needed, and they last an hour.
describe("Supabase Auth's settings for the change (supabase/config.jsonc)", () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const config = read("supabase/config.jsonc");

  it("emails both the current and the new address, and changes it once both links are used", () => {
    expect(config).toMatch(/"double_confirm_changes":\s*true/);
  });

  it("gives each link an hour, as the page and the email say", () => {
    expect(config).toMatch(/"otp_expiry":\s*3600\b/);
    expect(read("supabase/templates/email-change.html")).toContain("within an hour");
  });

  it("sends the site's own email, whose link opens /auth/confirm without using itself up", () => {
    const entry =
      /"email_change":\s*\{[^}]*"content_path":\s*"\.\/(supabase\/templates\/[^"]+)"/.exec(config);
    expect(entry, "auth.email.template.email_change in supabase/config.jsonc").not.toBeNull();
    const path = entry![1];
    expect(existsSync(new URL(`../../${path}`, import.meta.url))).toBe(true);

    const template = read(path);
    // The page's button verifies the token, so link scanners can't use it up. Supabase's own
    // ConfirmationURL would verify it as soon as anything opened it.
    expect(template).toContain(
      'href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email_change"',
    );
    expect(template).not.toContain("ConfirmationURL");
    // Both readers see what's changing.
    expect(template).toContain("{{ .Email }}");
    expect(template).toContain("{{ .NewEmail }}");
  });
});
