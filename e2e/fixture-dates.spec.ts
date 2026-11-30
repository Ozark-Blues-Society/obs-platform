import { expect, test } from "@playwright/test";
import { DOCUMENTS } from "./fixtures/sanity-content.mts";
import { EVENT_DOCUMENTS } from "./fixtures/sanity-events.mts";
import { queryStandIn } from "./support/sanity";

// The e2e fixtures load twice: in the stand-in for Sanity, which serves them to the site, and in
// each test worker, which reads its expectations from them. The two copies must be the same, dates
// included, or a test looks for an event on a day the site doesn't show it on. Both take their
// dates from the run's one clock (e2e/fixtures/clock.mts). When each read the clock itself, every
// timestamp differed by the time between the two loads, and a run that crossed midnight UTC failed
// the event tests (bug op-73f.40). No page, so it runs once, in the desktop project.

type Doc = { _id: string };
const byId = (a: Doc, b: Doc) => (a._id < b._id ? -1 : a._id > b._id ? 1 : 0);

test("the stand-in serves the same fixture documents the tests read, with the same dates", async ({
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");
  // As the stand-in sends them: JSON, which leaves out undefined fields.
  const fixtures = JSON.parse(JSON.stringify([...DOCUMENTS, ...EVENT_DOCUMENTS])) as Doc[];
  const served = await queryStandIn<Doc[]>(request, "*[_id in $ids]", {
    ids: fixtures.map((doc) => doc._id),
  });
  expect(served.sort(byId)).toEqual(fixtures.sort(byId));
});
