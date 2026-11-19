import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase/server";
import { resolveAccess, accessDenied, PRIVATE_HEADERS } from "../../../../lib/auth/access";
import { planningReferences, planningContext } from "../../../../lib/teacher-planning/service";
import { teacherEligibility } from "../../../../lib/teacher-planning/eligibility";

export async function GET(request: Request) {
  const client = await createClient();
  const access = await resolveAccess(client, ["administrator", "director", "teacher"]);
  if (!access.ok) return accessDenied(access.status);
  const query = new URL(request.url).searchParams;
  const references = await planningReferences(client);
  if (references.error) return accessDenied(503);
  const teacher = references.teachers.find(row => row.id === query.get("teacher"));
  const semester = references.semesters.find(row => row.id === query.get("semester"));
  const subject = references.subjects.find(row => row.id === query.get("subject"));
  if (!teacher || !semester || !subject) return NextResponse.json({ error: "El contexto no está disponible." }, { status: 404, headers: PRIVATE_HEADERS });
  const session = {
    subject_id: subject.id,
    day: Number(query.get("day") ?? NaN),
    start_minute: Number(query.get("start") ?? NaN),
    end_minute: Number(query.get("end") ?? NaN),
  };
  if (![session.day, session.start_minute, session.end_minute].every(Number.isInteger)) {
    return NextResponse.json({ error: "Indica un día y horario válidos." }, { status: 422, headers: PRIVATE_HEADERS });
  }
  const result = await planningContext(client, teacher, semester);
  if (result.error) return accessDenied(503);
  return NextResponse.json(teacherEligibility(result.context, subject, session), { headers: PRIVATE_HEADERS });
}
