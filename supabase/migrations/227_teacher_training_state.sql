-- 227: Nối đào tạo với giảng dạy (chốt 16/12/2026, sau 226): giáo viên dạy lớp / loại chương trình nào đã đạt chuẩn chưa.
-- • Nguồn phân công: Phân công giảng dạy (teaching_assignments ghi mã loại chương trình) và lịch STEM ở Thời khoá biểu.
--   Trước đây màn Đáp ứng chương trình đọc bảng phân công cũ (stem_teacher_programs, class_programs) nên không khớp.
-- • Gói đào tạo khớp theo training_programs.ct_codes (form gói đào tạo: "Dạy được loại chương trình") và cấp học của khối
--   (levels, trống = mọi cấp). Một chứng nhận tính cho cả cấp học.
-- • Trạng thái: ok đạt chuẩn (chứng nhận còn hạn) · await đạt, chờ cấp chứng nhận · learning đang học (có tên trong đợt chưa đóng)
--   · expired chứng nhận hết hạn · failed chưa đạt · none chưa đào tạo · noprog chưa có gói đào tạo cho loại chương trình (không tính là thiếu).
-- • Thiếu giáo viên đạt chuẩn chỉ cảnh báo, không chặn ban hành phân phối.
-- Cần chạy sau 226.

-- Lõi, không kiểm tra quyền (chỉ hàm khác gọi). p_org trống = mọi trường
create or replace function public.teacher_training_state_do(p_year text, p_org uuid default null)
returns table (org_id uuid, class_id uuid, class_name text, grade int, track_code text, teacher_id uuid, teacher_name text,
               state text, program_title text, plan_id uuid, plan_name text, cert_code text, expires_on date)
language sql stable security definer set search_path = public as $$
  with cls as materialized (   -- lớp của năm học
    select c.id, c.org_id, c.name, c.grade from classes c join organizations o on o.id = c.org_id and o.type = 'school'
      left join academic_years y on y.id = c.year_id
     where (p_org is null or c.org_id = p_org) and (c.year_id is null or y.name = p_year)),
  trk as materialized (        -- loại chương trình trường đang dạy theo khối (gói STEM đang dùng)
    select distinct sp.org_id, x.grade, x.track_code from school_packages sp join package_contents pc on pc.id = sp.content_id
      cross join lateral jsonb_to_recordset(pc.items) as x(track_code text, grade int, topics uuid[])
     where (p_org is null or sp.org_id = p_org) and p_year between sp.school_year and coalesce(sp.to_year, sp.school_year)
       and sp.stop_reason is null and (sp.ends_on is null or sp.ends_on > current_date) and x.grade = any(sp.grades) and cardinality(x.topics) > 0),
  tas as materialized (        -- phân công ghi rõ loại chương trình
    select distinct a.class_id, a.teacher_id, trk.track_code as track from teaching_assignments a join cls on cls.id = a.class_id
      join trk on trk.org_id = cls.org_id and trk.grade = cls.grade and trk.track_code = a.subject),
  asg as materialized (        -- lịch STEM ở Thời khoá biểu: chỉ bù cho loại chưa có ai được phân công rõ, giáo viên chưa được phân công rõ ở lớp đó
    select * from tas
    union
    select e.class_id, e.teacher_id, trk.track_code from timetable_entries e join cls on cls.id = e.class_id
      join trk on trk.org_id = cls.org_id and trk.grade = cls.grade
     where e.kind = 'stem' and e.teacher_id is not null
       and not exists (select 1 from tas where tas.class_id = e.class_id and (tas.teacher_id = e.teacher_id or tas.track = trk.track_code))),
  ev as materialized (         -- bằng chứng đào tạo của giáo viên theo từng chương trình của đợt
    select c.teacher_id, g.ct_codes, g.levels, g.title, p.id as plan_id, p.name as plan_name, c.code, c.expires_on,
           case when c.expires_on is null or c.expires_on >= current_date then 'ok' else 'expired' end as st
      from certificates c join training_plans p on p.id = c.plan_id join training_plan_items i on i.plan_id = p.id join training_programs g on g.id = i.program_id
     where c.status = 'issued' and c.teacher_id in (select asg.teacher_id from asg)
    union all
    select r.teacher_id, g.ct_codes, g.levels, g.title, p.id, p.name, null, null, case r.result when 'pass' then 'await' else 'failed' end
      from training_results r join training_plans p on p.id = r.plan_id join training_plan_items i on i.plan_id = p.id join training_programs g on g.id = i.program_id
     where r.result in ('pass', 'fail') and r.teacher_id in (select asg.teacher_id from asg)
       and not exists (select 1 from certificates c where c.plan_id = r.plan_id and c.teacher_id = r.teacher_id and c.status in ('issued', 'revoked'))
    union all
    select e.teacher_id, g.ct_codes, g.levels, g.title, p.id, p.name, null, null, 'learning'
      from training_enrollments e join training_plans p on p.id = e.plan_id join training_plan_items i on i.plan_id = p.id join training_programs g on g.id = i.program_id
     where p.pub_status = 'published' and p.closed_at is null and p.status <> 'done' and (p.ends_on is null or p.ends_on >= current_date - 90)   -- học xong chờ kết quả vẫn tính
       and e.teacher_id in (select asg.teacher_id from asg)
       and not exists (select 1 from training_results r where r.plan_id = e.plan_id and r.teacher_id = e.teacher_id and r.result in ('pass', 'fail'))),
  lv as (select code, grade_from, grade_to from edu_levels)
  select cls.org_id, cls.id, cls.name, cls.grade, asg.track, t.id, t.full_name,
         coalesce(b.st, case when exists (select 1 from training_programs g where g.status = 'published' and asg.track = any(g.ct_codes)
                                and (cardinality(g.levels) = 0 or exists (select 1 from lv where cls.grade between lv.grade_from and lv.grade_to and lv.code = any(g.levels))))
                             then 'none' else 'noprog' end),
         b.title, b.plan_id, b.plan_name, b.code, b.expires_on
    from asg join cls on cls.id = asg.class_id join teachers t on t.id = asg.teacher_id and coalesce(t.status, 'active') = 'active'
    left join lateral (
      select ev.* from ev where ev.teacher_id = t.id and asg.track = any(ev.ct_codes)
         and (cardinality(ev.levels) = 0 or exists (select 1 from lv where cls.grade between lv.grade_from and lv.grade_to and lv.code = any(ev.levels)))
       order by array_position(array['ok', 'await', 'learning', 'expired', 'failed'], ev.st), ev.expires_on desc nulls first, ev.plan_name limit 1) b on true
