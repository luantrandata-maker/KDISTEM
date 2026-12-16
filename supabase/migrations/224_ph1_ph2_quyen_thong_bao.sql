-- 224: Sửa lỗi quyền và thông báo sau đợt chạy thử PH1 → PH2 (chốt 16/12/2026).
-- 1. Học liệu chủ đề: trường, Sở chỉ đọc được chủ đề KDI ĐÃ BAN HÀNH (trước đọc được cả bản đang soạn, giao diện chỉ ẩn đi).
-- 2. Học sinh, phụ huynh không đọc được học liệu chủ đề (kế hoạch dạy, bài kiểm tra là tài liệu của giáo viên; trước 201 cho cả học sinh).
-- 3. "Đã dạy": chỉ giáo viên được phân công lớp đó (đúng loại chương trình), hoặc người soạn phân phối của trường (BGH, tổ trưởng), KDI.
-- 4. Danh sách đào tạo: trường gửi → báo đơn vị quản lý đợt (KDI / Sở); trả lại → báo trường kèm lý do.
-- 5. Thông báo lỗi của đào tạo và gói STEM dùng chữ "ban hành" thay "phát hành" (quy tắc một chữ, 14/12).
-- Cần chạy sau 222.

-- 1 + 2. Chủ đề tài khoản này được xem học liệu (không gồm KDI: KDI xem hết). Các luật đọc của 201 (mục, phiên bản, bài giảng, tệp) đều dựa vào hàm này
create or replace function public.my_topic_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  with orgs as materialized (select public.my_org_tree() as id where (select public.is_staff())),
  sps as materialized (
    select sp.* from school_packages sp
     where sp.org_id in (select id from orgs) and sp.stop_reason is null and sp.content_id is not null
       and coalesce(sp.to_year, sp.school_year) >= public.school_year_of(current_date)
       and (sp.activated_on is null or sp.activated_on <= current_date) and (sp.ends_on is null or sp.ends_on >= current_date)),
  ids as (
    select tid::uuid as id from sps
      join package_contents c on c.id = sps.content_id
      cross join lateral jsonb_array_elements(c.items) i
      cross join lateral jsonb_array_elements_text(i->'topics') tid
     where (i->>'grade')::int = any(sps.grades)
       and (sps.full_package or not exists (select 1 from school_package_skips s where s.school_package_id = sps.id
              and ((s.track_code = i->>'track_code' and s.grade = (i->>'grade')::int and s.slot = (i->>'slot')::int) or s.topic_id = tid::uuid)))
    union
    -- Phân phối đã ban hành (trường vừa đổi gói mà phân phối chưa sửa vẫn dạy được)
    select (i->>'topic_id')::uuid from ppct_org_plans pl
      join ppct_org_versions v on v.plan_id = pl.id and v.version = pl.live_version
      cross join lateral jsonb_array_elements(v.items) i
     where pl.org_id in (select id from orgs) and pl.school_year >= public.school_year_of(current_date) and i ? 'topic_id')
  select ids.id from ids join program_topics t on t.id = ids.id where t.released
$$;

