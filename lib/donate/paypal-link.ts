// The Society's donation link on PayPal (decision 0041, item 8), for people who would rather not use
// the Zeffy form. An editor enters it in Site settings, and the Donate page links to it under the
// form. The Studio's check on the field (payPalLinkRule in sanity/schemas/validation.ts) uses the
// same rule, so a link the Studio accepts always shows. No server code, so the Studio, the page and
// tests share it.

// PayPal's website and its PayPal.Me links, by their exact names: a gift on PayPal's test site,
// sandbox.paypal.com, never reaches anyone.
const PAYPAL_HOSTS = ["www.paypal.com", "paypal.com", "www.paypal.me", "paypal.me"];

/**
 * The address a PayPal donation link leads to, or null if it isn't one: https, on PayPal, and a page
 * where a visitor can give. PayPal's front page isn't one, nor is /donate/buttons, where the account
 * holder makes the button and which only asks a visitor to sign in.
 */
export function payPalLink(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!PAYPAL_HOSTS.includes(url.hostname)) return null;
  if (url.pathname === "/" || /^\/donate\/buttons(\/|$)/.test(url.pathname)) return null;
  return url.href;
}
