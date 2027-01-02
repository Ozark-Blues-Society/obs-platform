// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { directoryAnswer, withoutAnswers } from "./directory-question";
import { membershipCampaign } from "./fixtures";
import { parseMembershipPayment } from "./membership";
import { artistAnswering } from "./webhook-fixtures";

const { label: QUESTION, choices } = membershipCampaign.questions[2];
const [YES, NO] = choices.map((choice) => choice.label);

function read(payment: unknown) {
  const parsed = parseMembershipPayment(payment);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.payment;
}

/** The answer on an Artist's payment. */
const answerOf = (payment: unknown) => directoryAnswer(read(payment));

/** What the site makes of `answer` to a question in these words. */
const answerTo = (question: string, answer: unknown) => {
  const payment = artistAnswering();
  (payment.items[0].questions as unknown[]).push({ question, type: "single_select", answer });
  return answerOf(payment);
};

describe("the question about the Artist Directory", () => {
  it("is in the launch runbook in the words these tests read, choices included", () => {
    const runbook = readFileSync("docs/launch/launch-runbook.md", "utf8").replace(/\s+/g, " ");
    for (const words of [QUESTION, YES, NO]) expect(runbook.includes(words), words).toBe(true);
  });

  it("is answered by each of its choices, and may be left blank", () => {
    expect(answerOf(artistAnswering(YES))).toBe("in");
    expect(answerOf(artistAnswering(NO))).toBe("out");
    expect(answerOf(artistAnswering())).toBeNull();
  });

  it("counts when the form asks the buyer instead of each member", () => {
    const payment = artistAnswering();
    payment.buyer_questions = [{ question: QUESTION, type: "single_select", answer: NO }];
    expect(answerOf(payment)).toBe("out");
  });

  it.each([
    ["ARTIST DIRECTORY", "no", "out"],
    ["Artists’ Directory listing?", "Yes!", "in"],
    ["May we put you in the Artist's  Directory (it's public)?", "No thanks", "out"],
    ["Artist Directory", "List us, please", "in"],
    ["Artist Directory", "I'd rather not be listed", "out"],
    ["Artist Directory", "Please don’t list my act", "out"],
    ["Artist Directory", "No, don't put me on the list", "out"],
    ["Artist Directory", "No, I don’t want to be on the list", "out"],
    ["Artist Directory", "Yes, list my act, but not my phone number", "in"],
    // A box to tick, and a question that takes more than one answer.
    ["List my act in the Artist Directory", true, "in"],
    ["List my act in the Artist Directory", false, "out"],
    ["Artist Directory", ["Yes, list my act"], "in"],
    ["Artist Directory", ["Yes, list my act", "No, leave me out"], "out"],
    // A question that asks to be left out turns a yes around, but not an answer in its own words.
    ["Opt out of the Artist Directory", true, "out"],
    ["Opt out of the Artist Directory", false, "in"],
    ["Should we leave you out of the Artist Directory?", "Yes", "out"],
    ["Don't list me in the Artist Directory", "No", "in"],
    ["Opt out of the Artist Directory?", "No, leave me out", "out"],
    ["Opt out of the Artist Directory?", "Yes, list my act", "in"],
    // Only the sentence that names the directory counts.
    ["Join the Artist Directory? You can opt out later.", "Yes", "in"],
    ["Join the Artist Directory? You can opt out later.", "No", "out"],
  ])("reads %j, answered %j, as %s", (question, answer, expected) => {
    expect(answerTo(question, answer)).toBe(expected);
  });

  it.each([
    ["an answer that says neither", QUESTION, "Maybe later", "unclear"],
    ["an answer that may mean no", QUESTION, "Keep me off the list", "unclear"],
    ["a blank answer", QUESTION, "  ", null],
    ["no box ticked of several", QUESTION, [], null],
    ["no answer at all", QUESTION, null, null],
    ["an answer of a kind Zeffy doesn't document", QUESTION, { choice: "No" }, null],
    ["another question", "Are you an artist? Directory listings are free.", "No", null],
    ["a question without words", undefined, "No", null],
  ])("decides nothing with %s", (_, question, answer, expected) => {
    expect(answerTo(question as string, answer)).toBe(expected);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["text", "No"],
    ["a list of odd things", [null, 3, "No", { answer: "No" }]],
  ])("never stops a payment whose questions are %s", (_, questions) => {
    const payment = { ...artistAnswering(), buyer_questions: questions };
    Object.assign(payment.items[0], { questions });
    expect(answerOf(payment)).toBeNull();
  });

  it("isn't the artist's to answer on a payment recorded by hand", () => {
    expect(answerOf({ ...artistAnswering(NO), type: "manual" })).toBeNull();
  });
});

it("withoutAnswers leaves a payment as it would be if nobody had asked", () => {
  const asked = artistAnswering(NO);
  const payment = read({ ...asked, buyer_questions: asked.items[0].questions });
  expect(payment.buyer_questions).toHaveLength(1);
  // As JSON, the way it's stored.
  expect(JSON.stringify(withoutAnswers(payment))).toBe(JSON.stringify(read(artistAnswering())));
});
