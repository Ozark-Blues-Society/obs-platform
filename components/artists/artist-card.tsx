import { Card } from "@/components/ui/card";
import { PlaceholderPhoto } from "@/components/ui/placeholder-photo";
import type { DirectoryArtist } from "@/lib/artists/directory-state";
import { ArtistContacts } from "./artist-contacts";
import { ArtistPhoto } from "./artist-photo";

/** An act in the Artist Directory (decision 0041): its photo, its name and how to reach it. */
export function ArtistCard({ artist }: { artist: DirectoryArtist }) {
  const { actName, photo } = artist;
  return (
    <Card as="article" className="h-full overflow-hidden">
      <div className="aspect-4/3 bg-primary-dark">
        {photo ? <ArtistPhoto src={photo} alt={`Photo of ${actName}`} /> : <PlaceholderPhoto />}
      </div>
      <div className="p-4.5">
        <h2 className="text-h3 wrap-break-word">{actName}</h2>
        <ArtistContacts actName={actName} contact={artist} className="mt-2" />
      </div>
    </Card>
  );
}
