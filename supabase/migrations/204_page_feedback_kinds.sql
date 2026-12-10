-- 204: Góp ý có 2 loại (chốt 10/12/2026), mở rộng 203.
-- • kind 'ui'    = Góp ý giao diện, từ ngữ: gắn chỗ trên màn; nếu là sửa chữ thì có old_text (chữ hiện tại) → new_text (sửa thành), reason (lý do).
-- • kind 'other' = Góp ý khác: góp ý chung, không gắn chỗ; có title, body và tối đa 3 ảnh (bucket riêng "feedback-images").
-- • Xem góp ý của mọi người: người cùng đơn vị thấy góp ý của nhau (để khỏi góp trùng); KDI thấy tất cả.
-- • Cần chạy sau 203.

alter table page_feedback add column if not exists kind text not null default 'ui';
alter table page_feedback drop constraint if exists page_feedback_kind_check;
alter table page_feedback add constraint page_feedback_kind_check check (kind in ('ui','other'));
alter table page_feedback add column if not exists old_text text;
alter table page_feedback add column if not exists new_text text;
alter table page_feedback add column if not exists reason text;
alter table page_feedback add column if not exists title text;
alter table page_feedback add column if not exists images text[] not null default '{}';
alter table page_feedback drop constraint if exists page_feedback_images_check;
alter table page_feedback add constraint page_feedback_images_check check (coalesce(array_length(images, 1), 0) <= 3);
alter table page_feedback drop constraint if exists page_feedback_other_title;
alter table page_feedback add constraint page_feedback_other_title check (kind <> 'other' or length(btrim(coalesce(title, ''))) > 0);
comment on column page_feedback.kind is '204: ui = giao diện, từ ngữ (gắn chỗ); other = góp ý khác (chung, kèm ảnh)';

-- Người cùng đơn vị xem được góp ý của nhau
drop policy if exists page_feedback_read on page_feedback;
create policy page_feedback_read on page_feedback for select to authenticated
  using (author = auth.uid() or (select public.is_platform_admin()) or (org_id is not null and org_id = public.my_org_id()));

-- Danh sách góp ý kèm tên người gửi, đơn vị: người dùng thấy của đơn vị mình, KDI thấy tất cả
drop function if exists public.page_feedback_feed();
create or replace function public.page_feedback_feed() returns table (
  id uuid, no int, kind text, org_id uuid, org_name text, author uuid, author_name text, portal text, page text, page_label text, context text, target text,
  locator jsonb, body text, title text, old_text text, new_text text, reason text, images text[], acting_role text, status text, reply text, replied_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select f.id, f.no, f.kind, f.org_id, o.name, f.author, coalesce(p.full_name, p.email), f.portal, f.page, f.page_label, f.context, f.target,
         f.locator, f.body, f.title, f.old_text, f.new_text, f.reason, f.images, f.acting_role, f.status, f.reply, f.replied_at, f.created_at
    from page_feedback f left join organizations o on o.id = f.org_id left join profiles p on p.id = f.author
   where f.author = auth.uid() or public.is_platform_admin() or (f.org_id is not null and f.org_id = public.my_org_id())
   order by f.created_at desc
   limit 2000
$$;
revoke all on function public.page_feedback_feed() from public, anon;
grant execute on function public.page_feedback_feed() to authenticated;

-- Người gửi không đổi loại / chữ sửa sau khi KDI đã tiếp nhận (bổ sung luật của 203)
create or replace function public.page_feedback_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_kdi boolean := public.is_platform_admin();
begin
  if tg_op = 'INSERT' then
    new.author := auth.uid(); new.created_at := now(); new.status := 'new'; new.reply := null; new.replied_by := null; new.replied_at := null;
    if new.org_id is null then new.org_id := public.my_org_id(); end if;
    if (select count(*) from page_feedback where author = auth.uid() and created_at > now() - interval '10 minutes') >= 30 then
      raise exception 'Bạn vừa gửi nhiều góp ý, vui lòng chờ một lát' using errcode = '22023';
    end if;
  else
    if not v_kdi and current_setting('role', true) = 'authenticated' then
      if (new.status, new.reply, new.replied_by, new.replied_at, new.author, new.org_id, new.portal, new.page, new.locator, new.no, new.kind)
         is distinct from (old.status, old.reply, old.replied_by, old.replied_at, old.author, old.org_id, old.portal, old.page, old.locator, old.no, old.kind)
         or old.status <> 'new' then
        raise exception 'Chỉ KDI cập nhật được góp ý đã tiếp nhận' using errcode = '42501';
      end if;
    end if;
    if new.reply is distinct from old.reply then
      new.replied_by := auth.uid(); new.replied_at := now();
      if new.status = 'new' and new.reply is not null then new.status := 'in_progress'; end if;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

-- Thông báo góp ý mới cho KDI: ghi rõ loại
create or replace function public.page_feedback_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_platform_org uuid := (select id from organizations where is_platform limit 1);
begin
  if tg_op = 'INSERT' then
    insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
      select v_platform_org, m.user_id, 'feedback',
             'Góp ý mới #' || new.no || ' · ' || case when new.kind = 'other' then coalesce(new.title, 'Góp ý khác') else coalesce(new.page_label, new.page) end,
             left(case when new.old_text is not null then new.old_text || ' → ' || coalesce(new.new_text, '') else new.body end, 200), 'Vấn đề & phản hồi', 'platform', new.id
        from memberships m join roles r on r.id = m.role_id
       where r.key = 'platform_admin' and r.org_id is null and m.org_id = v_platform_org and m.user_id is distinct from new.author;
    return null;
  end if;
  if new.author is not null and new.author is distinct from auth.uid()
     and (new.reply is distinct from old.reply or new.status is distinct from old.status) then
    insert into notifications (org_id, user_id, kind, title, body, page, ref_id)
      values (new.org_id, new.author, 'feedback',
              case when new.reply is distinct from old.reply then 'KDI đã trả lời góp ý #' || new.no
                   else 'Góp ý #' || new.no || ': ' || case new.status when 'done' then 'Đã xong' when 'in_progress' then 'Đang xử lý' else 'Mới' end end,
              left(coalesce(new.reply, new.body), 200), 'Góp ý của tôi', new.id);
  end if;
  return null;
end $$;

-- Ảnh góp ý: bucket riêng, không công khai (xem qua liên kết có hạn). Đường dẫn <id người gửi>/<mã ngẫu nhiên>.<đuôi>
do $st$
begin
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise notice 'Bỏ qua kho ảnh góp ý: không có schema storage'; return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('feedback-images', 'feedback-images', false, 3145728, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  begin
    execute $p$drop policy if exists feedback_images_insert on storage.objects$p$;
    execute $p$create policy feedback_images_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'feedback-images' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$drop policy if exists feedback_images_read on storage.objects$p$;
    execute $p$create policy feedback_images_read on storage.objects for select to authenticated
      using (bucket_id = 'feedback-images')$p$;
    execute $p$drop policy if exists feedback_images_delete on storage.objects$p$;
    execute $p$create policy feedback_images_delete on storage.objects for delete to authenticated
      using (bucket_id = 'feedback-images' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_platform_admin()))$p$;
  exception when insufficient_privilege then
    raise warning 'Không tạo được chính sách cho storage.objects — tạo lại bằng SQL Editor với quyền chủ bảng';
  end;
end $st$;
