// @vitest-environment node
// The renewal reminders (30 and 7 days before a membership ends), the notices that members on
// yearly auto-renew get instead (decision 0007), and the lapsed note (14 days after), which has its
// own version for them too (decision 0021). The daily email job (backlog E-2) sends them.
// emails/templates.test.ts checks what every template shares.
import { describe, expect, it } from "vitest";
import { ZEFFY_MANAGE_PAYMENT_URL } from "../lib/zeffy/manage-payment";
import type { RenewalReminderProps } from "./_components/renewal";
import type { EmailTemplate } from "./_lib/template";
import MembershipLapsedEmail from "./membership-lapsed";
import { renderEmail } from "./render";
import RenewalFailedEmail from "./renewal-failed";
import RenewalLastNoticeEmail from "./renewal-last-notice";
import RenewalLastReminderEmail from "./renewal-last-reminder";
import RenewalNoticeEmail from "./renewal-notice";
import RenewalReminderEmail from "./renewal-reminder";

describe("renewal reminder", () => {
  it("says when the membership ends and how to renew it", async () => {
    const { subject, html, text } = await renderEmail(
      RenewalReminderEmail,
      RenewalReminderEmail.PreviewProps,
    );

    expect(subject).toBe("Time to renew your Ozark Blues Society membership");
    expect(html).toContain("Time to renew, Jordan");
    expect(text).toContain("Your membership ends on December 26, 2026.");
    expect(text).toMatch(/Membership +Artist\n/);
    expect(text).toMatch(/Member until +December 26, 2026\n/);
    expect(text).toContain("Pay for another year, or choose yearly auto-renew");
    expect(text).toContain("isn't set to renew automatically");
  });
});

describe("last renewal reminder", () => {
  it("puts the end date in the subject and says access ends with the membership", async () => {
    const { subject, text } = await renderEmail(
      RenewalLastReminderEmail,
      RenewalLastReminderEmail.PreviewProps,
    );

    expect(subject).toBe("Last reminder: your membership ends on December 3, 2026");
    expect(text).toContain("Your membership ends soon, Jordan");
    expect(text).toContain("this is our last reminder");
    expect(text).toContain("your access to members-only events and pages ends with it");
    expect(text).toMatch(/Member until +December 3, 2026\n/);
  });

  it("dates the end in the Society's time zone", async () => {
    // 9:30 PM on Dec 3 in the Ozarks is already Dec 4 in UTC.
    const { subject, text } = await renderEmail(RenewalLastReminderEmail, {
      ...RenewalLastReminderEmail.PreviewProps,
      expiresAt: "2026-12-04T03:30:00Z",
    });

    expect(subject).toBe("Last reminder: your membership ends on December 3, 2026");
    expect(text).toMatch(/Member until +December 3, 2026\n/);
  });
});

describe("the Artist Directory in the renewal reminders", () => {
  const LINE =
    "If you have a listing in our Artist Directory, it's removed when your membership ends. It comes back when you renew as an Artist member.";
  const reminders = {
    "the first reminder": (props: Partial<RenewalReminderProps>) =>
      renderEmail(RenewalReminderEmail, { ...RenewalReminderEmail.PreviewProps, ...props }),
    "the last reminder": (props: Partial<RenewalReminderProps>) =>
      renderEmail(RenewalLastReminderEmail, { ...RenewalLastReminderEmail.PreviewProps, ...props }),
  };

  it.each(Object.entries(reminders))("is in %s to Artists only", async (_, render) => {
    expect((await render({ level: "artist" })).text).toContain(LINE);
    for (const level of ["individual", "sponsor"] as const) {
      expect((await render({ level })).text).not.toContain("Artist Directory");
    }
  });

  it("isn't in the notices to members whose membership renews by itself", async () => {
    for (const Notice of [RenewalNoticeEmail, RenewalLastNoticeEmail]) {
      const props = { ...Notice.PreviewProps, level: "artist" as const };
      const { text } = await renderEmail(Notice, props);
      expect(text).not.toContain("Artist Directory");
    }
  });
});

