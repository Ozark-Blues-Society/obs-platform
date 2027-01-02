import { useId } from "react";
import { ImageBlock } from "@/components/blocks/media-blocks";
import { Prose } from "@/components/blocks/prose";
import { RichText } from "@/components/blocks/rich-text";
import { SanityImage } from "@/components/blocks/sanity-image";
import type { ContentPageItem } from "@/components/templates/content-page";
import { SectionHeading } from "@/components/ui/section-heading";
import { cx } from "@/lib/cx";
import { parsePageBlocks } from "@/lib/pages/blocks";
import { pagePath } from "@/sanity/paths";

type HomeAboutProps = {
  /** The page editors chose in Site settings, as this viewer may see it (getGatedItem). */
  page: ContentPageItem | null;
  /** The footer's sentence about the Society, shown while there's no text from the page. */
  sentence?: string;
};

/**
 * The home page's About section (decision 0041): the first text and the first photo of the
 * Society's About page, with a button to the rest of it, so its words are written once. Without a
 * page this viewer may see, it's the footer's sentence about the Society; without that either,
 * there's no section.
 */
export function HomeAbout({ page, sentence }: HomeAboutProps) {
  const headingId = useId();
  // The content of a page the viewer may not see is null, so it has no blocks here.
  const blocks = parsePageBlocks(page?.content?.blocks);
  const text = blocks.find((block) => block.kind === "text");
  const image = blocks.find((block) => block.kind === "image");
  if (!text && !sentence) return null;

  return (
    <section aria-labelledby={headingId} className="bg-band py-section">
      <div className="mx-auto w-full max-w-site px-gutter">
        <SectionHeading
          id={headingId}
          eyebrow="Who we are"
          title="About the Society"
          action={
            page?.access.allowed ? { label: "More about us", href: pagePath(page.slug) } : undefined
          }
        />
        {/* On a phone, one column as wide as the screen: an auto-sized one would grow with a long
            word, past the screen's edge. */}
        <div
          className={cx(
            "grid grid-cols-1 items-start gap-x-10 gap-y-6 wrap-break-word",
            image && "md:grid-cols-[1.3fr_1fr]",
          )}
        >
          <Prose className="[&>:first-child]:mt-0">
            {text ? <RichText value={text.body} headingLevel={3} /> : <p>{sentence}</p>}
          </Prose>
          {image && (
            <ImageBlock
              image={
                <SanityImage
                  photo={image.photo}
                  fill
                  sizes="(min-width: 72.5rem) 30rem, (min-width: 48rem) 40vw, 100vw"
                  className="object-cover"
                />
              }
              caption={image.caption}
            />
          )}
        </div>
      </div>
    </section>
  );
}
