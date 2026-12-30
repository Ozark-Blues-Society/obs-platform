import { describe, expect, it } from "vitest";
import { payPalLink } from "./paypal-link";

describe("payPalLink", () => {
  it("takes the links PayPal gives for donations, whole", () => {
    for (const link of [
      "https://www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://www.paypal.com/donate?business=giving%40example.org&currency_code=USD",
      "https://paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://www.paypal.com/paypalme/examplename",
      "https://paypal.me/examplename/25",
      "https://www.paypal.me/examplename",
    ]) {
      expect(payPalLink(link), link).toBe(link);
    }
  });

  it("tidies a link pasted with spaces around it or capitals in PayPal's name", () => {
    expect(payPalLink("  https://PayPal.Me/ExampleName ")).toBe("https://paypal.me/ExampleName");
  });

  it("refuses anything that isn't on PayPal over https", () => {
    for (const link of [
      "",
      "not a link",
      "www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "http://www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://example.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://www.paypal.com.example.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://notpaypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://www.paypal.com@example.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://user@www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://:pass@www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://www.paypal.com:8443/donate/?hosted_button_id=ABCDE12345FGH",
      "https://example.com/?next=https://www.paypal.com/donate/",
      "javascript:alert(1)//https://www.paypal.com/donate/",
      // PayPal's test site.
      "https://www.sandbox.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      // The Zeffy form belongs in its own field.
      "https://www.zeffy.com/en-US/donation-form/give-to-the-blues",
    ]) {
      expect(payPalLink(link), link).toBeNull();
    }
  });

  it("refuses PayPal's pages where a visitor can't give", () => {
    for (const link of [
      "https://www.paypal.com",
      "https://www.paypal.com/?hosted_button_id=ABCDE12345FGH",
      "https://www.paypal.com/donate/buttons",
      "https://www.paypal.com/donate/buttons/manage/ABCDE12345FGH",
    ]) {
      expect(payPalLink(link), link).toBeNull();
    }
  });
});
