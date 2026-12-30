import { redirect } from "next/navigation";
import { MEMBERS_PATH } from "@/lib/admin/members-state";

// The admin screens are Members, Roles, Members-only files, Monthly digest (while the blog is
// shown), the Classifieds queue, the Artist Directory and Payment review; the admin menu links them.
// /admin opens the first, as the concept's admin does (docs/design/prototype.html). Each screen says
// who may use it.
export default function AdminPage() {
  redirect(MEMBERS_PATH);
}
