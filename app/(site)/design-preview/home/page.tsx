import type { Metadata } from "next";
import { HomePreview } from "./home-preview";

export const metadata: Metadata = {
  title: "Home (design preview) · Ozark Blues Society",
};

/** The home page's design with sample content, as approved (D-4). */
export default function HomeApprovedPreview() {
  return <HomePreview section2="approved" />;
}
