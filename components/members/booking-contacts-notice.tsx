import Link from "next/link";
import { LockIcon } from "@/components/ui/lock-icon";
import { JOIN_PATH } from "@/lib/site/navigation";

/**
 * The note above the venue directory for everyone who doesn't see its booking contacts: visitors,
 * and anyone signed in without an active membership (board-decisions §1, decisions 0024 and 0041).
 * It says who does, and links to joining and renewing, and for a visitor to signing in.
 */
export function BookingContactsNotice({
  signInHref,
}: {
  /** For a visitor: signing in, then coming back to this page. */
  signInHref?: string;
}) {
  return (
    <p className="mb-4 flex items-start gap-2 rounded-card bg-accent-soft p-3 text-small text-ink">
      <LockIcon className="mt-0.5 size-3.5 flex-none" />
      <span>
        {"Booking contacts are for members. "}
        {signInHref && (
          <>
            <Link href={signInHref} className="text-ink focus-visible:outline-primary-dark">
              Sign in
            </Link>
            {" to see them. "}
          </>
        )}
        <Link href={JOIN_PATH} className="text-ink focus-visible:outline-primary-dark">
          Join or renew
        </Link>
      </span>
    </p>
  );
}
