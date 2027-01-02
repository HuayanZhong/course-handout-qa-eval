-- RPC 校验：检索候选召回 match_chunks_fts / match_chunks_vector（FOMA-37 T5 / A-3 裁决）
--
-- 状态：待执行（本地无真实 Supabase 连接，未在真实库上运行）
-- 执行步骤：
--   1. 在 Supabase 测试项目（非生产）应用迁移（含 `20270102020000_sync_index_tables.sql` 与
--      `20270102025000_retrieval_rpc.sql`；确认 pgvector 扩展位于 `extensions` schema）；
--   2. 使用服务端数据库连接串执行：
--      `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_retrieval_rpc.sql`；
--   3. 期望脚本无报错完成（所有断言通过）。脚本以 BEGIN 包裹、末尾 ROLLBACK，不残留合成数据。
--   4. T15 实测项：pgvector schema / OPERATOR(extensions.<=>) / 调用方 `$3::vector` 强转 search_path。
-- 人工签字：待服务端与数据 / 架构师 / RAG 与评测复核后在 PR 记录（日期 + 姓名）。
--
-- 覆盖用例：
--   RP-01 RPC 函数属性与权限：SECURITY INVOKER + 固定 search_path；authenticated 可执行；anon / public 无权限；
--   RP-02 FTS：仅命中 index_status='ready' + is_active + 同 workspace + 同 handoutVersionId 的片段；
--         score = ts_rank（>0）、rank 1-based 连续、score desc / chunk_id asc 排序与 tie-break；
--         空 / null 查询、p_match_count <= 0 返回 0 行；p_match_count 截断；
--   RP-03 向量：score = 1 - cosine distance；min_similarity 阈值过滤；dist asc 排序；仅 ready + active；
--         跨 workspace 显式过滤；RLS 以 authenticated 上下文生效；
--   RP-04 调用方 RLS 上下文：authenticated workspace B claims 查 workspace A 返回 0 行。
-- 数据均为合成 UUID / 合成文本 / 合成向量，不包含真实讲义 / 用户信息。

begin;

-- 夹具（owner 写入，绕过 RLS）：workspace A 版本 VA / 另一版本 VA2；workspace B 版本 VB
insert into public.handout (id, workspace_id, title, version)
values
  ('10000000-0000-4000-8000-000000010001', 'aaaaaaaa-0000-4000-8000-000000000001', 'RPC 合成讲义 A', '1'),
  ('10000000-0000-4000-8000-000000010002', 'bbbbbbbb-0000-4000-8000-000000000002', 'RPC 合成讲义 B', '1');

insert into public.handout_version (id, workspace_id, handout_id, structure_version, structure_content_hash)
values
  ('20000000-0000-4000-8000-000000010001', 'aaaaaaaa-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000010001', 1, repeat('a', 64)),
  ('20000000-0000-4000-8000-000000010002', 'aaaaaaaa-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000010001', 1, repeat('a', 64)),
  ('20000000-0000-4000-8000-000000010003', 'bbbbbbbb-0000-4000-8000-000000000002',
   '10000000-0000-4000-8000-000000010002', 1, repeat('b', 64));

-- 合成向量：e1 = [1,0,...]，e_mix = [0.8,0.6,0,...]（与 e1 余弦相似度 0.8），e_orth = [0,1,0,...]（相似度 0）
create temp table _vec (name text primary key, value extensions.vector(1024));
insert into _vec (name, value) values
  ('e1', ('[1,' || repeat('0,', 1022) || '0]')::extensions.vector(1024)),
  ('e_mix', ('[0.8,0.6,' || repeat('0,', 1021) || '0]')::extensions.vector(1024)),
  ('e_orth', ('[0,1,' || repeat('0,', 1021) || '0]')::extensions.vector(1024));
grant select on table _vec to authenticated;

-- 片段夹具：
--   A1  ready+active  FTS 命中 "二叉树 遍历"；向量 e1；order 1
--   A2  ready+active  FTS 命中 "二叉树"（词频低）；向量 e_mix；order 2
--   A3  ready+active  FTS 命中 "二叉树 遍历 二叉树 遍历"（词频高）；向量 e_orth（低于阈值被向量过滤）；order 3
--   A4  ready+inactive 旧行（重切替换后；应被 FTS / 向量排除）
--   A5  pendingIndex+active（未就绪；应被排除）且带 index_error_code（派生 failed）
--   AV2 ready+active 另一 handoutVersionId（应被排除）
--   B1  workspace B ready+active（应被排除）
insert into public.chunk (
  workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end, char_count,
  chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
  start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
  page_status, page_start, page_end, page_spans, page_unavailable_reason,
  oversized_split, short_chunk_reason, heading_path, chapter_id, section_id, subsection_id,
  index_status, is_active, tsvector, embedding, embedding_model_version, tokenizer_version, indexed_at,
  index_error_code
)
select
  v.workspace_id, v.handout_version_id, v.chunk_id, v.order_index, '合成片段', 0, 4, 4,
  'unattached', '__unattached__', 'p-1', 'p-1', 'p-1', 'p-1',
  '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
  '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
  '["p-1"]'::jsonb,
  'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, null,
  false, 'SHORT_CHAPTER', '[]'::jsonb, null, null, null,
  v.index_status, v.is_active, v.tsvector, (select vec.value from _vec vec where vec.name = v.vec_name),
  'qwen3-embedding-8b', 'handout-fts-v1',
  case when v.index_status = 'ready' then now() else null end, v.index_error_code
