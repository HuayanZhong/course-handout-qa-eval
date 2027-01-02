-- FOMA-37 切片 2 / T5 迁移 2b（A-3 裁决）：检索候选召回 RPC（match_chunks_fts / match_chunks_vector）
-- 与 chunk 表列签名耦合，随切片 2 同 PR 落地；不写 RRF / 综合排序 / 重排（由检索编排层确定性完成）。
-- 只前进迁移（不可回改）；高风险路径：RPC 权限 / RLS 交互须人工复核签字。
--
-- 状态：待执行（本地 / CI 无真实 Supabase 连接，未在真实库上运行；真实执行证据在 T15 受控联调补录）。
-- 执行步骤（T15，测试项目，非生产）：
--   1. `supabase db push` 应用迁移（依赖 20270102020000_sync_index_tables.sql 的 chunk 表与 pgvector）；
--   2. `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_retrieval_rpc.sql`（事务包裹、末尾 ROLLBACK）；
--   3. T15 实测项：pgvector 扩展 schema（`extensions.vector` / `OPERATOR(extensions.<=>)` 与连接 search_path）；
--      调用方 `retrieval-rpc.ts` 的 `$3::vector` 强转需连接 search_path 可解析 vector 类型（或改为
--      `$3::extensions.vector(1024)`）；记录执行证据 + 复核签字。
--
-- 评分口径（RAG 与评测 2027-01-02 定稿；架构师 A-3 裁决）：
--   - 共同过滤：workspace_id = p_workspace_id and handout_version_id = p_handout_version_id
--     and index_status = 'ready' and is_active；
--   - FTS：to_tsquery('simple', p_query_tsquery)，score = ts_rank(tsvector, tsq)（默认权重 {0.1,0.2,0.4,1.0}，
--     normalization 0；不自定义权重 / 不用 ts_rank_cd），过滤 tsvector @@ tsq 且 score > 0；
--     p_query_tsquery 为 null / 空串 / p_match_count <= 0 直接返回 0 行（纵深防御，不依赖 AND 求值顺序）；
--   - 向量：dist = embedding <=> query_embedding，score = 1 - dist；过滤 embedding is not null 且
--     score >= p_min_similarity；按 dist asc, chunk_id asc 排序与排名（便于 HNSW 走索引；tie-break 不依赖浮点相等）；
--   - 当前实现为过滤后精确排序（row_number over dist/score, chunk_id）；planner 不走 HNSW ANN 排序
--     （全量过滤 + Sort，结果确定可复现）；HNSW 索引留作后续 ANN 路径或 T15 EXPLAIN 留证；
--   - 两 RPC 返回 table(chunk_id text, "rank" integer, score double precision)，1-based row_number，
--     order by score desc, chunk_id asc（FTS）/ dist asc, chunk_id asc（向量），limit p_match_count；
--   - SECURITY INVOKER + 固定 search_path=''（在调用方 authenticated RLS 上下文中执行）；
--     revoke all from public, anon; grant execute to authenticated；登记 supabase/README.md RPC 表。

-- ---------------------------------------------------------------------------
-- match_chunks_fts：全文检索候选召回（tsvector 由 T8 以 to_tsvector('simple', buildTsvectorText(text)) 预分词写入）
-- ---------------------------------------------------------------------------
create or replace function public.match_chunks_fts(
  p_workspace_id uuid,
  p_handout_version_id uuid,
  p_query_tsquery text,
  p_match_count integer
)
returns table (chunk_id text, "rank" integer, score double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  with query as (
    select case
      when p_match_count is null or p_match_count <= 0 then null::tsquery
      when p_query_tsquery is null or pg_catalog.btrim(p_query_tsquery) = '' then null::tsquery
      else pg_catalog.to_tsquery('simple', p_query_tsquery)
    end as tsq
  ),
  scored as (
    select
      c.chunk_id,
      pg_catalog.ts_rank(c.tsvector, q.tsq)::double precision as score
    from public.chunk c
    cross join query q
    where q.tsq is not null
      and c.workspace_id = p_workspace_id
      and c.handout_version_id = p_handout_version_id
      and c.index_status = 'ready'
      and c.is_active
      and c.tsvector is not null
      and c.tsvector @@ q.tsq
  ),
  ranked as (
    select
      s.chunk_id,
      s.score,
      row_number() over (order by s.score desc, s.chunk_id asc)::integer as "rank"
    from scored s
    where s.score > 0
  )
  select r.chunk_id, r."rank", r.score
  from ranked r
  where r."rank" <= p_match_count
  order by r."rank" asc;
$$;

-- ---------------------------------------------------------------------------
-- match_chunks_vector：向量候选召回（cosine distance → score = 1 - dist）
-- ---------------------------------------------------------------------------
create or replace function public.match_chunks_vector(
  p_workspace_id uuid,
  p_handout_version_id uuid,
  p_query_embedding extensions.vector(1024),
  p_match_count integer,
  p_min_similarity double precision
)
returns table (chunk_id text, "rank" integer, score double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  with scored as (
    select
      c.chunk_id,
      c.embedding OPERATOR(extensions.<=>) p_query_embedding as dist
    from public.chunk c
    where p_match_count is not null
      and p_match_count > 0
      and p_query_embedding is not null
      and c.workspace_id = p_workspace_id
      and c.handout_version_id = p_handout_version_id
      and c.index_status = 'ready'
      and c.is_active
      and c.embedding is not null
      and (1 - (c.embedding OPERATOR(extensions.<=>) p_query_embedding)) >= coalesce(p_min_similarity, 0)
  ),
  ranked as (
    select
      s.chunk_id,
      (1 - s.dist)::double precision as score,
      pg_catalog.row_number() over (order by s.dist asc, s.chunk_id asc)::integer as "rank"
    from scored s
  )
  select r.chunk_id, r."rank", r.score
  from ranked r
  where r."rank" <= p_match_count
  order by r."rank" asc;
$$;

revoke all on function public.match_chunks_fts(uuid, uuid, text, integer) from public, anon;
revoke all on function public.match_chunks_vector(uuid, uuid, extensions.vector, integer, double precision)
  from public, anon;
grant execute on function public.match_chunks_fts(uuid, uuid, text, integer) to authenticated;
grant execute on function public.match_chunks_vector(uuid, uuid, extensions.vector, integer, double precision)
  to authenticated;
