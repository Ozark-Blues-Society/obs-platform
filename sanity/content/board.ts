// The board list (backlog P-5): the People with "On the board" turned on, by their "Order on the
// board list" and then name, for a page's "Board list" block, such as on About & Volunteer.
//
// People are public, unlike pages, posts and events (blog posts name them as authors), so they're
// read directly rather than through the gated loaders in ./index.ts. Like the sponsors
// (./sponsors.ts), the answer is cached, one entry per perspective, and Sanity Live refreshes it
// when editors publish. If Sanity can't be reached, the list is left out, and a retry follows
// within minutes.
import "server-only";
import { cacheLife } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { defineQuery, stegaClean } from "next-sanity";
import { blockPhoto, type BlockPhoto } from "@/lib/pages/blocks";
import { isConfigured } from "../env";
import { getDynamicFetchOptions, sanityFetch, type DynamicFetchOptions } from "../live";

/** Board members, those without an order last. */
export const BOARD_MEMBERS_QUERY = defineQuery(`*[_type == "person" && boardMember == true]
  | order(coalesce(boardOrder, 1000000) asc, lower(name) asc) {
  _id, name, role, bio, photo{ asset, crop, hotspot, alt }
}`);

export type BoardMember = {
  id: string;
  /** The name to show, which keeps its edit markers in a preview. */
  name: string;
  /** Their role on the board, such as President, for display. */
  role?: string;
  /** A few sentences about them, for display. */
  bio?: string;
  /** Their photo, with the editor's alt text or else their name. */
  photo?: BlockPhoto;
};

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
const plain = (value: unknown): string =>
  typeof value === "string" ? stegaClean(value).trim() : "";

/** Text to show, which keeps its edit markers in a preview, or "" if there's none. */
const display = (value: unknown): string =>
  typeof value === "string" && plain(value) ? value : "";

/** Turns the query result into the people to show, in its order, skipping any without a name. */
export function parseBoardMembers(data: unknown): BoardMember[] {
  return (Array.isArray(data) ? data : []).flatMap((item): BoardMember[] => {
    const person = fields(item);
    const id = plain(person?._id);
    const name = display(person?.name);
    if (!id || !name) return [];
    const role = display(person?.role);
    const bio = display(person?.bio);
    const photo = blockPhoto(person?.photo);
    return [
      {
        id,
        name,
        ...(role && { role }),
        ...(bio && { bio }),
        ...(photo && { photo: { ...photo, alt: photo.alt || plain(name) } }),
      },
    ];
  });
}

/** The board members for this perspective: see the top of this file. */
export async function getBoardMembers({
  perspective,
  stega,
}: DynamicFetchOptions): Promise<BoardMember[]> {
  "use cache";
  if (!isConfigured) return [];
  try {
    const { data } = await sanityFetch({ query: BOARD_MEMBERS_QUERY, perspective, stega });
    return parseBoardMembers(data);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the board list from Sanity failed; showing none.", error);
    cacheLife("minutes");
    return [];
  }
}

/**
 * The board members, as the page's "Board list" block shows them. It reads the request (a preview
 * shows drafts), so call it inside a <Suspense> boundary.
 */
export async function listBoardMembers(): Promise<BoardMember[]> {
  return getBoardMembers(await getDynamicFetchOptions());
}
