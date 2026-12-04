-- 187: danh sách trường dùng gói trả thêm xã/phường của trường (organizations.ward) để xem Tỉnh › Phường/xã (chốt 04/12)

drop function if exists public.school_package_schools(text);
create function public.school_package_schools(p_year text)
returns table (org_id uuid, name text, code text, level text, province_id uuid, province_name text,
               sp_id uuid, package_id uuid, grades int[], full_package boolean, note text, updated_at timestamptz,
               starts_on date, ends_on date, prev_id uuid,
               from_year text, to_year text, activated_on date, stop_reason text, created_at timestamptz, created_by_name text, ward text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.code, o.level, pv.id, pv.name, sp.id, sp.package_id, sp.grades, sp.full_package, sp.note, sp.updated_at,
         sp.starts_on, sp.ends_on, sp.prev_id,
         sp.school_year, sp.to_year, sp.activated_on, sp.stop_reason, sp.created_at, coalesce(pr.full_name, ''), nullif(btrim(o.ward), '')
    from school_packages sp
    join organizations o on o.id = sp.org_id
    left join organizations pv on pv.id = public.org_ancestor_of_type(o.id, 'province')
    left join profiles pr on pr.id = sp.created_by
   where p_year between sp.school_year and sp.to_year
     and (public.is_platform_admin() or (public.is_staff() and o.id in (select public.my_org_tree())))
   order by pv.name nulls last, o.name, o.id, sp.starts_on nulls first, sp.id
$$;
revoke all on function public.school_package_schools(text) from public, anon;
grant execute on function public.school_package_schools(text) to authenticated;
