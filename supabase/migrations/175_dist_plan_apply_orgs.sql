-- 175: Phương án "màn cũ" của quy trình phân phối: KDI chọn trường áp dụng ngay trong form bản phân phối (dist_plans).
-- • dist_plans.apply_orgs: các trường áp dụng. Phát hành bản thì hệ thống tự gán cho các trường này (dist_plan_assign, như bấm
--   "Gán cho trường"): mỗi trường có PPCT nháp theo bản; trường điều chỉnh rồi gửi duyệt (Hộp phê duyệt, loại "Phân phối chương trình").
-- • PPCT tạo từ bản phân phối được duyệt thì ban hành luôn (published) và báo cho giáo viên của trường.
--   Lưu ý: loại "Phân phối chương trình" đang tạm tắt duyệt (approval_bypass, 068) nên gửi là được duyệt ngay.
-- Cần chạy sau 174.

alter table dist_plans add column if not exists apply_orgs uuid[];
comment on column dist_plans.apply_orgs is 'Trường áp dụng chọn trong form; phát hành thì tự gán cho các trường này (175)';

create or replace function public.dist_plans_apply_on_publish() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'published' and old.status is distinct from 'published' and coalesce(cardinality(new.apply_orgs), 0) > 0 then
    perform public.dist_plan_assign(new.id, new.apply_orgs, null, null, false);
  end if;
  return null;
end $$;
drop trigger if exists dist_plans_apply_on_publish on dist_plans;
create trigger dist_plans_apply_on_publish after update of status on dist_plans
  for each row execute function public.dist_plans_apply_on_publish();

-- PPCT tạo từ bản phân phối: duyệt xong thì ban hành; ban hành thì báo giáo viên
create or replace function public.curriculum_books_dist_approved() returns trigger
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if new.status is not distinct from old.status or new.dist_plan_id is null then return null; end if;
  if new.status = 'approved' then
    update curriculum_books set status = 'published' where id = new.id and status = 'approved';
  elsif new.status = 'published' then
    for t in select distinct profile_id from teachers where org_id = new.org_id and profile_id is not null and coalesce(status, 'active') = 'active' loop
      perform public.notify_user(t.profile_id, new.org_id, 'status', 'Phân phối chương trình khối ' || new.grade || ' đã ban hành',
        new.title || coalesce(' · năm học ' || new.year_name, '') || '. Xem lịch dạy của bạn.', 'Phân phối chương trình', 'teacher', new.id);
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists curriculum_books_dist_approved on curriculum_books;
create trigger curriculum_books_dist_approved after update of status on curriculum_books
  for each row execute function public.curriculum_books_dist_approved();

notify pgrst, 'reload schema';
