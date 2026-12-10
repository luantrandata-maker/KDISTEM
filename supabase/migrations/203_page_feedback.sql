-- 203: Góp ý ngay trên trang (chốt 10/12/2026).
-- • Người dùng bấm nút "Góp ý" (cạnh nút Trợ giúp), bấm vào chỗ muốn góp ý trên màn, gõ nội dung. Lưu màn, chỗ (đường dẫn phần tử + nhãn),
--   người gửi, vai trò đang xem (vd Ban giám hiệu · Trường X), thời điểm.
-- • Người gửi xem lại ở Trợ giúp › Góp ý của tôi; KDI xem tất cả ở Vận hành KDI › Vấn đề & phản hồi › Góp ý trang thử,
--   đổi trạng thái Mới → Đang xử lý → Đã xong và trả lời. KDI trả lời / đổi trạng thái → chuông báo cho người gửi (giống phiếu hỗ trợ, 024).
-- • Cần chạy sau 202.

create sequence if not exists page_feedback_seq;
create table if not exists page_feedback (
  id uuid primary key default gen_random_uuid(),
  no int not null default nextval('page_feedback_seq'),
  org_id uuid references organizations(id) on delete set null default public.my_org_id(),
  author uuid references profiles(id) on delete set null default auth.uid(),
  portal text not null,                    -- giao diện lúc gửi (school_admin, teacher, platform…)
  page text not null,                      -- mục menu (khoá trang) để mở lại đúng màn
  page_label text,                         -- tên màn đang hiện cho người dùng
  context text,                            -- tiêu đề trang con đang mở (vd "Khối 6 · Trường THCS An Nhơn")
  target text,                             -- nhãn chỗ góp ý (vd dòng "Tuần 1–2 · Thử thách trứng rơi")
  locator jsonb not null default '{}',     -- { path, tag, text, rx, ry, vx, vy } để đặt lại ghim
  body text not null check (length(btrim(body)) between 1 and 4000),
  acting_role text,                        -- vai trò đang xem khi gửi
  status text not null default 'new' check (status in ('new','in_progress','done')),
  reply text,
  replied_by uuid references profiles(id) on delete set null,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists page_feedback_author_idx on page_feedback (author, created_at desc);
create index if not exists page_feedback_page_idx on page_feedback (portal, page);

-- Người gửi chỉ sửa nội dung khi còn Mới; trạng thái / trả lời chỉ KDI đổi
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
      if (new.status, new.reply, new.replied_by, new.replied_at, new.author, new.org_id, new.portal, new.page, new.locator, new.no)
         is distinct from (old.status, old.reply, old.replied_by, old.replied_at, old.author, old.org_id, old.portal, old.page, old.locator, old.no)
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
drop trigger if exists page_feedback_before on page_feedback;
create trigger page_feedback_before before insert or update on page_feedback for each row execute function public.page_feedback_before();

-- Thông báo: góp ý mới → quản trị KDI; KDI trả lời / đổi trạng thái → người gửi (bấm mở Trợ giúp › Góp ý của tôi)
create or replace function public.page_feedback_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_platform_org uuid := (select id from organizations where is_platform limit 1);
begin
  if tg_op = 'INSERT' then
    insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
      select v_platform_org, m.user_id, 'feedback', 'Góp ý mới #' || new.no || ' · ' || coalesce(new.page_label, new.page),
             left(new.body, 200), 'Vấn đề & phản hồi', 'platform', new.id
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
drop trigger if exists page_feedback_notify on page_feedback;
create trigger page_feedback_notify after insert or update on page_feedback for each row execute function public.page_feedback_notify();

alter table page_feedback enable row level security;
drop policy if exists page_feedback_read on page_feedback;
create policy page_feedback_read on page_feedback for select to authenticated
  using (author = auth.uid() or (select public.is_platform_admin()));
drop policy if exists page_feedback_insert on page_feedback;
create policy page_feedback_insert on page_feedback for insert to authenticated with check (auth.uid() is not null);
drop policy if exists page_feedback_update on page_feedback;
create policy page_feedback_update on page_feedback for update to authenticated
  using (author = auth.uid() or (select public.is_platform_admin()))
  with check (author = auth.uid() or (select public.is_platform_admin()));
drop policy if exists page_feedback_delete on page_feedback;
create policy page_feedback_delete on page_feedback for delete to authenticated
  using ((author = auth.uid() and status = 'new') or (select public.is_platform_admin()));

-- Tên người gửi / đơn vị cho bảng của KDI (profiles có thể bị RLS chặn theo đơn vị)
create or replace function public.page_feedback_list() returns table (
  id uuid, no int, org_id uuid, org_name text, author uuid, author_name text, portal text, page text, page_label text, context text, target text,
  locator jsonb, body text, acting_role text, status text, reply text, replied_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select f.id, f.no, f.org_id, o.name, f.author, coalesce(p.full_name, p.email), f.portal, f.page, f.page_label, f.context, f.target,
         f.locator, f.body, f.acting_role, f.status, f.reply, f.replied_at, f.created_at
    from page_feedback f left join organizations o on o.id = f.org_id left join profiles p on p.id = f.author
   where public.is_platform_admin()
   order by f.created_at desc
$$;
revoke all on function public.page_feedback_list() from public, anon;
grant execute on function public.page_feedback_list() to authenticated;
