-- 231: Giao, nộp, chấm phiếu học tập (chốt 17/12/2026, sau 230)
-- • Bài tập giao từ phiếu học tập của chủ đề: ghi mã phiếu + bản chụp nội dung lúc giao (KDI ban hành bản mới thì bài đã giao không đổi).
-- • Học sinh nộp ảnh / PDF (tối đa 10 tệp) vào kho riêng "submission-files": chỉ học sinh đó hoặc nhóm, giáo viên của lớp, Ban giám hiệu mở được.
-- • Nộp trễ vẫn nhận; giáo viên đóng bài thì không nộp, không sửa được. Chấm xong thì khoá; "Trả lại để làm lại" mở cho nộp lại.
-- Chạy lại nhiều lần được, không chèn dữ liệu mẫu.

alter table public.assignments
  add column if not exists topic_item_id uuid,           -- program_topic_items.id; không đặt khoá ngoại vì ban hành bản mới xoá rồi ghi lại các mục
  add column if not exists source jsonb;                 -- bản chụp phiếu lúc giao: topic_id, topic, title, detail, url, file_path, file_name, content
create unique index if not exists assignments_class_item on public.assignments (class_id, topic_item_id) where topic_item_id is not null;

alter table public.submissions
  add column if not exists files jsonb not null default '[]',   -- [{path, name, size, mime}]
  add column if not exists resubmitted_at timestamptz;          -- nộp lại sau khi thầy cô trả lại (submitted_at giữ lần nộp đầu để không tính thành nộp trễ)

-- ===== 1. Phiếu được giao: máy chủ tự chụp nội dung =====
create or replace function public.assignment_source() returns trigger
language plpgsql security definer set search_path = public as $$
declare i program_topic_items;
begin
  if new.topic_item_id is null then new.source := null; return new; end if;
  if tg_op = 'UPDATE' and new.topic_item_id is not distinct from old.topic_item_id then new.source := old.source; return new; end if;
  select * into i from program_topic_items where id = new.topic_item_id and kind = 'worksheet';
  if i.id is null then raise exception 'Không tìm thấy phiếu học tập này' using errcode = '22023'; end if;
  if auth.uid() is not null and not public.topic_content_allowed(i.topic_id) then
    raise exception 'Phiếu học tập này không thuộc gói của trường' using errcode = '42501';
  end if;
  new.source := jsonb_build_object('topic_id', i.topic_id, 'topic', (select title from program_topics where id = i.topic_id),
    'title', i.title, 'detail', i.detail, 'url', i.url, 'file_path', i.file_path, 'file_name', i.file_name, 'content', i.content);
  return new;
end $$;
revoke all on function public.assignment_source() from public, anon, authenticated;
drop trigger if exists assignments_source on public.assignments;
create trigger assignments_source before insert or update on public.assignments for each row execute function public.assignment_source();

-- ===== 2. Bài nộp =====
-- 041 + tệp nộp, đóng bài, trả lại để làm lại
create or replace function public.guard_submission() returns trigger
language plpgsql security definer set search_path = public as $$
declare a assignments; pre text;
begin
  if tg_op = 'INSERT' or new.files is distinct from old.files then
    if jsonb_typeof(new.files) is distinct from 'array' or jsonb_array_length(new.files) > 10 then
      raise exception 'Mỗi bài nộp tối đa 10 tệp' using errcode = '22023';
    end if;
    pre := new.org_id || '/' || new.assignment_id || '/' || coalesce(new.student_id, new.group_id) || '/';
    if exists (select 1 from jsonb_array_elements(new.files) f where jsonb_typeof(f) <> 'object' or coalesce(left(f->>'path', length(pre)), '') <> pre) then
      raise exception 'Tệp không thuộc bài nộp này' using errcode = '22023';
    end if;
  end if;
  if public.is_student() then
    if tg_op = 'INSERT' then
      new.status := 'submitted'; new.score := null; new.feedback := null; new.graded_at := null; new.graded_by := null;
      new.submitted_at := now(); new.resubmitted_at := null; new.rubric_scores := null;
    else
      if not exists (select 1 from assignments x where x.id = old.assignment_id and x.status = 'open') then
        raise exception 'Thầy cô đã đóng bài này, em không nộp được nữa' using errcode = '22023';
      end if;
      new.assignment_id := old.assignment_id; new.student_id := old.student_id; new.group_id := old.group_id; new.org_id := old.org_id;
      new.status := 'submitted'; new.score := old.score; new.feedback := old.feedback;
      new.graded_at := old.graded_at; new.graded_by := old.graded_by; new.rubric_scores := old.rubric_scores;
      if old.status = 'returned' or old.resubmitted_at is not null then new.submitted_at := old.submitted_at; new.resubmitted_at := now();
      else new.submitted_at := now(); new.resubmitted_at := null; end if;
    end if;
  else
    if tg_op = 'UPDATE' and new.status = 'returned' and old.status is distinct from 'returned' then
      new.score := null; new.rubric_scores := null; new.graded_at := null; new.graded_by := null;
      return new;
    end if;
    if new.rubric_scores is not null and (tg_op = 'INSERT' or new.rubric_scores is distinct from old.rubric_scores) then
      select * into a from assignments where id = new.assignment_id;
      if a.rubric is null then raise exception 'Bài tập này không chấm theo tiêu chí' using errcode = '22023'; end if;
      new.score := coalesce(public.rubric_score(a.rubric, new.rubric_scores, a.max_score), new.score);
    end if;
    if tg_op = 'UPDATE' and new.score is distinct from old.score and new.score is not null then
      new.status := 'graded'; new.graded_at := now(); new.graded_by := coalesce(public.my_teacher_id(), new.graded_by);
    end if;
  end if;
  return new;
