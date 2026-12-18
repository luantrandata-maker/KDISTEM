-- 235: Chủ đề dùng chung khi một học phần nằm ở cả HP1 và HP2 của cùng khối (chốt 18/12/2026).
-- Trước đây (160) chủ đề không ghi phần vào mọi vị trí, nên một chủ đề nằm ở cả HP1 và HP2 và phân phối xếp hai lần.
-- Nay: học phần xuất hiện từ hai vị trí trở lên trong một loại × khối và đã chia phần (có chủ đề ghi phần) thì chủ đề không ghi phần
-- mặc định KHÔNG có trong gói; KDI chọn đưa vào đúng một vị trí (program_package_topic_slots). Học phần chỉ ở một vị trí, hoặc khối
-- chưa chia phần: giữ như cũ.
-- Dữ liệu đang có: chủ đề dùng chung của các gói đang ở hai vị trí được giữ ở vị trí đầu tiên (không bị mất, không còn trùng).
-- Cần chạy sau 234.

create table if not exists program_package_topic_slots (
  package_id uuid not null references program_packages(id) on delete cascade,
  track_code text not null,
  grade int not null,
  topic_id uuid not null references program_topics(id) on delete cascade,
  slot int not null check (slot between 1 and 9),
  primary key (package_id, track_code, grade, topic_id)
);
create index if not exists program_package_topic_slots_topic on program_package_topic_slots (topic_id);
comment on table program_package_topic_slots is 'Chủ đề dùng chung (không ghi phần) KDI đưa vào vị trí học phần nào khi học phần nằm ở nhiều vị trí (235)';
alter table program_package_topic_slots enable row level security;
drop policy if exists program_package_topic_slots_read on program_package_topic_slots;
create policy program_package_topic_slots_read on program_package_topic_slots for select to authenticated using (true);
drop policy if exists program_package_topic_slots_write on program_package_topic_slots;
create policy program_package_topic_slots_write on program_package_topic_slots for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select on program_package_topic_slots to authenticated;

-- Chủ đề của gói theo vị trí học phần (thay 168)
create or replace function public.package_topic_list(p_package uuid)
returns table (track_code text, grade int, slot int, module_id uuid, module_name text, topic_id uuid, topic_seq int, topic_title text, periods int)
language sql stable security definer set search_path = public as $$
  with it as (
    select i.track_code, i.grade, i.slot, i.module_id,
           row_number() over (partition by i.track_code, i.grade, i.module_id order by i.slot) k,
           count(*) over (partition by i.track_code, i.grade, i.module_id) n,
           exists (select 1 from program_topics t2 where t2.module_id = i.module_id and t2.grade = i.grade and t2.active and t2.part is not null) split
      from program_package_items i where i.package_id = p_package
  )
  select it.track_code, it.grade, it.slot, it.module_id, m.name, t.id, t.seq, t.title, t.periods
    from it join program_modules m on m.id = it.module_id
    join program_topics t on t.module_id = it.module_id and t.grade = it.grade and t.active
   where (not it.split
      or t.part = it.k
      or (t.part is null and (it.n < 2 or exists (select 1 from program_package_topic_slots ps where ps.package_id = p_package
            and ps.track_code = it.track_code and ps.grade = it.grade and ps.topic_id = t.id and ps.slot = it.slot))))
     and not exists (select 1 from program_package_topic_skips s where s.package_id = p_package and s.topic_id = t.id)
   order by it.track_code, it.grade, it.slot, t.seq
$$;
revoke all on function public.package_topic_list(uuid) from public, anon;
grant execute on function public.package_topic_list(uuid) to authenticated;

-- Lưu nội dung gói (197) + vị trí của chủ đề dùng chung. p_slots null = giữ như cũ
drop function if exists public.package_content_save(uuid, jsonb, uuid[]);
create or replace function public.package_content_save(p_package uuid, p_items jsonb, p_skips uuid[] default '{}', p_slots jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Chỉ KDI sửa được gói' using errcode = '42501'; end if;
  perform 1 from program_packages where id = p_package for update;
  if not found then raise exception 'Không tìm thấy gói' using errcode = 'P0002'; end if;
  if exists (select 1 from program_package_items where package_id = p_package) then perform public.package_history_put(p_package, 'frame'); end if;
  delete from program_package_items i where i.package_id = p_package and not exists (
    select 1 from jsonb_to_recordset(p_items) as x(track_code text, grade int, slot int) where x.track_code = i.track_code and x.grade = i.grade and x.slot = i.slot);
  insert into program_package_items (package_id, track_code, grade, slot, module_id)
  select p_package, x.track_code, x.grade, x.slot, x.module_id from jsonb_to_recordset(p_items) as x(track_code text, grade int, slot int, module_id uuid)
  on conflict (package_id, track_code, grade, slot) do update set module_id = excluded.module_id where program_package_items.module_id <> excluded.module_id;
  delete from program_package_topic_skips where package_id = p_package and topic_id <> all(coalesce(p_skips, '{}'));
  insert into program_package_topic_skips (package_id, topic_id) select p_package, t.id from program_topics t where t.id = any(coalesce(p_skips, '{}')) on conflict do nothing;
  if p_slots is not null then
    delete from program_package_topic_slots where package_id = p_package;
    insert into program_package_topic_slots (package_id, track_code, grade, topic_id, slot)
    select distinct on (x.track_code, x.grade, x.topic_id) p_package, x.track_code, x.grade, x.topic_id, x.slot
      from jsonb_to_recordset(p_slots) as x(track_code text, grade int, topic_id uuid, slot int)
      join program_topics t on t.id = x.topic_id;
  end if;
  perform public.package_history_put(p_package, 'edit');
end $$;
revoke all on function public.package_content_save(uuid, jsonb, uuid[], jsonb) from public, anon;
grant execute on function public.package_content_save(uuid, jsonb, uuid[], jsonb) to authenticated;

-- Dữ liệu đang có: chủ đề dùng chung đặt ở vị trí đầu tiên học phần xuất hiện
insert into program_package_topic_slots (package_id, track_code, grade, topic_id, slot)
select i.package_id, i.track_code, i.grade, t.id, min(i.slot)
  from program_package_items i
  join program_topics t on t.module_id = i.module_id and t.grade = i.grade and t.part is null
 where (select count(*) from program_package_items j where j.package_id = i.package_id and j.track_code = i.track_code and j.grade = i.grade and j.module_id = i.module_id) > 1
 group by i.package_id, i.track_code, i.grade, t.id
on conflict do nothing;

notify pgrst, 'reload schema';
