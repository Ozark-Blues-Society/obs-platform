import { expect, test } from "@playwright/test";
import { EMAIL_LOGO } from "../emails/_components/layout";
import type { EmailTemplate } from "../emails/_lib/template";
import GigSubmittedEmail from "../emails/gig-submitted";
import ListingApprovedEmail from "../emails/listing-approved";
import ListingExpiringEmail from "../emails/listing-expiring";
import ListingRejectedEmail from "../emails/listing-rejected";
import MembershipLapsedEmail from "../emails/membership-lapsed";
import MonthlyNewsletter from "../emails/monthly-newsletter";
import { renderEmail } from "../emails/render";
import RenewalFailedEmail from "../emails/renewal-failed";
import RenewalLastNoticeEmail from "../emails/renewal-last-notice";
import RenewalLastReminderEmail from "../emails/renewal-last-reminder";
import RenewalNoticeEmail from "../emails/renewal-notice";
import RenewalReminderEmail from "../emails/renewal-reminder";
import WelcomeEmail from "../emails/welcome";

// The emails (backlog E-1) and the monthly newsletter (E-4) aren't pages of the site, so these
// tests render each one with its sample props and load the HTML straight into the browser, at
// desktop and at phone width.
const sample =
  <Props extends object>(template: EmailTemplate<Props>) =>
  () =>
    renderEmail(template, template.PreviewProps);

const emails = [
  { name: "welcome", button: "Go to My Account", render: sample(WelcomeEmail) },
  {
    name: "renewal reminder",
    button: "Renew your membership",
    render: sample(RenewalReminderEmail),
  },
  {
    name: "last renewal reminder",
    button: "Renew your membership",
    render: sample(RenewalLastReminderEmail),
  },
  {
    name: "renewal notice",
    button: "Manage payment or auto-renew on Zeffy",
    render: sample(RenewalNoticeEmail),
  },
  {
    name: "last renewal notice",
    button: "Manage payment or auto-renew on Zeffy",
    render: sample(RenewalLastNoticeEmail),
  },
  { name: "lapsed", button: "Renew your membership", render: sample(MembershipLapsedEmail) },
  {
    name: "failed renewal",
    button: "Update your card on Zeffy",
    render: sample(RenewalFailedEmail),
  },
  { name: "listing approved", button: "Go to My listings", render: sample(ListingApprovedEmail) },
  { name: "listing rejected", button: "Go to My listings", render: sample(ListingRejectedEmail) },
  { name: "listing expiring", button: "Renew your listing", render: sample(ListingExpiringEmail) },
  { name: "gig submitted", button: "Review it in the Studio", render: sample(GigSubmittedEmail) },
  {
    name: "monthly newsletter",
    button: "Read more on the blog",
    render: sample(MonthlyNewsletter),
  },
];

for (const email of emails) {
  test(`the ${email.name} email fits the screen`, async ({ page }) => {
    // An email loads nothing but the Society's logo, from the site. The samples' site is a local
    // address, so the logo comes from this test's app server instead, which serves it from public/.
    // Every other request is refused, so a test can't leave the machine.
    const logo = await page.request.get(EMAIL_LOGO.path);
    expect(logo.ok(), `the site serves ${EMAIL_LOGO.path}`).toBe(true);
    await page.route("**/*", (route) =>
      new URL(route.request().url()).pathname === EMAIL_LOGO.path
        ? route.fulfill({ response: logo })
        : route.abort(),
    );
    await page.setContent((await email.render()).html);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const image = page.getByRole("img", { name: EMAIL_LOGO.alt });
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBe(EMAIL_LOGO.width);
    const button = page.getByRole("link", { name: email.button });
    await expect(button).toBeVisible();

    // Nothing sticks out sideways: no horizontal scrolling at 390px.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    const box = await button.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
}