end $$;

-- 016 + báo khi trả lại, khi nộp lại
create or replace function public.notify_submission() returns trigger
language plpgsql security definer set search_path = public as $$
declare a assignments; p uuid;
begin
  select * into a from assignments where id = new.assignment_id;
  if tg_op = 'INSERT' or (old.status = 'returned' and new.status = 'submitted') then
    perform public.notify_user(public.teacher_profile(a.teacher_id), new.org_id, 'submission',
      case when tg_op = 'INSERT' then 'Bài nộp mới: ' else 'Nộp lại bài: ' end || a.title,
      (select count(*) from submissions where assignment_id = a.id and status <> 'returned')::text || ' bài đã nộp',
      'Chấm bài', 'teacher', a.id, true);
  elsif new.status in ('graded', 'returned') and old.status is distinct from new.status then
    for p in
      select s.profile_id from students s where s.id = new.student_id and s.profile_id is not null
      union
      select s.profile_id from student_group_members m join students s on s.id = m.student_id
       where m.group_id = new.group_id and s.profile_id is not null
    loop
      if new.status = 'graded' then
        perform public.notify_user(p, new.org_id, 'graded', 'Bài đã được chấm: ' || a.title,
          'Điểm ' || new.score || '/' || a.max_score || coalesce(' · ' || left(new.feedback, 100), ''), 'Bài tập', 'student', new.id);
      else
        perform public.notify_user(p, new.org_id, 'graded', 'Thầy cô trả bài để làm lại: ' || a.title,
          coalesce(left(new.feedback, 100), 'Em xem lại bài rồi nộp lại nhé.'), 'Bài tập', 'student', new.id);
      end if;
    end loop;
  end if;
  return null;
end $$;

-- Ai đọc được bài nộp (nội dung, điểm, nhận xét, tệp): giáo viên của lớp (được phân công, chủ nhiệm) và Ban giám hiệu.
-- Trước đây mọi nhân sự trong trường và cấp trên đọc được (013). Số liệu tổng hợp của Sở, KDI lấy qua hàm riêng nên không đổi.
create or replace function public.my_class_assignment_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.id from assignments a
   where public.is_staff() and a.org_id = public.my_org_id()
     and (public.has_role(array['principal'])
          or a.class_id in (select class_id from teaching_assignments where teacher_id = public.my_teacher_id())
          or a.class_id in (select id from classes where homeroom_teacher_id = public.my_teacher_id()))
$$;
revoke all on function public.my_class_assignment_ids() from public, anon;
grant execute on function public.my_class_assignment_ids() to authenticated;
drop policy if exists submissions_staff_read on public.submissions;
create policy submissions_staff_read on public.submissions for select to authenticated
  using (assignment_id in (select public.my_class_assignment_ids()));

-- Số bài nộp của một bài tập: chỉ là số đếm, cho nhân sự đọc được bài tập đó (Sở, KDI xem tỉ lệ nộp mà không đọc bài nộp)
create or replace function public.assignment_counts(p_assignment uuid, out submitted bigint, out graded bigint, out late bigint, out returned bigint)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where x.status <> 'returned'), count(*) filter (where x.status = 'graded'),
         count(*) filter (where x.status <> 'returned' and a.due_at is not null and x.submitted_at > a.due_at), count(*) filter (where x.status = 'returned')
    from submissions x join assignments a on a.id = x.assignment_id
   where x.assignment_id = p_assignment and public.is_staff() and public.can_access_org(a.org_id)
