-- Deployed to qfkpguzgasxpldvpyjlr on 2026-12-02.
-- Customer-selected 5/10 class passes, payment status, and atomic bookings.

alter table public.studio_pass_cards
  add column if not exists total_price_thb integer,
  add column if not exists payment_status text not null default 'pay_at_studio';

do $$
begin
  if not exists (select 1 from pg_constraint where conname='studio_pass_cards_total_price_check') then
    alter table public.studio_pass_cards add constraint studio_pass_cards_total_price_check
      check (total_price_thb is null or total_price_thb >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname='studio_pass_cards_payment_status_check') then
    alter table public.studio_pass_cards add constraint studio_pass_cards_payment_status_check
      check (payment_status in ('pay_at_studio','paid'));
  end if;
end $$;

create or replace function private.create_pass_booking_v1(
  p_session_ids uuid[], p_dancer_name text, p_dancer_age integer,
  p_guardian_name text, p_email text, p_phone text, p_total_clips integer,
  p_first_source text default null, p_booking_source text default null,
  p_landing_path text default null, p_utm_source text default null,
  p_utm_medium text default null, p_utm_campaign text default null,
  p_marketing_consent boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_session public.class_sessions%rowtype; v_session_id uuid; v_pass_id uuid;
  v_booking jsonb; v_booking_id uuid; v_bookings jsonb := '[]'::jsonb;
  v_selected integer := coalesce(cardinality(p_session_ids),0); v_distinct integer;
  v_total_price integer; v_price_per_class integer; v_is_adult boolean;
begin
  if p_total_clips not in (5,10) then raise exception 'Choose a 5- or 10-Class Pass'; end if;
  if v_selected < 1 or v_selected > p_total_clips then raise exception 'Choose between 1 and % class dates',p_total_clips; end if;
  select count(distinct x) into v_distinct from unnest(p_session_ids) x;
  if v_distinct <> v_selected then raise exception 'A class date can only be selected once'; end if;
  select * into v_session from public.class_sessions where id=p_session_ids[1];
  if not found then raise exception 'Class not found'; end if;
  if lower(coalesce(v_session.title,'')) like '%poi%' or v_session.course_id is not null then
    raise exception 'Class passes are not available for this activity';
  end if;
  if exists (
    select 1 from public.class_sessions s where s.id=any(p_session_ids) and (
      s.title is distinct from v_session.title or s.age_group is distinct from v_session.age_group
      or (s.starts_at at time zone 'Asia/Bangkok')::time is distinct from
         (v_session.starts_at at time zone 'Asia/Bangkok')::time
    )
  ) or (select count(*) from public.class_sessions where id=any(p_session_ids))<>v_selected then
    raise exception 'All selected dates must be for the same class';
  end if;
  v_is_adult := lower(coalesce(v_session.title,'')||' '||coalesce(v_session.age_group,'')) like '%adult%';
  v_total_price := case
    when p_total_clips=5 and v_is_adult then 1800 when p_total_clips=5 then 1600
    when p_total_clips=10 and v_is_adult then 3500 else 2900 end;
  v_price_per_class := v_total_price/p_total_clips;
  insert into public.studio_pass_cards(
    dancer_name,guardian_name,email,phone,total_clips,remaining_clips,
    price_per_class_thb,total_price_thb,payment_status,status
  ) values(
    trim(p_dancer_name),nullif(trim(coalesce(p_guardian_name,'')),''),
    nullif(lower(trim(coalesce(p_email,''))),''),nullif(trim(coalesce(p_phone,'')),''),
    p_total_clips,p_total_clips,v_price_per_class,v_total_price,'pay_at_studio','active'
  ) returning id into v_pass_id;
  foreach v_session_id in array p_session_ids loop
    v_booking := private.create_booking_v2(
      v_session_id,p_dancer_name,p_dancer_age,p_guardian_name,p_email,p_phone,
      p_first_source,p_booking_source,p_landing_path,p_utm_source,p_utm_medium,
      p_utm_campaign,p_marketing_consent
    );
    v_booking_id := (v_booking->>'booking_id')::uuid;
    insert into public.studio_pass_uses(pass_card_id,booking_id) values(v_pass_id,v_booking_id);
    v_bookings := v_bookings || jsonb_build_array(v_booking);
  end loop;
  update public.studio_pass_cards
  set remaining_clips=total_clips-v_selected,
      status=case when total_clips-v_selected=0 then 'used' else 'active' end,
      updated_at=now() where id=v_pass_id;
  return jsonb_build_object(
    'pass_card_id',v_pass_id,'total_clips',p_total_clips,
    'remaining_clips',p_total_clips-v_selected,'total_price_thb',v_total_price,
    'payment_status','pay_at_studio','bookings',v_bookings,
    'cancellation_token',v_bookings->0->>'cancellation_token'
  );
end $$;

create or replace function public.create_pass_booking_v1(
  p_session_ids uuid[], p_dancer_name text, p_dancer_age integer,
  p_guardian_name text, p_email text, p_phone text, p_total_clips integer,
  p_first_source text default null, p_booking_source text default null,
  p_landing_path text default null, p_utm_source text default null,
  p_utm_medium text default null, p_utm_campaign text default null,
  p_marketing_consent boolean default false
) returns jsonb language sql set search_path='' as $$
  select private.create_pass_booking_v1(
    p_session_ids,p_dancer_name,p_dancer_age,p_guardian_name,p_email,p_phone,
    p_total_clips,p_first_source,p_booking_source,p_landing_path,p_utm_source,
    p_utm_medium,p_utm_campaign,p_marketing_consent
  )
$$;

revoke all on function public.create_pass_booking_v1(uuid[],text,integer,text,text,text,integer,text,text,text,text,text,text,boolean) from public;
grant execute on function public.create_pass_booking_v1(uuid[],text,integer,text,text,text,integer,text,text,text,text,text,text,boolean) to anon, authenticated;

create or replace function private.admin_set_pass_payment_status_v1(
  p_pass_card_id uuid, p_payment_status text
) returns text language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
  if auth.uid() is null or not private.is_studio_admin() then raise exception 'Forbidden'; end if;
  if p_payment_status not in ('pay_at_studio','paid') then raise exception 'Invalid payment status'; end if;
  update public.studio_pass_cards set payment_status=p_payment_status,updated_at=now()
  where id=p_pass_card_id returning payment_status into v_status;
  if not found then raise exception 'Pass card not found'; end if;
  return v_status;
end $$;

create or replace function public.admin_set_pass_payment_status_v1(
  p_pass_card_id uuid, p_payment_status text
) returns text language sql set search_path='' as $$
  select private.admin_set_pass_payment_status_v1(p_pass_card_id,p_payment_status)
$$;

revoke all on function public.admin_set_pass_payment_status_v1(uuid,text) from public;
grant execute on function public.admin_set_pass_payment_status_v1(uuid,text) to authenticated;

-- Adults may book without an age; child forms still require it.
create or replace function private.create_booking_v2(
  p_session_id uuid, p_dancer_name text, p_dancer_age integer,
  p_guardian_name text, p_email text, p_phone text,
  p_first_source text default null, p_booking_source text default null,
  p_landing_path text default null, p_utm_source text default null,
  p_utm_medium text default null, p_utm_campaign text default null,
  p_marketing_consent boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
  if p_dancer_age is not null and p_dancer_age not between 2 and 99 then raise exception 'Invalid dancer age'; end if;
  v_result := private.create_booking(
    p_session_id,p_dancer_name,p_guardian_name,p_email,p_phone,
    p_first_source,p_booking_source,p_landing_path,p_utm_source,
    p_utm_medium,p_utm_campaign,p_marketing_consent
  );
  update public.bookings set dancer_age=p_dancer_age where id=(v_result->>'booking_id')::uuid;
  return v_result;
end $$;
