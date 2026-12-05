-- 191: Bài giảng gắn với chủ đề (program_topics), một nguồn với Học liệu (chốt 05/12/2026)
--   library_items (kind lesson, bài giảng KDI) và lesson_plans (bài giảng giáo viên) có topic_id.
--   Dữ liệu cũ: lấy chủ đề từ "bài" của khung cũ (edu_program_units.program_topic_id, 166); không có thì để trống (KDI gắn tay).
--   Bài giáo viên chép từ bài KDI (library_adopt) hoặc nhân bản (lesson_plan_clone) tự mang chủ đề của bài gốc (trigger).

alter table library_items add column if not exists topic_id uuid references program_topics(id) on delete set null;
alter table lesson_plans add column if not exists topic_id uuid references program_topics(id) on delete set null;
create index if not exists library_items_topic on library_items (topic_id) where topic_id is not null;
create index if not exists lesson_plans_topic on lesson_plans (topic_id) where topic_id is not null;
comment on column library_items.topic_id is 'Chủ đề của bài giảng KDI (kind lesson), hiện ở phần Bài giảng của chủ đề (191)';
comment on column lesson_plans.topic_id is 'Chủ đề của bài giảng (191)';

update library_items i set topic_id = u.program_topic_id
  from edu_program_units u
 where i.kind = 'lesson' and i.topic_id is null and i.unit_id = u.id and u.program_topic_id is not null;

update lesson_plans p set topic_id = u.program_topic_id
  from edu_program_units u
 where p.topic_id is null and p.unit_id = u.id and u.program_topic_id is not null;

update lesson_plans p set topic_id = i.topic_id
  from library_items i
 where p.topic_id is null and p.library_item_id = i.id and i.topic_id is not null;

-- Bài mới chép từ bài KDI / nhân bản từ bài khác: mang theo chủ đề của bài gốc
create or replace function public.lesson_plans_topic_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.topic_id is null and new.library_item_id is not null then
    select topic_id into new.topic_id from library_items where id = new.library_item_id;
  end if;
  if new.topic_id is null and new.source_id is not null then
    select topic_id into new.topic_id from lesson_plans where id = new.source_id;
  end if;
  if new.topic_id is null and new.unit_id is not null then
    select program_topic_id into new.topic_id from edu_program_units where id = new.unit_id;
  end if;
  return new;
end $$;
drop trigger if exists lesson_plans_topic_fill on lesson_plans;
create trigger lesson_plans_topic_fill before insert on lesson_plans for each row execute function public.lesson_plans_topic_fill();
