# typedstash 实施计划

## 当前决策

typedstash 作为新包发布，不做 `conf` 兼容承诺。

这带来三个实现边界：

- 公共入口使用 `Store`，包名和示例统一为 `typedstash`。
- 只保留 typedstash 自己的 schema、migration、reserved field 契约。
- 不保留 `conf` 的 `__internal__.migrations.version` 语义；`__internal__` 是普通用户数据。

## 已完成实现

核心实现：

- zod 替换 JSON Schema/AJV。
- numeric per-store migration 替换 semver/projectVersion。
- `schemas.length` 作为当前版本。
- `migrations[i]` 作为 `i + 1` 到 `i + 2` 的纯函数迁移。
- 每步迁移后目标 schema 校验。
- 每步成功后写入 checkpoint。
- 文件版本大于当前 schema version 时抛错。
- 顶层 `__version` 是唯一 typedstash 管理字段。
- 公开 API 隐藏并保护 `__version`。
- `__internal__` 不再作为内部 key。

包发布：

- npm package name: `typedstash`
- root export 指向 `dist/index.js` / `dist/index.d.ts`
- `"files": ["dist"]`
- `zod` 是 peer dependency
- `publint` 已加入 `publish:check`
- `prepublishOnly` 执行 `publish:check`

## 测试结构

运行测试只保留 typedstash 当前契约的测试。

- `test/store-core.test.ts`: JSON store 基础行为、路径、dot notation、events、serialization、encryption、clearInvalidConfig。
- `test/store-watch.test.ts`: watch 行为。
- `test/zod-schema.test.ts`: zod schema/default/invalid handling。
- `test/numeric-version.test.ts`: numeric version、reserved key、`__internal__` 普通数据。
- `test/migrations.test.ts`: migration checkpoint、失败保护、非法版本。
- `test/types.test.ts`: schema inference 和 migration tuple 类型。
- `test/e2e.ts`: build 后通过包名 `typedstash` 导入。

## 验收命令

每次准备发布前跑：

```sh
bun test
bun run typecheck
bun run test:e2e
bun run publish:check
npm publish --dry-run --access public
git diff --check
```

通过后实际发布：

```sh
npm publish --access public
```

注意：`npm publish --dry-run` 能验证包内容和本地发布流程，但不能 100% 保证 npm registry 不再触发命名相似度拦截。`typedstash` 已按未占用的 unscoped name 设计。

## 后续可选项

- 给 README 增加更完整的 JSON store 场景示例。
- 增加 npm provenance / trusted publishing 配置。
- 增加 changelog 和 release 脚本。
