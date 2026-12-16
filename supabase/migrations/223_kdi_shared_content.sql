-- 223. Đề luyện, khoá học e-learning, câu hỏi của KDI "dùng chung" cho toàn hệ thống (chốt 16/12/2026)
--  • Trước đây "dùng chung" chỉ tới đơn vị cấp dưới (my_ancestor_orgs). KDI nằm ngoài cây Bộ › Sở › Phòng › Trường
--    nên đề / khoá dùng chung của KDI không tới được trường nào.
--  • Nay: nội dung của đơn vị nền tảng (is_platform_org) có shared = true là của mọi đơn vị:
--    học sinh thấy / làm bài theo khối đã chọn (content_for_me_g), phụ huynh thấy khoá học của con,
--    nhân sự mọi đơn vị đọc được đề, khoá, câu hỏi (chỉ đọc, như nội dung của cấp trên) và dùng câu hỏi KDI trong đề của mình (bank_usable).
--  • Không đổi: thông báo khi ban hành, tiến độ / danh sách làm bài của KDI vẫn theo học sinh của chính đơn vị ra đề.

create or replace function public.content_for_me_g(p_org uuid, p_shared boolean, p_class_ids uuid[], p_group_ids uuid[], p_student_ids uuid[], p_grades int[])
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_student() and public.my_student_id() is not null and (
    (p_org = public.my_org_id() and (
        ((coalesce(cardinality(p_class_ids), 0) + coalesce(cardinality(p_group_ids), 0) + coalesce(cardinality(p_student_ids), 0)) = 0
          and (coalesce(cardinality(p_grades), 0) = 0 or public.my_class_grade() = any(p_grades)))
        or public.my_class_id() = any(p_class_ids)
        or public.my_student_id() = any(p_student_ids)
        or exists (select 1 from student_group_members m where m.student_id = public.my_student_id() and m.group_id = any(p_group_ids))))
    or (p_shared and (p_org in (select public.my_ancestor_orgs()) or public.is_platform_org(p_org))
        and (coalesce(cardinality(p_grades), 0) = 0 or public.my_class_grade() = any(p_grades))))
$$;

create or replace function public.bank_usable(p_q_org uuid, p_shared boolean, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_q_org = p_org or (p_shared and (public.is_platform_org(p_q_org) or p_q_org in (
    with recursive up as (select parent_id as id from organizations where id = p_org
      union all select o.parent_id from organizations o join up on o.id = up.id where o.parent_id is not null)
    select id from up where id is not null)))
$$;

create or replace function public.course_row_visible(c courses) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.is_staff() and (public.can_access_org(c.org_id) or (c.shared and (c.org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(c.org_id)))))
    or (c.status = 'published' and public.content_for_me_g(c.org_id, c.shared, c.class_ids, c.group_ids, c.student_ids, c.grades))
    or (c.status = 'published' and exists (select 1 from students s where public.is_guardian_of(s.id)
          and ((s.org_id = c.org_id and s.id in (select public.content_audience_g(c.org_id, c.class_ids, c.group_ids, c.student_ids, c.grades)))
               or (c.shared and public.is_platform_org(c.org_id)
                   and (coalesce(cardinality(c.grades), 0) = 0 or exists (select 1 from classes k where k.id = s.class_id and k.grade = any(c.grades))))
               or (c.shared and c.org_id in (with recursive up as (select parent_id as id from organizations where id = s.org_id
                    union all select o.parent_id from organizations o join up on o.id = up.id where o.parent_id is not null) select id from up)))))
$$;

drop policy if exists practice_exams_read on practice_exams;
create policy practice_exams_read on practice_exams for select to authenticated using (
  (public.is_staff() and (public.can_access_org(org_id) or (shared and (org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(org_id)))))
  or (status <> 'draft' and opens_at <= now()
      and (public.content_for_me_g(org_id, shared, class_ids, group_ids, student_ids, grades) or public.exam_in_my_course(id))));

drop policy if exists question_bank_read on question_bank;
create policy question_bank_read on question_bank for select to authenticated
  using (public.is_staff() and (public.can_access_org(org_id) or (shared and (org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(org_id)))));
