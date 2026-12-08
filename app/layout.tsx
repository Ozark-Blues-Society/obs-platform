import type { Metadata } from "next";
import { DM_Serif_Display, Inter } from "next/font/google";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ozark Blues Society",
  description: "The Ozark Blues Society website (in development).",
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
