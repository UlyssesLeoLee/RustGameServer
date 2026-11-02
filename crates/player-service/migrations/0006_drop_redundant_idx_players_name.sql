-- player-service migration 0006_drop_redundant_idx_players_name (per P1-01)
-- 冗余索引移除：idx_players_name 与 players_name_key (UNIQUE on name) 重复
-- players 表在 0001_init.sql 中定义: name TEXT NOT NULL UNIQUE 自动创建 players_name_key
-- idx_players_name 是在同一列 (name) 上的非唯一索引，完全冗余
-- 写放大：每次 INSERT/UPDATE 维护两份索引，存储浪费

DROP INDEX IF EXISTS idx_players_name;