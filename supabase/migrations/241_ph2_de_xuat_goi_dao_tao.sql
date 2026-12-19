-- 241 (19/12/2026): Đề xuất mua gói chọn được cả gói đào tạo (phân hệ 2).
--  • package_orders.kind: 'stem' (như cũ) | 'training'; training_program_id: gói đào tạo của KDI trường / Sở muốn mua.
--    Với gói đào tạo, quantity = số giáo viên dự kiến; tier / programs / grades bỏ trống.
--  • training_package_catalog(): gói đào tạo KDI đang ban hành (is_package, status published) cho trường / Sở chọn khi lập đề xuất,
--    kể cả gói trường chưa được gán (RLS training_programs không cho đọc). Chỉ trả thông tin giới thiệu.
--  • Quy trình duyệt, KDI xử lý đơn (fulfillment) dùng chung như gói STEM.
alter table package_orders add column if not exists kind text not null default 'stem';
alter table package_orders drop constraint if exists package_orders_kind_check;
alter table package_orders add constraint package_orders_kind_check check (kind in ('stem', 'training'));
alter table package_orders add column if not exists training_program_id uuid references training_programs(id) on delete set null;

create or replace function public.training_package_catalog() returns table (
  id uuid, code text, title text, ct_codes text[], levels text[], mode text, description text, version_no int, modules int, hours numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.code, p.title, p.ct_codes, p.levels, p.mode, p.description, p.version_no,
         (select count(*)::int from training_program_units u where u.program_id = p.id and u.parent_id is null),
         (select coalesce(sum(u.hours), 0) from training_program_units u where u.program_id = p.id and u.parent_id is not null)
    from training_programs p
   where p.is_package and p.status = 'published' and p.org_id = public.platform_org_id() and public.is_staff()
   order by p.title
$$;
revoke all on function public.training_package_catalog() from public, anon;
grant execute on function public.training_package_catalog() to authenticated;
notify pgrst, 'reload schema';
