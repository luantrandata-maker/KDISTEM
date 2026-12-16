-- 226 (trước đặt số 225, trùng 225_ph1_fixes nên chưa chạy được trên CSDL thật): Quyền tạo và duyệt khoá học / đề luyện e-learning (chốt 16/12/2026, sau 224).
-- • Ai được tạo (KDI đặt mặc định ở Quy trình phê duyệt › Khoá học & đề luyện): Chỉ KDI · KDI và Sở / Phòng (mặc định) · Tất cả đơn vị.
--   "Cho trường tự đặt" (mặc định bật): trường / Sở bật / tắt riêng quyền tạo và duyệt của mình, hoặc Bỏ để theo mặc định.
--   Bị khoá quyền tạo: vẫn xem, giao nội dung của KDI / cấp trên và sửa, ra bản mới cho nội dung đã có; chỉ mất "+ Tạo".
-- • Trong đơn vị: ma trận Vai trò và phân quyền, dòng "E-learning & luyện thi" (module 'elearning'): Tạo mới = được tạo,
--   Duyệt = duyệt & ban hành. Mặc định giáo viên, tổ trưởng chuyên môn được tạo; Hiệu trưởng, QTV CNTT được duyệt (luôn toàn quyền).
-- • Duyệt bản của trường (mặc định bật, Ban giám hiệu duyệt; hoặc Ban giám hiệu rồi Sở / Phòng): người soạn Gửi duyệt → Chờ duyệt
--   (khoá sửa) → người duyệt Duyệt & ban hành / Duyệt, chuyển Sở / Phòng / Trả lại kèm lý do; người gửi Rút lại được.
--   Người có quyền duyệt ban hành thẳng bản mình soạn. Bản của Sở / Phòng không qua duyệt.
-- • Duyệt bản của KDI (mặc định tắt, như học liệu 198–199): chọn chức vụ KDI được duyệt; chức vụ gán ở Người dùng & vai trò › KDI.
-- • Áp dụng cho bản nháp và bản đang soạn vn+1 (Nháp → Ban hành). Ngừng dùng ⇄ Dùng lại không qua duyệt.
-- • Nội dung dùng chung của KDI / cấp trên: đơn vị khác chỉ thấy bản không phải nháp (bản nháp, chờ duyệt chỉ đơn vị soạn thấy).
-- Cần chạy sau 225.

-- ===== 1. Thiết lập: dòng hệ thống (org_id trống) + dòng riêng của đơn vị =====
create table if not exists elearning_settings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  creators text check (creators in ('kdi', 'kdi_dept', 'all')),          -- chỉ dòng hệ thống
  allow_own boolean not null default true,                                  -- chỉ dòng hệ thống: cho đơn vị tự đặt
  can_create boolean,                                                       -- dòng đơn vị: trống = theo mặc định
  review boolean,                                                           -- hệ thống: duyệt bản của trường; đơn vị: trống = theo mặc định
  approver text check (approver in ('school', 'school_dept')),
  kdi_review boolean not null default false,                                -- chỉ dòng hệ thống: duyệt bản của KDI
  kdi_positions uuid[] not null default '{}',                               -- chức vụ KDI được duyệt
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index if not exists elearning_settings_org on elearning_settings (org_id) where org_id is not null;
create unique index if not exists elearning_settings_sys on elearning_settings ((org_id is null)) where org_id is null;
insert into elearning_settings (org_id, creators, allow_own, review, approver)
select null, 'kdi_dept', true, true, 'school' where not exists (select 1 from elearning_settings where org_id is null);
alter table elearning_settings enable row level security;   -- không có policy: đọc / ghi qua hàm
revoke all on elearning_settings from anon, authenticated;
comment on table elearning_settings is 'Quyền tạo và duyệt khoá học / đề luyện e-learning: dòng org_id trống là mặc định của KDI (226)';

