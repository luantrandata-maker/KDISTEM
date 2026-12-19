-- 238 (18–19/12/2026): Báo cáo đào tạo › Tổng hợp thêm cách xem theo Đơn vị quản lý, Xã / phường và mức hài lòng.
--  • training_report_ph2 trả thêm ward (organizations.ward của trường), parent_name (đơn vị quản lý trực tiếp: Sở / Phòng), fb_n (số phiếu đánh giá sau khoá, 114), fb_overall (điểm hài lòng chung TB),
--    fb_avg (TB 6 tiêu chí: nội dung, phương pháp, tổ chức, học liệu, khả năng áp dụng, hài lòng chung). Thang 1–5.
--  • Đổi kiểu trả về nên phải xoá hàm cũ rồi tạo lại. Phạm vi như cũ (training_monitor).
drop function if exists public.training_report_ph2(text);
create or replace function public.training_report_ph2(p_year text default null)
returns table (plan_id uuid, plan_code text, plan_name text, year_name text, term text, starts_on date, ends_on date, closed boolean,
               org_id uuid, org_name text, level text, province text, ward text, parent_name text, record_mode text, result_source text,
               pkg_id uuid, pkg_title text, programs text, quota int, enrolled int, passed int, failed int, certs int, att_pct numeric, hours numeric, fb_n int, fb_overall numeric, fb_avg numeric)
language sql stable security definer set search_path = public as $$
  select m.plan_id, m.plan_code, m.plan_name, m.year_name, p.term, m.starts_on, m.ends_on, p.closed_at is not null,
         m.org_id, m.org_name, og.level, pv.name, nullif(trim(og.ward), ''), pa.name,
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
         coalesce(p.hours, 0)::numeric * case when coalesce(o.record_mode, p.record_mode) = 'count' then coalesce(o.headcount, 0) else m.enrolled end,
         -- Hài lòng (238): phiếu đánh giá sau khoá (114) của giáo viên trường này trong đợt, thang 1–5
         coalesce(fb.n, 0), fb.overall, fb.avg
    from public.training_monitor(p_year) m
    join training_plans p on p.id = m.plan_id
    join training_plan_orgs o on o.plan_id = m.plan_id and o.org_id = m.org_id
    join organizations og on og.id = m.org_id
    left join organizations pv on pv.id = public.org_ancestor_of_type(m.org_id, 'province')
    left join organizations pa on pa.id = og.parent_id and pa.type in ('department', 'district')
    left join lateral (select coalesce(g.family_id, g.id) fam, g.title from training_plan_items i join training_programs g on g.id = i.program_id
                        where i.plan_id = p.id and g.is_package order by i.seq limit 1) pk on true
    left join lateral (select count(*)::int n, round(avg(f.overall)::numeric, 2) overall,
                              round(avg((f.content + f.method + f.organize + f.materials + f.applicable + f.overall) / 6.0)::numeric, 2) avg
                         from training_feedback f where f.plan_id = m.plan_id and f.org_id = m.org_id) fb on true
$$;
revoke all on function public.training_report_ph2(text) from public, anon;
grant execute on function public.training_report_ph2(text) to authenticated;
notify pgrst, 'reload schema';
