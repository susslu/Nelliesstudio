-- Nellies Studio booking database
-- Run through Supabase migrations. No real customer data is included.

create extension if not exists pgcrypto;

do $$ begin
  create type public.session_status as enum ('open','closed','cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.booking_status as enum ('confirmed','cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.waitlist_status as enum ('waiting','offered','confirmed','expired','cancelled');
exception when duplicate_object then null; end $$;

create table if not exists public.class_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  price_label text,
  default_capacity smallint not null default 8 check (default_capacity between 1 and 50),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.class_templates(id) on delete set null,
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  price_label text,
  capacity smallint not null default 8 check (capacity between 1 and 50),
  cancellation_cutoff_hours smallint not null default 4 check (cancellation_cutoff_hours between 0 and 168),
  status public.session_status not null default 'open',
  calendar_event_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.class_sessions(id) on delete restrict,
  dancer_name text not null,
  dancer_age smallint check (dancer_age between 3 and 100),
  parent_name text not null,
  email text not null,
  phone text not null,
  marketing_consent boolean not null default false,
  first_source text,
  first_campaign text,
  booking_source text,
  booking_campaign text,
  status public.booking_status not null default 'confirmed',
  cancellation_token uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancellation_reason text
);

create index if not exists bookings_session_status_idx
  on public.bookings(session_id, status);
create index if not exists bookings_email_idx
  on public.bookings(lower(email));
create index if not exists bookings_created_at_idx
  on public.bookings(created_at desc);

create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.class_sessions(id) on delete restrict,
  dancer_name text not null,
  dancer_age smallint check (dancer_age between 3 and 100),
  parent_name text not null,
  email text not null,
  phone text not null,
  marketing_consent boolean not null default false,
  first_source text,
  first_campaign text,
  booking_source text,
  booking_campaign text,
  status public.waitlist_status not null default 'waiting',
  offer_token uuid not null default gen_random_uuid() unique,
  offer_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists waitlist_queue_idx
  on public.waitlist(session_id, status, created_at);

create table if not exists public.message_log (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.class_sessions(id) on delete set null,
  subject text not null,
  body text not null,
  recipient_count integer not null default 0,
  sent_by text not null,
  sent_at timestamptz not null default now()
);

create or replace function public.is_studio_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    lower(auth.jwt() ->> 'email') = 'nelliesstudiolanta@gmail.com'
    and coalesce((auth.jwt() ->> 'email_verified')::boolean, true),
    false
  );
$$;

create or replace view public.public_sessions
with (security_invoker = false)
as
select
  s.id,
  s.name,
  s.starts_at,
  s.ends_at,
  s.price_label,
  s.capacity,
  s.status,
  greatest(
    s.capacity - count(b.id) filter (where b.status = 'confirmed'),
    0
  )::integer as spots_left,
  count(b.id) filter (where b.status = 'confirmed')::integer as booked_count
from public.class_sessions s
left join public.bookings b on b.session_id = s.id
where s.starts_at > now() and s.status <> 'cancelled'
group by s.id;

