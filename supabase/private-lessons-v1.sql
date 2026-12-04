-- Nellies Studio private lessons: booking data, public RPCs and sessions.
-- Idempotent for safe production application.

alter table public.bookings
  add column if not exists participant_count integer not null default 1,
  add column if not exists total_price_thb integer;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='bookings_participant_count_check') then
    alter table public.bookings add constraint bookings_participant_count_check
      check (participant_count between 1 and 4);
  end if;
  if not exists (select 1 from pg_constraint where conname='bookings_total_price_thb_check') then
    alter table public.bookings add constraint bookings_total_price_thb_check
      check (total_price_thb is null or total_price_thb >= 0);
  end if;
end $$;

insert into public.class_templates
  (name,age_group,duration_minutes,default_capacity,default_price_thb,description,active)
select 'Private Lesson','1–4 dancers',60,1,1500,
       'Private 60-minute dance lesson. One booking reserves the complete lesson.',true
where not exists (
  select 1 from public.class_templates where name='Private Lesson' and age_group='1–4 dancers'
);

with template as (
  select id from public.class_templates
  where name='Private Lesson' and age_group='1–4 dancers'
  order by created_at limit 1
), lesson_dates as (
  select d::date lesson_date,time '13:30' lesson_time
  from generate_series(date '2026-12-07',date '2027-03-29',interval '7 days') d
  union all
  select d::date,time '13:30'
  from generate_series(date '2026-12-08',date '2027-03-23',interval '7 days') d
  union all
  select d::date,time '12:45'
  from generate_series(date '2026-12-09',date '2027-03-24',interval '7 days') d
), desired as (
  select lesson_date,
         ((lesson_date+lesson_time) at time zone 'Asia/Bangkok') starts_at,
         ((lesson_date+lesson_time+interval '1 hour') at time zone 'Asia/Bangkok') ends_at
  from lesson_dates
  where lesson_date not between date '2026-12-26' and date '2027-01-08'
)
insert into public.class_sessions
  (template_id,title,age_group,starts_at,ends_at,capacity,price_thb,status,
   location_name,maps_url,teacher_name,minimum_participants,calendar_test_enabled,
   online_bookable,activity_type,admin_note)
select template.id,'Private Lesson','1–4 dancers',desired.starts_at,desired.ends_at,1,1500,'scheduled',
       'Nellies Studio, Main Road, Klong Dao, Koh Lanta',
       'https://maps.app.goo.gl/Ez7ZcfXMk7c75VQFA','Naam',1,true,true,'private',
       '1–4 dancers · 1,500–3,000 THB · Pay at studio · 24-hour cancellation'
from desired cross join template
where not exists (
  select 1 from public.class_sessions s
  where s.activity_type='private' and s.starts_at=desired.starts_at
);

create or replace function private.list_bookable_sessions_v3()
returns table(
  id uuid,title text,age_group text,starts_at timestamptz,ends_at timestamptz,
  capacity integer,price_thb integer,location_name text,maps_url text,
  confirmed_count bigint,spots_left bigint,is_full boolean,
  course_id uuid,course_week integer,course_total_price_thb integer,
  course_enrollment_closes_at timestamptz,activity_type text,minimum_participants integer
)
language sql stable security definer set search_path=''
as $$
  select
    s.id,s.title,s.age_group,s.starts_at,s.ends_at,s.capacity,
    case when s.course_id is null then s.price_thb else c.total_price_thb end,
    s.location_name,s.maps_url,
    count(b.id) filter (where b.status='confirmed'),
    greatest(s.capacity-count(b.id) filter (where b.status='confirmed'),0),
    count(b.id) filter (where b.status='confirmed')>=s.capacity,
    s.course_id,s.course_week,c.total_price_thb,c.enrollment_closes_at,
    s.activity_type,s.minimum_participants
  from public.class_sessions s
  left join public.bookings b on b.session_id=s.id
  left join public.studio_courses c on c.id=s.course_id
  where s.online_bookable and s.status='scheduled' and s.starts_at>now()
    and (s.booking_opens_at is null or s.booking_opens_at<=now())
    and (s.booking_closes_at is null or s.booking_closes_at>now())
    and (s.course_id is null or c.enrollment_closes_at>now())
  group by s.id,c.id
  order by s.starts_at
$$;