$$;
revoke all on function public.assignment_counts(uuid) from public, anon;
grant execute on function public.assignment_counts(uuid) to authenticated;

-- Danh sách bài tập: bài đã trả lại tính là chưa nộp; thêm mã phiếu, bản chụp, số bài đang trả lại (cột mới phải nằm cuối)
create or replace view public.assignment_overview with (security_invoker = true) as
select a.id, a.org_id, a.teacher_id, a.class_id, a.topic_id, a.lesson_id, a.title, a.kind, a.subject, a.instructions, a.max_score, a.group_mode,
  a.opens_at, a.due_at, a.status, a.created_at,
  c.name as class_name,
  case when a.group_mode then (select count(*) from student_groups g where g.class_id = a.class_id)
       else (select count(*) from students s where s.class_id = a.class_id and coalesce(s.status,'studying') = 'studying') end as target_count,
  n.submitted as submitted_count, n.graded as graded_count, n.late as late_count,
  a.topic_item_id, a.source, n.returned as returned_count
from assignments a join classes c on c.id = a.class_id cross join lateral public.assignment_counts(a.id) n;
grant select on public.assignment_overview to authenticated;

-- 022: việc chờ chấm không tính bài đang trả lại
create or replace function public.my_pending_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'stem_registrations', case when public.has_perm('stem_registrations','edit')
      then (select count(*) from stem_registrations where org_id = public.my_org_id() and status = 'pending') else 0 end,
    'borrow_requests', case when public.has_perm('stem_rooms','edit')
      then (select count(*) from borrow_requests where org_id = public.my_org_id() and status = 'pending') else 0 end,
    'warranty_tickets', case when public.has_perm('warranty','edit')
      then (select count(*) from warranty_tickets where org_id = public.my_org_id() and status in ('new','accepted','waiting_parts','processing')) else 0 end,
    'to_grade', coalesce((select count(*) from submissions s join assignments a on a.id = s.assignment_id
      where a.teacher_id = public.my_teacher_id() and s.status = 'submitted'), 0),
    'approvals', (select count(*) from public.approval_inbox()),
    'unread', (select count(*) from notifications where user_id = auth.uid() and org_id = public.my_org_id() and read_at is null)
  )
$$;

-- ===== 3. Kho tệp bài nộp: <đơn vị>/<bài tập>/<học sinh hoặc nhóm>/<tệp> =====
-- Tách khỏi "learning-files" vì kho đó cho mọi nhân sự và học sinh cùng trường đọc.
create or replace function public.submission_file_ids(p_name text) returns table (org uuid, assignment uuid, owner uuid)
language sql immutable set search_path = public as $$
  select split_part(p_name, '/', 1)::uuid, split_part(p_name, '/', 2)::uuid, split_part(p_name, '/', 3)::uuid
   where p_name ~ '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/){3}[^/]+$'
$$;

-- Học sinh: thư mục của mình / nhóm mình. Nhân sự: tệp đang nằm trong một bài nộp, chỉ giáo viên của lớp (được phân công, chủ nhiệm) và Ban giám hiệu
create or replace function public.submission_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when public.is_student() then f.owner = public.my_student_id() or f.owner in (select public.my_group_ids())
      else a.id in (select public.my_class_assignment_ids())
        and exists (select 1 from submissions s where s.assignment_id = a.id and f.owner in (s.student_id, s.group_id)
                     and s.files @> jsonb_build_array(jsonb_build_object('path', p_name))) end
      from public.submission_file_ids(p_name) f join assignments a on a.id = f.assignment and a.org_id = f.org), false)
$$;

-- Học sinh tải lên / gỡ tệp: bài đang mở của lớp mình, bài của mình (nhóm mình) chưa chấm
create or replace function public.submission_file_writable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select public.is_student() and a.status = 'open' and a.opens_at <= now() and a.class_id = public.my_class_id()
       and case when a.group_mode then f.owner in (select public.my_group_ids()) else f.owner = public.my_student_id() end
       and not exists (select 1 from submissions s where s.assignment_id = a.id and f.owner in (s.student_id, s.group_id) and s.status = 'graded')
      from public.submission_file_ids(p_name) f join assignments a on a.id = f.assignment and a.org_id = f.org), false)
$$;
revoke all on function public.submission_file_ids(text), public.submission_file_readable(text), public.submission_file_writable(text) from public, anon;
grant execute on function public.submission_file_ids(text), public.submission_file_readable(text), public.submission_file_writable(text) to authenticated;