$$;
revoke all on function public.teacher_training_state_do(text, uuid) from public, anon, authenticated;

-- Ai xem được: KDI; Sở / Phòng; ban giám hiệu, người soạn / duyệt phân phối, người quản lý đào tạo của trường
create or replace function public.teacher_training_can_view(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_platform_admin() or (public.is_staff() and p_org in (select public.my_org_tree())
    and (public.is_authority() or public.is_admin() or public.has_perm('training', 'edit') or public.ppct_org_can(p_org) or public.ppct_org_can_approve(p_org))), false)
$$;
create or replace function public.teacher_training_state(p_year text, p_org uuid default null)
returns table (org_id uuid, class_id uuid, class_name text, grade int, track_code text, teacher_id uuid, teacher_name text,
               state text, program_title text, plan_id uuid, plan_name text, cert_code text, expires_on date)
language sql stable security definer set search_path = public as $$
  with ok as materialized (select o.id from organizations o where o.type = 'school' and (p_org is null or o.id = p_org)
    and (public.is_platform_admin() or o.id in (select public.my_org_tree())) and public.teacher_training_can_view(o.id))
  select s.* from public.teacher_training_state_do(p_year, p_org) s where s.org_id in (select id from ok) order by s.grade, s.class_name, s.track_code, s.teacher_name
$$;
revoke all on function public.teacher_training_can_view(uuid), public.teacher_training_state(text, uuid) from public, anon;
grant execute on function public.teacher_training_state(text, uuid) to authenticated;

