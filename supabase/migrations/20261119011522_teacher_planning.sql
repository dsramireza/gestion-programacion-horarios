create table public.teacher_user_links (
  teacher_id uuid primary key references public.teachers(id) on delete restrict,
  user_id uuid unique references public.user_profiles(id) on delete restrict,
  updated_at timestamptz not null default clock_timestamp()
);
create table public.teacher_user_link_revisions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  previous_user_id uuid references public.user_profiles(id) on delete restrict,
  next_user_id uuid references public.user_profiles(id) on delete restrict,
  created_by uuid not null references public.user_profiles(id) on delete restrict,
  actor_email text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index teacher_link_history_teacher_idx on public.teacher_user_link_revisions(teacher_id,created_at desc);
create index teacher_link_history_previous_idx on public.teacher_user_link_revisions(previous_user_id);
create index teacher_link_history_next_idx on public.teacher_user_link_revisions(next_user_id);
create index teacher_link_history_actor_idx on public.teacher_user_link_revisions(created_by);

create function private.current_teacher_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select t.id from public.teacher_user_links l
  join public.teachers t on t.id=l.teacher_id
  join auth.users u on u.id=l.user_id
  where l.user_id=(select auth.uid()) and t.is_active
    and lower(u.email)=t.email and (select private.current_app_role())='teacher'
$$;
revoke all on function private.current_teacher_id() from public,anon,authenticated,service_role;
grant execute on function private.current_teacher_id() to authenticated;

create function private.can_access_teacher(p_teacher_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.teachers t
    join public.programs p on p.id=t.program_id
    join public.faculties f on f.id=p.faculty_id
    where t.id=p_teacher_id and f.name='Facultad de Ingeniería'
      and ((select private.current_app_role()) in ('administrator','director')
        or t.id=(select private.current_teacher_id())))
$$;
revoke all on function private.can_access_teacher(uuid) from public,anon,authenticated,service_role;
grant execute on function private.can_access_teacher(uuid) to authenticated;

create table public.teacher_planning (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  semester_id uuid not null references public.semesters(id) on delete restrict,
  current_revision_id uuid,
  unique(teacher_id,semester_id)
);
create index teacher_planning_semester_idx on public.teacher_planning(semester_id);
create table public.teacher_planning_revisions (
  id uuid primary key default gen_random_uuid(),
  planning_id uuid not null references public.teacher_planning(id) on delete restrict,
  revision_number integer not null check(revision_number>0),
  previous_revision_id uuid,
  parameter_revision_id uuid not null references public.semester_parameter_revisions(id) on delete restrict,
  change_kind text not null check(change_kind in ('availability','qualifications')),
  availability jsonb not null default '[]' check(jsonb_typeof(availability)='array'),
  restrictions jsonb not null default '[]' check(jsonb_typeof(restrictions)='array'),
  notes text not null default '' check(length(notes)<=2000),
  qualified_subject_ids uuid[] not null default '{}',
  created_by uuid not null references public.user_profiles(id) on delete restrict,
  actor_email text not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(planning_id,revision_number),
  unique(id,planning_id),
  foreign key(previous_revision_id,planning_id) references public.teacher_planning_revisions(id,planning_id) on delete restrict
);
create index teacher_planning_revision_parameter_idx on public.teacher_planning_revisions(parameter_revision_id);
create index teacher_planning_revision_actor_idx on public.teacher_planning_revisions(created_by);
create index teacher_planning_revision_previous_idx on public.teacher_planning_revisions(previous_revision_id,planning_id);
alter table public.teacher_planning add constraint teacher_planning_current_revision_fk
  foreign key(current_revision_id,id) references public.teacher_planning_revisions(id,planning_id) on delete restrict;
create index teacher_planning_current_idx on public.teacher_planning(current_revision_id,id);

alter table public.teacher_user_links enable row level security;
alter table public.teacher_user_link_revisions enable row level security;
alter table public.teacher_planning enable row level security;
alter table public.teacher_planning_revisions enable row level security;
revoke all on public.teacher_user_links,public.teacher_user_link_revisions,public.teacher_planning,public.teacher_planning_revisions
  from public,anon,authenticated,service_role;
