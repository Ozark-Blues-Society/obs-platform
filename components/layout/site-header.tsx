import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { NavItem } from "@/lib/site/navigation";
import { HeaderNav, HeaderNavView } from "./header-nav";
import logo from "./obs-logo-white.png";

/** The site header: the Society's logo, the menu, and the visitor's account links. */
export function SiteHeader({ items, account }: { items: NavItem[]; account: ReactNode }) {
  return (
    <header className="bg-primary-dark text-white">
      <div className="mx-auto flex max-w-site flex-wrap items-center gap-x-3 px-gutter min-[360px]:gap-x-4">
        <Logo />
        {/* HeaderNav reads the path to mark the current page. On a route whose path is only known
            per request, that suspends, and this fallback (the same menu, unmarked) is prerendered. */}
        <Suspense fallback={<HeaderNavView items={items} account={account} pathname={null} />}>
          <HeaderNav items={items} account={account} />
        </Suspense>
      </div>
    </header>
  );
}

// The Society's logo from its current website (decision 0014), in its white version for dark
// backgrounds. The board's president asked for a bigger logo (decision 0042), so it shows 104px high
// on phones and 128px on larger screens, the same on every page. The file is 468 by 384 pixels:
// three pixels per CSS pixel. Its width and height here are its largest size on the page, which
// tell next/image how many pixels to send, and they keep its place while it loads.
//
// The link is as high as the header, so its focus outline goes inside it: outside, the top of the
// page would cut it off and the content below would cover it. The 4px of padding at each side keep
// the outline off the lettering, and the margins take them back, so the logo lines up with the page.
//
// In a contrast theme (Windows), browsers replace the header's blue with the theme's background and
// leave pictures alone, so in a light theme nobody could see the white logo. There the link keeps
// the blue, and its focus outline the site's color. The alt text, for when the file doesn't load,
// is white there: next/image would leave it transparent.
function Logo() {
  return (
    <Link
      href="/"
      className="-mx-1 flex h-30 shrink-0 items-center px-1 no-underline -outline-offset-2 md:h-36 forced-colors:bg-primary-dark forced-colors:forced-color-adjust-none"
    >
      <Image
        src={logo}
        alt="Ozark Blues Society of Northwest Arkansas"
        width={156}
        height={128}
        loading="eager"
        className="aspect-39/32 h-26 w-auto md:h-32 forced-colors:text-white!"
      />
    </Link>
  );
}
