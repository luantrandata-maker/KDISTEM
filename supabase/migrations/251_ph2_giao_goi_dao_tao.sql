-- 251 (22/12/2026): Phân hệ 2 · KDI bấm "Đã giao" ở đơn gói đào tạo thì gói tự gán cho trường (chốt 22/12).
-- • platform_deliver_training_order: gán gói đào tạo của đơn cho trường đặt (school_training_assign, 237: từ năm học, số năm, số giáo viên
--   theo hợp đồng = số lượng của đơn nếu không nhập, số hợp đồng, ngày kích hoạt), ghi đơn Đã giao, báo trường, ghi nhật ký.
--   Trường đang có gói đó: giữ thời hạn dài hơn, cộng thêm số giáo viên (không giới hạn thì giữ không giới hạn).
-- • platform_fulfill_order (025) không giao được đơn gói đào tạo nữa (trước đây đòi chọn gói STEM).
-- Chạy lại nhiều lần được.

create or replace function public.platform_fulfill_order(p_order uuid, p_fulfillment text, p_catalog uuid default null,
  p_note text default null, p_value numeric default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare o package_orders; v_cat uuid; v_pkg uuid; v_label text;
begin
  perform public.require_platform();
  select * into o from package_orders where id = p_order for update;
  if o.id is null then raise exception 'Không tìm thấy đơn' using errcode = 'P0002'; end if;
  -- 251: đơn gói đào tạo giao bằng platform_deliver_training_order (gán gói cho trường)
  if coalesce(o.kind, 'stem') = 'training' and p_fulfillment = 'delivered' then
    raise exception 'Đơn gói đào tạo: bấm "Đã giao (gán gói đào tạo cho trường)"' using errcode = '23514';
  end if;
  if coalesce(o.kind, 'stem') = 'training' then p_catalog := null; end if;
  if p_fulfillment not in ('confirmed','delivering','delivered','cancelled') then raise exception 'Trạng thái không hợp lệ' using errcode = '23514'; end if;
  if o.status <> 'approved' and p_fulfillment <> 'cancelled' then raise exception 'Đơn chưa được duyệt theo quy trình của khách hàng' using errcode = '23514'; end if;
  if o.delivered_package_id is not null and p_fulfillment <> 'delivered' then raise exception 'Đơn đã giao, không đổi trạng thái được' using errcode = '23514'; end if;
  v_cat := coalesce(p_catalog, o.catalog_package_id);
  if v_cat is not null and not exists (select 1 from stem_packages where id = v_cat and org_id = public.platform_org_id()) then
    raise exception 'Gói không thuộc danh mục KDI' using errcode = '23514';
  end if;
  v_pkg := o.delivered_package_id;
  if p_fulfillment = 'delivered' and v_pkg is null then
    if v_cat is null then raise exception 'Chọn gói trong danh mục để giao' using errcode = '23514'; end if;
    v_pkg := public.copy_stem_package(v_cat, o.org_id, null, 'DH-' || left(o.id::text, 8));
  end if;
  update package_orders set fulfillment = p_fulfillment, catalog_package_id = v_cat,
         kdi_note = coalesce(nullif(trim(p_note), ''), kdi_note), quoted_value = coalesce(p_value, quoted_value),
         delivered_at = case when p_fulfillment = 'delivered' then coalesce(delivered_at, now()) else delivered_at end,
         delivered_package_id = v_pkg
   where id = o.id;
  v_label := case p_fulfillment when 'confirmed' then 'KDI đã xác nhận' when 'delivering' then 'KDI đang giao' when 'delivered' then 'KDI đã giao gói' else 'KDI huỷ đơn' end;
  if o.created_by is not null then
    insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
      values (o.org_id, o.created_by, 'package_order', v_label || ': ' || o.name, nullif(trim(p_note), ''),
              case when p_fulfillment = 'delivered' then 'Gói STEM' else 'Đề xuất mua gói' end, 'school_admin', o.id);
  end if;
  insert into audit_log (actor, org_id, entity, entity_id, action, summary, detail)
    values (auth.uid(), o.org_id, 'package_orders', o.id::text, 'update',
            v_label || ': ' || o.name || ' · ' || coalesce((select name from organizations where id = o.org_id), '?'),
            jsonb_build_object('fulfillment', p_fulfillment, 'catalog_package_id', v_cat, 'delivered_package_id', v_pkg));
  return v_pkg;
end $$;

create or replace function public.platform_deliver_training_order(p_order uuid, p_from text, p_years int default 1, p_seats int default null,
  p_contract text default null, p_activate date default null, p_note text default null, p_value numeric default null) returns int
language plpgsql security definer set search_path = public as $$
declare o package_orders; v_fam uuid; v_title text; v_from text := p_from; v_to text; y int; cur school_training_packages; v_seats int;
begin
  perform public.require_platform();
  select * into o from package_orders where id = p_order for update;
  if o.id is null then raise exception 'Không tìm thấy đơn' using errcode = 'P0002'; end if;
  if coalesce(o.kind, 'stem') <> 'training' then raise exception 'Đơn này không phải gói đào tạo' using errcode = '23514'; end if;
  if o.status <> 'approved' then raise exception 'Đơn chưa được duyệt theo quy trình của khách hàng' using errcode = '23514'; end if;
  if o.fulfillment in ('delivered', 'cancelled') then raise exception 'Đơn đã giao hoặc đã huỷ' using errcode = '23514'; end if;
  select family_id, title into v_fam, v_title from training_programs where id = o.training_program_id;
  if v_fam is null then raise exception 'Đơn chưa có gói đào tạo' using errcode = '23514'; end if;
  if p_from is null or p_from !~ '^\d{4}-\d{4}$' or coalesce(p_years, 0) not between 1 and 10 then raise exception 'Thời hạn không hợp lệ' using errcode = '22023'; end if;
  y := split_part(p_from, '-', 1)::int + p_years - 1;
  v_to := y || '-' || (y + 1);
  v_seats := coalesce(p_seats, o.quantity);
  -- Trường đang có gói này (còn dùng): không rút ngắn thời hạn, cộng thêm số giáo viên, giữ số hợp đồng / ngày kích hoạt cũ nếu không nhập
  select * into cur from school_training_packages where org_id = o.org_id and family_id = v_fam and stop_reason is null and to_year is not null;
  if cur.id is not null then
    v_from := least(cur.from_year, p_from); v_to := greatest(cur.to_year, v_to);
    v_seats := case when cur.seats is null then null else cur.seats + v_seats end;
    p_contract := coalesce(nullif(btrim(coalesce(p_contract, '')), ''), cur.contract_no);
    p_activate := coalesce(p_activate, cur.activated_on);
  end if;
  perform public.school_training_assign(v_fam, array[o.org_id], v_from, v_to, 'Đề xuất mua gói: ' || o.name, p_contract, p_activate, v_seats);
  update package_orders set fulfillment = 'delivered', delivered_at = coalesce(delivered_at, now()),
         kdi_note = coalesce(nullif(trim(p_note), ''), kdi_note), quoted_value = coalesce(p_value, quoted_value)
   where id = o.id;
  if o.created_by is not null then
    insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
      values (o.org_id, o.created_by, 'package_order', 'KDI đã giao gói đào tạo: ' || coalesce(v_title, o.name),
              'Thời hạn ' || replace(v_from, '-', '–') || case when v_to <> v_from then ' → ' || replace(v_to, '-', '–') else '' end
                || coalesce('. ' || nullif(trim(p_note), ''), ''),
              'Chương trình đào tạo', 'school_admin', o.id);
  end if;
  insert into audit_log (actor, org_id, entity, entity_id, action, summary, detail)
    values (auth.uid(), o.org_id, 'package_orders', o.id::text, 'update',
            'KDI đã giao gói đào tạo: ' || o.name || ' · ' || coalesce((select name from organizations where id = o.org_id), '?'),
            jsonb_build_object('fulfillment', 'delivered', 'family_id', v_fam, 'from', v_from, 'to', v_to, 'seats', v_seats));
  return 1;
end $$;
revoke all on function public.platform_deliver_training_order(uuid, text, int, int, text, date, text, numeric) from public, anon;
grant execute on function public.platform_deliver_training_order(uuid, text, int, int, text, date, text, numeric) to authenticated;