grant select on public.teacher_user_links,public.teacher_user_link_revisions,public.teacher_planning,public.teacher_planning_revisions to authenticated;
create policy teacher_links_read on public.teacher_user_links for select to authenticated
  using(private.can_access_teacher(teacher_id));
create policy teacher_link_history_read_admin on public.teacher_user_link_revisions for select to authenticated
  using((select private.current_app_role())='administrator');
create policy teacher_planning_read on public.teacher_planning for select to authenticated
  using(private.can_access_teacher(teacher_id));
create policy teacher_planning_history_read on public.teacher_planning_revisions for select to authenticated
  using(exists(select 1 from public.teacher_planning p where p.id=planning_id));
create policy teachers_read_own on public.teachers for select to authenticated
  using(id=(select private.current_teacher_id()));
create policy faculties_read_teacher on public.faculties for select to authenticated
  using((select private.current_teacher_id()) is not null and name='Facultad de Ingeniería');
create policy programs_read_teacher on public.programs for select to authenticated
  using((select private.current_teacher_id()) is not null and exists(select 1 from public.faculties f where f.id=faculty_id));
create policy subjects_read_teacher on public.subjects for select to authenticated
  using((select private.current_teacher_id()) is not null and exists(select 1 from public.programs p where p.id=program_id));
create policy semesters_read_teacher on public.semesters for select to authenticated
  using((select private.current_teacher_id()) is not null and exists(select 1 from public.faculties f where f.id=faculty_id));
create policy semester_parameters_read_teacher on public.semester_parameter_revisions for select to authenticated
  using((select private.current_teacher_id()) is not null and exists(select 1 from public.semesters s where s.id=semester_id));

create function private.valid_teacher_ranges(p_ranges jsonb,p_windows jsonb,p_restrictions boolean)
returns boolean language plpgsql immutable set search_path = '' as $$
declare item jsonb; day_number integer; first_minute integer; last_minute integer;
begin
  if jsonb_typeof(p_ranges) is distinct from 'array' then return false; end if;
  for item in select value from jsonb_array_elements(p_ranges) loop
    if jsonb_typeof(item) is distinct from 'object' then return false; end if;
    if (select count(*) from jsonb_object_keys(item)) <> (case when p_restrictions then 4 else 3 end)
      or jsonb_typeof(item->'day') is distinct from 'number'
      or jsonb_typeof(item->'start_minute') is distinct from 'number'
      or jsonb_typeof(item->'end_minute') is distinct from 'number'
      or (item->>'day') !~ '^[0-9]+$'
      or (item->>'start_minute') !~ '^[0-9]+$'
      or (item->>'end_minute') !~ '^[0-9]+$' then return false; end if;
    day_number := (item->>'day')::integer;
    first_minute := (item->>'start_minute')::integer;
    last_minute := (item->>'end_minute')::integer;
    if day_number not between 1 and 7 or first_minute<0 or last_minute>1440 or first_minute>=last_minute then return false; end if;
    if p_restrictions and (jsonb_typeof(item->'reason') is distinct from 'string'
      or length(btrim(item->>'reason')) not between 1 and 1000) then return false; end if;
    if not exists(select 1 from jsonb_array_elements(p_windows) w
      where (w->>'day')::integer=day_number and first_minute>=(w->>'start_minute')::integer
      and last_minute<=(w->>'end_minute')::integer) then return false; end if;
  end loop;
  -- Dos rangos del mismo tipo no se pueden superponer en un mismo día.
  if exists(select 1 from jsonb_array_elements(p_ranges) with ordinality a(value,position)
    join jsonb_array_elements(p_ranges) with ordinality b(value,position) on a.position<b.position
    where a.value->>'day'=b.value->>'day'
      and (a.value->>'start_minute')::integer<(b.value->>'end_minute')::integer
      and (b.value->>'start_minute')::integer<(a.value->>'end_minute')::integer) then return false; end if;
  return true;
exception when numeric_value_out_of_range or invalid_text_representation then return false;
end $$;
revoke all on function private.valid_teacher_ranges(jsonb,jsonb,boolean) from public,anon,authenticated,service_role;

