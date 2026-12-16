-- Deployed to qfkpguzgasxpldvpyjlr on 2026-12-16.
-- Adds per-session clip usage for participants in 8-week course rosters.

create table if not exists public.course_pass_uses (
  id uuid primary key default gen_random_uuid(),
  pass_card_id uuid not null references public.studio_pass_cards(id) on delete cascade,
  session_id uuid not null references public.class_sessions(id) on delete cascade,
  roster_id uuid not null references public.course_roster(id) on delete cascade,
  used_at timestamptz not null default now(),
  reversed_at timestamptz,
  unique(pass_card_id,session_id,roster_id)
);

alter table public.course_pass_uses enable row level security;
revoke all on table public.course_pass_uses from anon;
grant select on table public.course_pass_uses to authenticated;
drop policy if exists "Studio admins can view course pass uses" on public.course_pass_uses;
create policy "Studio admins can view course pass uses"
on public.course_pass_uses for select
to authenticated
using ((select private.is_studio_admin()));

create or replace function private.admin_use_course_pass_clip_v1(
  p_pass_card_id uuid,p_session_id uuid,p_roster_id uuid
) returns integer language plpgsql security definer set search_path='' as $$
declare
  c public.studio_pass_cards%rowtype;
  s public.class_sessions%rowtype;
  r public.course_roster%rowtype;
  u public.course_pass_uses%rowtype;
  n integer;
begin
  if auth.uid() is null or not private.is_studio_admin() then raise exception 'Forbidden'; end if;
  select * into c from public.studio_pass_cards where id=p_pass_card_id for update;
  select * into s from public.class_sessions where id=p_session_id;
  select * into r from public.course_roster where id=p_roster_id;
  if c.id is null or c.status<>'active' or c.remaining_clips<=0 then raise exception 'No active clips remaining'; end if;
  if s.id is null or s.course_id is null or r.id is null or r.course_id<>s.course_id or r.status<>'active' then
    raise exception 'Course participant does not match this class';
  end if;
  if lower(trim(c.dancer_name))<>lower(trim(r.dancer_name))
     or (c.email is not null and lower(trim(c.email))<>lower(trim(coalesce(r.email,''))))
     or (c.email is null and c.phone is not null and regexp_replace(c.phone,'\D','','g')<>regexp_replace(coalesce(r.phone,''),'\D','','g')) then
    raise exception 'Pass card does not match this dancer';
  end if;
  if exists(select 1 from public.course_session_sick where session_id=p_session_id and roster_id=p_roster_id) then
    raise exception 'Participant is marked sick. Remove SICK before using a clip';
  end if;
  select * into u from public.course_pass_uses
  where pass_card_id=p_pass_card_id and session_id=p_session_id and roster_id=p_roster_id
  for update;
  if found and u.reversed_at is null then raise exception 'A clip has already been used for this class'; end if;
  if found then
    update public.course_pass_uses set used_at=now(),reversed_at=null where id=u.id;
  else
    insert into public.course_pass_uses(pass_card_id,session_id,roster_id)
    values(p_pass_card_id,p_session_id,p_roster_id);
  end if;
  update public.studio_pass_cards
  set remaining_clips=remaining_clips-1,
      status=case when remaining_clips-1=0 then 'used' else 'active' end,
      updated_at=now()
  where id=p_pass_card_id returning remaining_clips into n;
  return n;
end $$;

create or replace function public.admin_use_course_pass_clip_v1(
  p_pass_card_id uuid,p_session_id uuid,p_roster_id uuid
) returns integer language sql set search_path='' as $$
  select private.admin_use_course_pass_clip_v1(p_pass_card_id,p_session_id,p_roster_id)
$$;
revoke all on function public.admin_use_course_pass_clip_v1(uuid,uuid,uuid) from public;
grant execute on function public.admin_use_course_pass_clip_v1(uuid,uuid,uuid) to authenticated;

create or replace function private.admin_reverse_course_pass_clip_v1(
  p_pass_card_id uuid,p_session_id uuid,p_roster_id uuid
) returns integer language plpgsql security definer set search_path='' as $$
declare u public.course_pass_uses%rowtype;n integer;
begin
  if auth.uid() is null or not private.is_studio_admin() then raise exception 'Forbidden'; end if;
  select * into u from public.course_pass_uses
  where pass_card_id=p_pass_card_id and session_id=p_session_id and roster_id=p_roster_id
    and reversed_at is null for update;
  if not found then raise exception 'No used clip found'; end if;
  update public.course_pass_uses set reversed_at=now() where id=u.id;
  update public.studio_pass_cards
  set remaining_clips=least(total_clips,remaining_clips+1),status='active',updated_at=now()
  where id=p_pass_card_id returning remaining_clips into n;
  return n;
end $$;

create or replace function public.admin_reverse_course_pass_clip_v1(
  p_pass_card_id uuid,p_session_id uuid,p_roster_id uuid
) returns integer language sql set search_path='' as $$
  select private.admin_reverse_course_pass_clip_v1(p_pass_card_id,p_session_id,p_roster_id)
$$;
revoke all on function public.admin_reverse_course_pass_clip_v1(uuid,uuid,uuid) from public;
grant execute on function public.admin_reverse_course_pass_clip_v1(uuid,uuid,uuid) to authenticated;
