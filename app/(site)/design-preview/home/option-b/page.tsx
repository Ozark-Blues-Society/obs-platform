import type { Metadata } from "next";
import { HomePreview } from "../home-preview";

export const metadata: Metadata = {
  title: "Home, section 2 option B (design preview) · Ozark Blues Society",
};

/**
 * Option B for the home page's section 2 (decision 0024 §3), Show bill:
 * a list with big serif dates on a paper band, the heading beside it.
 */
export default function HomeOptionBPreview() {
  return <HomePreview section2="b" />;
}