-- 3. Được ghi nhận "Đã dạy" chủ đề này cho lớp này không. Phân công đọc như giao diện (lib/myTracks.ts): tiết STEM trong thời khoá biểu
--    hoặc phân công giảng dạy; phân công theo mã loại chương trình thì chỉ loại đó, phân công môn khác tính cả lớp.
create or replace function public.ppct_org_can_teach(p_plan uuid, p_class uuid, p_topic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ppct_org_can_mark(p_plan) and (
    public.ppct_org_can((select org_id from ppct_org_plans where id = p_plan))
    or exists (select 1 from teachers t where t.profile_id = auth.uid()
         and t.org_id = (select org_id from ppct_org_plans where id = p_plan)
         and (exists (select 1 from timetable_entries e where e.teacher_id = t.id and e.class_id = p_class and e.kind = 'stem')
           or exists (select 1 from teaching_assignments a where a.teacher_id = t.id and a.class_id = p_class
                and (not exists (select 1 from stem_tracks k where k.code = a.subject)
                  or a.subject = (select m.track_code from program_topics pt join program_modules m on m.id = pt.module_id where pt.id = p_topic))))))
$$;
revoke all on function public.ppct_org_can_teach(uuid, uuid, uuid) from public, anon;
grant execute on function public.ppct_org_can_teach(uuid, uuid, uuid) to authenticated;

drop policy if exists ppct_org_taught_insert on ppct_org_taught;
create policy ppct_org_taught_insert on ppct_org_taught for insert to authenticated
  with check (public.ppct_org_can_teach(plan_id, class_id, topic_id) and class_id in (select public.ppct_org_classes(plan_id)));
drop policy if exists ppct_org_taught_delete on ppct_org_taught;
create policy ppct_org_taught_delete on ppct_org_taught for delete to authenticated
  using (public.ppct_org_can_teach(plan_id, class_id, topic_id));

-- 4. Thông báo khi trường gửi / bị trả lại danh sách. Dùng trigger để mọi cách đổi trạng thái đều báo.
--    Nhiều trường gửi cùng một đợt: gộp vào một thông báo chưa đọc của đợt đó.
create or replace function public.notify_training_list() returns trigger
language plpgsql security definer set search_path = public as $$
declare p training_plans; v_school text; v_n int; v_plat boolean; v_portal text; v_page text; u uuid;
begin
  select * into p from training_plans where id = new.plan_id;
  if p.id is null then return null; end if;
  if new.status = 'submitted' then
    select name into v_school from organizations where id = new.org_id;
    if public.training_org_mode(new.plan_id, new.org_id) = 'count' then v_n := new.headcount;
    else select count(*) into v_n from training_enrollments e join teachers t on t.id = e.teacher_id where e.plan_id = new.plan_id and t.org_id = new.org_id; end if;
    select o.is_platform, case when o.is_platform then 'platform' when o.type = 'school' then 'school_admin' else 'department' end,
           case when o.is_platform then 'Kế hoạch & lịch đào tạo' else 'Kế hoạch đào tạo' end
      into v_plat, v_portal, v_page from organizations o where o.id = p.org_id;
    for u in select k.id from public.topic_kdi_staff() k where v_plat
             union
             select m.user_id from memberships m join roles r on r.id = m.role_id
              where not v_plat and m.org_id = p.org_id
                and (r.key in ('ministry', 'province', 'department', 'district') or public.user_has_perm(m.user_id, 'training', 'edit', p.org_id)) loop
      perform public.notify_user(u, p.org_id, 'training_submitted', left('Danh sách chờ duyệt: ' || p.name, 200),
        left(coalesce(v_school, 'Trường') || ' vừa gửi danh sách ' || coalesce(v_n, 0) || ' giáo viên. Mở đợt để duyệt hoặc trả lại.', 1000), v_page, v_portal, p.id, true);
    end loop;
  else
    perform public.notify_staff(new.org_id, 'training', 'training_returned', left('Danh sách đào tạo bị trả lại: ' || p.name, 200),
      left(coalesce('Lý do: ' || nullif(btrim(new.note), '') || '. ', '') || 'Sửa danh sách rồi gửi lại.', 1000), 'Kế hoạch đào tạo', p.id);
  end if;
  return null;
end $$;
revoke all on function public.notify_training_list() from public, anon, authenticated;
drop trigger if exists notify_training_list on training_plan_orgs;
create trigger notify_training_list after update of status on training_plan_orgs
  for each row when (new.status is distinct from old.status and new.status in ('submitted', 'returned')) execute function public.notify_training_list();

-- 5. Chữ "ban hành" trong thông báo của đào tạo và gói STEM (chỉ đổi chữ, không đổi cách chạy)
do $$
declare f record;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
             and (p.proname like 'training%' or p.proname = 'package_publish') and p.prosrc ~* 'phát hành' loop
    execute replace(replace(pg_get_functiondef(f.oid), 'phát hành', 'ban hành'), 'Phát hành', 'Ban hành');
  end loop;
end $$;

notify pgrst, 'reload schema';
