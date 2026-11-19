import { UUID } from "../catalog/validation";
import type { WeeklyWindow } from "../parameters/types";
import type { PlanningErrors, PlanningInput, Restriction } from "./types";

export function validRanges(value: unknown, restrictions = false): boolean {
  if (!Array.isArray(value)) return false;
  const ranges: WeeklyWindow[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const keys = restrictions ? ["day", "start_minute", "end_minute", "reason"] : ["day", "start_minute", "end_minute"];
    if (Object.keys(item).length !== keys.length || Object.keys(item).some(key => !keys.includes(key))) return false;
    if (!Number.isInteger(item.day) || item.day < 1 || item.day > 7
      || !Number.isInteger(item.start_minute) || !Number.isInteger(item.end_minute)
      || item.start_minute < 0 || item.end_minute > 1440 || item.start_minute >= item.end_minute) return false;
    if (restrictions && (typeof item.reason !== "string" || !item.reason.trim() || item.reason.trim().length > 1000)) return false;
    if (ranges.some(previous => previous.day === item.day
      && previous.start_minute < item.end_minute && item.start_minute < previous.end_minute)) return false;
    ranges.push(item);
  }
  return true;
}

export function rangesWithinWindows(ranges: WeeklyWindow[], windows: WeeklyWindow[]): boolean {
  return ranges.every(range => windows.some(window => window.day === range.day
    && window.start_minute <= range.start_minute && range.end_minute <= window.end_minute));
}

export function validatePlanning(value: unknown): { data: PlanningInput; errors: PlanningErrors } {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const errors: PlanningErrors = {};
  const fields = ["teacher_id", "semester_id", "parameter_revision_id", "expected_revision_id", "change_kind"];
  const allowed = input.change_kind === "availability"
    ? [...fields, "availability", "restrictions", "notes"] : [...fields, "qualified_subject_ids"];
  if (Object.keys(input).some(key => !allowed.includes(key))) errors.form = "La solicitud contiene campos no permitidos.";
  for (const key of ["teacher_id", "semester_id", "parameter_revision_id"]) {
    if (typeof input[key] !== "string" || !UUID.test(input[key])) errors[key] = "Selecciona un contexto válido.";
  }
  if (input.expected_revision_id !== null && (typeof input.expected_revision_id !== "string" || !UUID.test(input.expected_revision_id))) {
    errors.expected_revision_id = "Recarga los datos antes de guardar.";
  }
  if (input.change_kind === "availability") {
    if (!validRanges(input.availability)) errors.availability = "Revisa los días y horas de disponibilidad. Los rangos del mismo día no deben superponerse.";
    if (!validRanges(input.restrictions, true)) errors.restrictions = "Cada restricción requiere día, rango horario y motivo. Los rangos del mismo día no deben superponerse.";
    if (typeof input.notes !== "string" || input.notes.trim().length > 2000) errors.notes = "Las observaciones admiten hasta 2000 caracteres.";
  } else if (input.change_kind === "qualifications") {
    if (!Array.isArray(input.qualified_subject_ids) || input.qualified_subject_ids.some(id => typeof id !== "string" || !UUID.test(id))) {
      errors.qualified_subject_ids = "Selecciona asignaturas válidas.";
    }
  } else errors.change_kind = "Selecciona una operación válida.";
  const normalized = { ...input };
  if (typeof input.notes === "string") normalized.notes = input.notes.trim();
  if (Array.isArray(input.restrictions) && !errors.restrictions) {
    normalized.restrictions = (input.restrictions as Restriction[]).map(range => ({ ...range, reason: range.reason.trim() }));
  }
  return { data: normalized as PlanningInput, errors };
}
