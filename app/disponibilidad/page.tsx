import Link from "next/link";
import { requirePageAccess } from "../../lib/auth/access";
import { createClient } from "../../lib/supabase/server";
import { DAYS, minuteTime } from "../../lib/parameters/types";
import { planningReferences, planningContext } from "../../lib/teacher-planning/service";
import { PlanningForms, EligibilityForm } from "./planning-forms";

export const dynamic = "force-dynamic";
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
const timestamp = (value: string) => new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota",
}).format(new Date(value));

export default async function AvailabilityPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await requirePageAccess(["administrator", "director", "teacher"]);
  const client = await createClient();
  const [query, references] = await Promise.all([searchParams, planningReferences(client)]);
  const teacherId = first(query.teacher) ?? references.teachers[0]?.id ?? "";
  const semesterId = first(query.semester) ?? references.semesters.find(row => row.is_active)?.id ?? references.semesters[0]?.id ?? "";
  const teacher = references.teachers.find(row => row.id === teacherId);
  const semester = references.semesters.find(row => row.id === semesterId);
  const result = teacher && semester ? await planningContext(client, teacher, semester) : null;
  const context = result?.context;
  const unavailable = references.error || result?.error || (teacherId && !teacher) || (semesterId && !semester);
  const subjectById = new Map(references.subjects.map(subject => [subject.id, subject]));
  const canQualify = account.role === "administrator" || account.role === "director";

  return <main className="workspace">
    <nav className="navigation" aria-label="Navegación de disponibilidad"><Link href="/">Inicio</Link><Link href="/disponibilidad" aria-current="page">Disponibilidad y habilitaciones</Link>{canQualify ? <Link href="/docentes">Docentes</Link> : null}</nav>
    <header className="catalog-heading"><p className="eyebrow">Facultad de Ingeniería</p><h1>Disponibilidad y habilitaciones</h1><p>Consulta los horarios disponibles, las restricciones y las asignaturas que puede impartir cada docente.</p></header>
    {references.teachers.length ? <section className="panel"><form method="get" className="catalog-filters" key={`${teacherId}:${semesterId}`}>
      <div className="field"><label htmlFor="teacher">Docente</label><select id="teacher" name="teacher" defaultValue={teacherId} required>
        {references.teachers.map(row => <option key={row.id} value={row.id}>{row.full_name}{row.is_active ? "" : " (inactivo)"}</option>)}
      </select></div>
      <div className="field"><label htmlFor="semester">Semestre</label><select id="semester" name="semester" defaultValue={semesterId} required>
        {references.semesters.map(row => <option key={row.id} value={row.id}>{row.name}{row.is_active ? " · Activo" : ""}</option>)}
      </select></div>
      <button className="button">Consultar</button>
    </form></section> : null}
    {unavailable ? <section className="panel"><p className="error-message" role="alert">No fue posible consultar la planificación. Selecciona un docente y semestre disponibles e inténtalo de nuevo.</p></section>
      : !references.teachers.length ? <section className="panel"><p className="empty-state">{account.role === "teacher"
        ? "Tu cuenta requiere una vinculación administrativa con un registro docente activo. Contacta a la administración del proyecto."
        : "Todavía no hay docentes registrados para planificar su disponibilidad."}</p>{account.role === "administrator" ? <Link href="/docentes/nuevo" className="text-link">Registrar docente</Link> : null}</section>
      : context ? <>
        {first(query.saved) === "1" ? <p className="success-message" role="status">Los cambios se guardaron correctamente.</p> : null}
        <section className="panel"><h2>{context.teacher.full_name} · {context.semester.name}</h2>
          {!context.teacher.is_active ? <p className="error-message">El docente está inactivo. Su historial sigue disponible.</p> : null}
          {context.current && context.current.parameter_revision_id !== context.parameters?.id ? <p className="error-message" role="alert">Los parámetros del semestre cambiaron. Revisa los rangos y guarda la disponibilidad antes de programar sesiones.</p> : null}
          <h3>Franjas institucionales</h3>
          {context.parameters ? <><ul>{context.parameters.weekly_windows.map(window => <li key={window.day}>{DAYS[window.day - 1]} {minuteTime(window.start_minute)}–{minuteTime(window.end_minute)}</li>)}</ul>
            <p>Bloque excluido {minuteTime(context.parameters.excluded_start_minute)}–{minuteTime(context.parameters.excluded_end_minute)}. Sesiones de {context.parameters.session_duration_minutes} minutos.</p>
          </> : <p role="alert" className="error-message">El semestre necesita parámetros antes de registrar disponibilidad.</p>}
        </section>
        <PlanningForms key={`${context.teacher.id}:${context.semester.id}:${context.current?.id}:${context.parameters?.id}:${context.linked_user_id}`} context={context} subjects={references.subjects} canQualify={canQualify} canLink={account.role === "administrator"} />
        <EligibilityForm key={`eligibility-${context.current?.id}-${context.parameters?.id}`} context={context} subjects={references.subjects} />
        <section className="panel"><h2>Historial de disponibilidad y habilitaciones</h2>
          {context.history.length ? context.history.map(revision => {
            const previous = context.history.find(row => row.id === revision.previous_revision_id);
            return <details className="parameter-history" key={revision.id}>
              <summary>Revisión {revision.revision_number} · {revision.change_kind === "availability" ? "Disponibilidad y restricciones" : "Habilitaciones"} · {revision.id === context.current?.id ? "Vigente" : "Anterior"}</summary>
              <p>{revision.actor_email} · {timestamp(revision.created_at)}</p>
              <p>Rangos disponibles {previous?.availability.length ?? 0} → {revision.availability.length}. Restricciones {previous?.restrictions.length ?? 0} → {revision.restrictions.length}. Asignaturas habilitadas {previous?.qualified_subject_ids.length ?? 0} → {revision.qualified_subject_ids.length}.</p>
              <h3>Disponibilidad registrada</h3><ul>{revision.availability.map((range, index) => <li key={index}>{DAYS[range.day - 1]} {minuteTime(range.start_minute)}–{minuteTime(range.end_minute)}</li>)}</ul>
              <h3>Restricciones registradas</h3><ul>{revision.restrictions.map((range, index) => <li key={index}>{DAYS[range.day - 1]} {minuteTime(range.start_minute)}–{minuteTime(range.end_minute)} · {range.reason}</li>)}</ul>
              <h3>Habilitaciones registradas</h3><ul>{revision.qualified_subject_ids.map(id => <li key={id}>{subjectById.get(id)?.code ?? id} — {subjectById.get(id)?.name ?? "Asignatura histórica"}</li>)}</ul>
              {revision.notes ? <p>Observaciones {revision.notes}</p> : null}
            </details>;
          }) : <p className="empty-state">Todavía no hay cambios registrados para este docente y semestre.</p>}
        </section>
      </> : <section className="panel"><p className="empty-state">Selecciona un docente y semestre para comenzar.</p></section>}
  </main>;
}
