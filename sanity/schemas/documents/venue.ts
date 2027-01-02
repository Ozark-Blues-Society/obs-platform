import { defineField, defineType } from "sanity";
import { slugField } from "../fields";
import { venuePath } from "../../paths";

/**
 * A place where events happen. Everything here is public: event pages, the calendar and its ICS
 * feed show it, and so does the venue's own page at /venues/<web address> (backlog V-3). The venue
 * directory is members-only, so what it adds, the booking contact and notes, lives in
 * directoryEntry, never here (board-decisions §1, decisions 0001 and 0041, M-9).
 */
export const venue = defineType({
  name: "venue",
  title: "Venue",
  type: "document",
  fields: [
    defineField({
      name: "name",
      title: "Name",
      type: "string",
      description: "The venue's name, for example Old Mill Music Hall.",
      validation: (rule) => rule.required(),
    }),
    slugField({ path: venuePath, example: "old-mill-music-hall", source: "name" }),
    defineField({
      name: "address",
      title: "Address",
      type: "text",
      rows: 2,
      description:
        "Street address and town, shown on the venue's page, on public event pages and in the venue directory. Booking contacts don't go here: add them to the venue's Directory entry, where only members whose membership is active see them.",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "mapUrl",
      title: "Map link",
      type: "url",
      description: "Optional. A Google Maps or Apple Maps link to the venue, for directions.",
      validation: (rule) => rule.uri({ scheme: ["https"] }),
    }),
  ],
  preview: { select: { title: "name", subtitle: "address" } },
});
