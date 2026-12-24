-- 266 (24/12): ba loại hoạt động mới, tự chấm (đợt 1, chốt 24/12)
--   short     Trả lời số / ngắn  {"items":[{"q":"...","type":"number","answer":22.7,"tol":0.5,"unit":"mA"},{"q":"...","type":"text","alts":["điốt","diode"],"fold":false}]}
--             Học sinh gửi mảng chuỗi; số chấp nhận dấu phẩy hoặc chấm; chữ không phân biệt hoa thường, fold = bỏ qua dấu tiếng Việt
--   labelimg  Kéo thả lên hình   {"image":"<org>/<file>","zones":[{"x":10,"y":20,"w":20,"h":10,"label":"Công tắc"}],"extra":["Tụ điện"]}  (x, y, w, h theo % của hình)
--             Học sinh gửi mảng nhãn theo thứ tự ô (null = chưa thả); mỗi ô một nhãn
--   hotspot   Chọn vùng trên hình {"image":"...","items":[{"q":"Bấm vào công tắc","regions":[{"shape":"rect|ellipse","x":..,"y":..,"w":..,"h":..}]}]}
--             Học sinh gửi mảng điểm {"x":%,"y":%} theo câu; đúng khi điểm nằm trong một vùng đúng
-- Hình lưu ở kho riêng tư activity-images: người đã đăng nhập xem được (hoạt động được chép sang bài giảng, đơn vị khác), cán bộ đơn vị mình tải lên / xoá.

alter table activities drop constraint if exists activities_kind_check;
alter table activities add constraint activities_kind_check
  check (kind in ('quiz','truefalse','match','order','fill','group','flashcard','worksheet','race','wheel','teams','timer','sim','short','labelimg','hotspot'));

-- So câu trả lời chữ: act_norm, thêm bỏ dấu tiếng Việt khi p_fold
create or replace function public.act_fold(t text, p_fold boolean) returns text
language sql immutable as $$
  select case when p_fold then translate(public.act_norm(normalize(coalesce(t, ''), NFC)), 'àáạảãằắặẳẵăầấậẩẫâèéẹẻẽềếệểễêìíịỉĩòóọỏõồốộổỗôờớợởỡơùúụủũừứựửữưỳýỵỷỹđ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')
              else public.act_norm(normalize(coalesce(t, ''), NFC)) end
$$;

