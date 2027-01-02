import { prerender } from "react-dom/static";
import { describe, expect, it, vi } from "vitest";
import type { EventOccurrence } from "@/lib/events/load";
import EventsPage from "./page";

const mocks = vi.hoisted(() => ({
  loadEventOccurrences: vi.fn<() => Promise<EventOccurrence[]>>(async () => []),
  loadUpcomingEvents: vi.fn<(now: Date, options?: object) => Promise<EventOccurrence[]>>(),
}));
vi.mock("@/lib/events/load", () => mocks);
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const GIG: EventOccurrence = {
  key: "gig@2026-12-11",
  eventId: "gig",
  href: "/events/gig",
  slug: "gig",
  title: "Night Owls at the Mill",
  startsAt: "2026-12-11T01:30:00.000Z",
  category: "concert",
  categoryTitle: "Concert",
  repeats: null,
  membersOnly: false,
  locked: false,
  venue: "Old Mill Music Hall",
  address: null,
  priceText: null,
  memberPrice: null,
  postedBy: "member",
};
const PHOTO = { src: "/artists/1/photo?v=1", alt: "Photo of Night Owls" };

describe("the Events page", () => {
  it("shows the photos of the artists who sent the gigs in Coming up", async () => {
    vi.stubEnv("SITE_URL", "https://ozarkblues.example");
    // Only the Events page's lists show the photos, so they have to be asked for.
    mocks.loadUpcomingEvents.mockImplementation(async (_now, options) => [
      { ...GIG, ...(options && "artistPhotos" in options && { artistPhoto: PHOTO }) },
    ]);
    const searchParams = Promise.resolve({ month: "2026-12" });
    const { prelude } = await prerender(
      <EventsPage params={Promise.resolve({})} searchParams={searchParams} />,
    );
    const page = document.createElement("div");
    page.innerHTML = await new Response(prelude).text();
    expect(page.querySelector("aside")).toHaveTextContent("Night Owls at the Mill");
    expect(page.querySelector("aside img")).toHaveAttribute("alt", PHOTO.alt);
    vi.unstubAllEnvs();
  });
});
