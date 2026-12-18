-- 237 (chốt 18/12): gán gói đào tạo cho trường có thêm Số hợp đồng / phụ lục, Ngày kích hoạt, Số suất giáo viên.
-- Ngày kích hoạt: trước ngày này gói chưa dùng được (trạng thái Chưa kích hoạt, chưa lập / đăng ký đợt).
-- Số suất: số giáo viên tối đa của trường học gói này trong thời hạn; chỉ cảnh báo, không chặn.

alter table public.school_training_packages add column if not exists contract_no text check (contract_no is null or length(contract_no) <= 100);
alter table public.school_training_packages add column if not exists activated_on date;
alter table public.school_training_packages add column if not exists seats int check (seats is null or seats between 1 and 100000);

-- Trường × gói đang dùng được hôm nay: gán riêng phải tới ngày kích hoạt
create or replace function public.school_training_live() returns table (org_id uuid, family_id uuid, program_id uuid)
language sql stable security definer set search_path = public as $$
  select s.org_id, s.family_id, s.program_id from school_training_packages s
   where (s.stop_reason is null and public.school_year_of(current_date) between s.from_year and s.to_year
          and coalesce(s.activated_on <= current_date, true))
      or (s.org_id, s.family_id) in (select l.org_id, l.family_id from school_training_stem_live() l)
$$;
revoke all on function public.school_training_live() from public, anon, authenticated;

drop function if exists public.school_training_assign(uuid, uuid[], text, text, text);
create or replace function public.school_training_assign(p_family uuid, p_orgs uuid[], p_from text, p_to text, p_note text default '',
  p_contract text default null, p_activate date default null, p_seats int default null) returns int
language plpgsql security definer set search_path = public as $$
declare v uuid := public.training_family_latest(p_family); o uuid; s school_training_packages; n int := 0; live boolean;
begin
  perform public.school_training_kdi();
  if v is null then raise exception 'Gói đào tạo chưa đưa vào dùng hoặc đã ngừng dùng' using errcode = '22023'; end if;
  if p_from is null or p_to is null or p_from !~ '^\d{4}-\d{4}$' or p_to !~ '^\d{4}-\d{4}$' or p_to < p_from then
    raise exception 'Thời hạn không hợp lệ' using errcode = '22023';
  end if;
  if p_seats is not null and p_seats < 1 then raise exception 'Số suất giáo viên phải lớn hơn 0' using errcode = '22023'; end if;
  foreach o in array coalesce(p_orgs, '{}') loop
    if not exists (select 1 from organizations g where g.id = o and g.type = 'school') then
      raise exception 'Chỉ gán gói cho trường' using errcode = '22023';
    end if;
    live := exists (select 1 from school_training_live() l where l.org_id = o and l.family_id = p_family);
    insert into school_training_packages as t (org_id, family_id, program_id, from_year, to_year, note, contract_no, activated_on, seats)
      values (o, p_family, v, p_from, p_to, btrim(coalesce(p_note, '')), nullif(btrim(coalesce(p_contract, '')), ''), p_activate, p_seats)
    on conflict (org_id, family_id) do update set from_year = excluded.from_year, to_year = excluded.to_year, note = excluded.note,
      contract_no = excluded.contract_no, activated_on = excluded.activated_on, seats = excluded.seats,
      stop_reason = null, stopped_on = null, updated_at = now(), program_id = case when live then t.program_id else excluded.program_id end
    returning * into s;
    perform public.school_training_log(s, 'assign', 'gán riêng ' || p_from || case when p_to <> p_from then ' → ' || p_to else '' end
      || case when p_activate is not null then ', kích hoạt ' || to_char(p_activate, 'DD/MM/YYYY') else '' end
      || case when p_seats is not null then ', ' || p_seats || ' suất' else '' end, p_note);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Số giáo viên của trường đã vào đợt có gói này (đếm một lần mỗi giáo viên)
