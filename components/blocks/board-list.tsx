import { Card } from "@/components/ui/card";
import { SectionHeading } from "@/components/ui/section-heading";
import { listBoardMembers, type BoardMember } from "@/sanity/content/board";
import { SanityImage } from "./sanity-image";

/**
 * A page's "Board list" block, filled from the Studio (backlog P-5): the People with "On the
 * board" turned on, in their order, each with their photo, role and short bio. Draws nothing while
 * nobody is on the board. It reads the request, so render it inside `<Suspense>`.
 */
export async function BoardList({ id, heading }: { id: string; heading: string }) {
  const people = await listBoardMembers();
  return <BoardListBlock id={id} heading={heading} people={people} />;
}

/** The board list as the concept draws it: a card for each person, with a round photo. */
export function BoardListBlock({
  id,
  heading,
  people,
}: {
  /** Tells this block apart on the page, for its heading's id. */
  id: string;
  heading: string;
  people: readonly BoardMember[];
}) {
  if (people.length === 0) return null;
  const headingId = `${id}-heading`;
  return (
    <section aria-labelledby={headingId}>
      <SectionHeading title={heading} id={headingId} />
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-4">
        {people.map((person) => (
          <Card as="li" key={person.id} className="min-w-0 p-5 text-center">
            <div className="relative mx-auto size-20 overflow-hidden rounded-full bg-primary-soft">
              {person.photo && (
                <SanityImage photo={person.photo} fill sizes="5rem" className="object-cover" />
              )}
            </div>
            <h3 className="mt-3 text-base font-semibold wrap-break-word">{person.name}</h3>
            {person.role && <p className="text-small text-muted">{person.role}</p>}
            {person.bio && <p className="mt-2 text-small wrap-break-word">{person.bio}</p>}
          </Card>
        ))}
      </ul>
    </section>
  );
}
