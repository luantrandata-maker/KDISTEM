-- 216. Đề luyện / khoá học e-learning: "Tất cả học sinh" theo khối đã chọn (chốt 15/12/2026)
--  • Trước đây: không chọn lớp / nhóm / học sinh = cả trường (và mọi trường trực thuộc nếu dùng chung), dù đề / khoá ghi khối.
--  • Nay: không chọn lớp / nhóm / học sinh mà có khối (grades) = học sinh có lớp thuộc các khối đó. Không ghi khối = như cũ.
--    Chọn lớp / nhóm / học sinh cụ thể thì như cũ (màn soạn đã chỉ cho chọn lớp, nhóm, học sinh của khối đã chọn).
--  • Áp dụng: học sinh thấy / làm bài (content_for_me_g), phụ huynh, thông báo khi ban hành, tiến độ khoá học, danh sách làm bài (content_audience_g).
--  • Lưu ý: đề / khoá cũ đã ghi khối mà giao "cả trường" từ nay chỉ còn học sinh các khối đó.

-- Khối của học sinh: theo lớp của học sinh
create or replace function public.my_class_grade() returns int
language sql stable security definer set search_path = public as $$
  select c.grade from classes c where c.id = public.my_class_id()
$$;
revoke all on function public.my_class_grade() from public, anon;
grant execute on function public.my_class_grade() to authenticated;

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
    or (p_shared and p_org in (select public.my_ancestor_orgs())
        and (coalesce(cardinality(p_grades), 0) = 0 or public.my_class_grade() = any(p_grades))))
$$;
revoke all on function public.content_for_me_g(uuid, boolean, uuid[], uuid[], uuid[], int[]) from public, anon;
grant execute on function public.content_for_me_g(uuid, boolean, uuid[], uuid[], uuid[], int[]) to authenticated;

create or replace function public.content_audience_g(p_org uuid, p_class_ids uuid[], p_group_ids uuid[], p_student_ids uuid[], p_grades int[])
returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from students s
   where s.org_id = p_org and s.status = 'studying'
     and (((coalesce(cardinality(p_class_ids), 0) + coalesce(cardinality(p_group_ids), 0) + coalesce(cardinality(p_student_ids), 0)) = 0
            and (coalesce(cardinality(p_grades), 0) = 0 or exists (select 1 from classes c where c.id = s.class_id and c.grade = any(p_grades))))
          or s.class_id = any(p_class_ids) or s.id = any(p_student_ids)
          or exists (select 1 from student_group_members m where m.student_id = s.id and m.group_id = any(p_group_ids)))
$$;
revoke all on function public.content_audience_g(uuid, uuid[], uuid[], uuid[], int[]) from public, anon, authenticated;

-- Đọc đề luyện (như 061, thêm khối)
drop policy if exists practice_exams_read on practice_exams;
create policy practice_exams_read on practice_exams for select to authenticated using (
  (public.is_staff() and (public.can_access_org(org_id) or (shared and org_id in (select public.my_ancestor_orgs()))))
  or (status <> 'draft' and opens_at <= now()
      and (public.content_for_me_g(org_id, shared, class_ids, group_ids, student_ids, grades) or public.exam_in_my_course(id))));

-- Các hàm còn lại: đổi đúng lời gọi cũ sang bản có khối; không khớp thì dừng để không sửa sai
do $$
declare f record; d text; d0 text;
begin
  for f in select * from (values
    ('public.exam_in_my_course(uuid)', 'public.content_for_me(c.org_id, c.shared, c.class_ids, c.group_ids, c.student_ids)', 'public.content_for_me_g(c.org_id, c.shared, c.class_ids, c.group_ids, c.student_ids, c.grades)'),
    ('public.course_row_visible(courses)', 'public.content_for_me(c.org_id, c.shared, c.class_ids, c.group_ids, c.student_ids)', 'public.content_for_me_g(c.org_id, c.shared, c.class_ids, c.group_ids, c.student_ids, c.grades)'),
    ('public.course_row_visible(courses)', 'public.content_audience(c.org_id, c.class_ids, c.group_ids, c.student_ids)', 'public.content_audience_g(c.org_id, c.class_ids, c.group_ids, c.student_ids, c.grades)'),
    ('public.exam_start(uuid)', 'public.content_for_me(org_id, shared, class_ids, group_ids, student_ids)', 'public.content_for_me_g(org_id, shared, class_ids, group_ids, student_ids, grades)'),
    ('public.notify_elearning()', 'public.content_audience(new.org_id, new.class_ids, new.group_ids, new.student_ids)', 'public.content_audience_g(new.org_id, new.class_ids, new.group_ids, new.student_ids, new.grades)'),
    ('public.course_progress_summary(uuid)', 'public.content_audience(c.org_id, c.class_ids, c.group_ids, c.student_ids)', 'public.content_audience_g(c.org_id, c.class_ids, c.group_ids, c.student_ids, c.grades)'),
    ('public.exam_roster(uuid)', 'public.content_audience(e.org_id, e.class_ids, e.group_ids, e.student_ids)', 'public.content_audience_g(e.org_id, e.class_ids, e.group_ids, e.student_ids, e.grades)')
  ) v(fn, old_call, new_call) loop
    d := pg_get_functiondef(f.fn::regprocedure); d0 := d;
    d := replace(d, f.old_call, f.new_call);
    if d = d0 and position(f.new_call in d) = 0 then
      raise exception '216: không sửa được %', f.fn;
    end if;
    if d <> d0 then execute d; end if;
  end loop;
end $$;
