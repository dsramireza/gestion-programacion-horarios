import "server-only";
import { createClient } from "../supabase/server";
import { resolveAccess } from "../auth/access";
import { UUID } from "../catalog/validation";
import { TEACHER_FIELDS } from "../teachers/service";
import type { Teacher } from "../teachers/types";
import type { ParameterRevision, SemesterRecord } from "../parameters/types";
import { validatePlanning } from "./validation";
import type { PlanningContext, PlanningErrors, PlanningSubject, TeacherPlanningHead, TeacherPlanningRevision } from "./types";

type Client = Awaited<ReturnType<typeof createClient>>;
export async function planningReferences(client: Client) {
  const [teachers, semesters, subjects] = await Promise.all([
    client.from("teachers").select(TEACHER_FIELDS).order("full_name"),
    client.from("semesters").select("*").order("name", { ascending: false }),
    client.from("subjects").select("id,code,name,is_active").order("code"),
  ]);
  return {
    teachers: (teachers.data ?? []) as Teacher[],
    semesters: (semesters.data ?? []) as SemesterRecord[],
    subjects: (subjects.data ?? []) as PlanningSubject[],
    error: teachers.error || semesters.error || subjects.error,
  };
}

export async function planningContext(client: Client, teacher: Teacher, semester: SemesterRecord) {
  const [head, parameters, link] = await Promise.all([
    client.from("teacher_planning").select("*").eq("teacher_id", teacher.id).eq("semester_id", semester.id).maybeSingle(),
    semester.current_parameter_revision_id
      ? client.from("semester_parameter_revisions").select("*").eq("id", semester.current_parameter_revision_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client.from("teacher_user_links").select("user_id").eq("teacher_id", teacher.id).maybeSingle(),
  ]);
  const history = head.data
    ? await client.from("teacher_planning_revisions").select("*").eq("planning_id", head.data.id).order("revision_number", { ascending: false })
    : { data: [], error: null };
  const revisions = (history.data ?? []) as TeacherPlanningRevision[];
  const context: PlanningContext = {
    teacher, semester,
    parameters: parameters.data as ParameterRevision | null,
    head: head.data as TeacherPlanningHead | null,
    current: revisions.find(revision => revision.id === head.data?.current_revision_id) ?? null,
    history: revisions,
    linked_user_id: link.data?.user_id ?? null,
  };
  return { context, error: head.error || parameters.error || link.error || history.error };
}

const RPC_ERRORS: Record<string, PlanningErrors> = {
  invalid_teacher: { teacher_id: "El docente debe estar activo y pertenecer a la Facultad del semestre." },
  invalid_semester: { semester_id: "El semestre no está disponible." },
  invalid_availability: { availability: "Revisa la disponibilidad. Sus rangos deben estar dentro de las franjas del semestre y no superponerse." },
  invalid_restrictions: { restrictions: "Revisa las restricciones, sus motivos y sus rangos dentro de las franjas del semestre." },
  invalid_qualifications: { qualified_subject_ids: "Las asignaturas habilitadas deben estar activas y pertenecer a la Facultad del semestre." },
  invalid_notes: { notes: "Revisa las observaciones, con un máximo de 2000 caracteres." },
};
export async function saveTeacherPlanning(value: unknown): Promise<
  { ok: true; revision: TeacherPlanningRevision } | { ok: false; status: number; errors: PlanningErrors }
> {
  const client = await createClient();
  const access = await resolveAccess(client, ["administrator", "director", "teacher"]);
  if (!access.ok) return { ok: false, status: access.status, errors: { form: "No tienes permiso para editar la planificación docente." } };
  const { data, errors } = validatePlanning(value);
  if (Object.keys(errors).length) return { ok: false, status: 422, errors };
  if (data.change_kind === "qualifications" && access.account.role === "teacher") {
    return { ok: false, status: 403, errors: { form: "Las habilitaciones las gestiona Administrador o Director." } };
  }
  const { teacher_id, semester_id, parameter_revision_id, expected_revision_id, change_kind, ...values } = data;
  const result = await client.rpc("save_teacher_planning", {
    p_teacher_id: teacher_id, p_semester_id: semester_id, p_parameter_revision_id: parameter_revision_id,
    p_expected_revision_id: expected_revision_id, p_change_kind: change_kind, p_values: values,
  });
  if (!result.error) return { ok: true, revision: result.data as TeacherPlanningRevision };
  if (result.error.code === "42501") return { ok: false, status: 403, errors: { form: "No tienes permiso para modificar estos datos." } };
  if (result.error.code === "PT409") return { ok: false, status: 409, errors: { form: "La planificación o los parámetros cambiaron. Recarga antes de guardar." } };
  if (RPC_ERRORS[result.error.message]) return { ok: false, status: 422, errors: RPC_ERRORS[result.error.message] };
  if (result.error.code === "22023") return { ok: false, status: 422, errors: { form: "Revisa los valores enviados." } };
  return { ok: false, status: 503, errors: { form: "No fue posible guardar. Inténtalo de nuevo." } };
}

export async function linkTeacherAccount(value: unknown) {
  const client = await createClient();
  const access = await resolveAccess(client, ["administrator"]);
  if (!access.ok) return { ok: false as const, status: access.status, error: "Solo Administrador puede vincular cuentas." };
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (Object.keys(data).some(key => !["teacher_id", "expected_user_id", "link"].includes(key))
    || typeof data.teacher_id !== "string" || !UUID.test(data.teacher_id) || typeof data.link !== "boolean"
    || (data.expected_user_id !== null && (typeof data.expected_user_id !== "string" || !UUID.test(data.expected_user_id)))) {
    return { ok: false as const, status: 422, error: "La vinculación enviada no es válida." };
  }
  const result = await client.rpc("link_teacher_account", {
    p_teacher_id: data.teacher_id, p_expected_user_id: data.expected_user_id, p_link: data.link,
  });
  if (!result.error) return { ok: true as const, user_id: result.data.user_id as string | null };
  if (result.error.code === "42501") return { ok: false as const, status: 403, error: "Solo Administrador puede vincular cuentas." };
  if (result.error.code === "PT409" || result.error.code === "23505") return { ok: false as const, status: 409, error: "La vinculación cambió o la cuenta ya está asociada. Recarga para revisar." };
  if (result.error.message === "teacher_account_required") {
    return { ok: false as const, status: 422, error: "Debe existir una cuenta confirmada y activa con rol Docente y el mismo correo del registro docente." };
  }
  return { ok: false as const, status: 503, error: "No fue posible actualizar la vinculación." };
}
