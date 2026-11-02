-- cluster-ops migration 0005_drop_redundant_idx_archive_policy (per P1-01)
-- 冗余索引移除：idx_archive_policy_realm_id 与 archive_policy_realm_id_key 在 realm_id 列重复
-- archive_policy 表在 0020_lcm_tables.sql 中定义:
--   realm_id UUID NOT NULL UNIQUE,  -- 自动创建 archive_policy_realm_id_key 唯一索引
--   CREATE INDEX IF NOT EXISTS idx_archive_policy_realm_id ON archive_policy (realm_id);
-- archive_policy_realm_id_key 是唯一索引，同时满足唯一性约束和查询加速
-- idx_archive_policy_realm_id 是在同一列 (realm_id) 上的非唯一索引，完全冗余
-- 写放大：每次 INSERT/UPDATE 维护两份索引，存储浪费

DROP INDEX IF EXISTS idx_archive_policy_realm_id;