-- Ô / vùng theo % của hình: số, nằm trong 0–100, rộng / cao > 0
create or replace function public.act_box_ok(b jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(b) = 'object'
     and jsonb_typeof(b->'x') = 'number' and jsonb_typeof(b->'y') = 'number' and jsonb_typeof(b->'w') = 'number' and jsonb_typeof(b->'h') = 'number'
     and (b->>'x')::numeric >= 0 and (b->>'y')::numeric >= 0 and (b->>'w')::numeric > 0 and (b->>'h')::numeric > 0
     and (b->>'x')::numeric + (b->>'w')::numeric <= 100.5 and (b->>'y')::numeric + (b->>'h')::numeric <= 100.5
     and coalesce(b->>'shape', 'rect') in ('rect', 'ellipse')
$$;

create or replace function public.act_in_region(r jsonb, px numeric, py numeric) returns boolean
language sql immutable as $$
  select case when px is null or py is null then false
    when coalesce(r->>'shape', 'rect') = 'ellipse' then
      power((px - ((r->>'x')::numeric + (r->>'w')::numeric / 2)) / ((r->>'w')::numeric / 2), 2)
      + power((py - ((r->>'y')::numeric + (r->>'h')::numeric / 2)) / ((r->>'h')::numeric / 2), 2) <= 1
    else px between (r->>'x')::numeric and (r->>'x')::numeric + (r->>'w')::numeric
     and py between (r->>'y')::numeric and (r->>'y')::numeric + (r->>'h')::numeric end
$$;

create or replace function public.activity_problem(p_kind text, c jsonb) returns text
language plpgsql immutable as $$
declare e jsonb; i int := 0; n int;
begin
  if c is null or jsonb_typeof(c) <> 'object' then return 'Nội dung không hợp lệ'; end if;
  case p_kind
  when 'quiz', 'race' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 50 then return 'Cần 1–50 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có nội dung', i); end if;
      if jsonb_typeof(e->'options') <> 'array' or jsonb_array_length(e->'options') not between 2 and 6 then return format('Câu %s cần 2–6 phương án', i); end if;
      if exists (select 1 from jsonb_array_elements_text(e->'options') o where public.act_norm(o) = '') then return format('Câu %s có phương án trống', i); end if;
      if jsonb_typeof(e->'answer') <> 'number' or (e->>'answer')::int not between 0 and jsonb_array_length(e->'options') - 1 then return format('Câu %s chưa chọn đáp án', i); end if;
    end loop;
  when 'truefalse' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 50 then return 'Cần 1–50 nhận định'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Nhận định %s chưa có nội dung', i); end if;
      if jsonb_typeof(e->'answer') <> 'boolean' then return format('Nhận định %s chưa chọn Đúng/Sai', i); end if;
    end loop;
  when 'match' then
    if jsonb_typeof(c->'pairs') <> 'array' or jsonb_array_length(c->'pairs') not between 2 and 20 then return 'Cần 2–20 cặp'; end if;
    for e in select * from jsonb_array_elements(c->'pairs') loop
      i := i + 1;
      if public.act_norm(e->>'left') = '' or public.act_norm(e->>'right') = '' then return format('Cặp %s còn trống', i); end if;
    end loop;
    if (select count(distinct public.act_norm(x->>'right')) from jsonb_array_elements(c->'pairs') x) < jsonb_array_length(c->'pairs') then
      return 'Vế phải của các cặp phải khác nhau'; end if;
  when 'order' then
    if jsonb_typeof(c->'steps') <> 'array' or jsonb_array_length(c->'steps') not between 2 and 20 then return 'Cần 2–20 bước'; end if;
    if exists (select 1 from jsonb_array_elements_text(c->'steps') s where public.act_norm(s) = '') then return 'Có bước còn trống'; end if;
    if (select count(distinct public.act_norm(s)) from jsonb_array_elements_text(c->'steps') s) < jsonb_array_length(c->'steps') then
      return 'Các bước phải khác nhau'; end if;
  when 'fill' then
    if public.act_norm(c->>'text') = '' then return 'Chưa có đoạn văn'; end if;
    select count(*) into n from regexp_matches(c->>'text', '\[([^\]]*)\]', 'g') m;
    if n = 0 then return 'Đánh dấu chỗ trống bằng [đáp án]'; end if;
    if n > 30 then return 'Tối đa 30 chỗ trống'; end if;
    if exists (select 1 from regexp_matches(c->>'text', '\[([^\]]*)\]', 'g') m where public.act_norm(m[1]) = '') then return 'Có chỗ trống chưa ghi đáp án'; end if;
  when 'group' then
    if jsonb_typeof(c->'groups') <> 'array' or jsonb_array_length(c->'groups') not between 2 and 6 then return 'Cần 2–6 nhóm'; end if;
    for e in select * from jsonb_array_elements(c->'groups') loop
      i := i + 1;
      if public.act_norm(e->>'name') = '' then return format('Nhóm %s chưa có tên', i); end if;
      if jsonb_typeof(e->'items') <> 'array' or jsonb_array_length(e->'items') = 0 then return format('Nhóm %s chưa có thẻ', i); end if;
      if exists (select 1 from jsonb_array_elements_text(e->'items') s where public.act_norm(s) = '') then return format('Nhóm %s có thẻ trống', i); end if;
    end loop;
    select count(*) into n from jsonb_array_elements(c->'groups') g, jsonb_array_elements_text(g->'items') s;
    if n > 40 then return 'Tối đa 40 thẻ'; end if;
    if (select count(distinct public.act_norm(s)) from jsonb_array_elements(c->'groups') g, jsonb_array_elements_text(g->'items') s) < n then
      return 'Các thẻ phải khác nhau'; end if;
  when 'flashcard' then
    if jsonb_typeof(c->'cards') <> 'array' or jsonb_array_length(c->'cards') not between 1 and 60 then return 'Cần 1–60 thẻ'; end if;
    if exists (select 1 from jsonb_array_elements(c->'cards') x where public.act_norm(x->>'front') = '' or public.act_norm(x->>'back') = '') then return 'Có thẻ còn trống mặt trước hoặc mặt sau'; end if;
  when 'worksheet' then
    if jsonb_typeof(c->'fields') <> 'array' or jsonb_array_length(c->'fields') not between 1 and 30 then return 'Cần 1–30 mục trả lời'; end if;
    if exists (select 1 from jsonb_array_elements(c->'fields') x where public.act_norm(x->>'label') = '' or coalesce(x->>'type', 'text') not in ('text','long','number')) then
      return 'Có mục trả lời chưa đặt tên'; end if;
  when 'wheel' then
    if jsonb_typeof(c->'names') <> 'array' or (select count(*) from jsonb_array_elements_text(c->'names') s where public.act_norm(s) <> '') not between 2 and 60 then
      return 'Vòng quay cần 2–60 tên học sinh / nhóm'; end if;
  when 'teams' then
    if jsonb_typeof(c->'names') <> 'array' or (select count(*) from jsonb_array_elements_text(c->'names') s where public.act_norm(s) <> '') not between 2 and 60 then
      return 'Cần 2–60 tên học sinh'; end if;
    if jsonb_typeof(c->'teams') <> 'number' or (c->>'teams')::int not between 2 and 8 then return 'Số đội 2–8'; end if;
  when 'timer' then
    if jsonb_typeof(c->'seconds') <> 'number' or (c->>'seconds')::int not between 10 and 3600 then return 'Thời gian 10–3600 giây'; end if;
  when 'sim' then
    if coalesce(c->>'model', '') not in ('circuit_series','circuit_parallel','pendulum','lever','ruler','scale','thermometer') then return 'Chưa chọn mô phỏng'; end if;
  when 'short' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 50 then return 'Cần 1–50 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có nội dung', i); end if;
      if coalesce(e->>'type', 'text') = 'number' then
        if jsonb_typeof(e->'answer') <> 'number' then return format('Câu %s chưa có đáp án số', i); end if;
        if e ? 'tol' and jsonb_typeof(e->'tol') not in ('number', 'null') or coalesce((e->>'tol')::numeric, 0) < 0 then return format('Câu %s: sai số phải ≥ 0', i); end if;
      elsif coalesce(e->>'type', 'text') = 'text' then
        if jsonb_typeof(e->'alts') <> 'array' or not exists (select 1 from jsonb_array_elements_text(e->'alts') x where public.act_norm(x) <> '') then
          return format('Câu %s chưa có cách viết chấp nhận', i); end if;
      else return format('Câu %s: kiểu trả lời không hợp lệ', i);
      end if;
    end loop;
  when 'labelimg' then
    if public.act_norm(c->>'image') = '' then return 'Chưa tải hình lên'; end if;
    if jsonb_typeof(c->'zones') <> 'array' or jsonb_array_length(c->'zones') not between 1 and 20 then return 'Cần 1–20 ô thả trên hình'; end if;
    for e in select * from jsonb_array_elements(c->'zones') loop
      i := i + 1;
      if public.act_norm(e->>'label') = '' then return format('Ô %s chưa có nhãn đúng', i); end if;
      if not public.act_box_ok(e) then return format('Ô %s nằm ngoài hình', i); end if;
    end loop;
    if (select count(distinct public.act_norm(x->>'label')) from jsonb_array_elements(c->'zones') x) < jsonb_array_length(c->'zones') then
      return 'Nhãn của các ô phải khác nhau'; end if;
    if jsonb_typeof(coalesce(c->'extra', '[]')) <> 'array' or jsonb_array_length(coalesce(c->'extra', '[]')) > 10 then return 'Tối đa 10 nhãn gây nhiễu'; end if;
  when 'hotspot' then
    if public.act_norm(c->>'image') = '' then return 'Chưa tải hình lên'; end if;
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 20 then return 'Cần 1–20 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có yêu cầu', i); end if;
      if jsonb_typeof(e->'regions') <> 'array' or jsonb_array_length(e->'regions') not between 1 and 5 then return format('Câu %s cần 1–5 vùng đúng trên hình', i); end if;
      if exists (select 1 from jsonb_array_elements(e->'regions') r where not public.act_box_ok(r)) then return format('Câu %s có vùng nằm ngoài hình', i); end if;
    end loop;
  else return 'Loại hoạt động không hợp lệ';
  end case;
  return null;
