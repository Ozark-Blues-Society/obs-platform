import { defineField, defineType } from "sanity";
import { ZeffyCampaignInput } from "../../components/zeffy-campaign-input";
import { ticketSaleOnZeffyRule, ticketSaleUrlRule, zeffyCampaignIdRule } from "../validation";

/**
 * An event's ticket sale on Zeffy (backlog Z-1, decision 0007): the Zeffy ticketing campaign's id
 * and public web address, for the event page's Buy tickets (Z-3). Editors pick it from the
 * Society's ticket sales (sanity/components/zeffy-campaign-input.tsx), which fills in both, or
 * paste the address when Zeffy isn't connected, which leaves the id empty. Like the rest of a
 * members-only event, it only goes to viewers who can see the event (sanity/content).
 */
export const zeffyCampaign = defineType({
  name: "zeffyCampaign",
  title: "Zeffy ticket sale",
  type: "object",
  components: { input: ZeffyCampaignInput },
  fields: [
    defineField({
      name: "url",
      title: "Ticket sale's web address",
      type: "url",
      description:
        "The ticket sale's page on Zeffy, where people buy tickets. Picking the ticket sale from the list fills it in. If there's no list, copy the address of the ticket sale's page on Zeffy and paste it here.",
      // A picked ticket sale's address belongs with its code: remove it to paste another.
      readOnly: ({ parent }) =>
        Boolean((parent as { campaignId?: string } | undefined)?.campaignId),
      validation: (rule) => [
        rule.custom(ticketSaleUrlRule),
        rule.custom(ticketSaleOnZeffyRule).warning(),
      ],
    }),
    defineField({
      name: "campaignId",
      title: "Zeffy campaign code",
      type: "string",
      description:
        "Filled in when you pick the ticket sale from the list, so the event page can show its ticket prices. Empty for a pasted address.",
      readOnly: true,
      validation: (rule) => rule.custom(zeffyCampaignIdRule),
    }),
  ],
});