from (
  values
    ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, '20000000-0000-4000-8000-000000010001'::uuid,
     'chk_1111111111111101', 1, 'ready', true,
     to_tsvector('simple', '二叉树 遍历'), 'e1', null::text),
    ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, '20000000-0000-4000-8000-000000010001'::uuid,
     'chk_1111111111111102', 2, 'ready', true,
     to_tsvector('simple', '二叉树'), 'e_mix', null::text),
    ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, '20000000-0000-4000-8000-000000010001'::uuid,
     'chk_1111111111111103', 3, 'ready', true,
     to_tsvector('simple', '二叉树 遍历 二叉树 遍历'), 'e_orth', null::text),
    ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, '20000000-0000-4000-8000-000000010001'::uuid,
     'chk_1111111111111104', 4, 'ready', false,
     to_tsvector('simple', '二叉树 遍历'), 'e1', null::text),
    ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, '20000000-0000-4000-8000-000000010001'::uuid,
     'chk_1111111111111105', 5, 'pendingIndex', true,
     null::tsvector, null::text, 'MODEL_TIMEOUT'),
    ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, '20000000-0000-4000-8000-000000010002'::uuid,
     'chk_1111111111111106', 1, 'ready', true,
     to_tsvector('simple', '二叉树 遍历'), 'e1', null::text),
    ('bbbbbbbb-0000-4000-8000-000000000002'::uuid, '20000000-0000-4000-8000-000000010003'::uuid,
     'chk_1111111111111107', 1, 'ready', true,
     to_tsvector('simple', '二叉树 遍历'), 'e1', null::text)
) as v(workspace_id, handout_version_id, chunk_id, order_index, index_status, is_active,
       tsvector, vec_name, index_error_code);

-- RP-01：函数属性与权限
do $$
begin
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.match_chunks_fts(uuid,uuid,text,integer)'::regprocedure
      and p.prosecdef = false
  ) then
    raise exception 'RP-01 failed: match_chunks_fts must be SECURITY INVOKER';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.match_chunks_vector(uuid,uuid,extensions.vector,integer,double precision)'::regprocedure
      and p.prosecdef = false
  ) then
    raise exception 'RP-01 failed: match_chunks_vector must be SECURITY INVOKER';
  end if;
  if not exists (
    select 1
    from pg_proc p, unnest(coalesce(p.proconfig, array[]::text[])) as cfg
    where p.oid = 'public.match_chunks_fts(uuid,uuid,text,integer)'::regprocedure
      and cfg like 'search_path=%'
  ) then
    raise exception 'RP-01 failed: match_chunks_fts must fix search_path';
  end if;
  if not exists (
    select 1
    from pg_proc p, unnest(coalesce(p.proconfig, array[]::text[])) as cfg
    where p.oid = 'public.match_chunks_vector(uuid,uuid,extensions.vector,integer,double precision)'::regprocedure
      and cfg like 'search_path=%'
  ) then
    raise exception 'RP-01 failed: match_chunks_vector must fix search_path';
  end if;

  if not has_function_privilege('authenticated', 'public.match_chunks_fts(uuid,uuid,text,integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.match_chunks_vector(uuid,uuid,extensions.vector,integer,double precision)', 'EXECUTE') then
    raise exception 'RP-01 failed: authenticated must execute both RPCs';
  end if;
  if has_function_privilege('anon', 'public.match_chunks_fts(uuid,uuid,text,integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.match_chunks_vector(uuid,uuid,extensions.vector,integer,double precision)', 'EXECUTE') then
    raise exception 'RP-01 failed: anon must NOT execute RPCs';
  end if;
  if exists (
    select 1
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.match_chunks_fts(uuid,uuid,text,integer)'::regprocedure
      and a.grantee = 0
  ) then
    raise exception 'RP-01 failed: PUBLIC must NOT execute match_chunks_fts';
  end if;
  if exists (
    select 1
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.match_chunks_vector(uuid,uuid,extensions.vector,integer,double precision)'::regprocedure
      and a.grantee = 0
  ) then
    raise exception 'RP-01 failed: PUBLIC must NOT execute match_chunks_vector';
  end if;
end
$$;

-- RP-02 / RP-03 / RP-04：authenticated workspace A claims
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);

do $$
declare
  v_ids text[];
  v_ranks integer[];
  v_scores double precision[];
  v_count integer;
  v_expected_score_a1 double precision;
  v_expected_score_a3 double precision;
  v_expected_score_a2 double precision;