do $st$
begin
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise notice 'Bỏ qua kho tệp: không có schema storage'; return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('submission-files', 'submission-files', false, 20971520, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  begin
    execute $p$drop policy if exists submission_files_read on storage.objects$p$;
    execute $p$create policy submission_files_read on storage.objects for select to authenticated
      using (bucket_id = 'submission-files' and public.submission_file_readable(name))$p$;
    execute $p$drop policy if exists submission_files_insert on storage.objects$p$;
    execute $p$create policy submission_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'submission-files' and public.submission_file_writable(name))$p$;
    -- Nhân sự đọc được tệp nào thì xoá được tệp đó (khi xoá cả bài tập)
    execute $p$drop policy if exists submission_files_delete on storage.objects$p$;
    execute $p$create policy submission_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'submission-files' and (public.submission_file_writable(name) or (public.is_staff() and public.submission_file_readable(name))))$p$;
  exception when insufficient_privilege then
    raise warning 'Không tạo được chính sách cho storage.objects — tạo lại bằng SQL Editor với quyền chủ bảng';
  end;
end $st$;

-- 225 + tệp phiếu đã giao
CREATE OR REPLACE FUNCTION public.learning_file_readable(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (public.is_staff() and public.learning_file_org(p_name) in (select public.my_org_tree()))
    or (public.is_student() and public.learning_file_org(p_name) = public.my_org_id())
    or exists (select 1 from library_items i where i.kind = 'material' and i.status = 'published' and i.content->>'path' = p_name
                and (public.library_visible(i.id)
                     or (public.is_student() and (i.scope = 'public'
                          or (i.scope = 'children' and i.owner_org_id in (select public.my_ancestor_orgs()))
                          or (i.scope = 'selected' and exists (select 1 from library_targets t where t.item_id = i.id and t.org_id in (select public.my_scope_orgs())))))))
    or exists (select 1 from library_item_versions v join library_items i on i.id = v.item_id
                where v.content->>'path' = p_name and public.library_visible(i.id))
    or exists (select 1 from course_lessons l where l.path = p_name and public.course_visible(l.course_id))
    or exists (select 1 from course_lessons l join library_items i on i.id = l.library_item_id
                where i.content->>'path' = p_name and i.status = 'published' and public.course_visible(l.course_id))
    -- 106: tài liệu tập huấn (nội dung của chương trình tập huấn đã phát hành), chỉ nhân sự; 222: gói KDI chỉ đơn vị đang có gói / có đợt (kể cả bản trường đang giữ)
    or (public.is_staff() and exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                where p.status in ('published', 'superseded') and u.detail->'docs' @> jsonb_build_array(jsonb_build_object('file', p_name))
                  and (not p.is_package or p.org_id is distinct from public.platform_org_id() or public.is_platform_admin()
                       or p.org_id = public.my_org_id() or p.id in (select public.my_training_program_ids())))
        )
    -- 164: tệp nội dung chủ đề của khung chương trình KDI; 184: nhân sự trường chỉ tải chủ đề thuộc gói đang dùng
    or (public.is_staff() and exists (select 1 from program_topic_items x where x.file_path = p_name) and public.topic_file_allowed(p_name))
    -- 206: ảnh sản phẩm của chủ đề, cùng quyền với nội dung chủ đề (201: KDI tất cả; trường, Sở chủ đề thuộc gói đang dùng)
    or (public.is_staff() and exists (select 1 from program_topics t where p_name = any(t.product_images) and public.topic_content_allowed(t.id)))
    -- 225: học sinh mở tệp phiếu học tập, bài giảng của chủ đề lớp mình học
    or (public.is_student() and exists (select 1 from program_topic_items x where x.file_path = p_name and x.kind in ('lecture', 'worksheet')
                and x.topic_id in (select public.my_student_topic_ids())))
    -- 231: học sinh mở tệp phiếu thầy cô đã giao cho lớp mình (kể cả khi KDI đã ban hành bản mới của chủ đề)
    or (public.is_student() and exists (select 1 from assignments a where a.class_id = public.my_class_id() and a.status <> 'draft' and a.source->>'file_path' = p_name)), false)
$function$;

