-- 269 (24/12): Ai là triệu phú (đợt 3, chốt 24/12)
--   millionaire {"items":[{"q":"...","options":["A","B","C","D"],"answer":1}],"spare":{câu dự phòng cho Đổi câu hỏi},"seconds":30,"safe":[2,4],"lifelines":["5050","swap"]}
--   Học sinh gửi {"picks":[1,0,-1],"swap":2,"used":["5050"]}: picks theo câu (-1 = hết giờ), swap = câu đã đổi sang câu dự phòng.
--   Điểm = số câu đúng liên tiếp; sai thì lùi về mốc an toàn gần nhất (safe là số thứ tự câu tính từ 0).
--   Để báo đúng / sai ngay từng câu, đáp án được mã hoá nhẹ trong đề gửi xuống (như Lật thẻ, Đoán chữ); CSDL vẫn chấm lại.

alter table activities drop constraint if exists activities_kind_check;
alter table activities add constraint activities_kind_check
  check (kind in ('quiz','truefalse','match','order','fill','group','flashcard','worksheet','race','wheel','teams','timer','sim','short','labelimg','hotspot',
                  'memory','crossword','wordsearch','hangman','millionaire'));

create or replace function public.act_mil_item(e jsonb, n int) returns jsonb
language sql immutable as $$
  select jsonb_build_object('q', e->'q', 'options', e->'options',
    'k', encode(convert_to('q' || ((coalesce((e->>'answer')::int, 0) + n * 3) % 4)::text, 'UTF8'), 'base64'))
