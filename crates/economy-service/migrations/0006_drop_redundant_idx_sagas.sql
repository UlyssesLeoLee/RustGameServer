-- economy-service migration 0006_drop_redundant_idx_sagas (per P1-01)
-- 冗余索引移除：idx_sagas_command_id 与 uq_sagas_command_id 在 command_id 列重复
-- sagas 表在 0002_saga_init.sql 中定义:
--   CREATE UNIQUE INDEX IF NOT EXISTS uq_sagas_command_id ON sagas (command_id);
--   CREATE INDEX IF NOT EXISTS idx_sagas_command_id ON sagas (command_id);
-- uq_sagas_command_id 是唯一索引，同时满足唯一性约束和查询加速
-- idx_sagas_command_id 是在同一列 (command_id) 上的非唯一索引，完全冗余
-- 写放大：每次 INSERT/UPDATE 维护两份索引，存储浪费

DROP INDEX IF EXISTS idx_sagas_command_id;