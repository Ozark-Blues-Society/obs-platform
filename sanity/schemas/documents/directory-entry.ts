import { defineField, defineType } from "sanity";
import { optionList, VENUE_FEATURES } from "../options";
import { otherIsTicked, otherNoteRule, untickedNoteRule } from "../validation";

const MEMBERS_ONLY = "Only members whose membership is active see this.";

/**
 * A row in the venue directory (the Directory page's table), with the board's fields: venue,
 * address, phone, contact name and notes (decision 0041). The name and address are the venue's own,
 * which is public. The rest is for active members only, at any level, so read entries only through
 * sanity/content/directory.ts, never with `...` (decision 0001).
 *
 * An entry from before decision 0041 may still hold a capacity, how the venue pays and the
 * contact's email address, which the website doesn't read. The Studio lists them as unknown fields,
 * with a button to remove each one.
 */
export const directoryEntry = defineType({
  name: "directoryEntry",
  title: "Directory entry",
  type: "document",
  fields: [
    defineField({
      name: "venue",
      title: "Venue",
      type: "reference",
      to: [{ type: "venue" }],
      description:
        "The venue this row is about. Pick it, or create it here. Its name and address come from the venue.",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "bookingContact",
      title: "Booking contact",
      type: "object",
      description: `Who books the music. ${MEMBERS_ONLY} Visitors never do.`,
      options: { collapsible: false },
      fields: [
        defineField({
          name: "phone",
          title: "Phone",
          type: "string",
          description: `For example (479) 555-0100. ${MEMBERS_ONLY}`,
        }),
        defineField({
          name: "name",
          title: "Contact name",
          type: "string",
          description: `A person or a desk, for example Events desk. ${MEMBERS_ONLY}`,
        }),
      ],
    }),
    defineField({
      name: "features",
      title: "Notes",
      type: "array",
      of: [{ type: "string" }],
      description: `Tick everything that's true of the venue. ${MEMBERS_ONLY}`,
      options: { list: optionList(VENUE_FEATURES), layout: "grid" },
      validation: (rule) => rule.unique(),
    }),
    defineField({
      name: "notes",
      title: "Other",
      type: "text",
      rows: 2,
      description: `What Other stands for, for example Acoustic and duo acts only. ${MEMBERS_ONLY}`,
      // Text stays in view without the tick, so an editor always sees what the entry holds.
      hidden: ({ parent, value }) => !otherIsTicked(parent) && !value,
      validation: (rule) => [rule.custom(otherNoteRule), rule.custom(untickedNoteRule).warning()],
    }),
  ],
  preview: {
    select: { title: "venue.name", contact: "bookingContact.name", phone: "bookingContact.phone" },
    prepare: ({ title, contact, phone }: Record<string, string | undefined>) => ({
      title: title || "No venue chosen",
      subtitle: [contact, phone].filter(Boolean).join(" · "),
    }),
  },
});
