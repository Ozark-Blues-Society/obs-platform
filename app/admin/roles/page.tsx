import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { grantRole, revokeRole } from "@/lib/admin/roles-actions";
import type { StaffMember } from "@/lib/admin/roles-state";
import { listStaff } from "@/lib/admin/staff";
import { addVenueDirector, removeVenueDirector } from "@/lib/admin/venue-director-actions";
import { listVenueDirectors } from "@/lib/admin/venue-directors";
import { VENUE_DIRECTOR_MESSAGES, type VenueDirector } from "@/lib/admin/venue-directors-state";
import { ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/auth/roles";
import { getRoles, requireUser } from "@/lib/auth/user";
import type { VenueChoice } from "@/lib/gigs/gig-state";
import { listPublishedVenues } from "@/sanity/content/venues";
import { GrantRoleForm } from "./grant-role-form";
import { StaffList } from "./staff-list";
import { VenueDirectorForm } from "./venue-director-form";
import { VenueDirectorList } from "./venue-director-list";

export const metadata: Metadata = {
  title: "Roles · Ozark Blues Society",
};

// Administrators only (backlog A-2), with the venue directors (V-2). The proxy sends visitors to
// sign in. This page checks the Administrator role, and so does each Server Function
// (lib/admin/roles-actions.ts, lib/admin/venue-director-actions.ts); row level security enforces it
// in the database. The heading and intro are the static shell; the rest needs the member, so it
// streams in at request time.
export default function RolesPage() {
  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 sm:py-12">
      <h1>Roles</h1>
      <p className="mt-4 text-muted">
        Roles let volunteers use the website&rsquo;s admin screens. Only administrators can give and
        remove them.
      </p>
      <Suspense fallback={<p className="mt-8 text-muted">Loading roles…</p>}>
        <ManageRoles />
      </Suspense>
    </div>
  );
}

async function ManageRoles() {
  const user = await requireUser("/admin/roles");
  const staff = await loadStaff(user.id);

  if (staff === "not-admin") {
    return (
      <p className="mt-8">
        Only administrators can give and remove roles. If you need a role, ask an administrator.{" "}
        <Link href="/account">Back to My Account</Link>
      </p>
    );
  }
  if (staff === "unavailable") {
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        The roles can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }

  return (
    <>
      <section aria-labelledby="give-a-role" className="mt-10">
        <h2 id="give-a-role">Give someone a role</h2>
        <dl className="mt-4 space-y-2">
          {ROLES.map((role) => (
            <div key={role}>
              <dt className="inline font-semibold">{ROLE_LABELS[role]}: </dt>
              <dd className="inline">{ROLE_DESCRIPTIONS[role]}</dd>
            </div>
          ))}
        </dl>
        <GrantRoleForm action={grantRole} />
      </section>
      <section aria-labelledby="people-with-roles" className="mt-12">
        <h2 id="people-with-roles">People with roles</h2>
        <p className="mt-2 text-muted">
          There&rsquo;s always at least one administrator. To hand the role over, give it to someone
          else, then remove your own.
        </p>
        <StaffList staff={staff} currentUserId={user.id} action={revokeRole} />
      </section>
      <section aria-labelledby="venue-directors" className="mt-12">
        <h2 id="venue-directors">Venue directors</h2>
        <p className="mt-2 text-muted">{VENUE_DIRECTOR_MESSAGES.intro}</p>
        {/* The venues come from Sanity, so this part waits for it, and the roles above don't. */}
        <Suspense fallback={<p className="mt-6 text-muted">Loading venue directors…</p>}>
          <ManageVenueDirectors />
        </Suspense>
      </section>
    </>
  );
}

// Only ManageRoles shows this, once it has checked the Administrator role.
async function ManageVenueDirectors() {
  const loaded = await loadVenueDirectors();

  if (loaded === "unavailable") {
    return (
      <p role="alert" className="mt-6 rounded-lg border border-danger bg-danger-soft p-4">
        {VENUE_DIRECTOR_MESSAGES.listUnavailable}
      </p>
    );
  }

  return (
    <>
      {loaded.venues.length > 0 ? (
        <VenueDirectorForm venues={loaded.venues} action={addVenueDirector} />
      ) : (
        <p className="mt-6">{VENUE_DIRECTOR_MESSAGES.noVenues}</p>
      )}
      <h3 id="current-venue-directors" className="mt-10">
        Current venue directors
      </h3>
      <VenueDirectorList directors={loaded.directors} action={removeVenueDirector} />
    </>
  );
}

async function loadVenueDirectors(): Promise<
  { venues: VenueChoice[]; directors: VenueDirector[] } | "unavailable"
> {
  try {
    const [venues, directors] = await Promise.all([listPublishedVenues(), listVenueDirectors()]);
    return { venues, directors };
  } catch (cause) {
    console.error("Loading the venue directors failed:", cause);
    return "unavailable";
  }
}

async function loadStaff(userId: string): Promise<StaffMember[] | "not-admin" | "unavailable"> {
  try {
    if (!(await getRoles(userId)).includes("admin")) {
      return "not-admin";
    }
    return await listStaff();
  } catch (cause) {
    console.error("Loading the roles screen failed:", cause);
    return "unavailable";
  }
}
