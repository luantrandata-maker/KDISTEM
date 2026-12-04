-- 189: danh sách chủ đề của trường (học liệu của trường, PPCT chuẩn) theo thời hạn gói nhiều năm (184).
-- Trước đây chỉ lấy bản gán có school_year đúng bằng năm học → gói 3 năm sang năm thứ 2 thì trường không thấy học liệu.
-- Nay: năm học nằm trong thời hạn (school_year … to_year), chưa ngừng, chưa hết (ends_on sau hôm nay).
create or replace function public.school_package_topic_list(p_org uuid, p_year text)
returns table (school_package_id uuid, package_id uuid, package_code text, track_code text, grade int, slot int, module_id uuid, module_name text,
               topic_id uuid, topic_seq int, topic_title text, periods int)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.package_id, p.code, x.track_code, x.grade, x.slot, x.module_id, x.module_name, x.topic_id, x.topic_seq, x.topic_title, x.periods
    from school_packages sp
    join program_packages p on p.id = sp.package_id
    cross join lateral public.package_topic_list(sp.package_id) x
   where sp.org_id = p_org and p_year between sp.school_year and coalesce(sp.to_year, sp.school_year)
     and sp.stop_reason is null and (sp.ends_on is null or sp.ends_on > current_date)
     and x.grade = any(sp.grades)
     and (public.is_platform_admin() or (public.is_staff() and sp.org_id in (select public.my_org_tree())))
     and (sp.full_package or not exists (select 1 from school_package_skips s where s.school_package_id = sp.id
            and ((s.track_code = x.track_code and s.grade = x.grade and s.slot = x.slot) or s.topic_id = x.topic_id)))
   order by x.track_code, x.grade, x.slot, x.topic_seq
$$;
revoke all on function public.school_package_topic_list(uuid, text) from public, anon;
grant execute on function public.school_package_topic_list(uuid, text) to authenticated;

notify pgrst, 'reload schema';