create function private.save_teacher_planning(
  p_teacher_id uuid,p_semester_id uuid,p_parameter_revision_id uuid,p_expected_revision_id uuid,
  p_change_kind text,p_values jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid()); app_role text := (select private.current_app_role());
  semester_row public.semesters%rowtype;
  parameters public.semester_parameter_revisions%rowtype;
  teacher_row public.teachers%rowtype;
  head public.teacher_planning%rowtype;
  previous public.teacher_planning_revisions%rowtype;
  revision public.teacher_planning_revisions%rowtype;
  next_availability jsonb; next_restrictions jsonb; next_notes text; next_subjects uuid[];
  actor_email_value text; field_name text;
begin
  if actor is null or not private.can_access_teacher(p_teacher_id) then
    raise exception using errcode='42501',message='planning_permission_denied'; end if;
  if p_change_kind not in ('availability','qualifications') or p_change_kind is null
    or jsonb_typeof(p_values) is distinct from 'object' then
    raise exception using errcode='22023',message='invalid_planning'; end if;
  if p_change_kind='qualifications' and app_role not in ('administrator','director') then
    raise exception using errcode='42501',message='qualification_permission_denied'; end if;
  for field_name in select jsonb_object_keys(p_values) loop
    if (p_change_kind='availability' and field_name<>all(array['availability','restrictions','notes']))
      or (p_change_kind='qualifications' and field_name<>'qualified_subject_ids') then
      raise exception using errcode='22023',message='invalid_planning'; end if;
  end loop;
  select * into semester_row from public.semesters where id=p_semester_id for share;
  if not found then raise exception using errcode='23503',message='invalid_semester'; end if;
  select * into teacher_row from public.teachers where id=p_teacher_id for share;
  if not found or not teacher_row.is_active or not exists(select 1 from public.programs p
    where p.id=teacher_row.program_id and p.faculty_id=semester_row.faculty_id and p.is_active) then
    raise exception using errcode='22023',message='invalid_teacher'; end if;
  if p_parameter_revision_id is null or p_parameter_revision_id is distinct from semester_row.current_parameter_revision_id then
    raise exception using errcode='PT409',message='stale_parameters'; end if;
  select * into strict parameters from public.semester_parameter_revisions where id=p_parameter_revision_id;
  insert into public.teacher_planning(teacher_id,semester_id) values(p_teacher_id,p_semester_id)
    on conflict(teacher_id,semester_id) do nothing;
  select * into strict head from public.teacher_planning where teacher_id=p_teacher_id and semester_id=p_semester_id for update;
  if p_expected_revision_id is distinct from head.current_revision_id then
    raise exception using errcode='PT409',message='stale_planning'; end if;
  if head.current_revision_id is not null then
    select * into strict previous from public.teacher_planning_revisions where id=head.current_revision_id;
  end if;
  next_availability := coalesce(previous.availability,'[]');
  next_restrictions := coalesce(previous.restrictions,'[]');
  next_notes := coalesce(previous.notes,'');
  next_subjects := coalesce(previous.qualified_subject_ids,'{}');
  if p_change_kind='availability' then
    next_availability := p_values->'availability';
    next_restrictions := p_values->'restrictions';
    if jsonb_typeof(p_values->'notes') is distinct from 'string' then
      raise exception using errcode='22023',message='invalid_notes'; end if;
    next_notes := btrim(p_values->>'notes');
    if length(next_notes)>2000 then raise exception using errcode='22023',message='invalid_notes'; end if;
  else
    if jsonb_typeof(p_values->'qualified_subject_ids') is distinct from 'array' then
      raise exception using errcode='22023',message='invalid_qualifications'; end if;
    begin
      select coalesce(array_agg(distinct value::uuid order by value::uuid),'{}') into next_subjects
        from jsonb_array_elements_text(p_values->'qualified_subject_ids');
    exception when invalid_text_representation then
      raise exception using errcode='22023',message='invalid_qualifications';
    end;
    if exists(select 1 from unnest(next_subjects) subject_id where subject_id is null or not exists(
      select 1 from public.subjects s join public.programs p on p.id=s.program_id
      where s.id=subject_id and s.is_active and p.is_active and p.faculty_id=semester_row.faculty_id)) then
      raise exception using errcode='22023',message='invalid_qualifications'; end if;
  end if;
  if not private.valid_teacher_ranges(next_availability,parameters.weekly_windows,false) then
    raise exception using errcode='22023',message='invalid_availability'; end if;
  if not private.valid_teacher_ranges(next_restrictions,parameters.weekly_windows,true) then
    raise exception using errcode='22023',message='invalid_restrictions'; end if;
  select coalesce(jsonb_agg(value order by (value->>'day')::integer,(value->>'start_minute')::integer),'[]')
    into next_availability from jsonb_array_elements(next_availability);
  select coalesce(jsonb_agg(value order by (value->>'day')::integer,(value->>'start_minute')::integer),'[]')
    into next_restrictions from jsonb_array_elements(next_restrictions);
  select email into strict actor_email_value from auth.users where id=actor;
  insert into public.teacher_planning_revisions(planning_id,revision_number,previous_revision_id,parameter_revision_id,
    change_kind,availability,restrictions,notes,qualified_subject_ids,created_by,actor_email)
  values(head.id,coalesce(previous.revision_number,0)+1,head.current_revision_id,parameters.id,p_change_kind,
    next_availability,next_restrictions,next_notes,next_subjects,actor,actor_email_value)
  returning * into revision;
  update public.teacher_planning set current_revision_id=revision.id where id=head.id;
  return to_jsonb(revision);
