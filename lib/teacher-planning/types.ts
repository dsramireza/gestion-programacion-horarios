import type { WeeklyWindow, ParameterRevision, SemesterRecord } from "../parameters/types";
import type { Teacher } from "../teachers/types";

export type Restriction = WeeklyWindow & { reason: string };
export type TeacherPlanningHead = {
  id: string;
  teacher_id: string;
  semester_id: string;
  current_revision_id: string | null;
};
export type TeacherPlanningRevision = {
  id: string;
  planning_id: string;
  revision_number: number;
  previous_revision_id: string | null;
  parameter_revision_id: string;
  change_kind: "availability" | "qualifications";
  availability: WeeklyWindow[];
  restrictions: Restriction[];
  notes: string;
  qualified_subject_ids: string[];
  created_by: string;
  actor_email: string;
  created_at: string;
};
export type PlanningInput = {
  teacher_id: string;
  semester_id: string;
  parameter_revision_id: string;
  expected_revision_id: string | null;
} & (
  { change_kind: "availability"; availability: WeeklyWindow[]; restrictions: Restriction[]; notes: string }
  | { change_kind: "qualifications"; qualified_subject_ids: string[] }
);
export type PlanningErrors = Record<string, string>;
export type PlanningSubject = { id: string; code: string; name: string; is_active: boolean };
export type PlanningContext = {
  teacher: Teacher;
  semester: SemesterRecord;
  parameters: ParameterRevision | null;
  head: TeacherPlanningHead | null;
  current: TeacherPlanningRevision | null;
  history: TeacherPlanningRevision[];
  linked_user_id: string | null;
};
export const ELIGIBILITY_REASONS = {
  eligible: "El docente está habilitado y disponible para esta sesión.",
  inactive_subject: "La asignatura está inactiva.",
  inactive_teacher: "El docente está inactivo.",
  missing_planning: "Registra la disponibilidad y las habilitaciones del docente para el semestre.",
  stale_planning: "Revisa y guarda la planificación docente con los parámetros vigentes.",
  not_qualified: "El docente no tiene habilitación para esta asignatura en el semestre.",
  invalid_session: "La sesión debe tener la duración definida por el semestre.",
  outside_institutional_window: "La sesión está fuera de las franjas institucionales.",
  excluded_block: "La sesión coincide con el bloque institucional excluido.",
  unavailable: "La sesión completa debe caber en un rango de disponibilidad.",
  restricted: "La sesión coincide con una restricción horaria del docente.",
} as const;
export type EligibilityReason = keyof typeof ELIGIBILITY_REASONS;
