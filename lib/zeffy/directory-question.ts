// The question Zeffy's membership form asks an Artist: whether they want to be in the public Artist
// Directory (decision 0041, item 5). It's added in Zeffy's form builder, in the words of the launch
// runbook's step 8.2.
//
// A payment carries each question as the words on the form, with no id, so the words are all there
// is to go by: a sentence that says "Artist Directory" is the one. An answer counts by its own words
// ("No, leave me out", "Yes, list my act"), or else as a yes or a no, a ticked box being a yes. Where
// the question asks to be left out ("Opt out of the Artist Directory"), a yes does that.
//
// An answer that's missing, or that can't be read, decides nothing, and never stops the payment: the
// artist chooses on My Account, where nobody is listed before they fill their listing in.
import { z } from "zod";
import type { MembershipPayment } from "./membership";

/** A question in its words on the form, with the answer: true or false for a box to tick. */
const answeredQuestion = z.object({
  question: z.string(),
  answer: z.union([z.string(), z.boolean(), z.array(z.string())]),
});
export type DirectoryQuestion = z.infer<typeof answeredQuestion>;

/** Lower case, without punctuation: "Artists’ Directory (public)" is "artists directory public". */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The sentence of a question that names the directory, in plain words, if there is one. */
const sentenceOnDirectory = (question: string) =>
  question
    .split(/[.?!\n]/)
    .map(plain)
    .find((sentence) => /\bartists? directory\b/.test(sentence));

/** "Opt out", "leave me out", "don't list my act", in plain words. */
const LEAVE_OUT =
  /\bopt(ing)? out\b|\b(leave|keep) (\w+ ){0,3}out\b|\b(dont|not) (\w+ ){0,3}list(ed)?\b/;

/**
 * The questions on a payment that ask about the directory: undefined without any. The answers to
 * every other question are dropped, so they aren't kept with the payment. Never fails, whatever
 * Zeffy sends.
 */
export const directoryQuestionsSchema = z
  .unknown()
  .transform((questions): DirectoryQuestion[] | undefined => {
    const asked = (Array.isArray(questions) ? questions : []).flatMap((each) => {
      const { data } = answeredQuestion.safeParse(each);
      return data && sentenceOnDirectory(data.question) !== undefined ? [data] : [];
    });
    return asked.length > 0 ? asked : undefined;
  })
  .optional();

/** in: they want to be listed; out: they don't; unclear: they answered, in words that say neither. */
export type DirectoryAnswer = "in" | "out" | "unclear";

function read(question: string, answer: string | boolean): DirectoryAnswer | null {
  const said = typeof answer === "boolean" ? (answer ? "yes" : "no") : plain(answer);
  // An optional question that was left blank.
  if (said === "") return null;
  if (LEAVE_OUT.test(said)) return "out";
  if (/\blist(ed)?\b/.test(said)) return "in";
  const yes = /^(yes|true)\b/.test(said);
  if (!yes && !/^(no|false)\b/.test(said)) return "unclear";
  return yes === LEAVE_OUT.test(sentenceOnDirectory(question) ?? "") ? "out" : "in";
}

/**
 * What the artist answered when they paid, or null without an answer. Only a payment they made
 * online counts: whoever records one by hand in Zeffy answers for them. If the form asks twice, a
 * no counts before a yes.
 */
export function directoryAnswer(
  payment: Pick<MembershipPayment, "type" | "items" | "buyer_questions">,
): DirectoryAnswer | null {
  if (payment.type !== "online") return null;
  const answers = [
    ...payment.items.flatMap((item) => item.questions ?? []),
    ...(payment.buyer_questions ?? []),
  ].flatMap(({ question, answer }) => [answer].flat().map((each) => read(question, each)));
  return (["out", "in", "unclear"] as const).find((each) => answers.includes(each)) ?? null;
}
