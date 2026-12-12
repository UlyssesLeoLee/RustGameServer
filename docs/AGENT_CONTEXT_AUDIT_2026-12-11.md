# Agent 上下文审计（2026-12-11）

## 审计范围与证据

- 原根目录 `AGENTS.md`：Git tree 记录为 94,696 bytes，1,086 行、104 个标题。
- 内容包含大量日期化 L1–L37 排障经验、多个重复的 Worker/ST/batch 简报模板、阶段性决策、已知缺口和修订历史。
- 这些材料有审计价值，但不适合全部作为每次 Agent 进入仓库时的默认上下文。
- `.github/workflows/rust-ci.yml` 已定义 fmt、Clippy 和 workspace tests；`.github/workflows/docs-ci.yml` 已定义 Markdown 与链接检查。命令和工具链应以当前 workflow、`rust-toolchain.toml` 与 `Cargo.toml` 为准。
- `CLAUDE.md` 是独立的 Multica Agent Runtime/CLI 适配说明（约 15.5k 字符），不是 `AGENTS.md` 的重复副本；本次保留不动。

## 本次处理

1. 将根目录 `AGENTS.md` 改为短入口，保留凭据安全、证据真实性、worktree 隔离、用户数据保护和真实身份等稳定约束。
2. 日期化排障经验和历史模板不再自动加载；原文仍可从本次变更的父提交恢复。
3. 现有设计、需求、领域、测试和运维文档均未删除。
4. 在 `docs-ci.yml` 增加 8 KiB 上限检查，防止根入口重新积累历史材料。
5. `CLAUDE.md` 继续只在实际使用 Multica 工作流时加载，避免把工具专属上下文合并进通用入口。

## 规则分类

| 类型 | 处理 |
|---|---|
| 格式、Clippy、测试和文档检查 | 由现有 CI 执行，入口只指向 workflow |
| 当前领域需求与架构决策 | 保留在 document registry 指向的 canonical 文档中 |
| 稳定的安全和协作原则 | 保留在短入口 |
| 日期化排障经验、一次性 Worker brief、旧模板 | 保留在 Git 历史/既有报告中，按需查阅 |

## 盲法消融评估状态

本次未运行 A/B/C 盲法消融实验，不声称模型任务质量已经提升。当前可验证结果仅为减少默认加载文本并增加 CI 预算门禁。

后续选择缺陷修复、跨域功能实现、部署/回归修复三个任务；完整旧上下文、任务相关 canonical 文档、短入口三组各运行三次，使用独立盲评按正确性、测试、需求一致性、回归、安全性和成本评分。未证明有益的指令不应重新加入根入口。