-- Trường đề nghị KDI mở đợt: báo KDI kèm danh sách giáo viên cần đào tạo; mỗi trường một lần trong 24 giờ
create or replace function public.training_need_request(p_org uuid, p_year text) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; v_names text; v_name text; v_kdi uuid; u uuid;
begin
  if not public.is_staff() or p_org is distinct from public.my_org_id() or not public.teacher_training_can_view(p_org) then
    raise exception 'Bạn không gửi được đề nghị của trường này' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('training_need:' || p_org::text));
  if exists (select 1 from notifications n where n.kind = 'training_need' and n.ref_id = p_org and n.created_at > now() - interval '1 day') then
    raise exception 'Trường đã gửi đề nghị trong 24 giờ qua, KDI đang xem' using errcode = '22023';
  end if;
  select count(*), string_agg(x.teacher_name, ', ' order by x.teacher_name) into v_n, v_names
    from (select distinct s.teacher_id, s.teacher_name from public.teacher_training_state_do(p_year, p_org) s where s.state in ('none', 'failed', 'expired')) x;
  if v_n = 0 then raise exception 'Không có giáo viên nào cần đào tạo' using errcode = '22023'; end if;
  select name into v_name from organizations where id = p_org;
  select id into v_kdi from organizations where is_platform limit 1;
  for u in select k.id from public.topic_kdi_staff() k loop
    perform public.notify_user(u, v_kdi, 'training_need', left(v_name || ' đề nghị mở đợt đào tạo', 200), left(v_n || ' giáo viên chưa đạt chuẩn: ' || v_names, 500),
      'Đáp ứng chương trình', 'platform', p_org);
  end loop;
  return v_n;
end $$;
revoke all on function public.training_need_request(uuid, text) from public, anon;
grant execute on function public.training_need_request(uuid, text) to authenticated;

-- Đáp ứng chương trình (115, 142): cùng cách tính với màn Phân phối. Lớp, loại chương trình lấy theo gói STEM của trường.
-- edu_programs nay là tên gói STEM; teachers thêm state, plan_id, plan; đạt chuẩn khi đạt ở mọi lớp được phân công của loại đó
create or replace function public.program_readiness(p_year text default null)
returns table (org_id uuid, org_name text, org_level text, ct_code text, ct_name text, classes int, grades int[], edu_programs text[],
               teachers jsonb, assigned int, qualified int, suggest jsonb)
language sql stable security definer set search_path = public as $$
  with yr as (select coalesce(p_year, public.school_year_of(current_date)) as y),
  sch as materialized (
    select o.id, o.name, o.level from organizations o
     where o.type = 'school'
       and (public.is_platform_admin() or ((public.is_authority() or public.is_admin() or public.has_perm('training', 'edit')) and o.id in (select public.my_org_tree())))),
  trk as materialized (
    select sp.org_id, x.grade, x.track_code as ct, array_agg(distinct k.name) as names
      from school_packages sp join sch on sch.id = sp.org_id join program_packages k on k.id = sp.package_id join package_contents pc on pc.id = sp.content_id
      cross join yr cross join lateral jsonb_to_recordset(pc.items) as x(track_code text, grade int, topics uuid[])
     where yr.y between sp.school_year and coalesce(sp.to_year, sp.school_year) and sp.stop_reason is null
       and (sp.ends_on is null or sp.ends_on > current_date) and x.grade = any(sp.grades) and cardinality(x.topics) > 0
     group by sp.org_id, x.grade, x.track_code),
  cls as (
    select t.org_id, t.ct, count(distinct c.id)::int n, array_agg(distinct t.grade order by t.grade) grades
      from trk t cross join yr left join (classes c left join academic_years ay on ay.id = c.year_id) on c.org_id = t.org_id and c.grade = t.grade and (c.year_id is null or ay.name = yr.y)
     group by t.org_id, t.ct),
  edu as (select t.org_id, t.ct, array_agg(distinct n order by n) titles from trk t cross join lateral unnest(t.names) n group by t.org_id, t.ct),
  st as materialized (select s.* from yr cross join lateral public.teacher_training_state_do(yr.y, null) s where s.org_id in (select id from sch)),
  tq as (   -- mỗi giáo viên × loại: lấy trạng thái kém nhất trong các lớp
    select distinct on (s.org_id, s.track_code, s.teacher_id) s.org_id, s.track_code ct, s.teacher_id tid, s.teacher_name full_name, s.state, s.program_title, s.plan_id, s.plan_name, s.cert_code
      from st s order by s.org_id, s.track_code, s.teacher_id, array_position(array['none', 'failed', 'expired', 'noprog', 'learning', 'await', 'ok'], s.state)),
  pairs as (select org_id, ct from cls union select org_id, ct from tq)
  select s.id, s.name, s.level, pr.ct, k.name, coalesce(cl.n, 0), coalesce(cl.grades, '{}'), coalesce(e.titles, '{}'),
         coalesce((select jsonb_agg(jsonb_build_object('id', q.tid, 'name', q.full_name, 'cert', q.cert_code, 'comp', false, 'program', q.program_title, 'missing', null,
                     'state', q.state, 'plan_id', q.plan_id, 'plan', q.plan_name, 'ok', q.state = 'ok') order by q.full_name)
                     from tq q where q.org_id = pr.org_id and q.ct = pr.ct), '[]'::jsonb),
         (select count(*)::int from tq q where q.org_id = pr.org_id and q.ct = pr.ct),
         (select count(*)::int from tq q where q.org_id = pr.org_id and q.ct = pr.ct and q.state = 'ok'),
         (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'code', g.code, 'title', g.title, 'levels', g.levels) order by g.code), '[]'::jsonb)
            from training_programs g where g.status = 'published' and pr.ct = any(g.ct_codes) and (cardinality(g.levels) = 0 or s.level is null or s.level = any(g.levels)
              or exists (select 1 from edu_levels l cross join lateral unnest(cl.grades) gr where l.code = any(g.levels) and gr between l.grade_from and l.grade_to)))
    from pairs pr join sch s on s.id = pr.org_id
    left join stem_tracks k on k.code = pr.ct
    left join cls cl on cl.org_id = pr.org_id and cl.ct = pr.ct
    left join edu e on e.org_id = pr.org_id and e.ct = pr.ct
   order by s.name, pr.ct
