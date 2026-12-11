import { describe, expect, it } from "vitest";
import { zeffyForm } from "./zeffy-form";

describe("zeffyForm", () => {
  it("takes a form's address as Zeffy's Share button gives it", () => {
    expect(zeffyForm("https://www.zeffy.com/en-US/ticketing/become-a-member-2027")).toEqual({
      url: "https://www.zeffy.com/en-US/ticketing/become-a-member-2027",
      embedUrl: "https://www.zeffy.com/embed/ticketing/become-a-member-2027",
    });
    expect(zeffyForm("  https://zeffy.com/fr-CA/ticketing/devenir-membre  ")).toEqual({
      url: "https://www.zeffy.com/fr-CA/ticketing/devenir-membre",
      embedUrl: "https://www.zeffy.com/embed/ticketing/devenir-membre",
    });
    // A donation form (P-6), as Zeffy's help center writes the language.
    expect(zeffyForm("https://www.zeffy.com/en-us/donation-form/give-to-the-blues")).toEqual({
      url: "https://www.zeffy.com/en-us/donation-form/give-to-the-blues",
      embedUrl: "https://www.zeffy.com/embed/donation-form/give-to-the-blues",
    });
  });

  it("takes an embed's address, and links to the form's own page", () => {
    expect(zeffyForm("https://www.zeffy.com/embed/ticketing/become-a-member-2027")).toEqual({
      url: "https://www.zeffy.com/en-US/ticketing/become-a-member-2027",
      embedUrl: "https://www.zeffy.com/embed/ticketing/become-a-member-2027",
    });
  });

  it("builds the link from the form's parts, leaving off anything after them", () => {
    const form = {
      url: "https://www.zeffy.com/en-US/ticketing/become-a-member",
      embedUrl: "https://www.zeffy.com/embed/ticketing/become-a-member",
    };
    expect(
      zeffyForm("https://www.zeffy.com/en-US/ticketing/become-a-member?modal=true#rates"),
    ).toEqual(form);
    expect(zeffyForm("https://www.zeffy.com/en-US/ticketing/become-a-member/")).toEqual(form);
  });

  it("refuses anything that isn't a form on zeffy.com over https", () => {
    for (const link of [
      "",
      "not a link",
      "http://www.zeffy.com/en-US/ticketing/become-a-member",
      "https://www.zeffy.com.example.com/en-US/ticketing/become-a-member",
      "https://evil.example/www.zeffy.com/en-US/ticketing/become-a-member",
      "https://www.zeffy.com@evil.example/en-US/ticketing/become-a-member",
      "https://user:pass@www.zeffy.com/en-US/ticketing/become-a-member",
      "https://www.zeffy.com:8443/en-US/ticketing/become-a-member",
      "https://api.zeffy.com/en-US/ticketing/become-a-member",
      "javascript:alert(1)//https://www.zeffy.com/en-US/ticketing/x",
      // Not a form's address.
      "https://www.zeffy.com/",
      "https://www.zeffy.com/en-US",
      "https://www.zeffy.com/en-US/ticketing",
      "https://www.zeffy.com/login",
      "https://www.zeffy.com/en-US/ticketing/become-a-member/extra",
      "https://www.zeffy.com/english/ticketing/become-a-member",
      "https://www.zeffy.com/en-US/embed/become-a-member",
      "https://www.zeffy.com/en-US/Ticketing/become-a-member",
      "https://www.zeffy.com/en-US/ticketing/-become",
      "https://www.zeffy.com/en-US/ticketing/become%2F..%2Fadmin",
      `https://www.zeffy.com/en-US/ticketing/${"a".repeat(201)}`,
    ]) {
      expect(zeffyForm(link), link).toBeNull();
    }
  });
});
