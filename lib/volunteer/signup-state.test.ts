import { describe, expect, it } from "vitest";
import {
  checkVolunteerSignup,
  readVolunteerForm,
  trapFilled,
  VOLUNTEER_MESSAGES,
  type VolunteerValues,
} from "./signup-state";

const VALUES: VolunteerValues = {
  name: "Jo Ames",
  email: "jo.ames@example.com",
  helpWith: ["Blues in the Schools"],
  note: "",
};

function formData(entries: [string, string][]): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

describe("readVolunteerForm", () => {
  it("reads each field as typed, and only the ways to help the page offered, once each, in its order", () => {
    const data = formData([
      ["name", " Jo "],
      ["email", "jo@example.com"],
      ["note", "Hi"],
      ["helpWith", "Festival setup"],
      ["helpWith", "Run the bar"],
      ["helpWith", "Door table"],
      ["helpWith", "Door table"],
    ]);
    expect(readVolunteerForm(data, ["Door table", "Festival setup", "Photos"])).toEqual({
      name: " Jo ",
      email: "jo@example.com",
      helpWith: ["Door table", "Festival setup"],
      note: "Hi",
    });
  });

  it("treats anything missing, or that isn't text, as empty", () => {
    const data = new FormData();
    data.set("name", new Blob(["Jo"]));
    data.append("helpWith", new Blob(["Door table"]));
    expect(readVolunteerForm(data, ["Door table"])).toEqual({
      name: "",
      email: "",
      helpWith: [],
      note: "",
    });
  });
});

describe("trapFilled", () => {
  it("is true only when the hidden field holds something", () => {
    expect(trapFilled(formData([["website", "https://spam.example"]]))).toBe(true);
    expect(trapFilled(formData([["website", "  "]]))).toBe(false);
    expect(trapFilled(new FormData())).toBe(false);
  });
});

describe("checkVolunteerSignup", () => {
  it("tidies the values as the coordinator will read them", () => {
    expect(
      checkVolunteerSignup({
        ...VALUES,
        name: "  Jo \n  Ames ",
        email: " Jo.Ames@example.com ",
        note: "  Thursdays.\r\n\r\nAnd festival weekends.\r ",
      }),
    ).toEqual({
      signup: {
        name: "Jo Ames",
        email: "Jo.Ames@example.com",
        helpWith: ["Blues in the Schools"],
        note: "Thursdays.\n\nAnd festival weekends.",
      },
    });
  });

  it("needs a name of up to 100 characters", () => {
    expect(checkVolunteerSignup({ ...VALUES, name: " \n " })).toEqual({
      field: "name",
      problem: VOLUNTEER_MESSAGES.nameMissing,
    });
    expect(checkVolunteerSignup({ ...VALUES, name: "x".repeat(101) })).toEqual({
      field: "name",
      problem: VOLUNTEER_MESSAGES.nameTooLong,
    });
    expect(checkVolunteerSignup({ ...VALUES, name: "x".repeat(100) })).toHaveProperty("signup");
  });

  it("needs something that looks like an email address", () => {
    for (const email of [
      "",
      "jo",
      "jo@example",
      "jo ames@example.com",
      `${"x".repeat(250)}@e.co`,
    ]) {
      expect(checkVolunteerSignup({ ...VALUES, email })).toEqual({
        field: "email",
        problem: VOLUNTEER_MESSAGES.emailInvalid,
      });
    }
  });

  it("takes no note, or one of up to 1,000 characters", () => {
    expect(checkVolunteerSignup({ ...VALUES, note: "   " })).toEqual({
      signup: { ...VALUES, note: "" },
    });
    expect(checkVolunteerSignup({ ...VALUES, note: "x".repeat(1000) })).toHaveProperty("signup");
    expect(checkVolunteerSignup({ ...VALUES, note: "x".repeat(1001) })).toEqual({
      field: "note",
      problem: VOLUNTEER_MESSAGES.noteTooLong,
    });
    expect(VOLUNTEER_MESSAGES.noteTooLong).toBe("Keep your note to 1,000 characters.");
  });

  it("reports the first problem, in the order the fields appear", () => {
    expect(
      checkVolunteerSignup({ ...VALUES, name: "", email: "jo", note: "x".repeat(1001) }),
    ).toEqual({ field: "name", problem: VOLUNTEER_MESSAGES.nameMissing });
    expect(checkVolunteerSignup({ ...VALUES, email: "jo", note: "x".repeat(1001) })).toMatchObject({
      field: "email",
    });
  });
});
