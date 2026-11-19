"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DAYS, minuteTime, timeMinute, type WeeklyWindow } from "../../lib/parameters/types";
import { validatePlanning, rangesWithinWindows } from "../../lib/teacher-planning/validation";
import { ELIGIBILITY_REASONS, type EligibilityReason, type PlanningContext, type PlanningErrors, type PlanningSubject, type Restriction } from "../../lib/teacher-planning/types";

type Props = { context: PlanningContext; subjects: PlanningSubject[]; canQualify: boolean; canLink: boolean };
type EditableRange = { key: number; day: number; start: string; end: string; reason: string };
const editable = (ranges: (WeeklyWindow | Restriction)[]) => ranges.map((range, index) => ({
  key: index, day: range.day, start: minuteTime(range.start_minute), end: minuteTime(range.end_minute),
  reason: "reason" in range ? range.reason : "",
}));

function RangeEditor({ title, rows, setRows, restrictions, disabled }: {
  title: string; rows: EditableRange[]; setRows: (rows: EditableRange[]) => void; restrictions: boolean; disabled: boolean;
}) {
  const [nextKey, setNextKey] = useState(rows.length);
  function update(key: number, patch: Partial<EditableRange>) {
    setRows(rows.map(row => row.key === key ? { ...row, ...patch } : row));
  }
  return <fieldset disabled={disabled} className="range-editor">
    <legend>{title}</legend>
    {rows.length === 0 ? <p className="form-note">{restrictions ? "No hay restricciones registradas." : "Sin rangos registrados el docente no tiene disponibilidad para programar sesiones."}</p> : null}
    {rows.map((row, index) => <div key={row.key} className="planning-range">
      <div className="field"><label htmlFor={`${title}-day-${row.key}`}>Día · {title} {index + 1}</label>
        <select id={`${title}-day-${row.key}`} value={row.day} onChange={event => update(row.key, { day: Number(event.target.value) })}>
          {DAYS.map((day, dayIndex) => <option key={day} value={dayIndex + 1}>{day}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor={`${title}-start-${row.key}`}>Inicio · {title} {index + 1}</label>
        <input id={`${title}-start-${row.key}`} type="time" required value={row.start} onChange={event => update(row.key, { start: event.target.value })} />
      </div>
      <div className="field"><label htmlFor={`${title}-end-${row.key}`}>Fin · {title} {index + 1}</label>
        <input id={`${title}-end-${row.key}`} type="text" inputMode="numeric" pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00" required value={row.end} onChange={event => update(row.key, { end: event.target.value })} />
      </div>
      {restrictions ? <div className="field form-wide"><label htmlFor={`reason-${row.key}`}>Motivo · Restricción {index + 1}</label>
        <input id={`reason-${row.key}`} required maxLength={1000} value={row.reason} onChange={event => update(row.key, { reason: event.target.value })} />
      </div> : null}
      <button className="button button-secondary" type="button" onClick={() => setRows(rows.filter(item => item.key !== row.key))}>Quitar {title.toLowerCase()} {index + 1}</button>
    </div>)}
    <button className="button button-secondary" type="button" onClick={() => {
      setRows([...rows, { key: nextKey, day: 1, start: "", end: "", reason: "" }]);
      setNextKey(nextKey + 1);
    }}>Agregar {restrictions ? "restricción" : "disponibilidad"}</button>
  </fieldset>;
}

export function PlanningForms({ context, subjects, canQualify, canLink }: Props) {
  const router = useRouter();
  const [availability, setAvailability] = useState(() => editable(context.current?.availability ?? []));
  const [restrictions, setRestrictions] = useState(() => editable(context.current?.restrictions ?? []));
  const [errors, setErrors] = useState<PlanningErrors>({});
  const [pending, setPending] = useState(false);
  const active = context.teacher.is_active && !!context.parameters;
  function refresh() {
    router.replace(`/disponibilidad?teacher=${context.teacher.id}&semester=${context.semester.id}&saved=1`);
    router.refresh();
  }
  async function submit(event: FormEvent<HTMLFormElement>, kind: "availability" | "qualifications") {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const base = {
      teacher_id: context.teacher.id, semester_id: context.semester.id,
      parameter_revision_id: context.parameters?.id, expected_revision_id: context.current?.id ?? null,
    };
    const rangeValue = (row: EditableRange) => ({ day: row.day, start_minute: timeMinute(row.start), end_minute: timeMinute(row.end) });
    const value = kind === "availability"
      ? { ...base, change_kind: kind, availability: availability.map(rangeValue),
        restrictions: restrictions.map(row => ({ ...rangeValue(row), reason: row.reason })), notes: form.get("notes") }
      : { ...base, change_kind: kind, qualified_subject_ids: form.getAll("subject_id") };
    const checked = validatePlanning(value);
    if (checked.data.change_kind === "availability" && context.parameters) {
      if (!checked.errors.availability && !rangesWithinWindows(checked.data.availability, context.parameters.weekly_windows)) checked.errors.availability = "La disponibilidad debe estar dentro de las franjas del semestre.";
      if (!checked.errors.restrictions && !rangesWithinWindows(checked.data.restrictions, context.parameters.weekly_windows)) checked.errors.restrictions = "Las restricciones deben estar dentro de las franjas del semestre.";
    }
    setErrors(checked.errors);
    if (Object.keys(checked.errors).length) return;
    setPending(true);
    try {
      const response = await fetch("/api/teacher-planning", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked.data) });
      const result = await response.json();
      if (!response.ok) { setErrors(result.errors ?? { form: "No fue posible guardar. Verifica tu sesión." }); return; }
      refresh();
    } catch { setErrors({ form: "No fue posible conectar. Los cambios no se han confirmado." }); }
    finally { setPending(false); }
  }
  async function linkAccount() {
    setPending(true); setErrors({});
    try {
      const response = await fetch("/api/teacher-planning/link", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teacher_id: context.teacher.id, expected_user_id: context.linked_user_id, link: !context.linked_user_id }) });
      const result = await response.json();
      if (!response.ok) { setErrors({ form: result.error ?? "No fue posible actualizar la cuenta vinculada." }); return; }
      refresh();
    } catch { setErrors({ form: "No fue posible conectar para actualizar la vinculación." }); }
    finally { setPending(false); }
  }
  return <>
    {Object.keys(errors).length ? <p className="error-message" role="alert">{Object.values(errors).join(" ")}</p> : null}
    <section className="panel">
      <h2>Disponibilidad y restricciones</h2>
      <p className="form-note">Guarda cada sección antes de editar la siguiente. Las observaciones complementan los rangos registrados.</p>
      <form className="subject-form" onSubmit={event => submit(event, "availability")} aria-busy={pending}>
        <RangeEditor title="Disponibilidad" rows={availability} setRows={setAvailability} restrictions={false} disabled={pending || !active} />
        <RangeEditor title="Restricciones" rows={restrictions} setRows={setRestrictions} restrictions disabled={pending || !active} />
        <div className="field"><label htmlFor="notes">Observaciones informativas</label><input id="notes" name="notes" maxLength={2000} defaultValue={context.current?.notes ?? ""} disabled={pending || !active} />
          <p className="form-note">El sistema valida los días y rangos estructurados. Las observaciones se conservan como información adicional.</p>
        </div>
        <button className="button" type="submit" disabled={pending || !active}>{pending ? "Guardando…" : "Guardar disponibilidad y restricciones"}</button>
      </form>
    </section>
    <section className="panel"><h2>Asignaturas habilitadas</h2>
      <form className="subject-form" onSubmit={event => submit(event, "qualifications")}>
        <fieldset disabled={pending || !active || !canQualify}>
          {subjects.map(subject => <label className="checkbox-label qualification-option" key={subject.id}>
            <input type="checkbox" name="subject_id" value={subject.id} disabled={!subject.is_active}
              defaultChecked={context.current?.qualified_subject_ids.includes(subject.id) ?? false} />
            {subject.code} — {subject.name}{subject.is_active ? "" : " (inactiva)"}
          </label>)}
        </fieldset>
        {canQualify ? <button className="button" type="submit" disabled={pending || !active}>{pending ? "Guardando…" : "Guardar habilitaciones"}</button>
          : <p className="form-note">Administrador y Director gestionan las habilitaciones.</p>}
      </form>
    </section>
    {canLink ? <section className="panel"><h2>Cuenta del docente</h2>
      <p>{context.linked_user_id ? "Cuenta vinculada" : "Sin cuenta vinculada"} · {context.teacher.email}</p>
      <p className="form-note">La vinculación requiere una cuenta confirmada y activa con rol Docente y este mismo correo institucional.</p>
      <button className="button button-secondary" type="button" disabled={pending} onClick={linkAccount}>{context.linked_user_id ? "Desvincular cuenta" : "Vincular cuenta existente"}</button>
    </section> : null}
  </>;
}