-- ===== 4. Dữ liệu cá nhân (039): xuất kèm danh sách tệp nộp; xoá dữ liệu học sinh thì gỡ luôn tệp (Edge Function school-accounts xoá tệp trong kho) =====
create or replace function public.student_data_export(p_student uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.my_org_id(); s students; v jsonb;
begin
  if not (public.is_admin() or public.has_perm('students', 'edit')) then raise exception 'Không có quyền' using errcode = '42501'; end if;
  select * into s from students where id = p_student and org_id = v_org;
  if s.id is null then raise exception 'Không có học sinh này ở trường' using errcode = 'P0002'; end if;
  v := jsonb_build_object(
    'xuat_luc', now(),
    'truong', (select name from organizations where id = v_org),
    'hoc_sinh', to_jsonb(s) - 'org_id',
    'lop', (select name from classes where id = s.class_id),
    'tai_khoan', (select jsonb_build_object('ten', p.full_name, 'email', p.email, 'ten_dang_nhap', p.login) from profiles p where p.id = s.profile_id),
    'dong_y_cha_me', (select coalesce(jsonb_agg(to_jsonb(c) - 'org_id' order by c.created_at), '[]') from student_consents c where c.student_id = s.id),
    'diem_danh', (select coalesce(jsonb_agg(jsonb_build_object('ngay', t.session_date, 'mon', t.subject, 'trang_thai', a.status, 'ghi_chu', a.note) order by t.session_date), '[]')
                    from lesson_attendance a join teaching_sessions t on t.id = a.session_id where a.student_id = s.id),
    'bai_nop', (select coalesce(jsonb_agg(jsonb_build_object('bai', g.title, 'nop_luc', x.submitted_at, 'noi_dung', x.content, 'tep', x.attachment_url, 'tep_nop', x.files, 'diem', x.score) order by x.submitted_at), '[]')
                  from submissions x join assignments g on g.id = x.assignment_id where x.student_id = s.id),
    'tu_hoc', (select coalesce(jsonb_agg(jsonb_build_object('bai', i.title, 'diem', p.score, 'diem_cao_nhat', p.best_score, 'so_lan', p.attempts, 'hoan_thanh', p.completed_at) order by p.started_at), '[]')
                 from self_study_progress p join self_study_items i on i.id = p.item_id where p.student_id = s.id),
    'tien_do_bai_hoc', (select coalesce(jsonb_agg(to_jsonb(l) - 'org_id'), '[]') from lesson_progress l where l.student_id = s.id),
    'tham_gia_tiet_truc_tuyen', (select count(*) from class_session_attendance c where c.student_id = s.id));
  insert into audit_log (actor, org_id, entity, entity_id, action, summary, detail)
    values (auth.uid(), v_org, 'students', s.id::text, 'update', 'Xuất dữ liệu cá nhân học sinh ' || coalesce(s.student_code, s.id::text), null);
  return v;
end $$;
create or replace function public.student_erase(p_student uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.my_org_id(); s students; v_pid uuid; v_other boolean;
begin
  if not public.is_admin() then raise exception 'Chỉ quản trị trường (Hiệu trưởng, QTV) được xoá dữ liệu học sinh' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Cần ghi lý do xoá' using errcode = '22023'; end if;
  select * into s from students where id = p_student and org_id = v_org;
  if s.id is null then raise exception 'Không có học sinh này ở trường' using errcode = 'P0002'; end if;
  if s.status = 'erased' then raise exception 'Dữ liệu học sinh này đã được xoá' using errcode = '22023'; end if;
  v_pid := s.profile_id;
  update submissions set content = null, attachment_url = null, files = '[]' where student_id = s.id;
  update self_study_progress set answers = null where student_id = s.id;
  delete from student_consents where student_id = s.id;
  delete from student_group_members where student_id = s.id;
  delete from invitations where student_id = s.id;
  update students set full_name = 'Học sinh đã xoá dữ liệu', student_code = null, profile_id = null, status = 'erased' where id = s.id;
  if v_pid is not null then
    delete from memberships where user_id = v_pid and org_id = v_org;
    v_other := exists (select 1 from memberships where user_id = v_pid);
    if not v_other then
      perform set_config('app.login_admin', 'on', true);
      update profiles set full_name = 'Tài khoản đã xoá', email = null, phone = null, login = null, org_id = null,
             locked_at = now(), locked_reason = 'Đã xoá dữ liệu cá nhân' where id = v_pid;
      perform set_config('app.login_admin', '', true);
    end if;
  end if;
  insert into audit_log (actor, org_id, entity, entity_id, action, summary, detail)
    values (auth.uid(), v_org, 'students', s.id::text, 'delete', 'Xoá dữ liệu cá nhân học sinh ' || coalesce(s.student_code, s.id::text),
            jsonb_build_object('reason', p_reason, 'account', v_pid is not null));
  return case when v_pid is not null and not v_other then v_pid end;
end $$;

notify pgrst, 'reload schema';