create or replace function public.list_bookable_sessions_v3()
returns table(
  id uuid,title text,age_group text,starts_at timestamptz,ends_at timestamptz,
  capacity integer,price_thb integer,location_name text,maps_url text,
  confirmed_count bigint,spots_left bigint,is_full boolean,
  course_id uuid,course_week integer,course_total_price_thb integer,
  course_enrollment_closes_at timestamptz,activity_type text,minimum_participants integer
)
language sql stable security definer set search_path=''
as $$ select * from private.list_bookable_sessions_v3() $$;

create or replace function private.create_private_booking_v1(
  p_session_id uuid,p_dancer_name text,p_guardian_name text,p_email text,p_phone text,
  p_participant_count integer,p_first_source text default null,p_booking_source text default null,
  p_landing_path text default null,p_utm_source text default null,p_utm_medium text default null,
  p_utm_campaign text default null,p_marketing_consent boolean default false
)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_session public.class_sessions%rowtype;
  v_booking public.bookings%rowtype;
  v_total integer;
begin
  if p_participant_count not between 1 and 4 then raise exception 'Choose 1–4 dancers'; end if;
  if p_email is null or p_phone is null
     or char_length(trim(p_dancer_name)) not between 2 and 100
     or char_length(trim(p_guardian_name)) not between 2 and 100
     or char_length(trim(p_email))>254 or position('@' in trim(p_email))<=1
     or char_length(trim(p_phone)) not between 6 and 40 then
    raise exception 'Invalid booking details';
  end if;

  select * into v_session from public.class_sessions
  where id=p_session_id for update;
  if not found or v_session.activity_type<>'private' or not v_session.online_bookable
     or v_session.status<>'scheduled' then raise exception 'Private lesson is not available'; end if;
  if v_session.starts_at<=now()
     or (v_session.booking_opens_at is not null and v_session.booking_opens_at>now())
     or (v_session.booking_closes_at is not null and v_session.booking_closes_at<=now()) then
    raise exception 'Booking is closed';
  end if;
  if exists(select 1 from public.bookings where session_id=p_session_id and status='confirmed') then
    raise exception 'This private lesson has already been booked';
  end if;

  v_total:=1000+(500*p_participant_count);
  insert into public.bookings(
    session_id,dancer_name,guardian_name,email,phone,participant_count,total_price_thb,
    first_source,booking_source,landing_path,utm_source,utm_medium,utm_campaign,
    marketing_consent,marketing_consent_at
  ) values(
    p_session_id,trim(p_dancer_name),trim(p_guardian_name),lower(trim(p_email)),trim(p_phone),
    p_participant_count,v_total,
    nullif(left(trim(coalesce(p_first_source,'')),100),''),
    nullif(left(trim(coalesce(p_booking_source,'')),100),''),
    nullif(left(trim(coalesce(p_landing_path,'')),500),''),
    nullif(left(trim(coalesce(p_utm_source,'')),100),''),
    nullif(left(trim(coalesce(p_utm_medium,'')),100),''),
    nullif(left(trim(coalesce(p_utm_campaign,'')),150),''),
    p_marketing_consent,case when p_marketing_consent then now() else null end
  ) returning * into v_booking;

  return jsonb_build_object(
    'booking_id',v_booking.id,'cancellation_token',v_booking.cancellation_token,
    'status',v_booking.status,'spots_left',0,'participant_count',p_participant_count,
    'total_price_thb',v_total
  );
end $$;

create or replace function public.create_private_booking_v1(
  p_session_id uuid,p_dancer_name text,p_guardian_name text,p_email text,p_phone text,
  p_participant_count integer,p_first_source text default null,p_booking_source text default null,
  p_landing_path text default null,p_utm_source text default null,p_utm_medium text default null,
  p_utm_campaign text default null,p_marketing_consent boolean default false
)
returns jsonb language sql security definer set search_path=''
as $$
  select private.create_private_booking_v1(
    p_session_id,p_dancer_name,p_guardian_name,p_email,p_phone,p_participant_count,
    p_first_source,p_booking_source,p_landing_path,p_utm_source,p_utm_medium,
    p_utm_campaign,p_marketing_consent
  )
$$;

