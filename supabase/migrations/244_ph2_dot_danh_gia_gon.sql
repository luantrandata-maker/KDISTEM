-- 244 (21/12/2026): Phân hệ 2 · Đợt đánh giá năng lực gọn lại (chốt 21/12). Kết quả chỉ để tham khảo, không cho quyền dạy.
--  • Xoá kết quả đánh giá cũ (dữ liệu thử).
--  • Mỗi bản đánh giá gắn một đợt (teacher_assessments.round_id); vẫn mỗi giáo viên một bản tự đánh giá + một bản trường xác nhận mỗi năm học.
--  • Khoá theo đợt: đợt đã đóng, chưa mở hoặc quá hạn thì không lưu / nộp được (trừ quản trị nền tảng).
--  • Lịch sử thay đổi: mỗi lần lưu ghi một dòng teacher_assessment_log (mức, trạng thái, nhận xét, người sửa, lúc sửa).
--  • Đợt của KDI (nằm ngoài cây Sở › Trường) đọc được ở mọi trường.

delete from teacher_assessments;

alter table teacher_assessments add column if not exists round_id uuid references assessment_rounds(id) on delete set null;
create index if not exists teacher_assessments_round on teacher_assessments (round_id);

drop policy if exists assessment_rounds_read on assessment_rounds;
create policy assessment_rounds_read on assessment_rounds for select to authenticated using (
  public.is_platform_admin() or org_id = public.my_org_id() or org_id in (select public.my_ancestor_orgs()) or org_id in (select public.my_org_tree())
  or (public.is_staff() and exists (select 1 from organizations o where o.id = assessment_rounds.org_id and o.is_platform)));

create or replace function public.guard_teacher_assessment() returns trigger
language plpgsql set search_path = public as $$
declare r assessment_rounds; v_round uuid;
begin
  if exists (select 1 from jsonb_each(new.levels) l
              where l.key not in (select key from competencies where audience = 'teacher')
                 or jsonb_typeof(l.value) <> 'number' or (l.value)::text::int not between 1 and 4) then
    raise exception 'Mức đánh giá không hợp lệ' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and old.status = 'submitted' and new.kind = 'self' and not public.is_admin() then
    raise exception 'Bản tự đánh giá đã nộp — nhờ quản trị trường mở lại nếu cần sửa' using errcode = '42501';
  end if;
  -- 244: khoá theo đợt
  v_round := coalesce(new.round_id, case when tg_op = 'UPDATE' then old.round_id end);
  if v_round is not null and not public.is_platform_admin() then
    select * into r from assessment_rounds where id = v_round;
    if r.id is null then raise exception 'Không tìm thấy đợt đánh giá' using errcode = '22023'; end if;
    if r.school_year <> new.school_year then raise exception 'Đợt đánh giá thuộc năm học khác' using errcode = '22023'; end if;
    if r.status <> 'open' then raise exception 'Đợt đánh giá đã đóng' using errcode = '22023'; end if;
    if current_date < r.opens_on then raise exception 'Đợt đánh giá chưa mở' using errcode = '22023'; end if;
    if current_date > r.due_on then raise exception 'Đợt đánh giá đã quá hạn' using errcode = '22023'; end if;
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status <> 'submitted') then new.submitted_at := now(); end if;
  if new.status = 'draft' then new.submitted_at := null; end if;
  new.updated_at := now();
  return new;
end $$;

create table if not exists teacher_assessment_log (
  id bigint generated always as identity primary key,
  assessment_id uuid not null references teacher_assessments(id) on delete cascade,
  teacher_id uuid not null references teachers(id) on delete cascade,
  kind text not null,
  levels jsonb not null default '{}'::jsonb,
  status text not null,
  comment text,
  changed_by uuid references profiles(id) on delete set null default auth.uid(),
  changed_at timestamptz not null default now()
);
create index if not exists teacher_assessment_log_a on teacher_assessment_log (assessment_id, changed_at);
alter table teacher_assessment_log enable row level security;
drop policy if exists teacher_assessment_log_read on teacher_assessment_log;
create policy teacher_assessment_log_read on teacher_assessment_log for select to authenticated using ((select public.can_view_teacher(teacher_id)));
grant select on teacher_assessment_log to authenticated;

create or replace function public.log_teacher_assessment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.levels, new.status, new.comment) is not distinct from (old.levels, old.status, old.comment) then return null; end if;
  insert into teacher_assessment_log (assessment_id, teacher_id, kind, levels, status, comment)
  values (new.id, new.teacher_id, new.kind, new.levels, new.status, new.comment);
  return null;
end $$;
revoke all on function public.log_teacher_assessment() from public, anon, authenticated;
drop trigger if exists teacher_assessments_log on teacher_assessments;
create trigger teacher_assessments_log after insert or update on teacher_assessments for each row execute function public.log_teacher_assessment();
notify pgrst, 'reload schema';
