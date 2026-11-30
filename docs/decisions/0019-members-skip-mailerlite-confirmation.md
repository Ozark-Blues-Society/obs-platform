# 0019 — Members are added to MailerLite without a confirmation email

Status: Accepted (Parker, 2026-11-29, Q-20261129-222208-13171, option A).

## Decision

When the site adds a member to MailerLite (the member sync, E-3), it adds them as an active subscriber,
with no "please confirm" email. They gave the Society their address when they joined, and the newsletter
is a member benefit ("Members get it automatically").

- Visitors who sign up through the blog box still confirm by email (decision 0015).
- MailerLite's account-wide "Double opt-in for API and integrations" setting must not apply to the member
  sync. The sync sets the subscriber as active itself.
- Members can still switch either list off on My Account (decision 0016) or with MailerLite's
  unsubscribe link, and the sync never re-subscribes someone who unsubscribed.
