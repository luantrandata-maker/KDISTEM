-- 196: Phiên bản chủ đề chỉ hiện số nguyên 1, 2, 3 (chốt 08/12/2026, thay cách hiện 1.1, 1.2 của 195).
-- • Sửa nhỏ vẫn lưu ảnh chụp ở program_topic_versions (cột minor) nhưng chỉ dùng trong hệ thống: giao diện ghi "Cập nhật Phiên bản n",
--   các lần sửa nằm trong Lịch sử sửa của phiên bản. Dữ liệu cũ giữ nguyên.
-- • Không ban hành được khi bản nháp không khác bản đang dùng (topic_draft_changed).
-- Cần chạy sau 195.

comment on column program_topics.live_minor is 'Số lần sửa nhỏ của phiên bản đang dùng, chỉ dùng trong hệ thống, không hiện ra giao diện (195, 196)';

-- Bản nháp có khác bản đang dùng không (thông tin chung hoặc 6 nội dung, bỏ qua cột ghi vết)
create or replace function public.topic_draft_changed(p_topic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
      select 1 from program_topics t join program_topic_drafts d on d.topic_id = t.id
       where t.id = p_topic
         and (coalesce(btrim(t.code), ''), btrim(t.title), t.periods, btrim(coalesce(t.objectives, '')), coalesce(btrim(t.main_subject), ''),
              coalesce(t.subjects, '{}'), btrim(coalesce(t.textbook_ref, '')), btrim(coalesce(t.product, '')))
             is distinct from
             (coalesce(btrim(d.code), ''), btrim(d.title), d.periods, btrim(coalesce(d.objectives, '')), coalesce(btrim(d.main_subject), ''),
              coalesce(d.subjects, '{}'), btrim(coalesce(d.textbook_ref, '')), btrim(coalesce(d.product, ''))))
    or exists (
      select 1 from (select * from program_topic_items where topic_id = p_topic) a
        full join (select * from program_topic_draft_items where topic_id = p_topic) b on b.id = a.id
       where a.id is null or b.id is null
          or to_jsonb(a) - array['created_at', 'created_by', 'updated_at', 'updated_by'] <> to_jsonb(b) - array['created_at', 'created_by', 'updated_at', 'updated_by'])
$$;
revoke all on function public.topic_draft_changed(uuid) from public, anon, authenticated;

-- Ban hành: như 195, thêm chặn khi không có thay đổi; sửa nhỏ trả về số phiên bản nguyên
create or replace function public.topic_publish(p_topic uuid, p_note text default '', p_kind text default 'major', p_mode text default 'now',
  p_changes jsonb default '[]'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare t program_topics; d program_topic_drafts; v int; m int; y text; o uuid; p record; body text;
begin
  perform public.topic_kdi_check();
  select * into t from program_topics where id = p_topic for update;
  if t.id is null then raise exception 'Không tìm thấy chủ đề' using errcode = '22023'; end if;
  if t.live_version is null then
    update program_topics set released = true, active = true where id = p_topic;   -- trigger lưu Phiên bản 1
    return '1';
  end if;
  select * into d from program_topic_drafts where topic_id = p_topic;
  if d.topic_id is null then raise exception 'Chủ đề không có thay đổi đang soạn' using errcode = '22023'; end if;
  if not public.topic_draft_changed(p_topic) then raise exception 'Chưa có thay đổi nào để ban hành' using errcode = '22023'; end if;
  if p_kind not in ('major', 'minor') or p_mode not in ('now', 'next_year') then raise exception 'Lựa chọn ban hành không hợp lệ' using errcode = '22023'; end if;
  perform set_config('kdi.topic_publish', '1', true);

  if p_kind = 'minor' then
    if not public.topic_draft_is_minor(p_topic) then
      raise exception 'Thay đổi có số tiết, thêm / bỏ mục hoặc vật tư: phải ban hành phiên bản mới' using errcode = '22023';
    end if;
    m := t.live_minor + 1;
    perform public.program_topic_snap(p_topic, t.live_version, m, p_note, true, 'minor', 'now', null, p_changes);
    perform public.program_topic_write_live(p_topic,
      (select meta from program_topic_versions where topic_id = p_topic and version = t.live_version and minor = m),
      (select items from program_topic_versions where topic_id = p_topic and version = t.live_version and minor = m));
    delete from program_topic_draft_items where topic_id = p_topic;
    delete from program_topic_drafts where topic_id = p_topic;
    update program_topics set live_minor = m, version = live_version where id = p_topic;
    perform set_config('kdi.topic_publish', '', true);
    return t.live_version::text;
  end if;

  if t.next_version is not null then
    raise exception 'Chủ đề đang có Phiên bản % chờ áp dụng từ năm học %. Huỷ lịch trước khi ban hành phiên bản mới.', t.next_version, t.next_year using errcode = '22023';
  end if;
  v := d.version;
  if p_mode = 'next_year' then
    y := public.school_year_add(public.school_year_of(current_date), 1);
    perform public.program_topic_snap(p_topic, v, 0, p_note, true, 'major', 'next_year', y, p_changes);
    delete from program_topic_draft_items where topic_id = p_topic;
    delete from program_topic_drafts where topic_id = p_topic;
    update program_topics set next_version = v, next_year = y, version = live_version where id = p_topic;
    perform set_config('kdi.topic_publish', '', true);
    return v::text;
  end if;

  perform public.program_topic_snap(p_topic, v, 0, p_note, true, 'major', 'now', null, p_changes);
  perform public.program_topic_write_live(p_topic,
    (select meta from program_topic_versions where topic_id = p_topic and version = v and minor = 0),
    (select items from program_topic_versions where topic_id = p_topic and version = v and minor = 0));
  delete from program_topic_draft_items where topic_id = p_topic;
  delete from program_topic_drafts where topic_id = p_topic;
  update program_topics set live_version = v, live_minor = 0, version = v where id = p_topic;
  perform set_config('kdi.topic_publish', '', true);
  -- Báo các trường đang có chủ đề trong gói năm nay
  select * into t from program_topics where id = p_topic;
  body := public.topic_changes_text(p_changes);
  body := nullif(btrim(concat_ws(' · ', nullif(body, ''), nullif('Ghi chú KDI: ' || btrim(coalesce(p_note, '')), 'Ghi chú KDI: '))), '');
  for o in select public.topic_schools(p_topic, public.school_year_of(current_date)) loop
    for p in select * from public.topic_notify_people(o, t.grade) loop
      perform public.notify_user(p.user_id, o, 'status', 'Chủ đề "' || t.title || '" đã cập nhật Phiên bản ' || v,
        coalesce(body, 'Áp dụng ngay.'), 'Học liệu', p.portal, p_topic);
    end loop;
  end loop;
  return v::text;
end $$;
revoke all on function public.topic_publish(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.topic_publish(uuid, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
