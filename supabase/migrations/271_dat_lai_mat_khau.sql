-- 271 (24/12): đặt lại mật khẩu (chốt 24/12)
--   1. Tài khoản email: trường bấm "Gửi thư đặt lại mật khẩu" → account_mail_reset kiểm tra quyền, phạm vi, 60 giây một lần,
--      ghi nhật ký rồi trả email; trình duyệt gọi supabase.auth.resetPasswordForEmail. Trường không thấy, không đặt mật khẩu thay.
--   2. Giáo viên chủ nhiệm đặt lại mật khẩu tài khoản MÃ của học sinh lớp mình (classes.homeroom_teacher_id): thêm vào account_reset_target.
--      Danh sách học sinh lớp chủ nhiệm kèm tài khoản: homeroom_accounts().

create or replace function public.account_reset_target(p_kind text, p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.my_org_id(); v_pid uuid; v_name text; v_login text; v_hr boolean := false;
begin
  if p_kind = 'student' and public.my_teacher_id() is not null then
    select exists (select 1 from students s join classes c on c.id = s.class_id
                    where s.id = p_id and c.homeroom_teacher_id = public.my_teacher_id()) into v_hr;
  end if;
  if not (public.is_admin() or public.has_perm('accounts', 'edit') or v_hr
          or (p_kind = 'judge' and (public.is_authority() or public.is_platform_admin()))) then
    raise exception 'Không có quyền đặt lại mật khẩu' using errcode = '42501';
  end if;
  if p_kind = 'student' then select s.profile_id, s.full_name into v_pid, v_name from students s where s.id = p_id and (s.org_id = v_org or v_hr);
  elsif p_kind = 'teacher' then select t.profile_id, t.full_name into v_pid, v_name from teachers t where t.id = p_id and t.org_id = v_org;
  elsif p_kind = 'parent' then select g.profile_id, g.full_name into v_pid, v_name from guardians g where g.id = p_id and g.org_id = v_org;
  elsif p_kind = 'judge' then select j.profile_id, j.full_name into v_pid, v_name from competition_judges j where j.id = p_id and j.org_id = v_org;
  else raise exception 'Loại tài khoản không hợp lệ' using errcode = '22023'; end if;
  if v_pid is null then raise exception 'Người này chưa có tài khoản ở trường' using errcode = 'P0002'; end if;
  select login into v_login from profiles where id = v_pid;
  if v_login is null then
    raise exception 'Tài khoản dùng email thật: bấm Gửi thư đặt lại mật khẩu, hoặc người dùng tự bấm "Quên mật khẩu"' using errcode = '22023';
  end if;
  insert into audit_log (actor, org_id, entity, entity_id, action, summary, detail)
    values (auth.uid(), v_org, 'profiles', v_pid::text, 'update', 'Đặt lại mật khẩu tài khoản ' || v_login || ' (' || v_name || ')' || case when v_hr and not public.is_admin() then ' · GVCN' else '' end,
            jsonb_build_object('login', v_login, 'kind', p_kind, 'homeroom', v_hr));
  return v_pid;
end $$;
revoke all on function public.account_reset_target(text, uuid) from public, anon;
grant execute on function public.account_reset_target(text, uuid) to authenticated;

-- Gửi thư đặt lại mật khẩu cho tài khoản email đang làm việc ở trường mình
create or replace function public.account_mail_reset(p_profile uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.my_org_id(); v_email text; v_login text; v_name text;
begin
  if not (public.is_admin() or public.has_perm('accounts', 'edit')) then
    raise exception 'Không có quyền gửi thư đặt lại mật khẩu' using errcode = '42501';
  end if;
  select p.email, p.login, p.full_name into v_email, v_login, v_name from profiles p
   where p.id = p_profile and (p.org_id = v_org or exists (select 1 from memberships m where m.user_id = p.id and m.org_id = v_org));
  if not found then raise exception 'Tài khoản không thuộc trường này' using errcode = '42501'; end if;
  if v_login is not null or coalesce(v_email, '') = '' then
    raise exception 'Tài khoản mã không nhận thư: dùng Đặt lại mật khẩu' using errcode = '22023';
  end if;
  if exists (select 1 from audit_log where entity = 'profiles' and entity_id = p_profile::text and action = 'update' and detail->>'kind' = 'mail_reset' and at > now() - interval '60 seconds') then
    raise exception 'Vừa gửi thư cho người này, thử lại sau 1 phút' using errcode = '22023';
  end if;
  insert into audit_log (actor, org_id, entity, entity_id, action, summary, detail)
    values (auth.uid(), v_org, 'profiles', p_profile::text, 'update', 'Gửi thư đặt lại mật khẩu tới ' || v_email || ' (' || coalesce(v_name, '') || ')',
            jsonb_build_object('email', v_email, 'kind', 'mail_reset'));
  return v_email;
end $$;
revoke all on function public.account_mail_reset(uuid) from public, anon;
grant execute on function public.account_mail_reset(uuid) to authenticated;

-- Học sinh các lớp mình chủ nhiệm kèm tài khoản (giáo viên chủ nhiệm)
create or replace function public.homeroom_accounts() returns table (student_id uuid, full_name text, code text, class_name text, login text, email text)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, s.student_code, c.name, p.login, case when p.login is null then p.email end
    from classes c join students s on s.class_id = c.id
    left join profiles p on p.id = s.profile_id
   where c.homeroom_teacher_id = public.my_teacher_id() and public.my_teacher_id() is not null
   order by c.name, s.full_name
$$;
revoke all on function public.homeroom_accounts() from public, anon;
grant execute on function public.homeroom_accounts() to authenticated;
