-- 254 (22/12/2026): Phân hệ 1 · ngày thứ Hai tuần 1 của nhiều trường trong một lần gọi (chốt 22/12, rà soát điểm nghẽn).
-- Trước đây Tổng quan KDI, Sở › Học liệu gọi curriculum_calendar cho từng trường (100 trường = 100 lần) chỉ để lấy tuần 1.
-- Cùng cách tính với curriculum_calendar (095): lịch riêng của trường, chưa có thì lịch chung KDI; tuần 1 là thứ Hai của tuần
-- chứa ngày khai giảng (rơi vào thứ Bảy, Chủ nhật thì sang thứ Hai sau). Chạy lại nhiều lần được.

create or replace function public.curriculum_week1_many(p_orgs uuid[], p_year text)
returns table (org_id uuid, starts_on date)
language sql stable security definer set search_path = public as $$
  with src as (
    select o, case when exists (select 1 from academic_years a where a.org_id = o and a.name = p_year) then o
                   else (select id from organizations where is_platform limit 1) end s
      from unnest(p_orgs[1:3000]) o
  ), f as (
    select src.o, coalesce(min(a.starts_on) filter (where a.term !~* '(ii|2)\s*$'), min(a.starts_on) filter (where a.term ~* '(ii|2)\s*$')) s1
      from src left join academic_years a on a.org_id = src.s and a.name = p_year
     group by src.o
  )
  select f.o, case when extract(isodow from f.s1) <= 5 then f.s1 - (extract(isodow from f.s1)::int - 1)
                   else f.s1 + (8 - extract(isodow from f.s1)::int) end
    from f where f.s1 is not null
$$;
revoke all on function public.curriculum_week1_many(uuid[], text) from public, anon;
grant execute on function public.curriculum_week1_many(uuid[], text) to authenticated;

notify pgrst, 'reload schema';