-- Trạng thái duyệt của từng bản (status vẫn là draft tới khi ban hành)
alter table practice_exams add column if not exists review text check (review in ('pending', 'returned'));
alter table practice_exams add column if not exists review_step text check (review_step in ('school', 'dept', 'kdi'));
alter table courses add column if not exists review text check (review in ('pending', 'returned'));
alter table courses add column if not exists review_step text check (review_step in ('school', 'dept', 'kdi'));
comment on column practice_exams.review is 'pending = chờ duyệt, returned = bị trả lại, trống = không trong lượt duyệt (226)';
comment on column courses.review is 'pending = chờ duyệt, returned = bị trả lại, trống = không trong lượt duyệt (226)';

create table if not exists elearning_reviews (
  kind text not null check (kind in ('exam', 'course')),
  item_id uuid not null,
  route text not null default 'school' check (route in ('school', 'school_dept', 'kdi')),
  sent_by uuid references profiles(id) on delete set null,
  sent_by_name text not null default '',
  sent_at timestamptz not null default now(),
  forwarded_by_name text not null default '',
  returned_by_name text not null default '',
  returned_at timestamptz,
  note text not null default '',
  primary key (kind, item_id)
);
alter table elearning_reviews enable row level security;   -- đọc qua elearning_review_info
revoke all on elearning_reviews from anon, authenticated;
comment on table elearning_reviews is 'Lượt gửi duyệt gần nhất của đề luyện / khoá học, đường duyệt chốt lúc gửi, lý do trả lại (226)';

-- Quyền theo vai trò (dòng "E-learning & luyện thi" của ma trận)
insert into role_permissions (role_id, module, can_view, can_detail, can_create, can_edit, can_delete, can_approve)
select r.id, 'elearning', true, true, true, true, true, r.key in ('principal', 'it_admin')
  from roles r where r.org_id is null and r.key in ('principal', 'it_admin', 'teacher', 'subject_lead')
on conflict (role_id, module) do nothing;

-- ===== 2. Đọc thiết lập =====
create or replace function public.elearning_effective(p_org uuid) returns table (can_create boolean, review boolean, approver text, source text)
language sql stable security definer set search_path = public as $$
  select case when o.is_platform then true
              when s.allow_own and own.can_create is not null then own.can_create
              else coalesce(s.creators, 'kdi_dept') = 'all' or (coalesce(s.creators, 'kdi_dept') = 'kdi_dept' and o.type <> 'school') end,
         case when o.is_platform then coalesce(s.kdi_review, false)
              when o.type <> 'school' then false
              when s.allow_own and own.review is not null then own.review
              else coalesce(s.review, true) end,
         case when o.is_platform then 'kdi' when o.type <> 'school' then null
              else coalesce(case when s.allow_own then own.approver end, s.approver, 'school') end,
         case when o.is_platform then 'kdi' when s.allow_own and own.id is not null then 'own' else 'system' end
    from organizations o
    left join elearning_settings s on s.org_id is null
    left join elearning_settings own on own.org_id = o.id
   where o.id = p_org
$$;

-- Người được duyệt bản của KDI: tài khoản KDI đang giữ một chức vụ duyệt (199)
create or replace function public.elearning_kdi_reviewers() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select k.id, k.name from public.topic_kdi_staff() k
   where exists (select 1 from kdi_position_members m join elearning_settings s on s.org_id is null and m.position_id = any(s.kdi_positions) where m.user_id = k.id)
$$;
create or replace function public.elearning_is_kdi_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.elearning_kdi_reviewers() k where k.id = auth.uid())
$$;

-- Được tạo nội dung mới ở đơn vị
create or replace function public.elearning_can_create(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_platform_admin()
    or (p_org = public.my_org_id() and public.is_staff()
        and (select e.can_create from public.elearning_effective(p_org) e)
        and (public.is_authority() or public.has_role(array['provider']) or public.has_perm('elearning', 'create'))), false)
$$;

