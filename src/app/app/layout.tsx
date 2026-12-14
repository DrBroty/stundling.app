import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { AppNav } from "@/components/AppNav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const lead = await asUser(getPool(), user.id, async (c) => {
    const m = (await getMemberships(c, user.id))[0];
    return !!m && canSeeMembers(m.role);
  });
  return (
    <div className="with-rail">
      <AppNav lead={lead} />
      {children}
    </div>
  );
}
