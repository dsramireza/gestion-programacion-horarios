import type { PlanningContext, PlanningSubject, EligibilityReason } from "./types";

export type SessionCandidate = { subject_id: string; day: number; start_minute: number; end_minute: number };
export function teacherEligibility(context: PlanningContext, subject: PlanningSubject, session: SessionCandidate) {
  const result = (reason: EligibilityReason) => ({
    eligible: reason === "eligible",
    reason,
    planning_revision_id: context.current?.id ?? null,
    parameter_revision_id: context.parameters?.id ?? null,
  });
  if (!context.teacher.is_active) return result("inactive_teacher");
  if (!subject.is_active || subject.id !== session.subject_id) return result("inactive_subject");
  const parameters = context.parameters;
  const current = context.current;
  if (!parameters || !current) return result("missing_planning");
  if (current.id !== context.head?.current_revision_id || current.parameter_revision_id !== parameters.id
    || current.planning_id !== context.head.id || context.head.teacher_id !== context.teacher.id
    || context.head.semester_id !== context.semester.id || parameters.semester_id !== context.semester.id) return result("stale_planning");
  if (!current.qualified_subject_ids.includes(subject.id)) return result("not_qualified");
  if (![session.day, session.start_minute, session.end_minute].every(Number.isInteger)
    || session.day < 1 || session.day > 7 || session.start_minute < 0 || session.end_minute > 1440
    || session.end_minute - session.start_minute !== parameters.session_duration_minutes) return result("invalid_session");
  const contains = (range: { day: number; start_minute: number; end_minute: number }) =>
    range.day === session.day && range.start_minute <= session.start_minute && session.end_minute <= range.end_minute;
  if (!parameters.weekly_windows.some(contains)) return result("outside_institutional_window");
  if (session.start_minute < parameters.excluded_end_minute && parameters.excluded_start_minute < session.end_minute) return result("excluded_block");
  if (!current.availability.some(contains)) return result("unavailable");
  if (current.restrictions.some(range => range.day === session.day
    && session.start_minute < range.end_minute && range.start_minute < session.end_minute)) return result("restricted");
  return result("eligible");
}
