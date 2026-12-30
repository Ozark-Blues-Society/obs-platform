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
// backgrounds. Its lettering is fine, so it shows 80px high on phones and 96px on larger screens,
// the same on every page (decision 0041). The file is 351 by 288 pixels, enough for screens with
// three pixels per CSS pixel. Its width and height keep its place while it loads.
//
// The link is as high as the header, so its focus outline goes inside it: outside, the top of the
// page would cut it off and the content below would cover it. The 4px of padding at each side keep
// the outline off the lettering, and the margins take them back, so the logo lines up with the page.
//
// In a contrast theme (Windows), browsers replace the header's navy with the theme's background and
// leave pictures alone, so in a light theme nobody could see the white logo. There the link keeps
// the navy, and its focus outline the site's color. The alt text, for when the file doesn't load,
// is white there: next/image would leave it transparent.
function Logo() {
  return (
    <Link
      href="/"
      className="-mx-1 flex h-24 shrink-0 items-center px-1 no-underline -outline-offset-2 md:h-28 forced-colors:bg-primary-dark forced-colors:forced-color-adjust-none"
    >
      <Image
        src={logo}
        alt="Ozark Blues Society of Northwest Arkansas"
        width={351}
        height={288}
        loading="eager"
        className="h-20 w-auto md:h-24 forced-colors:text-white!"
      />
    </Link>
  );
}
