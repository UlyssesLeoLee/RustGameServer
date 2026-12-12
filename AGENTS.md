# RustGameServer — Agent 入口

本文件是始终加载的短入口，保持在 8 KiB 以内。任务专属流程和领域约束放在规范文档中，按需加载。

## 开始工作前

1. 检查当前 `Cargo.toml`、`rust-toolchain.toml`、相关源码、测试和 GitHub Actions workflow。
2. 通过 `docs/document-registry.toml` 与 `docs/README.md` 定位当前 canonical 文档，只加载本任务涉及的领域。
3. 日期化的 L-series 教训、旧派工简报和历史报告仅是历史证据；除非与当前代码、配置和测试核实一致，否则不得当作现行规则。

## 不可违反的约束

- **凭据安全**：不得输出或提交真实密钥、Token、证书私钥或生产连接串；使用仓库约定的示例占位值。
- **证据优先**：mock、stub、内存实现或仅覆盖错误分支的测试不能证明生产闭环；报告必须区分已实现、已测试和未验证。
- **并行隔离**：并行 Worker 使用独立 worktree/分支。写入前核对路径、HEAD 和 `git status`，不得写入主工作树或其他 Worker 的 worktree。
- **保留用户数据**：保护 dirty、untracked、ignored 文件和活动 worktree。未经明确授权，不得 force-push、批量 prune、删除远端分支、覆盖用户数据或整分支合并。
- **身份真实**：使用当前认证身份提交；不得冒充用户、伪造签名/审批或编造历史。
- **边界安全**：不得为了让测试通过而削弱鉴权、租户隔离、TLS、审计、取消或持久化语义。

## 按任务加载

- 需求、治理与决策：`docs/document-registry.toml`、`docs/README.md`、`docs/00-基准与治理/`。
- 领域架构与详细设计：只加载对应的 `docs/01-核心架构与设计模式/` 至相关领域目录中的文档。
- 测试与质量：`.github/workflows/rust-ci.yml`、`.github/workflows/docs-ci.yml` 和 `docs/06-测试与质量保障/`。
- Multica 专用 CLI/Agent Runtime：仅在实际使用 Multica 工作流时读取 `CLAUDE.md`；它不是所有任务的通用项目规范。

## 验证

CI workflow 是格式、Clippy、测试和文档门禁的事实来源。按改动范围先运行聚焦验证，再执行必要的完整门禁；准确报告未执行的检查。

本文件上限为 8 KiB。不要把一次性排障记录、Worker brief 或完整设计文档复制进来。