describe("renewal notice, for members on auto-renew", () => {
  it("says the membership renews by itself on its renewal date, with nothing to do", async () => {
    const { subject, html, text } = await renderEmail(
      RenewalNoticeEmail,
      RenewalNoticeEmail.PreviewProps,
    );

    expect(subject).toBe("Your Ozark Blues Society membership renews on December 26, 2026");
    expect(html).toContain("Your renewal is coming up, Jordan");
    expect(text).toContain("so it renews by itself on December 26, 2026.");
    expect(text).toContain("there's nothing you need to do");
    expect(text).toMatch(/Membership +Artist\n/);
    expect(text).toMatch(/Renewal date +December 26, 2026\n/);
    expect(text).toContain("is set to renew automatically. We let you know 30 days and 7 days");
  });
});

describe("last renewal notice, for members on auto-renew", () => {
  it("puts the renewal date in the subject and says it's the last notice", async () => {
    const { subject, text } = await renderEmail(
      RenewalLastNoticeEmail,
      RenewalLastNoticeEmail.PreviewProps,
    );

    expect(subject).toBe("Reminder: your membership renews on December 3, 2026");
    expect(text).toContain("Your membership renews soon, Jordan");
    expect(text).toContain("renews by itself on December 3, 2026, and this is our last notice");
    expect(text).toMatch(/Renewal date +December 3, 2026\n/);
  });

  it("dates the renewal in the Society's time zone", async () => {
    // 9:30 PM on Dec 3 in the Ozarks is already Dec 4 in UTC.
    const { subject, text } = await renderEmail(RenewalLastNoticeEmail, {
      ...RenewalLastNoticeEmail.PreviewProps,
      expiresAt: "2026-12-04T03:30:00Z",
    });

    expect(subject).toBe("Reminder: your membership renews on December 3, 2026");
    expect(text).toMatch(/Renewal date +December 3, 2026\n/);
  });
});

describe.each([
  {
    name: "renewal notice",
    render: (overrides: Partial<RenewalReminderProps>) =>
      renderEmail(RenewalNoticeEmail, { ...RenewalNoticeEmail.PreviewProps, ...overrides }),
    untitled: "Your renewal is coming up",
  },
  {
    name: "last renewal notice",
    render: (overrides: Partial<RenewalReminderProps>) =>
      renderEmail(RenewalLastNoticeEmail, { ...RenewalLastNoticeEmail.PreviewProps, ...overrides }),
    untitled: "Your membership renews soon",
  },
])("$name", ({ render, untitled }) => {
  it("links to Zeffy, where the member updates their card or turns auto-renew off", async () => {
    const { html, text } = await render({});

    expect(html).toContain(`href="${ZEFFY_MANAGE_PAYMENT_URL}"`);
    expect(text).toContain(`Manage payment or auto-renew on Zeffy ${ZEFFY_MANAGE_PAYMENT_URL}`);
    expect(text).toContain("sign in to Zeffy with the email address you paid with");
  });

  it("doesn't ask the member to pay or to renew, as the reminders do", async () => {
    const { html, text } = await render({ siteUrl: "https://example.org" });

    expect(html).not.toContain('href="https://example.org/join"');
    for (const ask of [
      "Renew your membership",
      "Pay for another year",
      "Time to renew",
      "Renew before then",
      "If you haven't renewed",
      "isn't set to renew automatically",
    ]) {
      expect(text).not.toContain(ask);
    }
    expect(text).not.toMatch(/\bpay\b/i);
  });

  it("names the member's level", async () => {
    const { text } = await render({ level: "sponsor" });

    expect(text).toMatch(/Membership +Sponsor\n/);
  });

  it("greets members without a first name", async () => {
    for (const firstName of [null, "", "  "]) {
      const { html, text } = await render({ firstName });

      expect(text).toContain(untitled);
      expect(html).not.toMatch(/<h1[^>]*>\s*,|,\s*<\/h1>/);
    }
  });

  it("shows a name as text, never as markup", async () => {
    const { html } = await render({ firstName: '<b onclick="alert(1)">Jo</b>' });

    expect(html).not.toContain("<b onclick");
    expect(html).toContain("&lt;b onclick=&quot;alert(1)&quot;&gt;Jo&lt;/b&gt;");
  });
});

describe("lapsed note", () => {
  it("says that the membership has ended, and when", async () => {
    const { subject, html, text } = await renderEmail(
      MembershipLapsedEmail,
      MembershipLapsedEmail.PreviewProps,
    );

    expect(subject).toBe("Your Ozark Blues Society membership has ended");
    expect(html).toContain("Jordan, your membership has ended");
    expect(text).toContain("ended on November 12, 2026, so members-only events and pages");
    expect(text).toMatch(/Membership +Artist\n/);
    expect(text).toMatch(/Ended on +November 12, 2026\n/);
    expect(text).toContain("We send this note once, two weeks after a membership ends.");
  });
});