end $$;

create or replace function public.activity_playable(p_kind text, c jsonb, seed text) returns jsonb
language plpgsql immutable as $$
begin
  return case p_kind
    when 'quiz' then jsonb_build_object('items', (select coalesce(jsonb_agg(jsonb_build_object('q', e->'q', 'options', e->'options') order by o), '[]') from jsonb_array_elements(c->'items') with ordinality x(e, o)))
    when 'race' then jsonb_build_object('items', (select coalesce(jsonb_agg(jsonb_build_object('q', e->'q', 'options', e->'options') order by o), '[]') from jsonb_array_elements(c->'items') with ordinality x(e, o)))
    when 'truefalse' then jsonb_build_object('items', (select coalesce(jsonb_agg(jsonb_build_object('q', e->'q') order by o), '[]') from jsonb_array_elements(c->'items') with ordinality x(e, o)))
    when 'match' then jsonb_build_object(
      'left', (select coalesce(jsonb_agg(e->'left' order by o), '[]') from jsonb_array_elements(c->'pairs') with ordinality x(e, o)),
      'right', public.act_shuffle((select coalesce(jsonb_agg(e->'right' order by o), '[]') from jsonb_array_elements(c->'pairs') with ordinality x(e, o)), seed))
    when 'order' then jsonb_build_object('steps', public.act_shuffle(c->'steps', seed))
    when 'fill' then jsonb_build_object('pieces', to_jsonb(regexp_split_to_array(c->>'text', '\[[^\]]*\]')))
    when 'group' then jsonb_build_object(
      'groups', (select coalesce(jsonb_agg(g->'name' order by o), '[]') from jsonb_array_elements(c->'groups') with ordinality x(g, o)),
      'items', public.act_shuffle((select coalesce(jsonb_agg(to_jsonb(s)), '[]') from jsonb_array_elements(c->'groups') g, jsonb_array_elements_text(g->'items') s), seed))
    when 'flashcard' then jsonb_build_object('cards', c->'cards')
    when 'worksheet' then jsonb_build_object('intro', c->'intro', 'fields', c->'fields')
    when 'short' then jsonb_build_object('items', (select coalesce(jsonb_agg(jsonb_build_object('q', e->'q', 'type', coalesce(e->>'type', 'text'), 'unit', e->'unit') order by o), '[]') from jsonb_array_elements(c->'items') with ordinality x(e, o)))
    when 'labelimg' then jsonb_build_object('image', c->'image',
      'zones', (select coalesce(jsonb_agg(jsonb_build_object('x', e->'x', 'y', e->'y', 'w', e->'w', 'h', e->'h') order by o), '[]') from jsonb_array_elements(c->'zones') with ordinality x(e, o)),
      'labels', public.act_shuffle((select coalesce(jsonb_agg(e->'label'), '[]') from jsonb_array_elements(c->'zones') e)
        || (select coalesce(jsonb_agg(to_jsonb(btrim(t))), '[]') from jsonb_array_elements_text(coalesce(c->'extra', '[]')) t where btrim(t) <> ''), seed))
    when 'hotspot' then jsonb_build_object('image', c->'image', 'items', (select coalesce(jsonb_agg(jsonb_build_object('q', e->'q') order by o), '[]') from jsonb_array_elements(c->'items') with ordinality x(e, o)))
    when 'lesson' then jsonb_build_object('slides', (select coalesce(jsonb_agg(e - 'answer' order by o), '[]') from jsonb_array_elements(c->'slides') with ordinality x(e, o)))
    else c end;