-- Ra bản mới (vn+1) cho nội dung đã có: chỉ cần quản lý được bản đang dùng
create or replace function public.elearning_can_version(p_kind text, p_replaces uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_kind = 'exam'
    then exists (select 1 from practice_exams x where x.id = p_replaces and x.org_id = p_org and x.status <> 'draft' and public.can_manage_content(x.org_id, x.created_by))
    else exists (select 1 from courses x where x.id = p_replaces and x.org_id = p_org and x.status <> 'draft' and public.can_manage_content(x.org_id, x.created_by)) end
$$;

-- Duyệt được ở bước nào: school (Ban giám hiệu / người có quyền Duyệt), dept (Sở / Phòng cấp trên), kdi (chức vụ KDI)
create or replace function public.elearning_can_approve(p_org uuid, p_step text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case
    when public.is_platform_org(p_org) then public.elearning_is_kdi_reviewer()
    when p_step = 'dept' then public.is_platform_admin() or (public.is_authority() and p_org is distinct from public.my_org_id() and public.can_access_org(p_org))
    else public.is_platform_admin() or (p_org = public.my_org_id() and public.is_staff() and public.has_perm('elearning', 'approve')) end, false)
$$;

-- Ban hành thẳng được không: đang tắt duyệt, hoặc là người duyệt bước cuối; tác vụ hệ thống (không có người đăng nhập) luôn được
create or replace function public.elearning_can_publish(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null or coalesce((select case when not e.review then true
      when e.approver = 'school_dept' then public.elearning_can_approve(p_org, 'dept')
      when e.approver = 'kdi' then public.elearning_can_approve(p_org, 'kdi')
      else public.elearning_can_approve(p_org, 'school') end from public.elearning_effective(p_org) e), true)
$$;
revoke all on function public.elearning_effective(uuid), public.elearning_kdi_reviewers(), public.elearning_is_kdi_reviewer(), public.elearning_can_create(uuid),
  public.elearning_can_version(text, uuid, uuid), public.elearning_can_approve(uuid, text), public.elearning_can_publish(uuid) from public, anon;
revoke all on function public.elearning_kdi_reviewers() from authenticated;
grant execute on function public.elearning_effective(uuid), public.elearning_is_kdi_reviewer(), public.elearning_can_create(uuid),
  public.elearning_can_version(text, uuid, uuid), public.elearning_can_approve(uuid, text), public.elearning_can_publish(uuid) to authenticated;

-- ===== 3. Quyền tạo ở bảng =====
drop policy if exists practice_exams_insert on practice_exams;
create policy practice_exams_insert on practice_exams for insert to authenticated with check (public.is_staff() and public.can_access_org(org_id)
  and (public.elearning_can_create(org_id) or (replaces_id is not null and public.elearning_can_version('exam', replaces_id, org_id))));
drop policy if exists courses_insert on courses;
create policy courses_insert on courses for insert to authenticated with check (public.is_staff() and public.can_access_org(org_id)
  and (public.elearning_can_create(org_id) or (replaces_id is not null and public.elearning_can_version('course', replaces_id, org_id))));

-- Dùng chung: đơn vị khác chỉ thấy bản không phải nháp
drop policy if exists practice_exams_read on practice_exams;
create policy practice_exams_read on practice_exams for select to authenticated using (
  (public.is_staff() and (public.can_access_org(org_id)
     or (shared and status <> 'draft' and (org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(org_id)))))
  or (status <> 'draft' and opens_at <= now()
      and (public.content_for_me_g(org_id, shared, class_ids, group_ids, student_ids, grades) or public.exam_in_my_course(id))));

create or replace function public.course_row_visible(c courses) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.is_staff() and (public.can_access_org(c.org_id)
            or (c.shared and c.status <> 'draft' and (c.org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(c.org_id)))))
    or (c.status = 'published' and public.content_for_me_g(c.org_id, c.shared, c.class_ids, c.group_ids, c.student_ids, c.grades))
    or (c.status = 'published' and exists (select 1 from students s where public.is_guardian_of(s.id)
          and ((s.org_id = c.org_id and s.id in (select public.content_audience_g(c.org_id, c.class_ids, c.group_ids, c.student_ids, c.grades)))
               or (c.shared and public.is_platform_org(c.org_id)
                   and (coalesce(cardinality(c.grades), 0) = 0 or exists (select 1 from classes k where k.id = s.class_id and k.grade = any(c.grades))))
               or (c.shared and c.org_id in (with recursive up as (select parent_id as id from organizations where id = s.org_id
                    union all select o.parent_id from organizations o join up on o.id = up.id where o.parent_id is not null) select id from up)))))
$$;

-- ===== 4. Chặn ở bảng: ban hành khi đang bật duyệt, sửa khi chờ duyệt =====
create or replace function public.elearning_review_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('kdi.el_review', true), '') = '1' then return new; end if;
  if tg_op = 'INSERT' then
    new.review := null; new.review_step := null;
    if new.status = 'published' and not public.elearning_can_publish(new.org_id) then
      raise exception 'Đang bật duyệt: hãy bấm Gửi duyệt để ban hành' using errcode = '42501';
    end if;
    return new;
  end if;
  if (new.review, new.review_step) is distinct from (old.review, old.review_step) then
    raise exception 'Không đổi trực tiếp trạng thái duyệt' using errcode = '22023';
  end if;
  if old.review = 'pending' and (to_jsonb(new) - 'review' - 'review_step') is distinct from (to_jsonb(old) - 'review' - 'review_step') then
    raise exception 'Đang chờ duyệt. Rút lại hoặc chờ trả lại để sửa.' using errcode = '22023';
  end if;
  if new.status = 'published' and old.status = 'draft' then
    if not public.elearning_can_publish(new.org_id) then
      raise exception 'Đang bật duyệt: hãy bấm Gửi duyệt để ban hành' using errcode = '42501';
    end if;
    new.review := null; new.review_step := null;
  end if;
  return new;
