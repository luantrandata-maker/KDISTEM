-- 264 (24/12/2026): Ngân hàng câu hỏi · đính kèm cho câu hỏi (chốt 24/12): tệp (ảnh, PDF, video, tệp khác ≤ 20 MB) hoặc link
-- (YouTube, H5P, Wordwall…), tối đa 3 mỗi câu; chỉ cho câu hỏi, chưa cho từng đáp án. Dùng chung PH1 (đề luyện, bài kiểm tra
-- của chủ đề) và PH2 (bài test, đề cuối khoá, đề luyện nhà giáo) vì cùng một ngân hàng câu hỏi.
-- • question_bank.attachments: [{type:'file', path, name, size, mime} | {type:'link', url, title}]
-- • Kho riêng tư "question-files", đường dẫn <org_id>/<ngẫu nhiên>-<tên tệp>. Tải lên / xoá: cán bộ của đơn vị (cây Sở › Trường) hoặc KDI.
--   Mở tệp: người đăng nhập, khi tệp đang gắn với một câu hỏi (tên tệp ngẫu nhiên, chỉ lộ ra qua đề người đó được làm / soạn).
-- • question_attachments(ids): đính kèm của các câu đang làm / đang xem; các hàm tạo đề (exam_paper…) giữ nguyên.
-- Chạy lại nhiều lần được.

alter table public.question_bank add column if not exists attachments jsonb not null default '[]';
do $$ begin
  alter table public.question_bank add constraint question_bank_attachments_max check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 3);
exception when duplicate_object then null; end $$;

create or replace function public.question_file_writable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    public.is_platform_admin() or (public.is_staff() and split_part(p_name, '/', 1)::uuid in (select public.my_org_tree()))
  else false end
$$;
create or replace function public.question_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.question_file_writable(p_name)
      or exists (select 1 from question_bank q where q.attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
$$;
revoke all on function public.question_file_writable(text), public.question_file_readable(text) from public, anon;
grant execute on function public.question_file_writable(text), public.question_file_readable(text) to authenticated;

create or replace function public.question_attachments(p_ids uuid[]) returns table (id uuid, attachments jsonb)
language sql stable security definer set search_path = public as $$
  select q.id, q.attachments from question_bank q
   where q.id = any(p_ids) and jsonb_array_length(q.attachments) > 0 and auth.uid() is not null
$$;
revoke all on function public.question_attachments(uuid[]) from public, anon;
grant execute on function public.question_attachments(uuid[]) to authenticated;

do $st$ begin
  insert into storage.buckets (id, name, public, file_size_limit)
    values ('question-files', 'question-files', false, 20971520)
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
  begin
    execute $p$drop policy if exists question_files_read on storage.objects$p$;
    execute $p$create policy question_files_read on storage.objects for select to authenticated
      using (bucket_id = 'question-files' and public.question_file_readable(name))$p$;
    execute $p$drop policy if exists question_files_insert on storage.objects$p$;
    execute $p$create policy question_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'question-files' and public.question_file_writable(name))$p$;
    execute $p$drop policy if exists question_files_delete on storage.objects$p$;
    execute $p$create policy question_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'question-files' and public.question_file_writable(name))$p$;
  exception when insufficient_privilege then
    raise warning 'Không tạo được chính sách cho storage.objects — tạo lại bằng SQL Editor với quyền chủ bảng';
  end;
end $st$;