$$;

-- Gói đào tạo đã ban hành: sửa được loại chương trình và cấp học ở form gói (221 đã cho sửa thông tin gói, trigger 090 còn chặn hai cột này).
-- Chương trình đào tạo kiểu cũ (không phải gói) vẫn phải nhân bản để sửa như trước.
create or replace function public.training_programs_multi_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare bad text;
begin
  new.ct_codes := public.text_array_clean(new.ct_codes);
  new.levels := public.text_array_clean(new.levels);
  if tg_op = 'INSERT' then
    if cardinality(new.ct_codes) > 0 then new.ct_code := new.ct_codes[1]; elsif new.ct_code is not null then new.ct_codes := array[new.ct_code]; end if;
    if cardinality(new.levels) > 0 then new.level := new.levels[1]; elsif new.level is not null then new.levels := array[new.level]; end if;
  else
    if old.status = 'published' and new.status = 'published' and not old.is_package and (new.ct_codes, new.levels) is distinct from (old.ct_codes, old.levels) then
      raise exception 'Chương trình đào tạo đã ban hành: nhân bản để sửa' using errcode = '22023';
    end if;
    if new.ct_codes is distinct from old.ct_codes then new.ct_code := new.ct_codes[1];
    elsif new.ct_code is distinct from old.ct_code then
      new.ct_codes := case when new.ct_code is null then '{}' else array_prepend(new.ct_code, array_remove(array_remove(new.ct_codes, old.ct_code), new.ct_code)) end;
    end if;
    if new.levels is distinct from old.levels then new.level := new.levels[1];
    elsif new.level is distinct from old.level then
      new.levels := case when new.level is null then '{}' else array_prepend(new.level, array_remove(array_remove(new.levels, old.level), new.level)) end;
    end if;
  end if;
  select string_agg(c, ', ') into bad from unnest(new.ct_codes) c
   where not exists (select 1 from stem_tracks t where t.code = c) and (tg_op = 'INSERT' or not c = any(old.ct_codes));
  if bad is not null then raise exception 'Loại chương trình không có trong danh mục: %', bad using errcode = '22023'; end if;
  select string_agg(c, ', ') into bad from unnest(new.levels) c
   where not exists (select 1 from edu_levels l where l.code = c) and (tg_op = 'INSERT' or not c = any(old.levels));
  if bad is not null then raise exception 'Cấp học không có trong danh mục: %', bad using errcode = '22023'; end if;
  return new;
end $$;

notify pgrst, 'reload schema';