end $$;
revoke all on function public.elearning_review_guard() from public, anon, authenticated;
drop trigger if exists practice_exams_review_guard on practice_exams;
create trigger practice_exams_review_guard before insert or update on practice_exams for each row execute function public.elearning_review_guard();
drop trigger if exists courses_review_guard on courses;
create trigger courses_review_guard before insert or update on courses for each row execute function public.elearning_review_guard();

-- Chủ đề, bài của khoá đang chờ duyệt: khoá sửa. Thao tác dây chuyền (xoá khoá học…) không chặn.
create or replace function public.course_content_review_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if pg_trigger_depth() > 1 or coalesce(current_setting('kdi.el_review', true), '') = '1' then return coalesce(new, old); end if;
  ids := case tg_op when 'INSERT' then array[new.course_id] when 'DELETE' then array[old.course_id] else array[old.course_id, new.course_id] end;
  if exists (select 1 from courses where id = any(ids) and review = 'pending') then
    raise exception 'Khoá học đang chờ duyệt. Rút lại hoặc chờ trả lại để sửa.' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.course_content_review_guard() from public, anon, authenticated;
drop trigger if exists course_lessons_review_guard on course_lessons;
create trigger course_lessons_review_guard before insert or update or delete on course_lessons for each row execute function public.course_content_review_guard();
drop trigger if exists course_topics_review_guard on course_topics;
create trigger course_topics_review_guard before insert or update or delete on course_topics for each row execute function public.course_content_review_guard();

create or replace function public.elearning_review_drop() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from elearning_reviews where kind = case tg_table_name when 'practice_exams' then 'exam' else 'course' end and item_id = old.id;
  return old;