export function EligibilityForm({ context, subjects }: { context: PlanningContext; subjects: PlanningSubject[] }) {
  const [result, setResult] = useState<{ eligible: boolean; reason: EligibilityReason } | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const query = new URLSearchParams({ teacher: context.teacher.id, semester: context.semester.id,
      subject: String(data.get("check-subject")), day: String(data.get("check-day")),
      start: String(timeMinute(String(data.get("check-start")))), end: String(timeMinute(String(data.get("check-end")))) });
    setPending(true); setError(""); setResult(null);
    try {
      const response = await fetch(`/api/teacher-planning/eligibility?${query}`);
      const body = await response.json();
      if (!response.ok) { setError(body.error ?? "No fue posible comprobar el rango."); return; }
      setResult(body);
    } catch { setError("No fue posible conectar para consultar la disponibilidad."); }
    finally { setPending(false); }
  }
  return <section className="panel"><h2>Consultar disponibilidad para una sesión</h2>
    <form className="subject-form" onSubmit={submit}>
      <fieldset disabled={pending}><div className="form-grid">
        <div className="field form-wide"><label htmlFor="check-subject">Asignatura de la sesión</label><select id="check-subject" name="check-subject" required><option value="">Selecciona una asignatura</option>{subjects.map(subject => <option key={subject.id} value={subject.id}>{subject.code} — {subject.name}</option>)}</select></div>
        <div className="field"><label htmlFor="check-day">Día de la sesión</label><select id="check-day" name="check-day">{DAYS.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}</select></div>
        <div className="field"><label htmlFor="check-start">Inicio de la sesión</label><input id="check-start" name="check-start" type="time" required /></div>
        <div className="field"><label htmlFor="check-end">Fin de la sesión</label><input id="check-end" name="check-end" type="text" required pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00" /></div>
      </div></fieldset>
      <button className="button button-secondary" disabled={pending}>{pending ? "Consultando…" : "Comprobar sesión"}</button>
    </form>
    {result ? <p role="status" className={result.eligible ? "success-message" : "error-message"}>{ELIGIBILITY_REASONS[result.reason]}</p> : null}
    {error ? <p role="alert" className="error-message">{error}</p> : null}
  </section>;
}
