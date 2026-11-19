# Disponibilidad, restricciones y habilitaciones — HU-06

La página `/disponibilidad` permite consultar y guardar la planificación de un docente para un semestre. Reutiliza el marco semanal versionado de HU-07 y los registros docentes de HU-05.

## Permisos

| Rol | Disponibilidad y restricciones | Habilitaciones | Cuenta vinculada |
| --- | --- | --- | --- |
| Administrador | Gestiona toda la Facultad | Gestiona toda la Facultad | Vincula o desvincula una cuenta existente |
| Director | Gestiona toda la Facultad | Gestiona toda la Facultad | Consulta el estado |
| Docente | Gestiona exclusivamente su registro vinculado | Consulta las propias | Consulta su estado |
| Estudiante-consulta | Acceso denegado | Acceso denegado | Acceso denegado |

La vinculación administrativa usa el correo del registro docente para localizar una cuenta Auth confirmada, activa y con rol Docente. El cliente envía el docente, la operación y la referencia anterior para detectar concurrencia. El ID de la cuenta destino se resuelve en servidor. Cambiar el correo o inactivar el docente invalida la edición propia hasta revisar su vinculación. Las cuentas se aprovisionan conforme a HU-01.

## Reglas de horario

- Disponibilidad y restricciones se registran con día ISO, minuto inicial y minuto final. Los rangos deben pertenecer a un día habilitado y caber dentro de su franja institucional.
- Los rangos de un mismo tipo y día no pueden superponerse. Se permiten varios rangos separados en un día.
- Las restricciones expresan intervalos bloqueados y requieren un motivo legible. Pueden coincidir con parte de un rango disponible.
- Las observaciones se conservan como información adicional. La evaluación automática utiliza las reglas estructuradas.
- Un docente sin rangos disponibles queda sin sesiones elegibles. Guardar una lista vacía permite retirar su disponibilidad.
- La comprobación de una sesión exige docente y asignatura activos, habilitación del semestre, revisión vigente, duración del semestre, franja institucional, exclusión diaria y disponibilidad continua durante toda la sesión. Cualquier intersección con una restricción la rechaza.
- Un rango de disponibilidad puede abarcar la pausa institucional. Las sesiones elegibles respetan esa exclusión, incluso si el rango disponible es más amplio.

La pantalla incluye una consulta de elegibilidad de una sesión con asignatura, día y horas. El resultado explica la condición que permite o impide utilizar ese rango.

## Versiones y persistencia

La migración `20261119011522_teacher_planning.sql` crea las cabeceras `teacher_planning`, sus revisiones, los vínculos de cuenta y su auditoría. Los clientes tienen permisos de consulta con RLS. Las funciones privadas comprueban identidad y rol vigentes y escriben las revisiones atómicamente a través de wrappers públicos SECURITY INVOKER.

Disponibilidad y habilitaciones utilizan operaciones distintas. Guardar disponibilidad conserva las habilitaciones anteriores. Guardar habilitaciones conserva los rangos y observaciones anteriores. El servidor aplica las reglas de autorización para cada operación. Las revisiones conservan el contexto, responsable, fecha, valores completos y enlace a la anterior. La revisión esperada y la versión de parámetros impiden sobrescribir datos cambiados desde otra pestaña. Los conflictos utilizan PT409.

El cambio de parámetros deja las revisiones anteriores disponibles y exige revisar los rangos antes de volver a programar. La función `teacherEligibility` devuelve las referencias de planificación y parámetros utilizadas. HU-08 debe persistir esas referencias en el borrador y repetir la validación al asignar sesiones.

## Catálogo demo autorizado

El responsable solicitó generar un catálogo demo el 18 de noviembre de 2026. Sus datos se conservan en `supabase/demo/teacher-catalog.json`. Se cargaron cuatro docentes, ocho revisiones iniciales de planificación y las habilitaciones para el programa de Ingeniería de Sistemas en 2026-2.

| Docente | Dedicación | Asignaturas habilitadas |
| --- | --- | --- |
| Docente Demo Software | Tiempo completo | Ingeniería de Software 1, Estructuras de Datos |
| Docente Demo Datos | Tres cuartos | Bases de Datos, Estructuras de Datos |
| Docente Demo Infraestructura | Medio tiempo | Redes de Computadores, Sistemas Operativos, Arquitectura de Computadores |
| Docente Demo Inteligencia Artificial | Un cuarto | Inteligencia Artificial, Arquitectura de Computadores |

Los nombres, correos, rangos y motivos están identificados como demostración. Los docentes se cargaron mediante las funciones del producto con auditoría del responsable. El catálogo cubre las cuatro dedicaciones aprobadas y las siete asignaturas existentes. La creación de cuentas Auth se gestiona por separado con el responsable.

## API

| Operación | Contrato |
| --- | --- |
| GET `/api/teacher-planning` | Referencias permitidas para el usuario |
| GET `/api/teacher-planning?teacher=<uuid>&semester=<uuid>` | Contexto, revisión vigente, historial y vinculación permitida |
| POST `/api/teacher-planning` | Contexto, revisión de parámetros, revisión esperada y `change_kind` de disponibilidad o habilitaciones |
| POST `/api/teacher-planning/link` | Operación administrativa de vincular o desvincular la cuenta del correo docente |
| GET `/api/teacher-planning/eligibility` | Consulta de sesión mediante docente, semestre, asignatura, día, inicio y fin |

Las escrituras exitosas de planificación devuelven 201 y la revisión. Se usan 422 para datos inválidos, 409 para conflicto de revisión, 401/403 para acceso y 503 para indisponibilidad. Las respuestas protegidas usan `private, no-store`.

## Verificación y dependencias

El build local Next.js/TypeScript pasó. Las comprobaciones SQL con ROLLBACK verificaron auditoría, concurrencia, ocho payloads inválidos, rechazo de asignatura desconocida, aislamiento del Docente, edición propia, prohibición de modificar habilitaciones y gestión del Director. Las variaciones de rol y datos utilizadas en esas comprobaciones se revirtieron. El evaluador se comprobó con catorce escenarios de duración, franjas, pausa, disponibilidad, restricciones, habilitación, actividad y contexto.

La evidencia funcional de la preview y el conteo de criterios se mantienen en la issue #8. CA-03 requiere comprobar la asignación por el generador HU-08. CA-04 requiere sesiones y versiones publicadas de HU-08/HU-12. Esas dependencias permanecen abiertas hasta su verificación. Las guías manuales de prueba se mantienen locales según la preferencia del responsable.
