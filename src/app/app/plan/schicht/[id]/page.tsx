import Link from "next/link";
import { Icon } from "@/components/Icon";
import { notFound } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { requireOpen } from "@/lib/access";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { getShift, listLocations, listPeople } from "@/lib/plan";
import { fmtTime, localDay, mondayOf } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { ShiftFields } from "@/components/ShiftFields";
import { deleteShiftAction, updateShiftAction } from "../../../../plan-actions";
import { ZeitNav } from "../../../zeit/nav";

export const metadata = { title: "Schicht bearbeiten" };
export const dynamic = "force-dynamic";

export default async function SchichtPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ woche?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const shift = await getShift(c, id);
    if (!shift) return null;
    await requireOpen(c, shift.companyId);
    const role = (await getMemberships(c, user.id)).find((m) => m.companyId === shift.companyId)?.role;
    if (!role || !canSeeMembers(role)) return null;
    return { shift, people: await listPeople(c, shift.companyId), locations: await listLocations(c, shift.companyId) };
  });
  if (!data) notFound();
  const { shift, people, locations } = data;
  const day = localDay(shift.startsAt);
  const woche = sp.woche ?? mondayOf(day);

  return (
    <>
      <h1>Schicht bearbeiten</h1>
      <ZeitNav active="plan" companyId={shift.companyId} lead />
      <Link className="back-link" href={`/app/plan?firma=${shift.companyId}&woche=${woche}`}><Icon name="chevron" />Zurück zum Plan</Link>
      <div className="cards-two">
        <section className="card">
          <h2>{shift.published ? "Veröffentlicht" : "Entwurf"}{shift.seriesId && " · Teil einer Serie"}</h2>
          <ActionForm action={updateShiftAction} submit="Speichern">
            <input type="hidden" name="companyId" value={shift.companyId} />
            <input type="hidden" name="shiftId" value={shift.id} />
            <ShiftFields
              v={{ day, start: fmtTime(shift.startsAt), end: fmtTime(shift.endsAt), breakMinutes: shift.breakMinutes, userId: shift.userId ?? "", locationId: shift.locationId ?? "", title: shift.title, note: shift.note }}
              people={people} locations={locations}
            />
          </ActionForm>
        </section>
        <section className="card">
          <h2>Löschen</h2>
          <ActionForm action={deleteShiftAction} submit="Schicht löschen" hold="Diese Schicht löschen">
            <input type="hidden" name="companyId" value={shift.companyId} />
            <input type="hidden" name="shiftId" value={shift.id} />
            <input type="hidden" name="woche" value={woche} />
            <input type="hidden" name="scope" value="one" />
          </ActionForm>
          {shift.seriesId && (
            <div style={{ marginTop: "1rem" }}>
              <ActionForm action={deleteShiftAction} submit="Serie löschen" hold="Diese und alle folgenden löschen">
                <input type="hidden" name="companyId" value={shift.companyId} />
                <input type="hidden" name="shiftId" value={shift.id} />
                <input type="hidden" name="woche" value={woche} />
                <input type="hidden" name="scope" value="series" />
              </ActionForm>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
