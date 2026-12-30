# Starter content

One import gives the test site
([decision 0036](../decisions/0036-test-site-on-production-deploy.md)) something to show. It puts the
Society's real Site settings into the `production` dataset of its Sanity project, with sample events
and posts that are deleted before launch. Parker runs it from his laptop, signed in to Sanity as
himself: no token for the Society's project ever goes on the factory server.

## What's in it

**Site settings**, which stay:

| Tab | Filled in |
| --- | --- |
| Footer | **About the Society:** the first sentence of the Society's mission. **Contact email:** the Society's email. |
| Social links | Facebook, Instagram and YouTube |
| Membership | **Membership benefits:** the board's table. **Zeffy membership form:** the form's address (decision 0026). **Zeffy sends renewal reminders:** off, so the website sends them ([step 8.6](launch-runbook.md#86-renewal-reminders-zeffys-or-the-sites)). |

The rest is still typed in by hand: the mailing address and phone number, the donation form's
address, and the other items in
[step 6.5](launch-runbook.md#65-content-before-the-freeze).

**Samples**, which are deleted before launch. Their IDs start with `sample-`, and their titles with
"Sample:".

- Five events from January 7, 2027: a weekly jam, a monthly house band night, a concert and a workshop
  with members' prices, and a members-only social.
- The two made-up venues they're at.
- Four posts: three dated January 1, 2027, one of them members-only, and one scheduled for January 8.

Two things to know:

- **The sample posts don't show on the site.** The blog is hidden (decision
  [0041](../decisions/0041-board-prelaunch-feedback.md)), so they're only in the Studio. On a site
  built with `SHOW_BLOG=true` they'd show from January 1, 2027, because the site hides a post until
  its date.
- **A sample can't become a real event or post.** It keeps its `sample-` ID, so it would be deleted
  with the others. Create a new one instead. Each sample's text says so too.

## Import it

The `production` dataset has to exist and be private first
([step 6.1](launch-runbook.md#61-the-project-and-dataset)). Then, in a clone of the repository on your
own machine, after `git pull` and `pnpm install`, in a Mac or Linux terminal (on Windows, use WSL):

1. Make the file, with the Society's email and the membership form's address from its **Share**
   button in Zeffy:

   ```bash
   pnpm content:starter --email "<email>" --membership-form "<address>"
   ```

   It writes `scripts/sanity/starter-content.ndjson`. Git ignores that file, because those two values
   stay out of this public repository (decision 0032).

2. Sign in to Sanity with your own account:

   ```bash
   pnpm exec sanity login
   ```

3. Import the file. The project ID is on sanity.io/manage.

   ```bash
   PROJECT="<project id>"
   pnpm exec sanity datasets import scripts/sanity/starter-content.ndjson \
     --project "$PROJECT" --dataset production --missing
   ```

   `--missing` skips a document that's already there, so running it again never undoes an editor's
   work. Never use `--replace`, which would. The last line says `Imported 12 documents` even when it
   skipped some.

4. Check that Site settings went in:

   ```bash
   pnpm exec sanity documents query \
     '*[_id == "siteSettings"][0]{footerText, email, membershipFormUrl}' \
     --project "$PROJECT" --dataset production --api-version 2021-06-07
   ```

   If it doesn't show all three, the dataset already had Site settings and the import left them alone.
   Fill in the fields in the table above in the Studio.

5. Check that the dataset is private
   ([step 6.4](launch-runbook.md#64-is-the-dataset-private-check-in-this-order)). The import has done its
   first step.

## Delete the samples before launch

In the same clone, signed in as in step 2 above.

1. See what will go:

   ```bash
   PROJECT="<project id>"
   SAMPLES='*[string::startsWith(_id, "sample-") || string::startsWith(_id, "drafts.sample-") || string::startsWith(title, "Sample:") || string::startsWith(name, "Sample:")]'
   pnpm exec sanity documents query "${SAMPLES}{_id, title, name}" \
     --project "$PROJECT" --dataset production --api-version 2021-06-07
   ```

   That's the samples, any unpublished edits to them (`drafts.sample-…`) and any copies made in the
   Studio. Keep the API version: newer ones leave the unpublished edits out.

   If someone did turn a sample into something real, duplicate it in the Studio before you go on. Give
   the copy a title without "Sample:" and a **Web address** of its own, and publish it.

2. Delete them, in the same terminal:

   ```bash
   pnpm exec sanity documents delete --project "$PROJECT" --dataset production \
     $(pnpm exec sanity documents query "array::join(${SAMPLES}._id, ' ')" \
       --project "$PROJECT" --dataset production --api-version 2021-06-07 | tr -d '"')
   ```

   It says `Deleted 11 documents`, or more with unpublished edits and copies. It deletes all of them or
   none. If a real event is still at a sample venue, it stops with "cannot be deleted as there are
   references to it from" and that event's ID: give the event its own venue, publish it, and run the
   command again.

3. Run step 1 again. `[]` means they're gone. Site settings stays.