end $$;
revoke all on function public.elearning_review_drop() from public, anon, authenticated;
drop trigger if exists practice_exams_review_drop on practice_exams;
create trigger practice_exams_review_drop after delete on practice_exams for each row execute function public.elearning_review_drop();
drop trigger if exists courses_review_drop on courses;
create trigger courses_review_drop after delete on courses for each row execute function public.elearning_review_drop();

-- ===== 5. Gửi duyệt · Rút lại · Duyệt / Trả lại =====
-- Một bản (đề hoặc khoá học) dạng chung
create or replace function public.elearning_item(p_kind text, p_id uuid)
returns table (id uuid, org_id uuid, created_by uuid, title text, status text, review text, review_step text)
language sql stable security definer set search_path = public as $$
  select x.id, x.org_id, x.created_by, x.title, x.status, x.review, x.review_step from practice_exams x where p_kind = 'exam' and x.id = p_id
  union all
  select x.id, x.org_id, x.created_by, x.title, x.status, x.review, x.review_step from courses x where p_kind = 'course' and x.id = p_id
$$;

create or replace function public.elearning_review_set(p_kind text, p_id uuid, p_review text, p_step text, p_publish boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('kdi.el_review', '1', true);
  if p_kind = 'exam' then
    update practice_exams set review = p_review, review_step = p_step, status = case when p_publish then 'published' else status end where id = p_id;
  else
    update courses set review = p_review, review_step = p_step, status = case when p_publish then 'published' else status end where id = p_id;
  end if;
  perform set_config('kdi.el_review', '', true);
end $$;

-- Báo người duyệt của một bước
create or replace function public.elearning_notify_step(p_kind text, p_id uuid, p_step text, p_by text) returns void
language plpgsql security definer set search_path = public as $$
declare t record; x record; what text;
begin
  select * into x from public.elearning_item(p_kind, p_id);
  what := case p_kind when 'exam' then 'đề luyện' else 'khoá học' end;
  if p_step = 'kdi' then
    for t in select k.id from public.elearning_kdi_reviewers() k loop
      perform public.notify_user(t.id, x.org_id, 'approval', 'Chờ duyệt ' || what || ': "' || x.title || '"', p_by || ' gửi duyệt', 'E-learning & luyện thi', 'platform', p_id);
    end loop;
  elsif p_step = 'dept' then
    for t in select distinct m.user_id, m.org_id from memberships m join roles r on r.id = m.role_id
              where r.org_id is null and r.key in ('department', 'district', 'province', 'ministry')
                and m.org_id in (with recursive up as (select parent_id as id from organizations where id = x.org_id
                  union all select o.parent_id from organizations o join up on o.id = up.id where o.parent_id is not null) select id from up where id is not null) loop
      perform public.notify_user(t.user_id, t.org_id, 'approval', 'Chờ duyệt ' || what || ': "' || x.title || '"',
        coalesce((select name from organizations where id = x.org_id), '') || ' · ' || p_by, 'E-learning & luyện thi', 'department', p_id);
    end loop;
  else
    for t in select distinct m.user_id from memberships m where m.org_id = x.org_id and public.user_has_perm(m.user_id, 'elearning', 'approve', x.org_id) loop
      perform public.notify_user(t.user_id, x.org_id, 'approval', 'Chờ duyệt ' || what || ': "' || x.title || '"', p_by || ' gửi duyệt', 'E-learning & luyện thi', 'school_admin', p_id);
    end loop;
  end if;
end $$;
revoke all on function public.elearning_item(text, uuid), public.elearning_review_set(text, uuid, text, text, boolean),
  public.elearning_notify_step(text, uuid, text, text) from public, anon, authenticated;

create or replace function public.elearning_review_send(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x record; e record; st text; me text;
begin
  if p_kind not in ('exam', 'course') then raise exception 'Loại không hợp lệ' using errcode = '22023'; end if;
  select * into x from public.elearning_item(p_kind, p_id);
  if x.id is null or not public.can_manage_content(x.org_id, x.created_by) then raise exception 'Bạn không sửa được nội dung này' using errcode = '42501'; end if;
  if x.status <> 'draft' then raise exception 'Chỉ gửi duyệt bản nháp / bản đang soạn' using errcode = '22023'; end if;
  if x.review = 'pending' then raise exception 'Đang chờ duyệt' using errcode = '22023'; end if;
  select * into e from public.elearning_effective(x.org_id);
  if not e.review then raise exception 'Đang tắt duyệt, hãy bấm Ban hành' using errcode = '22023'; end if;
  if p_kind = 'course' and not exists (select 1 from course_lessons where course_id = p_id) then
    raise exception 'Thêm ít nhất một bài học trước khi gửi duyệt' using errcode = '22023';
  end if;
  st := case e.approver when 'kdi' then 'kdi' else 'school' end;
  me := coalesce((select full_name from profiles where id = auth.uid()), '');
  insert into elearning_reviews (kind, item_id, route, sent_by, sent_by_name) values (p_kind, p_id, e.approver, auth.uid(), me)
  on conflict (kind, item_id) do update set route = excluded.route, sent_by = excluded.sent_by, sent_by_name = excluded.sent_by_name, sent_at = now(),
    forwarded_by_name = '', returned_by_name = '', returned_at = null, note = '';
  perform public.elearning_review_set(p_kind, p_id, 'pending', st);
  perform public.elearning_notify_step(p_kind, p_id, st, me);
end $$;

create or replace function public.elearning_review_withdraw(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  select * into x from public.elearning_item(p_kind, p_id);
  if x.id is null or x.review is distinct from 'pending' then raise exception 'Không còn chờ duyệt' using errcode = '22023'; end if;
  if (select sent_by from elearning_reviews where kind = p_kind and item_id = p_id) is distinct from auth.uid() then
    raise exception 'Chỉ người gửi duyệt rút lại được' using errcode = '42501';
  end if;
  perform public.elearning_review_set(p_kind, p_id, null, null);
end $$;

create or replace function public.elearning_review_decide(p_kind text, p_id uuid, p_ok boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare x record; r elearning_reviews; me text := coalesce((select full_name from profiles where id = auth.uid()), '');
        n text := left(btrim(coalesce(p_note, '')), 500); what text := case p_kind when 'exam' then 'đề luyện' else 'khoá học' end;
begin
  select * into x from public.elearning_item(p_kind, p_id);
  if x.id is null or x.review is distinct from 'pending' then raise exception 'Không còn chờ duyệt' using errcode = '22023'; end if;
  if not public.elearning_can_approve(x.org_id, x.review_step) then
    raise exception '%', case x.review_step when 'dept' then 'Bản đang chờ Sở / Phòng duyệt' when 'kdi' then 'Chỉ chức vụ KDI được chọn mới duyệt được'
      else 'Chỉ Ban giám hiệu / người có quyền Duyệt của đơn vị duyệt được' end using errcode = '42501';
  end if;
  select * into r from elearning_reviews where kind = p_kind and item_id = p_id;
  if not coalesce(p_ok, false) then
    if n = '' then raise exception 'Nhập lý do trả lại' using errcode = '22023'; end if;
    update elearning_reviews set note = n, returned_at = now(), returned_by_name = me where kind = p_kind and item_id = p_id;
    perform public.elearning_review_set(p_kind, p_id, 'returned', null);
    perform public.notify_user(r.sent_by, x.org_id, 'status', 'Trả lại ' || what || ': "' || x.title || '"', n, 'E-learning & luyện thi', null, p_id);
  elsif x.review_step = 'school' and r.route = 'school_dept' then
    update elearning_reviews set forwarded_by_name = me where kind = p_kind and item_id = p_id;
    perform public.elearning_review_set(p_kind, p_id, 'pending', 'dept');
    perform public.elearning_notify_step(p_kind, p_id, 'dept', coalesce(r.sent_by_name, ''));
  else
    perform public.elearning_review_set(p_kind, p_id, null, null, true);
    perform public.notify_user(r.sent_by, x.org_id, 'status', 'Đã duyệt và ban hành ' || what || ': "' || x.title || '"', null, 'E-learning & luyện thi', null, p_id);
  end if;
end $$;

-- Thông tin duyệt cho đầu trang chi tiết
create or replace function public.elearning_review_info(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x record; e record; r elearning_reviews;
begin
  select * into x from public.elearning_item(p_kind, p_id);
  if x.id is null or not (public.is_platform_admin() or (public.is_staff() and public.can_access_org(x.org_id))) then return null; end if;
  select * into e from public.elearning_effective(x.org_id);
  select * into r from elearning_reviews where kind = p_kind and item_id = p_id;
  return jsonb_build_object('need', e.review, 'approver', e.approver, 'can_publish', public.elearning_can_publish(x.org_id),
    'review', x.review, 'step', x.review_step, 'route', r.route,
    'can_decide', x.review = 'pending' and public.elearning_can_approve(x.org_id, x.review_step),
    'forward', x.review = 'pending' and x.review_step = 'school' and r.route = 'school_dept',
    'can_withdraw', x.review = 'pending' and r.sent_by = auth.uid(),
    'sent_by', r.sent_by_name, 'sent_at', r.sent_at, 'forwarded_by', nullif(r.forwarded_by_name, ''),
    'returned_by', nullif(r.returned_by_name, ''), 'returned_at', r.returned_at, 'note', nullif(r.note, ''));
end $$;
revoke all on function public.elearning_review_send(text, uuid), public.elearning_review_withdraw(text, uuid),
  public.elearning_review_decide(text, uuid, boolean, text), public.elearning_review_info(text, uuid) from public, anon;
grant execute on function public.elearning_review_send(text, uuid), public.elearning_review_withdraw(text, uuid),
  public.elearning_review_decide(text, uuid, boolean, text), public.elearning_review_info(text, uuid) to authenticated;

-- ===== 6. Thiết lập (Quy trình phê duyệt) =====
create or replace function public.elearning_can_own(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_org is not null and not public.is_platform_org(p_org)
     and coalesce((select allow_own from elearning_settings where org_id is null), true)
     and (public.is_platform_admin() or coalesce(p_org = public.my_org_id() and public.is_staff() and (public.is_admin() or public.is_authority()), false))
$$;
-- Đổi thiết lập duyệt bản của KDI: đang tắt, là người duyệt, hoặc không còn ai giữ chức vụ duyệt
create or replace function public.elearning_kdi_can_set() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() and (not coalesce((select kdi_review from elearning_settings where org_id is null), false)
    or public.elearning_is_kdi_reviewer() or not exists (select 1 from public.elearning_kdi_reviewers()))
$$;

create or replace function public.elearning_settings_get(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'system', (select jsonb_build_object('creators', creators, 'allow_own', allow_own, 'review', coalesce(review, true), 'approver', coalesce(approver, 'school'))
                 from elearning_settings where org_id is null),
    'own', (select jsonb_build_object('can_create', can_create, 'review', review, 'approver', approver) from elearning_settings where p_org is not null and org_id = p_org),
    'effective', (select to_jsonb(e) from public.elearning_effective(p_org) e),
    'type', (select type from organizations where id = p_org),
    'can_system', public.is_platform_admin(),
    'can_own', public.elearning_can_own(p_org),
    'can_create', public.elearning_can_create(p_org),
    'can_publish', public.elearning_can_publish(p_org),
    'kdi', case when public.is_platform_admin() then (select jsonb_build_object('enabled', s.kdi_review, 'can_set', public.elearning_kdi_can_set(),
        'me', auth.uid(),
        'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'approve', p.id = any(s.kdi_positions),
           'holders', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb)
                         from public.topic_kdi_staff() k join kdi_position_members m on m.user_id = k.id and m.position_id = p.id)) order by p.sort, p.name), '[]'::jsonb)
           from kdi_positions p))
      from elearning_settings s where s.org_id is null) end)
