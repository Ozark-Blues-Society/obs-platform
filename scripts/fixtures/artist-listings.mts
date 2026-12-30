/**
 * Synthetic listings for the public Artist Directory (decision 0041), written by fixture Artist
 * members. The seed (seed-sql.mts) loads them into artist_listings
 * (supabase/migrations/20261230050000_artist_listings.sql). None has a photo: a photo is a file in
 * Storage, which the seed can't add.
 */
import { fixtureUuid, memberByEmail } from "./members.mts";

export interface FixtureArtistListing {
  id: string;
  /** The artist: a fixture member's id. */
  profileId: string;
  actName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  socialLinks: string[];
  /** The artist doesn't want to be in the directory. */
  optedOut: boolean;
  /** The fixture administrator has hidden it. */
  hidden: boolean;
}

type Input = Partial<Omit<FixtureArtistListing, "id" | "profileId" | "actName">> & {
  artist: string;
  actName: string;
};

// The first three are in the directory. Each of the others is kept out by one thing: the artist
// opted out, an administrator hid it, or the membership ended.
const INPUTS: Input[] = [
  {
    artist: "tasha.moore@example.com",
    actName: "Night Owls",
    contactEmail: "night.owls@example.com",
    contactPhone: "(479) 555-0171",
    website: "https://www.example.com/night-owls",
    socialLinks: ["https://social.example.org/night.owls", "https://video.example.org/night-owls"],
  },
  {
    artist: "ruth.abbott@example.com",
    actName: "The Ruth Abbott Trio",
    contactEmail: "ruth.abbott.trio@example.com",
    website: "https://www.example.com/ruth-abbott-trio",
  },
  {
    artist: "chris.price@example.com",
    actName: "Chris Price, solo guitar",
    contactPhone: "(479) 555-0172",
  },
  {
    artist: "ray.booker@example.com",
    actName: "Ray Booker's Jump Band",
    contactPhone: "(479) 555-0173",
    optedOut: true,
  },
  {
    artist: "pat.walsh@example.com",
    actName: "Backroad Walsh",
    contactEmail: "backroad.walsh@example.com",
    hidden: true,
  },
  {
    artist: "mae.whitfield@example.com",
    actName: "Mae Whitfield Blues Revue",
    contactEmail: "mae.whitfield.revue@example.com",
  },
];

export const ARTIST_LISTINGS: readonly FixtureArtistListing[] = INPUTS.map(
  ({ artist, ...listing }, i) => ({
    contactEmail: null,
    contactPhone: null,
    website: null,
    socialLinks: [],
    optedOut: false,
    hidden: false,
    ...listing,
    id: fixtureUuid(3, i + 1),
    profileId: memberByEmail(artist).id,
  }),
);
