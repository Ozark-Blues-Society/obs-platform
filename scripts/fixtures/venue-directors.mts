/**
 * Synthetic venue directors (backlog V-2): fixture members an administrator has linked to a fixture
 * venue, which makes them its director. The venue is one of ./events.mts's, which
 * `pnpm fixtures:sanity` puts in Sanity's development dataset and the end-to-end tests' stand-in
 * for Sanity serves as well (e2e/fixtures/sanity-content.mts), so the link works in both. The
 * director has an active Business membership, a level that may direct a venue (decision 0030).
 */
export interface FixtureVenueDirector {
  /** The director's address, as in ./members.mts. */
  email: string;
  /** The venue's Sanity document id, as in ./events.mts. */
  venueId: string;
}

export const VENUE_DIRECTORS: readonly FixtureVenueDirector[] = [
  { email: "grace.holloway@example.com", venueId: "fixture-venue-riverside-tap" },
];