create or replace function private.cancel_booking(p_cancellation_token uuid,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_booking public.bookings%rowtype;
  v_session public.class_sessions%rowtype;
  v_wait public.waitlist%rowtype;
  v_hold interval;
  v_deadline interval;
begin
  select * into v_booking from public.bookings
  where cancellation_token=p_cancellation_token for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.status<>'confirmed' then raise exception 'Booking is not active'; end if;

  select * into v_session from public.class_sessions
  where id=v_booking.session_id for update;
  v_deadline:=case when v_session.activity_type='private' then interval '24 hours' else interval '4 hours' end;
  if now()>v_session.starts_at-v_deadline then raise exception 'Online cancellation closed'; end if;

  update public.bookings set status='cancelled',
    cancellation_reason=nullif(left(trim(coalesce(p_reason,'')),500),''),
    cancelled_at=now(),updated_at=now() where id=v_booking.id;

  if v_session.activity_type<>'private' then
    select * into v_wait from public.waitlist
    where session_id=v_booking.session_id and status='waiting'
    order by position_at_join for update skip locked limit 1;
    if found then
      v_hold:=case when v_session.starts_at-now()<=interval '12 hours' then interval '1 hour' else interval '2 hours' end;
      update public.waitlist set status='offered',offer_token=gen_random_uuid(),
        offered_at=now(),offer_expires_at=now()+v_hold,updated_at=now()
      where id=v_wait.id returning * into v_wait;
    end if;
  end if;

  return jsonb_build_object('status','cancelled','waitlist_offer_created',v_wait.id is not null);
end $$;

create or replace function public.claim_studio_cron_email()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare result jsonb;
begin
  if current_setting('request.jwt.claims',true)::jsonb->>'role' is distinct from 'service_role' then raise exception 'Forbidden'; end if;
  with picked as (
    select id from private.booking_email_outbox
    where status='pending' order by created_at,id limit 1 for update skip locked
  ), claimed as (
    update private.booking_email_outbox q set status='sending',attempts=attempts+1
    from picked where q.id=picked.id returning q.*
  )
  select jsonb_build_object(
    'queue_id',q.id,'event_type',q.event_type,'audience',q.audience,
    'title',s.title,'dancer',b.dancer_name,'guardian',b.guardian_name,
    'email',b.email,'phone',b.phone,'starts_at',s.starts_at,'ends_at',s.ends_at,
    'price',coalesce(b.total_price_thb,pc.total_price_thb,c.total_price_thb,s.price_thb),
    'participant_count',b.participant_count,'activity_type',s.activity_type,
    'minimum_participants',s.minimum_participants,
    'capacity',s.capacity,
    'occupancy',(select count(*) from public.bookings x where x.session_id=s.id and x.status='confirmed'),
    'token',b.cancellation_token,'source',b.booking_source,
    'cancellation_reason',case when q.event_type='class_cancelled' then s.cancellation_reason else b.cancellation_reason end,
    'course_id',s.course_id,'course_booking_id',b.course_booking_id,
    'pass_card_id',pc.id,'pass_total_clips',pc.total_clips,'pass_remaining_clips',pc.remaining_clips,
    'pass_sessions',case when q.event_type<>'booking_confirmed' then null else (
      select jsonb_agg(jsonb_build_object(
        'title',ps.title,'starts_at',ps.starts_at,'ends_at',ps.ends_at,'token',pb.cancellation_token
      ) order by ps.starts_at)
      from public.bookings pb join public.class_sessions ps on ps.id=pb.session_id
      where pb.status='confirmed' and lower(pb.email)=lower(b.email)
        and lower(pb.dancer_name)=lower(b.dancer_name)
        and pb.created_at between b.created_at-interval '5 seconds' and b.created_at+interval '5 seconds'
    ) end,
    'course_sessions',case when s.course_id is null then null else (
      select jsonb_agg(jsonb_build_object('week',cs.course_week,'starts_at',cs.starts_at,'ends_at',cs.ends_at) order by cs.course_week)
      from public.class_sessions cs where cs.course_id=s.course_id
    ) end
  ) into result
  from claimed q
  join public.bookings b on b.id=q.booking_id
  join public.class_sessions s on s.id=b.session_id
  left join public.studio_pass_uses spu on spu.booking_id=b.id and spu.reversed_at is null
  left join public.studio_pass_cards pc on pc.id=spu.pass_card_id
  left join public.studio_courses c on c.id=s.course_id;
  return result;
end $$;

revoke all on function private.list_bookable_sessions_v3() from public;
revoke all on function private.create_private_booking_v1(uuid,text,text,text,text,integer,text,text,text,text,text,text,boolean) from public;
grant execute on function public.list_bookable_sessions_v3() to anon,authenticated;
grant execute on function public.create_private_booking_v1(uuid,text,text,text,text,integer,text,text,text,text,text,text,boolean) to anon,authenticated;

