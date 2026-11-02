-- i18n-service migration 0002_drop_redundant_idx_i18n_key (per P1-01)
-- 冗余索引移除：idx_i18n_key 与 PK (key, locale) 左侧列 key 重复
-- i18n_texts 表在 0001_init.sql 中定义: PRIMARY KEY (key, locale)
-- PostgreSQL 的复合主键 (key, locale) 自动支持左侧前缀查询 (key)
-- idx_i18n_key 是在同一列 (key) 上的单列索引，完全冗余
-- 写放大：每次 INSERT/UPDATE 维护两份索引，存储浪费

DROP INDEX IF EXISTS idx_i18n_key;