create or replace function public.school_training_used(p_org uuid, p_family uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(distinct e.teacher_id)::int from training_enrollments e
    join training_plan_items i on i.plan_id = e.plan_id join training_programs p on p.id = i.program_id
   where e.org_id = p_org and p.family_id = p_family
$$;
revoke all on function public.school_training_used(uuid, uuid) from public, anon, authenticated;

drop function if exists public.school_training_list();
create or replace function public.school_training_list()
returns table (id uuid, org_id uuid, org_name text, level text, province_name text, family_id uuid, title text, program_id uuid, version_no int,
               latest_id uuid, latest_no int, from_year text, to_year text, stop_reason text, stopped_on date, note text,
               stem jsonb, state text, created_at timestamptz, contract_no text, activated_on date, seats int, seats_used int)
language sql stable security definer set search_path = public as $$
  with live as materialized (select l.org_id, l.family_id from school_training_live() l), y as (select public.school_year_of(current_date) as y)
  select s.id, s.org_id, o.name, o.level, pv.name, s.family_id, p.title, s.program_id, p.version_no,
         lt.id, lt.version_no, s.from_year, s.to_year, s.stop_reason, s.stopped_on, s.note, coalesce(st.j, '[]'::jsonb),
         case when (s.org_id, s.family_id) in (select live.org_id, live.family_id from live) then 'live'
              when s.stop_reason is not null then 'stopped'
              when s.from_year > y.y or coalesce(s.activated_on > current_date, false)
                or exists (select 1 from jsonb_array_elements(st.j) e where (e->>'pending')::boolean) then 'pending'
              else 'expired' end,
         s.created_at, s.contract_no, s.activated_on, s.seats,
         case when s.seats is not null then public.school_training_used(s.org_id, s.family_id) end
    from school_training_packages s cross join y
    join organizations o on o.id = s.org_id
    join training_programs p on p.id = s.program_id
    left join training_programs lt on lt.id = public.training_family_latest(s.family_id)
    left join organizations pv on pv.id = public.org_ancestor_of_type(o.id, 'province')
    left join lateral (select jsonb_agg(jsonb_build_object('name', k.name, 'from_year', sp.school_year, 'to_year', sp.to_year,
                                'live', sp.stop_reason is null and public.school_package_usable(sp, y.y),
                                'pending', sp.stop_reason is null and (sp.school_year > y.y or coalesce(sp.activated_on > current_date, false))) order by sp.to_year desc) as j
                         from school_packages sp join package_training pt on pt.package_id = sp.package_id join program_packages k on k.id = sp.package_id
                        where sp.org_id = s.org_id and pt.family_id = s.family_id) st on true
   where public.is_platform_admin() or (public.is_staff() and s.org_id in (select public.my_org_tree()))
   order by o.name, p.title, s.id
$$;

-- Trường vượt số suất khi gán vào đợt (cảnh báo, không chặn): đã dùng + chỉ tiêu của đợt > số suất
create or replace function public.training_plan_over_seats(p_plan uuid, p_orgs uuid[], p_quota int default null)
returns table (org_id uuid, used int, seats int)
language sql stable security definer set search_path = public as $$
  select s.org_id, public.school_training_used(s.org_id, s.family_id), s.seats from school_training_packages s
   where s.org_id = any(coalesce(p_orgs, '{}')) and s.seats is not null and s.stop_reason is null
     and public.training_plan_can_manage(p_plan) and (public.is_platform_admin() or s.org_id in (select public.my_org_tree()))
     and s.family_id in (select p.family_id from training_plan_items i join training_programs p on p.id = i.program_id where i.plan_id = p_plan)
     and public.school_training_used(s.org_id, s.family_id) + coalesce(p_quota, 0) > s.seats
$$;

do $$ declare f text; begin
  foreach f in array array['school_training_assign(uuid, uuid[], text, text, text, text, date, int)', 'school_training_list()',
    'training_plan_over_seats(uuid, uuid[], int)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
