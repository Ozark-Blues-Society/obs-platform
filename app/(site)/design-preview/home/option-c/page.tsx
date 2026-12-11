import type { Metadata } from "next";
import { HomePreview } from "../home-preview";

export const metadata: Metadata = {
  title: "Home, section 2 option C (design preview) · Ozark Blues Society",
};

/**
 * Option C for the home page's section 2 (decision 0024 §3), Spotlight:
 * panels like the hero's "Next up" on a navy stage under soft lights.
 */
export default function HomeOptionCPreview() {
  return <HomePreview section2="c" />;
}
