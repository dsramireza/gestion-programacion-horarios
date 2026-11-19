import { NextResponse } from "next/server";
import { createClient } from "../../../lib/supabase/server";
import { resolveAccess, accessDenied, PRIVATE_HEADERS } from "../../../lib/auth/access";
import { planningReferences, planningContext, saveTeacherPlanning } from "../../../lib/teacher-planning/service";

export async function GET(request: Request) {
  const client = await createClient();
  const access = await resolveAccess(client, ["administrator", "director", "teacher"]);
  if (!access.ok) return accessDenied(access.status);
  const references = await planningReferences(client);
  if (references.error) return accessDenied(503);
  const query = new URL(request.url).searchParams;
  const teacherId = query.get("teacher"), semesterId = query.get("semester");
  if (!teacherId && !semesterId) {
    const { error: _, ...catalog } = references;
    return NextResponse.json(catalog, { headers: PRIVATE_HEADERS });
  }
  const teacher = references.teachers.find(row => row.id === teacherId);
  const semester = references.semesters.find(row => row.id === semesterId);
  if (!teacher || !semester) return NextResponse.json({ error: "El contexto no está disponible." }, { status: 404, headers: PRIVATE_HEADERS });
  const result = await planningContext(client, teacher, semester);
  if (result.error) return accessDenied(503);
  return NextResponse.json(result.context, { headers: PRIVATE_HEADERS });
}

export async function POST(request: Request) {
  const result = await saveTeacherPlanning(await request.json().catch(() => null));
  return NextResponse.json(result.ok ? { revision: result.revision } : { errors: result.errors }, {
    status: result.ok ? 201 : result.status, headers: PRIVATE_HEADERS,
  });
}
