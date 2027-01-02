-- FOMA-37 切片 2 / T6（迁移 3）：pgmq 索引重建队列 + maintenance_policy 保留期 + pg_cron 库内维护任务
-- 只前进迁移（不可回改）；高风险路径：队列 / 定时任务 / SECURITY DEFINER 函数须人工复核签字。
--
-- 状态：待执行（本地 / CI 无真实 Supabase 连接，未在真实库上运行；真实执行证据在 T15 受控联调补录）。
-- 执行步骤（T15，测试项目，非生产）：
--   1. `supabase db push` 应用迁移；**pgmq 扩展安装方式与 schema 名在测试项目确认后回写本注释**
--      （Supabase 托管项目若通过 Dashboard / `with schema extensions` 安装 pgmq，需核对 `pgmq.create` / `pgmq.send` /
--      `pgmq.read` 所在 schema，并同步调整本迁移与 `supabase/tests/rls_pgmq_cron.sql` 的 schema 断言）；
--   2. `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_pgmq_cron.sql`（事务包裹、末尾 ROLLBACK）；
--   3. 记录执行证据 + 复核签字。
--
-- SECURITY DEFINER 登记（同步登记于 supabase/README.md；均固定 search_path=''、撤销 public / anon / authenticated 执行、
-- 无外部 HTTP / 模型调用，仅由 postgres 执行）：
--   - public.handout_cleanup_biz_trace()
--   - public.handout_cleanup_idempotency()
--   - public.handout_scan_stale_pending_index()
--
-- 不创建悬空导出清理 job：`handout_cleanup_export_artifacts` 随模块 5 导出表迁移再建（本迁移仅保留注释占位）。

-- ---------------------------------------------------------------------------
-- pgmq：索引重建队列 index_rebuild（仅服务端数据库角色可访问；IndexModule 唯一消费）
-- 消息结构（契约约定，写入 / 消费由 NestJS 服务端完成）：
--   { taskId, workspaceId, handoutVersionId, chunkIds?, reason }
-- 在线问答与同步写入不走队列；入队由 SyncModule 在与同步写入同一事务内完成。
-- ---------------------------------------------------------------------------
create extension if not exists pgmq;

-- pgmq.create 非幂等（重复执行会报队列已存在）：先判队列表是否存在；T15 若 pgmq 安装 schema 不同需同步调整。
do $$
begin
  if pg_catalog.to_regclass('pgmq.q_index_rebuild') is null then
    perform pgmq.create('index_rebuild');
  end if;
end
$$;

revoke all on schema pgmq from public, anon, authenticated;
revoke all on all tables in schema pgmq from public, anon, authenticated;
revoke all on all sequences in schema pgmq from public, anon, authenticated;
revoke all on all functions in schema pgmq from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- maintenance_policy：单行保留期策略（默认 90 / 30 / 30 天，首领决定 Q-02）；
-- anon / authenticated 无任何权限；仅维护函数（SECURITY DEFINER owner）读取。
-- ---------------------------------------------------------------------------
create table public.maintenance_policy (
  id smallint primary key default 1,
  trace_retention_days integer not null default 90,
  export_retention_days integer not null default 30,
  idempotency_retention_days integer not null default 30,
  updated_at timestamptz not null default now(),
  constraint maintenance_policy_singleton_chk check (id = 1),
  constraint maintenance_policy_trace_chk check (trace_retention_days >= 1),
  constraint maintenance_policy_export_chk check (export_retention_days >= 1),
  constraint maintenance_policy_idempotency_chk check (idempotency_retention_days >= 1)
);

insert into public.maintenance_policy (id) values (1) on conflict (id) do nothing;

alter table public.maintenance_policy enable row level security;
revoke all on table public.maintenance_policy from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 维护函数（仅库内 SQL：DELETE / UPDATE 本库表；无 HTTP / 模型调用）
-- ---------------------------------------------------------------------------
create or replace function public.handout_cleanup_biz_trace()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer;
  v_deleted integer;
begin
  select p.trace_retention_days into v_days from public.maintenance_policy p where p.id = 1;
  v_days := coalesce(v_days, 90);
  delete from public.biz_trace t
  where t.created_at < pg_catalog.now() - pg_catalog.make_interval(days => v_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

create or replace function public.handout_cleanup_idempotency()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer;
  v_deleted integer;
begin
  select p.idempotency_retention_days into v_days
  from public.maintenance_policy p
  where p.id = 1;
  v_days := coalesce(v_days, 30);
  delete from public.idempotency_key k
  where k.created_at < pg_catalog.now() - pg_catalog.make_interval(days => v_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- 每小时扫描超时 pendingIndex（超过 30 分钟未完成索引）：保持 index_status='pendingIndex' 并写
-- index_error_code='MODEL_TIMEOUT'（契约派生 indexStatus='failed' = pendingIndex 且 index_error_code is not null，
-- 见 FOMA-37 A-1 / A-4）；updated_at 刷新，避免重复标记；供重试 / 观测。
create or replace function public.handout_scan_stale_pending_index()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  update public.chunk c
  set index_error_code = 'MODEL_TIMEOUT',
      updated_at = pg_catalog.now()
  where c.is_active
    and c.index_status = 'pendingIndex'
    and c.updated_at < pg_catalog.now() - interval '30 minutes';
  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.handout_cleanup_biz_trace() from public, anon, authenticated;
revoke all on function public.handout_cleanup_idempotency() from public, anon, authenticated;
revoke all on function public.handout_scan_stale_pending_index() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- pg_cron 定时任务（UTC；仅库内 SQL；由 postgres 执行；失败不阻塞在线）
-- 占位（随模块 5 导出表迁移再建，不创建悬空 job）：handout_cleanup_export_artifacts（每日清理过期导出产物）。
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;

do $$
begin
  if pg_catalog.to_regclass('cron.job') is not null then
    if not exists (select 1 from cron.job where jobname = 'handout_cleanup_biz_trace') then
      perform cron.schedule(
        'handout_cleanup_biz_trace',
        '15 3 * * *',
        'select public.handout_cleanup_biz_trace()'
      );
    end if;
    if not exists (select 1 from cron.job where jobname = 'handout_cleanup_idempotency') then
      perform cron.schedule(
        'handout_cleanup_idempotency',
        '25 3 * * *',
        'select public.handout_cleanup_idempotency()'
      );
    end if;
    if not exists (select 1 from cron.job where jobname = 'handout_scan_stale_pending_index') then
      perform cron.schedule(
        'handout_scan_stale_pending_index',
        '5 * * * *',
        'select public.handout_scan_stale_pending_index()'
      );
    end if;
  end if;
end
$$;