create or replace function public.create_booking(
  p_session_id uuid,
  p_dancer_name text,
  p_dancer_age smallint,
  p_parent_name text,
  p_email text,
  p_phone text,
  p_marketing_consent boolean default false,
  p_first_source text default null,
  p_first_campaign text default null,
  p_booking_source text default null,
  p_booking_campaign text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_booking public.bookings;
  v_booked integer;
begin
  if nullif(trim(p_dancer_name),'') is null
     or nullif(trim(p_parent_name),'') is null
     or nullif(trim(p_email),'') is null
     or nullif(trim(p_phone),'') is null then
    raise exception 'Missing required booking details';
  end if;

  select * into v_session
  from public.class_sessions
  where id = p_session_id
  for update;

  if not found or v_session.status <> 'open' or v_session.starts_at <= now() then
    raise exception 'This class is not available for booking';
  end if;

  select count(*) into v_booked
  from public.bookings
  where session_id = p_session_id and status = 'confirmed';

  if v_booked >= v_session.capacity then
    raise exception 'This class is fully booked';
  end if;

  insert into public.bookings (
    session_id,dancer_name,dancer_age,parent_name,email,phone,
    marketing_consent,first_source,first_campaign,booking_source,booking_campaign
  ) values (
    p_session_id,trim(p_dancer_name),p_dancer_age,trim(p_parent_name),
    lower(trim(p_email)),trim(p_phone),coalesce(p_marketing_consent,false),
    nullif(trim(p_first_source),''),nullif(trim(p_first_campaign),''),
    nullif(trim(p_booking_source),''),nullif(trim(p_booking_campaign),'')
  )
  returning * into v_booking;

  return jsonb_build_object(
    'booking_id',v_booking.id,
    'cancellation_token',v_booking.cancellation_token,
    'spots_left',v_session.capacity-v_booked-1
  );
end;
$$;

create or replace function public.join_waitlist(
  p_session_id uuid,
  p_dancer_name text,
  p_dancer_age smallint,
  p_parent_name text,
  p_email text,
  p_phone text,
  p_marketing_consent boolean default false,
  p_first_source text default null,
  p_first_campaign text default null,
  p_booking_source text default null,
  p_booking_campaign text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_entry public.waitlist;
  v_position integer;
begin
  select * into v_session from public.class_sessions where id=p_session_id;
  if not found or v_session.status <> 'open' or v_session.starts_at <= now() then
    raise exception 'This class is not available';
  end if;

  insert into public.waitlist (
    session_id,dancer_name,dancer_age,parent_name,email,phone,
    marketing_consent,first_source,first_campaign,booking_source,booking_campaign
  ) values (
    p_session_id,trim(p_dancer_name),p_dancer_age,trim(p_parent_name),
    lower(trim(p_email)),trim(p_phone),coalesce(p_marketing_consent,false),
    nullif(trim(p_first_source),''),nullif(trim(p_first_campaign),''),
    nullif(trim(p_booking_source),''),nullif(trim(p_booking_campaign),'')
  )
  returning * into v_entry;

  select count(*) into v_position
  from public.waitlist
  where session_id=p_session_id and status='waiting' and created_at<=v_entry.created_at;

  return jsonb_build_object('waitlist_id',v_entry.id,'position',v_position);
end;
$$;

create or replace function public.cancel_booking(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_session public.class_sessions;
begin
  select * into v_booking
  from public.bookings
  where cancellation_token=p_token
  for update;

  if not found or v_booking.status <> 'confirmed' then
    raise exception 'Booking not found or already cancelled';
  end if;

  select * into v_session from public.class_sessions where id=v_booking.session_id;

  if now() > v_session.starts_at - make_interval(hours=>v_session.cancellation_cutoff_hours) then
    raise exception 'Online cancellation is closed. Please contact Nellies Studio.';
  end if;

  update public.bookings
  set status='cancelled',cancelled_at=now()
  where id=v_booking.id;

  return jsonb_build_object('cancelled',true,'session_id',v_booking.session_id);
end;
$$;

create or replace function public.confirm_waitlist_offer(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.waitlist;
  v_result jsonb;
begin
  select * into v_entry
  from public.waitlist
  where offer_token=p_token
  for update;

  if not found or v_entry.status <> 'offered' or v_entry.offer_expires_at <= now() then
    raise exception 'This offer is no longer available';
  end if;

  v_result := public.create_booking(
    v_entry.session_id,v_entry.dancer_name,v_entry.dancer_age,
    v_entry.parent_name,v_entry.email,v_entry.phone,v_entry.marketing_consent,
    v_entry.first_source,v_entry.first_campaign,v_entry.booking_source,v_entry.booking_campaign
  );

  update public.waitlist set status='confirmed',updated_at=now() where id=v_entry.id;
  return v_result;
end;
$$;

alter table public.class_templates enable row level security;
alter table public.class_sessions enable row level security;
alter table public.bookings enable row level security;
alter table public.waitlist enable row level security;
alter table public.message_log enable row level security;

drop policy if exists admin_templates on public.class_templates;
create policy admin_templates on public.class_templates for all
using (public.is_studio_admin()) with check (public.is_studio_admin());

drop policy if exists admin_sessions on public.class_sessions;
create policy admin_sessions on public.class_sessions for all
using (public.is_studio_admin()) with check (public.is_studio_admin());

drop policy if exists admin_bookings on public.bookings;
create policy admin_bookings on public.bookings for all
using (public.is_studio_admin()) with check (public.is_studio_admin());

drop policy if exists admin_waitlist on public.waitlist;
create policy admin_waitlist on public.waitlist for all
using (public.is_studio_admin()) with check (public.is_studio_admin());

drop policy if exists admin_messages on public.message_log;
create policy admin_messages on public.message_log for all
using (public.is_studio_admin()) with check (public.is_studio_admin());

grant select on public.public_sessions to anon, authenticated;
revoke all on public.bookings, public.waitlist from anon;
grant execute on function public.create_booking(uuid,text,smallint,text,text,text,boolean,text,text,text,text) to anon, authenticated;
grant execute on function public.join_waitlist(uuid,text,smallint,text,text,text,boolean,text,text,text,text) to anon, authenticated;
grant execute on function public.cancel_booking(uuid) to anon, authenticated;
grant execute on function public.confirm_waitlist_offer(uuid) to anon, authenticated;
grant select,insert,update,delete on public.class_templates,public.class_sessions,public.bookings,public.waitlist,public.message_log to authenticated;

insert into public.class_templates(slug,name,weekday,start_time,end_time,price_label,default_capacity)
values
  ('tue-adult-10','Adult Dance',2,'10:00','11:00','400 THB',8),
  ('tue-kids-7-9','Kids Dance · 7–9 Years',2,'15:30','16:30','350 THB',8),
  ('tue-kids-10-12','Kids Dance · 10–12 Years',2,'17:00','18:00','350 THB',8),
  ('tue-teens','Teens Dance · 13–15 Years',2,'18:30','19:30','350 THB',8),
  ('wed-adult','Adult Dance',3,'10:00','11:00','400 THB',8),
  ('wed-mini','Play & Dance · 5–6 Years',3,'14:15','15:00','350 THB',8),
  ('wed-course-7-9','8 Weeks Dance Course · 7–9 Years',3,'15:30','16:30','Course',8),
  ('wed-course-10-12','8 Weeks Dance Course · 10–12 Years',3,'17:00','18:00','Course',8),
  ('sat-poi','Poi Workshop · Beginner',6,'10:00','11:15','1,000 THB',5),
  ('sun-poi','Poi Workshop · Advanced',0,'10:00','11:15','1,000 THB',5)
on conflict (slug) do update set
  name=excluded.name,weekday=excluded.weekday,start_time=excluded.start_time,
  end_time=excluded.end_time,price_label=excluded.price_label,
  default_capacity=excluded.default_capacity,updated_at=now();