begin
  -- FTS：仅 ready + active + 同 workspace + 同版本；A3 词频最高应排第一，A1/A2 tie-break chunk_id asc
  select array_agg(chunk_id order by "rank"), array_agg("rank" order by "rank"),
         array_agg(score order by "rank")
    into v_ids, v_ranks, v_scores
  from public.match_chunks_fts(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    '''二叉树'' | ''遍历''',
    10
  );
  if v_ids is distinct from array['chk_1111111111111103', 'chk_1111111111111101', 'chk_1111111111111102'] then
    raise exception 'RP-02 failed: unexpected FTS order % (ranks % scores %)', v_ids, v_ranks, v_scores;
  end if;
  if v_ranks is distinct from array[1, 2, 3] then
    raise exception 'RP-02 failed: FTS rank must be 1-based consecutive, got %', v_ranks;
  end if;
  v_expected_score_a3 := v_scores[1];
  v_expected_score_a1 := v_scores[2];
  v_expected_score_a2 := v_scores[3];
  if not (v_expected_score_a3 > v_expected_score_a1 and v_expected_score_a1 > v_expected_score_a2 and v_expected_score_a2 > 0) then
    raise exception 'RP-02 failed: FTS scores must be strictly descending and > 0 (ts_rank), got %', v_scores;
  end if;

  -- p_match_count 截断
  select count(*) into v_count
  from public.match_chunks_fts(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    '''二叉树'' | ''遍历''',
    2
  );
  if v_count <> 2 then
    raise exception 'RP-02 failed: p_match_count limit expected 2, got %', v_count;
  end if;

  -- 空 / null 查询与 p_match_count <= 0 防御
  select count(*) into v_count
  from public.match_chunks_fts(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    '',
    10
  );
  if v_count <> 0 then raise exception 'RP-02 failed: empty tsquery must return 0 rows'; end if;
  select count(*) into v_count
  from public.match_chunks_fts(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    null,
    10
  );
  if v_count <> 0 then raise exception 'RP-02 failed: null tsquery must return 0 rows'; end if;
  select count(*) into v_count
  from public.match_chunks_fts(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    '''二叉树''',
    0
  );
  if v_count <> 0 then raise exception 'RP-02 failed: p_match_count=0 must return 0 rows'; end if;

  -- 向量：e1 查询；A1(e1) score=1 > A2(e_mix) score=0.8；A3(e_orth) 相似度 0 低于阈值被过滤；
  -- inactive / pendingIndex / 其它版本 / 其它 workspace 被过滤
  select array_agg(chunk_id order by "rank"), array_agg("rank" order by "rank"),
         array_agg(score order by "rank")
    into v_ids, v_ranks, v_scores
  from public.match_chunks_vector(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    (select value from _vec where name = 'e1'),
    10,
    0.35::double precision
  );
  if v_ids is distinct from array['chk_1111111111111101', 'chk_1111111111111102'] then
    raise exception 'RP-03 failed: unexpected vector matches % (scores %)', v_ids, v_scores;
  end if;
  if v_ranks is distinct from array[1, 2] then
    raise exception 'RP-03 failed: vector rank must be 1-based consecutive, got %', v_ranks;
  end if;
  if abs(v_scores[1] - 1.0) > 0.0001 or abs(v_scores[2] - 0.8) > 0.0001 then
    raise exception 'RP-03 failed: expected scores ~1.0 / ~0.8 (1 - cosine distance), got %', v_scores;
  end if;

  -- p_match_count 截断
  select count(*) into v_count
  from public.match_chunks_vector(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    (select value from _vec where name = 'e1'),
    1,
    0.35::double precision
  );
  if v_count <> 1 then
    raise exception 'RP-03 failed: p_match_count limit expected 1, got %', v_count;
  end if;

  -- 跨 workspace 参数显式过滤（A claims 调 B workspace 参数 → 0 行）
  select count(*) into v_count
  from public.match_chunks_fts(
    'bbbbbbbb-0000-4000-8000-000000000002'::uuid,
    '20000000-0000-4000-8000-000000010003'::uuid,
    '''二叉树'' | ''遍历''',
    10
  );
  if v_count <> 0 then
    raise exception 'RP-03 failed: cross-workspace FTS must return 0 rows';
  end if;
end
$$;

-- RP-04：workspace B claims 查 workspace A 参数 → RLS + 显式过滤双保险 0 行
reset role;
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["bbbbbbbb-0000-4000-8000-000000000002"]}',
  true
);
set local role authenticated;

do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.match_chunks_vector(
    'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000010001'::uuid,
    (select value from _vec where name = 'e1'),
    10,
    0.35::double precision
  );
  if v_count <> 0 then
    raise exception 'RP-04 failed: cross-workspace vector must return 0 rows, got %', v_count;
  end if;
end
$$;

reset role;
rollback;
