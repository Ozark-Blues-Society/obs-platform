import type { Metadata } from "next";
import { HomePreview } from "../home-preview";

export const metadata: Metadata = {
  title: "Home, section 2 option A (design preview) · Ozark Blues Society",
};

/**
 * Option A for the home page's section 2 (decision 0024 §3), Tickets:
 * each event as a concert ticket, its date on a brass stub.
 */
export default function HomeOptionAPreview() {
  return <HomePreview section2="a" />;
}