end $$;

create or replace function public.activity_grade(p_kind text, c jsonb, a jsonb) returns jsonb
language plpgsql immutable as $$
declare res boolean[] := '{}'; e jsonb; s text; o int; by_item jsonb := '{}'::jsonb;
begin
  a := coalesce(a, 'null'::jsonb);
  case p_kind
  when 'quiz', 'race' then
    for e, o in select x, n from jsonb_array_elements(c->'items') with ordinality t(x, n) loop
      res := res || (jsonb_typeof(a->(o::int - 1)) = 'number' and (a->>(o::int - 1))::int = (e->>'answer')::int);
    end loop;
  when 'truefalse' then
    for e, o in select x, n from jsonb_array_elements(c->'items') with ordinality t(x, n) loop
      res := res || (jsonb_typeof(a->(o::int - 1)) = 'boolean' and (a->>(o::int - 1))::boolean = (e->>'answer')::boolean);
    end loop;
  when 'match' then
    for e, o in select x, n from jsonb_array_elements(c->'pairs') with ordinality t(x, n) loop
      res := res || coalesce(public.act_norm(a->>(o::int - 1)) = public.act_norm(e->>'right') and a->>(o::int - 1) is not null, false);
    end loop;
  when 'order' then
    for s, o in select x, n from jsonb_array_elements_text(c->'steps') with ordinality t(x, n) loop
      res := res || coalesce(public.act_norm(a->>(o::int - 1)) = public.act_norm(s) and a->>(o::int - 1) is not null, false);
    end loop;
  when 'fill' then
    for s, o in select m[1], n from regexp_matches(c->>'text', '\[([^\]]*)\]', 'g') with ordinality t(m, n) loop
      res := res || coalesce(a->>(o::int - 1) is not null and public.act_norm(a->>(o::int - 1)) in
        (select public.act_norm(alt) from unnest(string_to_array(s, '|')) alt), false);
    end loop;
  when 'group' then
    for e in select * from jsonb_array_elements(c->'groups') loop
      for s in select * from jsonb_array_elements_text(e->'items') loop
        res := res || coalesce(jsonb_typeof(a) = 'object' and public.act_norm(a->>s) = public.act_norm(e->>'name'), false);
        by_item := by_item || jsonb_build_object(s, res[array_length(res, 1)]);
      end loop;
    end loop;
  when 'short' then
    for e, o in select x, n from jsonb_array_elements(c->'items') with ordinality t(x, n) loop
      s := btrim(coalesce(a->>(o::int - 1), ''));
      if coalesce(e->>'type', 'text') = 'number' then
        s := replace(replace(s, ' ', ''), ',', '.');
        res := res || (s ~ '^[-+]?[0-9]*\.?[0-9]+$' and abs(s::numeric - (e->>'answer')::numeric) <= coalesce((e->>'tol')::numeric, 0) + 0.0000001);
      else
        res := res || (s <> '' and public.act_fold(s, coalesce((e->>'fold')::boolean, false)) in
          (select public.act_fold(x, coalesce((e->>'fold')::boolean, false)) from jsonb_array_elements_text(e->'alts') x where btrim(x) <> ''));
      end if;
    end loop;
  when 'labelimg' then
    for e, o in select x, n from jsonb_array_elements(c->'zones') with ordinality t(x, n) loop
      res := res || coalesce(a->>(o::int - 1) is not null and public.act_norm(a->>(o::int - 1)) = public.act_norm(e->>'label'), false);
    end loop;
  when 'hotspot' then
    for e, o in select x, n from jsonb_array_elements(c->'items') with ordinality t(x, n) loop
      res := res || coalesce(jsonb_typeof(a->(o::int - 1)) = 'object' and exists (select 1 from jsonb_array_elements(e->'regions') r
        where public.act_in_region(r, (a->(o::int - 1)->>'x')::numeric, (a->(o::int - 1)->>'y')::numeric)), false);
    end loop;
  else
    return jsonb_build_object('correct', 0, 'total', 0, 'results', '[]'::jsonb);
  end case;
  return jsonb_build_object('correct', (select count(*) from unnest(res) r where r), 'total', coalesce(array_length(res, 1), 0), 'results', to_jsonb(res))
    || case when p_kind = 'group' then jsonb_build_object('by_item', by_item) else '{}'::jsonb end;
