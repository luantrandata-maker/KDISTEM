-- 255 (22/12/2026): Phân hệ 2 · Tổng quan đào tạo nhanh hơn (chốt 22/12, rà soát: KDI 4,8 giây, trường 6,9 giây, Sở 8,3 giây).
-- Đo trên trang thật: teacher_training_state cả hệ thống mất 3,6 giây, các truy vấn khác cùng lúc phải chờ.
-- Cùng kết quả với bản 245, chỉ đổi cách viết điều kiện bù lịch STEM ở Thời khoá biểu. Chạy lại nhiều lần được.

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
       -- 255: tách điều kiện OR thành hai NOT EXISTS để Postgres dùng hash anti join (trước là vòng lặp lồng: mọi dòng TKB × mọi phân công)
       and not exists (select 1 from tas where tas.class_id = e.class_id and tas.teacher_id = e.teacher_id)
       and not exists (select 1 from tas where tas.class_id = e.class_id and tas.track = trk.track_code)),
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
       and not exists (select 1 from training_results r where r.plan_id = e.plan_id and r.teacher_id = e.teacher_id and r.result in ('pass', 'fail'))
    union all   -- 245: chứng chỉ ngoài đã được chấp nhận (trường xác nhận, KDI xác nhận nếu bật) tính như chứng nhận của KDI
    select x.teacher_id, x.ct_codes, x.levels, x.title, null::uuid, 'Chứng chỉ ngoài · ' || x.issuer, x.cert_no, x.expires_on,
           case when x.expires_on is null or x.expires_on >= current_date then 'ok' else 'expired' end
      from external_certificates x where x.status = 'approved' and x.teacher_id in (select asg.teacher_id from asg)),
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

-- Lớp ngoài: quyền xem tính một lần cho người gọi (trước gọi teacher_training_can_view cho từng trường, 1.150 lần với KDI).
-- Cùng điều kiện với teacher_training_can_view (227): KDI; hoặc cán bộ trong cây đơn vị có quyền quản lý / đào tạo / soạn, duyệt phân phối.
create or replace function public.teacher_training_state(p_year text, p_org uuid default null)
returns table (org_id uuid, class_id uuid, class_name text, grade int, track_code text, teacher_id uuid, teacher_name text,
               state text, program_title text, plan_id uuid, plan_name text, cert_code text, expires_on date)
language sql stable security definer set search_path = public as $$
  with me as materialized (
    select public.is_platform_admin() as adm, public.is_staff() as staff,
           public.is_staff() and (public.is_authority() or public.is_admin() or public.has_perm('training', 'edit')) as broad),
  tree as materialized (select t as id from public.my_org_tree() t),
  ok as materialized (
    select o.id from organizations o cross join me
     where o.type = 'school' and (p_org is null or o.id = p_org)
       and (me.adm or (o.id in (select id from tree) and (me.broad or (me.staff and (public.ppct_org_can(o.id) or public.ppct_org_can_approve(o.id)))))))
  select s.* from public.teacher_training_state_do(p_year, p_org) s where s.org_id in (select id from ok) order by s.grade, s.class_name, s.track_code, s.teacher_name
$$;
grant execute on function public.teacher_training_state(text, uuid) to authenticated;

notify pgrst, 'reload schema';