end $$;
revoke all on function private.save_teacher_planning(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.save_teacher_planning(uuid,uuid,uuid,uuid,text,jsonb) to authenticated;
create function public.save_teacher_planning(
  p_teacher_id uuid,p_semester_id uuid,p_parameter_revision_id uuid,p_expected_revision_id uuid,
  p_change_kind text,p_values jsonb
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.save_teacher_planning(p_teacher_id,p_semester_id,p_parameter_revision_id,p_expected_revision_id,p_change_kind,p_values)
$$;
revoke all on function public.save_teacher_planning(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_teacher_planning(uuid,uuid,uuid,uuid,text,jsonb) to authenticated;

create function private.link_teacher_account(p_teacher_id uuid,p_expected_user_id uuid,p_link boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare teacher_row public.teachers%rowtype; previous_user uuid; next_user uuid;
  actor uuid := (select auth.uid()); actor_email_value text;
begin
  if actor is null or (select private.current_app_role()) is distinct from 'administrator' then
    raise exception using errcode='42501',message='link_permission_denied'; end if;
  if p_link is null then raise exception using errcode='22023',message='invalid_link'; end if;
  select * into teacher_row from public.teachers where id=p_teacher_id for update;
  if not found or not private.can_access_teacher(p_teacher_id) then
    raise exception using errcode='22023',message='invalid_teacher'; end if;
  select user_id into previous_user from public.teacher_user_links where teacher_id=p_teacher_id;
  if previous_user is distinct from p_expected_user_id then
    raise exception using errcode='PT409',message='stale_link'; end if;
  if p_link then
    select u.id into next_user from auth.users u join public.user_profiles p on p.id=u.id
    where lower(u.email)=teacher_row.email and u.email_confirmed_at is not null and p.role='teacher' and p.is_active;
    if next_user is null or not teacher_row.is_active then
      raise exception using errcode='22023',message='teacher_account_required'; end if;
  end if;
  if previous_user is not distinct from next_user then return jsonb_build_object('user_id',next_user); end if;
  select email into strict actor_email_value from auth.users where id=actor;
  insert into public.teacher_user_links(teacher_id,user_id) values(p_teacher_id,next_user)
    on conflict(teacher_id) do update set user_id=excluded.user_id,updated_at=clock_timestamp();
  insert into public.teacher_user_link_revisions(teacher_id,previous_user_id,next_user_id,created_by,actor_email)
    values(p_teacher_id,previous_user,next_user,actor,actor_email_value);
  return jsonb_build_object('user_id',next_user);
end $$;
revoke all on function private.link_teacher_account(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function private.link_teacher_account(uuid,uuid,boolean) to authenticated;
create function public.link_teacher_account(p_teacher_id uuid,p_expected_user_id uuid,p_link boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.link_teacher_account(p_teacher_id,p_expected_user_id,p_link)
$$;
revoke all on function public.link_teacher_account(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.link_teacher_account(uuid,uuid,boolean) to authenticated;
