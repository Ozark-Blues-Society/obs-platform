import type { Metadata } from "next";
import { DM_Serif_Display, Inter } from "next/font/google";
import { SHARE_DEFAULTS, SITE_NAME } from "@/lib/site/share";
import { publicOrigin } from "@/lib/site/site-url";
import "./globals.css";

// What every page says about itself unless it says otherwise (backlog P-7): its title and
// description, and what a link to it shows when shared: the site's name and the logo on navy
// (opengraph-image.jpg here; events, posts and pages with a photo use theirs instead). Next.js
// gives a page's own title and description to the share preview too. Share images need full
// addresses, so they start with the site's address as the site was built (publicOrigin()).
export const metadata: Metadata = {
  metadataBase: new URL(publicOrigin()),
  title: SITE_NAME,
  description:
    "The Ozark Blues Society of Northwest Arkansas: blues shows, jams and events, membership, and classifieds for musicians and fans.",
  openGraph: SHARE_DEFAULTS,
  twitter: { card: "summary_large_image" },
};

// next/font downloads the fonts at build time and serves them from this site, so visitors'
// browsers never contact Google. app/globals.css maps the variables to font-sans and font-serif.
// Inter is "optional": if it hasn't arrived when the page first shows (a slow first visit), the
// page keeps the fallback font instead of swapping Inter in, which re-wrapped text and moved the
// page (bug op-3ad.15, e2e/late-fonts.spec.ts). The browser still downloads it for the next visit.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "optional" });
const dmSerifDisplay = DM_Serif_Display({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-dm-serif-display",
});

// The site's header and footer are in app/(site)/layout.tsx, so the Studio (app/studio) has none.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${dmSerifDisplay.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
