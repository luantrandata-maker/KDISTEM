-- 213: Báo cáo đào tạo Phân hệ 2 (chốt 12/12/2026, PR5). Một dòng mỗi đợt × trường, gộp cả hai cách ghi nhận:
--   • danh sách (`list`): số GV = số GV có tên, Đạt / Chưa đạt theo training_results, chứng nhận = đã cấp
--   • số lượng (`count`): số GV = training_plan_orgs.headcount, Đạt = chứng nhận = cert_count (nhập ở kết quả số lượng)
-- Thêm gói của đợt (gói đào tạo đầu tiên theo thứ tự, gom theo họ phiên bản), tỉnh, cấp của trường để lọc / phân bố.
-- Phạm vi người xem như training_monitor (088): KDI tất cả; Sở / Phòng trường trực thuộc; trường trường mình.

create or replace function public.training_report_ph2(p_year text default null)
returns table (plan_id uuid, plan_code text, plan_name text, year_name text, term text, starts_on date, ends_on date, closed boolean,
               org_id uuid, org_name text, level text, province text, record_mode text, result_source text,
               pkg_id uuid, pkg_title text, programs text, quota int, enrolled int, passed int, failed int, certs int, att_pct numeric, hours numeric)
language sql stable security definer set search_path = public as $$
  select m.plan_id, m.plan_code, m.plan_name, m.year_name, p.term, m.starts_on, m.ends_on, p.closed_at is not null,
         m.org_id, m.org_name, og.level, pv.name,
         coalesce(o.record_mode, p.record_mode), p.result_source,
         pk.fam, pk.title,
         (select string_agg(g.title, ' · ' order by i.seq) from training_plan_items i join training_programs g on g.id = i.program_id where i.plan_id = p.id),
         m.quota,
         case when coalesce(o.record_mode, p.record_mode) = 'count' then coalesce(o.headcount, 0) else m.enrolled end,
         case when coalesce(o.record_mode, p.record_mode) = 'count' then coalesce(o.cert_count, 0) else m.passed end,
         case when coalesce(o.record_mode, p.record_mode) = 'count' then 0 else m.failed end,
         case when coalesce(o.record_mode, p.record_mode) = 'count' then coalesce(o.cert_count, 0) else m.certs end,
         case when coalesce(o.record_mode, p.record_mode) = 'count' then null else m.att_pct end,
         -- Giờ bồi dưỡng: số giờ của đợt × số GV
         coalesce(p.hours, 0)::numeric * case when coalesce(o.record_mode, p.record_mode) = 'count' then coalesce(o.headcount, 0) else m.enrolled end
    from public.training_monitor(p_year) m
    join training_plans p on p.id = m.plan_id
    join training_plan_orgs o on o.plan_id = m.plan_id and o.org_id = m.org_id
    join organizations og on og.id = m.org_id
    left join organizations pv on pv.id = public.org_ancestor_of_type(m.org_id, 'province')
    left join lateral (select coalesce(g.family_id, g.id) fam, g.title from training_plan_items i join training_programs g on g.id = i.program_id
                        where i.plan_id = p.id and g.is_package order by i.seq limit 1) pk on true
$$;
revoke all on function public.training_report_ph2(text) from public, anon;
grant execute on function public.training_report_ph2(text) to authenticated;