$$;

create or replace function public.elearning_settings_save(p_org uuid, p_creators text, p_allow boolean, p_review boolean, p_approver text, p_can_create boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_approver is not null and p_approver not in ('school', 'school_dept') then raise exception 'Người duyệt không hợp lệ' using errcode = '22023'; end if;
  if p_org is null then
    if not public.is_platform_admin() then raise exception 'Chỉ KDI đặt thiết lập mặc định' using errcode = '42501'; end if;
    if p_creators not in ('kdi', 'kdi_dept', 'all') then raise exception 'Chọn ai được tạo' using errcode = '22023'; end if;
    update elearning_settings set creators = p_creators, allow_own = coalesce(p_allow, true), review = coalesce(p_review, true),
           approver = coalesce(p_approver, 'school'), updated_by = auth.uid(), updated_at = now() where org_id is null;
  else
    if not public.elearning_can_own(p_org) then raise exception 'Bạn không đặt được thiết lập của đơn vị này' using errcode = '42501'; end if;
    insert into elearning_settings (org_id, can_create, review, approver, updated_by) values (p_org, p_can_create, p_review, p_approver, auth.uid())
    on conflict (org_id) where org_id is not null do update set can_create = excluded.can_create, review = excluded.review, approver = excluded.approver,
      updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;

create or replace function public.elearning_settings_reset(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.elearning_can_own(p_org) then raise exception 'Bạn không đặt được thiết lập của đơn vị này' using errcode = '42501'; end if;
  delete from elearning_settings where org_id = p_org;
end $$;

create or replace function public.elearning_kdi_review_save(p_enabled boolean, p_positions uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; r record;
begin
  perform 1 from elearning_settings where org_id is null for update;
  if not public.elearning_kdi_can_set() then raise exception 'Đang bật duyệt: chỉ người duyệt đổi được thiết lập' using errcode = '42501'; end if;
  select coalesce(array_agg(p.id), '{}') into ids from kdi_positions p where p.id = any(coalesce(p_positions, '{}'));
  if coalesce(p_enabled, false) and ids = '{}' then raise exception 'Chọn ít nhất một chức vụ duyệt' using errcode = '22023'; end if;
  update elearning_settings set kdi_review = coalesce(p_enabled, false), kdi_positions = ids, updated_by = auth.uid(), updated_at = now() where org_id is null;
  if coalesce(p_enabled, false) and not exists (select 1 from public.elearning_kdi_reviewers()) then
    raise exception 'Chưa có ai giữ chức vụ đã chọn. Gán chức vụ ở Người dùng & vai trò › KDI.' using errcode = '22023';
  end if;
  -- Tắt duyệt: bản của KDI đang chờ về lại nháp
  if not coalesce(p_enabled, false) then
    for r in select 'exam' k, x.id from practice_exams x where x.review is not null and public.is_platform_org(x.org_id)
             union all select 'course', x.id from courses x where x.review is not null and public.is_platform_org(x.org_id) loop
      perform public.elearning_review_set(r.k, r.id, null, null);
    end loop;
  end if;
end $$;
revoke all on function public.elearning_can_own(uuid), public.elearning_kdi_can_set(), public.elearning_settings_get(uuid),
  public.elearning_settings_save(uuid, text, boolean, boolean, text, boolean), public.elearning_settings_reset(uuid), public.elearning_kdi_review_save(boolean, uuid[]) from public, anon;
grant execute on function public.elearning_can_own(uuid), public.elearning_kdi_can_set(), public.elearning_settings_get(uuid),
  public.elearning_settings_save(uuid, text, boolean, boolean, text, boolean), public.elearning_settings_reset(uuid), public.elearning_kdi_review_save(boolean, uuid[]) to authenticated;

notify pgrst, 'reload schema';