end $$;

-- ===== Kho hình của hoạt động =====
create or replace function public.activity_image_writable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    public.is_platform_admin() or (public.is_staff() and split_part(p_name, '/', 1)::uuid in (select public.my_org_tree()))
  else false end
$$;

do $st$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('activity-images', 'activity-images', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  begin
    execute $p$drop policy if exists activity_images_read on storage.objects$p$;
    execute $p$create policy activity_images_read on storage.objects for select to authenticated
      using (bucket_id = 'activity-images')$p$;
    execute $p$drop policy if exists activity_images_insert on storage.objects$p$;
    execute $p$create policy activity_images_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'activity-images' and public.activity_image_writable(name))$p$;
    execute $p$drop policy if exists activity_images_delete on storage.objects$p$;
    execute $p$create policy activity_images_delete on storage.objects for delete to authenticated
      using (bucket_id = 'activity-images' and public.activity_image_writable(name))$p$;
  exception when insufficient_privilege then
    raise warning 'Không tạo được chính sách cho storage.objects — tạo lại bằng SQL Editor với quyền chủ bảng';
  end;
end $st$;

grant execute on function public.act_fold(text, boolean), public.act_box_ok(jsonb), public.act_in_region(jsonb, numeric, numeric) to authenticated;
grant execute on function public.activity_image_writable(text) to authenticated;
