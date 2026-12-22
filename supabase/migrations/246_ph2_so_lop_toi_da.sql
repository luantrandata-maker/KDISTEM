-- 246 (21/12/2026, trước đặt số 243; đổi số vì 244 đã chạy trên Supabase trước, supabase db push không chạy file số nhỏ hơn): Phân hệ 2 · Số lớp tối đa một giáo viên dạy, theo loại chương trình × cấp học (chốt 21/12).
--  • KDI đặt mặc định (dòng của đơn vị KDI), trường sửa được cho trường mình (dòng của trường). Không có dòng nào thì dùng 6.
--  • Màn Đáp ứng chương trình dùng số này tính Cần = ceil(số lớp / số lớp tối đa), Đạt, Thiếu.
create table if not exists training_class_load (
  org_id uuid not null references organizations(id) on delete cascade,
  ct_code text not null,
  level text not null default '',
  max_classes int not null check (max_classes between 1 and 40),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (org_id, ct_code, level)
);
alter table training_class_load enable row level security;

drop policy if exists training_class_load_read on training_class_load;
create policy training_class_load_read on training_class_load for select to authenticated using (public.is_staff() or public.is_platform_admin());

-- Ghi: KDI ghi dòng của KDI; trường ghi dòng của trường mình (quyền đào tạo như các màn đào tạo khác)
create or replace function public.training_class_load_can(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.training_can_write(p_org)
    and exists (select 1 from organizations o where o.id = p_org and (o.is_platform or o.type = 'school')), false)
$$;
revoke all on function public.training_class_load_can(uuid) from public, anon;
grant execute on function public.training_class_load_can(uuid) to authenticated;

drop policy if exists training_class_load_write on training_class_load;
create policy training_class_load_write on training_class_load for all to authenticated
  using (public.training_class_load_can(org_id)) with check (public.training_class_load_can(org_id));

create or replace function public.training_class_load_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists training_class_load_touch on training_class_load;
create trigger training_class_load_touch before insert or update on training_class_load
  for each row execute function public.training_class_load_touch();

grant select, insert, update, delete on training_class_load to authenticated;
notify pgrst, 'reload schema';