$$;
grant execute on function public.act_mil_item(jsonb, int) to authenticated;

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
  when 'memory' then
    if jsonb_typeof(c->'pairs') <> 'array' or jsonb_array_length(c->'pairs') not between 3 and 12 then return 'Cần 3–12 cặp thẻ'; end if;
    for e in select * from jsonb_array_elements(c->'pairs') loop
      i := i + 1;
      if public.act_norm(e->>'a') = '' and public.act_norm(e->>'a_img') = '' then return format('Cặp %s: thẻ A còn trống', i); end if;
      if public.act_norm(e->>'b') = '' and public.act_norm(e->>'b_img') = '' then return format('Cặp %s: thẻ B còn trống', i); end if;
    end loop;
    if c ? 'seconds' and jsonb_typeof(c->'seconds') = 'number' and (c->>'seconds')::int not between 10 and 1800 then return 'Thời gian 10–1800 giây'; end if;
  when 'crossword' then
    if jsonb_typeof(c->'words') <> 'array' or jsonb_array_length(c->'words') not between 2 and 20 then return 'Cần 2–20 từ'; end if;
    for e in select * from jsonb_array_elements(c->'words') loop
      i := i + 1;
      if length(public.act_word(e->>'word')) not between 2 and 15 then return format('Từ %s cần 2–15 chữ cái', i); end if;
      if public.act_norm(e->>'clue') = '' then return format('Từ %s chưa có gợi ý', i); end if;
    end loop;
    if jsonb_typeof(c->'layout') <> 'object' or jsonb_typeof(c->'layout'->'place') <> 'array' then return 'Bấm Xếp lại ô chữ'; end if;
    if jsonb_array_length(c->'layout'->'place') < jsonb_array_length(c->'words') then return 'Có từ chưa xếp được vào ô chữ, hãy đổi từ hoặc bấm Xếp lại'; end if;
    if coalesce((c->'layout'->>'rows')::int, 0) not between 2 and 30 or coalesce((c->'layout'->>'cols')::int, 0) not between 2 and 30 then return 'Ô chữ quá lớn'; end if;
    if (select count(distinct (p->>'i')::int) from jsonb_array_elements(c->'layout'->'place') p
         where (p->>'i')::int between 0 and jsonb_array_length(c->'words') - 1) <> jsonb_array_length(c->'words') then return 'Bấm Xếp lại ô chữ'; end if;
    if exists (select 1 from public.act_cross_cells(c) x
                where x.r < 0 or x.cc < 0 or x.r >= (c->'layout'->>'rows')::int or x.cc >= (c->'layout'->>'cols')::int) then return 'Bấm Xếp lại ô chữ'; end if;
    if exists (select 1 from public.act_cross_cells(c) x group by x.r, x.cc having count(distinct x.ch) > 1) then return 'Ô chữ bị chồng chữ, bấm Xếp lại ô chữ'; end if;
  when 'wordsearch' then
    if jsonb_typeof(c->'words') <> 'array' or jsonb_array_length(c->'words') not between 2 and 15 then return 'Cần 2–15 từ'; end if;
    n := coalesce((c->>'size')::int, 0);
    if n not between 6 and 15 then return 'Cỡ bảng 6–15'; end if;
    if jsonb_typeof(c->'grid') <> 'array' or jsonb_array_length(c->'grid') <> n
       or exists (select 1 from jsonb_array_elements_text(c->'grid') g where g !~ ('^[A-Z0-9]{' || n || '}$')) then return 'Bấm Xếp lại bảng'; end if;
    for e in select * from jsonb_array_elements(c->'words') loop
      i := i + 1;
      if length(public.act_word(e #>> '{}')) not between 2 and n then return format('Từ %s cần 2–%s chữ cái', i, n); end if;
    end loop;
    if jsonb_typeof(c->'places') <> 'array' or exists (
         select 1 from jsonb_array_elements(c->'words') with ordinality w(x, o)
          where public.act_ws_path(c->'grid', (select p from jsonb_array_elements(c->'places') p where (p->>'i')::int = o - 1 limit 1)) is distinct from public.act_word(x #>> '{}'))
      then return 'Có từ chưa giấu được vào bảng, bấm Xếp lại bảng hoặc tăng cỡ bảng'; end if;
    if c ? 'seconds' and jsonb_typeof(c->'seconds') = 'number' and (c->>'seconds')::int not between 10 and 1800 then return 'Thời gian 10–1800 giây'; end if;
  when 'hangman' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 20 then return 'Cần 1–20 từ khoá'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if length(public.act_word(e->>'word')) not between 2 and 20 then return format('Từ khoá %s cần 2–20 chữ cái', i); end if;
      if public.act_norm(e->>'clue') = '' then return format('Từ khoá %s chưa có gợi ý', i); end if;
    end loop;
    if coalesce((c->>'max')::int, 6) not between 3 and 10 then return 'Số lần đoán sai 3–10'; end if;
  when 'millionaire' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 5 and 15 then return 'Cần 5–15 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items' || coalesce(case when jsonb_typeof(c->'spare') = 'object' then jsonb_build_array(c->'spare') end, '[]')) loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có nội dung', i); end if;
      if jsonb_typeof(e->'options') <> 'array' or jsonb_array_length(e->'options') <> 4
         or exists (select 1 from jsonb_array_elements_text(e->'options') o where public.act_norm(o) = '') then return format('Câu %s cần đủ 4 lựa chọn', i); end if;
      if coalesce((e->>'answer')::int, -1) not between 0 and 3 then return format('Câu %s chưa chọn đáp án đúng', i); end if;
    end loop;
    if coalesce((c->>'seconds')::int, 30) not between 0 and 300 then return 'Thời gian mỗi câu 0–300 giây'; end if;
    if jsonb_typeof(coalesce(c->'safe', '[]')) <> 'array' or exists (select 1 from jsonb_array_elements_text(coalesce(c->'safe', '[]')) x
         where x !~ '^[0-9]+$' or x::int >= jsonb_array_length(c->'items')) then return 'Mốc an toàn không hợp lệ'; end if;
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
    when 'memory' then jsonb_build_object('seconds', c->'seconds', 'peek', c->'peek', 'cards', public.act_shuffle(
      (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(c->'pairs') with ordinality p(e, o),
         lateral (values (jsonb_build_object('p', o - 1, 't', e->'a', 'img', e->'a_img')), (jsonb_build_object('p', o - 1, 't', e->'b', 'img', e->'b_img'))) v(x)), seed))
    when 'crossword' then jsonb_build_object('rows', c->'layout'->'rows', 'cols', c->'layout'->'cols',
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('r', p->'r', 'c', p->'c', 'd', p->'d', 'n', p->'n',
                  'len', length(public.act_word(c->'words'->((p->>'i')::int)->>'word')), 'clue', c->'words'->((p->>'i')::int)->'clue',
                  'first', case when coalesce((c->>'first')::boolean, false) then to_jsonb(left(public.act_word(c->'words'->((p->>'i')::int)->>'word'), 1)) end) order by o), '[]')
                from jsonb_array_elements(c->'layout'->'place') with ordinality x(p, o)))
    when 'wordsearch' then jsonb_build_object('grid', c->'grid', 'seconds', c->'seconds', 'hide', coalesce((c->>'hide')::boolean, false),
      'words', (select coalesce(jsonb_agg(jsonb_build_object('t', w, 'w', public.act_word(w #>> '{}')) order by o), '[]') from jsonb_array_elements(c->'words') with ordinality x(w, o)))
    when 'hangman' then jsonb_build_object('max', coalesce((c->>'max')::int, 6), 'first', coalesce((c->>'first')::boolean, false),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('clue', e->'clue', 'mask', regexp_replace(public.act_word_sp(e->>'word'), '[A-Z0-9]', '_', 'g'),
                  'w', encode(convert_to(reverse(public.act_word_sp(e->>'word')), 'UTF8'), 'base64')) order by o), '[]') from jsonb_array_elements(c->'items') with ordinality x(e, o)))
    when 'millionaire' then jsonb_build_object('seconds', coalesce((c->>'seconds')::int, 30), 'safe', coalesce(c->'safe', '[]'),
      'lifelines', coalesce(c->'lifelines', '["5050","swap"]'),
      'items', (select coalesce(jsonb_agg(public.act_mil_item(e, o::int - 1) order by o), '[]') from jsonb_array_elements(c->'items') with ordinality x(e, o)),
      'spare', case when jsonb_typeof(c->'spare') = 'object' then public.act_mil_item(c->'spare', 99) end)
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
  when 'memory' then
    for e, o in select x, n from jsonb_array_elements(c->'pairs') with ordinality t(x, n) loop
      res := res || coalesce(jsonb_typeof(a) = 'array' and a @> to_jsonb(o::int - 1), false);
    end loop;
  when 'crossword' then
    for e, o in select x, n from jsonb_array_elements(c->'layout'->'place') with ordinality t(x, n) loop
      res := res || coalesce(public.act_word(a->>(o::int - 1)) = public.act_word(c->'words'->((e->>'i')::int)->>'word') and public.act_word(a->>(o::int - 1)) <> '', false);
    end loop;
  when 'wordsearch' then
    for e, o in select x, n from jsonb_array_elements(c->'words') with ordinality t(x, n) loop
      s := public.act_ws_sel(c->'grid', a->(o::int - 1));
      res := res || coalesce(s <> '' and (s = public.act_word(e #>> '{}') or reverse(s) = public.act_word(e #>> '{}')), false);
    end loop;
  when 'hangman' then
    for e, o in select x, n from jsonb_array_elements(c->'items') with ordinality t(x, n) loop
      s := public.act_word(e->>'word');
      res := res || coalesce(
        not exists (select 1 from regexp_split_to_table(s, '') ch where position(ch in upper(coalesce(a->>(o::int - 1), ''))) = 0)
        and (select count(distinct g) from regexp_split_to_table(upper(coalesce(a->>(o::int - 1), '')), '') g where g ~ '[A-Z0-9]' and position(g in s) = 0)
            <= coalesce((c->>'max')::int, 6), false);
    end loop;
  when 'millionaire' then
    -- Đi lần lượt: đúng thì đi tiếp, sai (kể cả hết giờ = -1) thì dừng và giữ điểm ở mốc an toàn gần nhất; dừng chơi thì giữ số câu đã đúng
    declare k int := 0; w boolean := false; sw int := (a->>'swap')::int; q jsonb; pick text; pts int;
    begin
      for o in 0 .. jsonb_array_length(c->'items') - 1 loop
        pick := a->'picks'->>o;
        exit when pick is null;
        q := case when o = sw and jsonb_typeof(c->'spare') = 'object' then c->'spare' else c->'items'->o end;
        if pick ~ '^-?[0-9]+$' and pick::int = (q->>'answer')::int then k := k + 1; else w := true; exit; end if;
      end loop;
      pts := case when w then coalesce((select max(x::int + 1) from jsonb_array_elements_text(coalesce(c->'safe', '[]')) x where x::int + 1 <= k), 0) else k end;
      for o in 0 .. jsonb_array_length(c->'items') - 1 loop res := res || (o < pts); end loop;
    end;
  else
    return jsonb_build_object('correct', 0, 'total', 0, 'results', '[]'::jsonb);
  end case;
  return jsonb_build_object('correct', (select count(*) from unnest(res) r where r), 'total', coalesce(array_length(res, 1), 0), 'results', to_jsonb(res))
    || case when p_kind = 'group' then jsonb_build_object('by_item', by_item) else '{}'::jsonb end;
end $$;
