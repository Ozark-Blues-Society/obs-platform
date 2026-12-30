import { defineField, defineType, type PreviewValue } from "sanity";
import {
  imageField,
  memberFilesField,
  slugField,
  societyDatetimeOptions,
  visibilityField,
} from "../fields";
import {
  EVENT_CATEGORIES,
  RECURRENCE_FREQUENCIES,
  SOCIETY_TIME_ZONE,
  SUBMISSION_STATUSES,
  optionList,
  optionTitle,
} from "../options";
import { recurrenceUntilRule } from "../validation";
import { eventPath } from "../../paths";

type Selection = {
  title?: string;
  start?: string;
  frequency?: string;
  audience?: string;
  submissionStatus?: string;
  submittedBy?: { directorOf?: unknown };
  media?: PreviewValue["media"];
};

export const event = defineType({
  name: "event",
  title: "Event",
  type: "document",
  fields: [
    // A gig a member sent from My Account (decision 0003, backlog N-1), or a venue's director an
    // event at their venue (decision 0030, backlog V-4), arrives as a draft with these two set. The
    // website writes them, so editors can't change them here. The site never says who sent an event,
    // but an Artist member's gig shows the photo from their directory listing (lib/events/load.ts).
    // They stay hidden on every other event.
    defineField({
      name: "submittedBy",
      title: "Submitted by",
      type: "object",
      description:
        "The member who sent this gig from My Account. Check its details and its venue before you publish it.",
      readOnly: true,
      hidden: ({ value }) => !value,
      fields: [
        defineField({
          name: "profileId",
          title: "Member account",
          type: "string",
          description:
            "Their account's ID on the website, which links the gig to them so My Account can show where it stands.",
        }),
        defineField({
          name: "name",
          title: "Name",
          type: "string",
          description: "Their name, as their profile had it when they sent the gig.",
        }),
        defineField({
          name: "directorOf",
          title: "Director of",
          type: "reference",
          to: [{ type: "venue" }],
          // It only says who sent the event, so it doesn't stop anyone deleting the venue.
          weak: true,
          description:
            "The venue they direct, when they sent this as its director. Administrators link directors to venues on the website's Roles screen.",
          hidden: ({ value }) => !value,
        }),
      ],
    }),
    // The calendar marks every event that has one as posted by a member (decision 0041). That's all
    // the site shows of it.
    defineField({
      name: "submissionStatus",
      title: "Submission status",
      type: "string",
      description:
        "Where the member's gig stands. It says Waiting for an editor until an editor reviews it.",
      options: { list: optionList(SUBMISSION_STATUSES), layout: "radio" },
      readOnly: true,
      hidden: ({ value }) => !value,
    }),
    defineField({
      name: "title",
      title: "Title",
      type: "string",
      description:
        "The event's name as the calendar shows it, for example Delta Night: Mavis Crane Band.",
      validation: (rule) => rule.required().max(100),
    }),
    slugField({ path: eventPath, example: "delta-night-mavis-crane-band" }),
    defineField({
      name: "start",
      title: "Date and start time",
      type: "datetime",
      description:
        "When it starts, in Central Time. For a repeating event, this is the first date.",
      options: societyDatetimeOptions,
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "recurrence",
      title: "Repeats",
      type: "object",
      description: "Set it once and every date fills in on the calendar.",
      options: { collapsible: false },
      initialValue: { frequency: "none" },
      validation: (rule) => rule.required(),
      fields: [
        defineField({
          name: "frequency",
          title: "How often",
          type: "string",
          description:
            "Monthly keeps the first date's weekday and its place in the month: a first Friday repeats on first Fridays. A first date on the 29th, 30th or 31st repeats on the month's last such weekday.",
          options: { list: optionList(RECURRENCE_FREQUENCIES), layout: "radio" },
          initialValue: "none",
          validation: (rule) => rule.required(),
        }),
        defineField({
          name: "until",
          title: "Last date",
          type: "date",
          description: "The last day it repeats on. The calendar shows no dates after it.",
          hidden: ({ parent }) => {
            const frequency = (parent as { frequency?: string } | undefined)?.frequency;
            return !frequency || frequency === "none";
          },
          validation: (rule) => rule.custom(recurrenceUntilRule),
        }),
      ],
    }),
    defineField({
      name: "venue",
      title: "Venue",
      type: "reference",
      to: [{ type: "venue" }],
      description:
        "Pick the venue, or create it here: its address and map link are saved once and reused. Leave it empty for a private gathering whose address goes out by email.",
    }),
    defineField({
      name: "category",
      title: "Category",
      type: "string",
      description: "Visitors can filter the calendar by category.",
      options: { list: optionList(EVENT_CATEGORIES) },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "priceText",
      title: "Price",
      type: "string",
      description: "What it costs, as visitors should read it: $15, Free, or $10 at the door.",
    }),
    defineField({
      name: "memberPrice",
      title: "Members' price",
      type: "string",
      description: "Optional, for example $10. Signed-in members see it highlighted.",
    }),
    defineField({
      name: "zeffyCampaign",
      title: "Zeffy ticket sale",
      type: "zeffyCampaign",
      description:
        "Optional. If tickets are sold on Zeffy, link the event to its ticket sale there, so the event page can offer Buy tickets. Set up the ticket sale on Zeffy first.",
    }),
    visibilityField("event"),
    imageField({
      name: "image",
      title: "Photo",
      description:
        "Shown at the top of the event page, to everyone, even on a members-only event. Drag the circle onto the important part so it crops well everywhere.",
    }),
    defineField({
      name: "body",
      title: "Description",
      type: "richText",
      description: "What people should know: who's playing, when doors open, what to bring.",
    }),
    memberFilesField("event"),
  ],
  orderings: [
    { title: "Date, latest first", name: "startDesc", by: [{ field: "start", direction: "desc" }] },
    { title: "Date, earliest first", name: "startAsc", by: [{ field: "start", direction: "asc" }] },
  ],
  preview: {
    select: {
      title: "title",
      start: "start",
      frequency: "recurrence.frequency",
      audience: "visibility.audience",
      submissionStatus: "submissionStatus",
      // Whole: a path into directorOf would be followed to the venue, and be empty without one.
      submittedBy: "submittedBy",
      media: "image",
    },
    prepare: ({
      title,
      start,
      frequency,
      audience,
      submissionStatus,
      submittedBy,
      media,
    }: Selection) => {
      const date = start
        ? new Intl.DateTimeFormat("en-US", {
            timeZone: SOCIETY_TIME_ZONE,
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric",
          }).format(new Date(start))
        : "No date yet";
      const repeats =
        frequency && frequency !== "none"
          ? optionTitle(RECURRENCE_FREQUENCIES, frequency).split(",")[0]
          : "";
      return {
        title: title || "Untitled event",
        subtitle: [
          date,
          repeats,
          audience && audience !== "everyone" ? "🔒 Members" : "",
          // While it waits in Member submissions, so editors can tell it from a member's own gig.
          // Short: the list cuts a longer line off.
          submittedBy?.directorOf && submissionStatus === "pending" ? "Venue director" : "",
        ]
          .filter(Boolean)
          .join(" · "),
        media,
      };
    },
  },
});