/** Renders one of these emails (they all take the same props) with its sample props and `overrides`. */
const withOverrides =
  <Props extends RenewalReminderProps>(template: EmailTemplate<Props>) =>
  (overrides: Partial<RenewalReminderProps>) =>
    renderEmail(template, { ...template.PreviewProps, ...overrides });

describe.each([
  {
    name: "renewal reminder",
    render: withOverrides(RenewalReminderEmail),
    untitled: "Time to renew your membership",
  },
  {
    name: "last renewal reminder",
    render: withOverrides(RenewalLastReminderEmail),
    untitled: "Your membership ends soon",
  },
  {
    name: "lapsed note",
    render: withOverrides(MembershipLapsedEmail),
    untitled: "Your membership has ended",
  },
])("$name", ({ render, untitled }) => {
  it("links to the Join page, where members renew, and says how to sign in", async () => {
    const { html, text } = await render({ siteUrl: "https://example.org" });

    expect(html).toContain('href="https://example.org/join"');
    expect(text).toContain("Renew your membership https://example.org/join");
    expect(text).toContain("enter the address this email was sent to");
  });

  it("names the member's level", async () => {
    const { text } = await render({ level: "sponsor" });

    expect(text).toMatch(/Membership +Sponsor\n/);
  });

  it("greets members without a first name", async () => {
    for (const firstName of [null, "", "  "]) {
      const { html, text } = await render({ firstName });

      expect(text).toContain(untitled);
      expect(html).not.toMatch(/<h1[^>]*>\s*,|,\s*<\/h1>/);
    }
  });

  it("shows a name as text, never as markup", async () => {
    const { html } = await render({ firstName: '<img src=x onerror="alert(1)">' });

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("lapsed note, for members on auto-renew", () => {
  const render = withOverrides(RenewalFailedEmail);

  it("says that the membership has ended because Zeffy couldn't take the renewal payment", async () => {
    const { subject, html, text } = await render({});

    expect(subject).toBe("Your Ozark Blues Society membership didn't renew");
    expect(html).toContain("Jordan, your membership has ended");
    expect(text).toContain("ended on November 12, 2026, so members-only events and pages");
    expect(text).toMatch(
      /set to renew by itself, but Zeffy, .+ couldn't take the renewal payment\./,
    );
    expect(text).toMatch(/Membership +Artist\n/);
    expect(text).toMatch(/Ended on +November 12, 2026\n/);
    expect(text).toContain("We send this note once, two weeks after a membership ends.");
  });

  it("has one button, to Zeffy, and one line below it to renew on the website", async () => {
    const { html, text } = await render({ siteUrl: "https://example.org" });

    // The way to pay on Zeffy, its button, then the way out once Zeffy has cancelled the renewal.
    const steps = [
      "sign in to Zeffy with the email address you paid with and update your card.",
      "Zeffy then tries the payment again",
      `Update your card on Zeffy ${ZEFFY_MANAGE_PAYMENT_URL}\n`,
      "If Zeffy has already cancelled the renewal, renew on our website https://example.org/join instead.",
    ];
    const places = steps.map((step) => text.indexOf(step));
    expect(places).not.toContain(-1);
    expect(places).toEqual(places.toSorted((a, b) => a - b));
    // Once each. A second Renew button would have the member pay for a second membership.
    for (const link of [ZEFFY_MANAGE_PAYMENT_URL, "https://example.org/join"]) {
      expect(html.split(`href="${link}"`)).toHaveLength(2);
    }
    expect(text).not.toContain("Renew your membership");
  });

  it("names the member's level, and does without a first name", async () => {
    for (const firstName of [null, "", "  "]) {
      const { html, text } = await render({ firstName, level: "sponsor" });

      expect(text).toMatch(/Membership +Sponsor\n/);
      expect(text).toContain("Your membership has ended");
      expect(html).not.toMatch(/<h1[^>]*>\s*,|,\s*<\/h1>/);
    }
  });

  it("shows a name as text, never as markup", async () => {
    const { html } = await render({ firstName: '<img src=x onerror="alert(1)">' });

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});
