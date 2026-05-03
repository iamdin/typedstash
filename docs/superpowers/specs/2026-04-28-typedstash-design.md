# typedstash 设计

## 定位

typedstash 是一个新的 npm 包，用来做 typed JSON store：既可以存 app config，也可以存 CLI state、轻量本地 JSON 数据。它不是 `conf` 兼容层，也不承诺兼容 `conf` 的 API、migration 语义或内部字段。

实现会复用上游成熟的本地文件存储能力，例如 atomic write、dot notation、watch、events、encryption、env-paths 默认目录、custom serialize/deserialize、iterator、`defaults`、`clearInvalidConfig` 等。但这些是 typedstash 自己的行为契约，不是兼容目标。

对外默认导出类名为 `Store`：

```ts
import Store from 'typedstash';
```

## Schema

`schema` 接受 zod schema。写入和读取时都以 zod 结果作为数据契约。

```ts
import Store from 'typedstash';
import {z} from 'zod';

const store = new Store({
	projectName: 'foo',
	schema: z.object({
		volume: z.number().min(0).max(100).default(50),
		endpoint: z.string().url().optional(),
	}),
});
```

规则：

- zod `.default()` 会在首次加载或缺失字段时补齐默认值。
- `defaults` option 保留，并且优先于 zod default。
- required 字段如果没有 `.default()` 或 `.optional()`，必须已经存在于文件里。
- 非 zod schema 直接抛 `TypeError`。
- 不支持 JSON Schema、AJV、`rootSchema`、`ajvOptions`。

## Numeric Version

版本属于每个 store，而不是 app/package version。

```ts
const v1 = z.object({name: z.string()});
const v2 = z.object({name: z.string(), count: z.number().default(0)});
const v3 = z.object({displayName: z.string(), count: z.number()});

const store = new Store({
	projectName: 'foo',
	schemas: [v1, v2, v3] as const,
	migrations: [
		data => ({...data, count: 0}),
		data => ({displayName: data.name, count: data.count}),
	],
});
```

规则：

- `schemas.length` 是当前数据格式版本。
- `migrations[i]` 表示 `i + 1` 到 `i + 2` 的纯函数迁移。
- `migrations.length` 必须等于 `schemas.length - 1`。
- migration 不接收可变 store，只接收旧数据并返回新数据。
- 每步迁移后用目标 schema 校验。
- 每步成功后立刻写 checkpoint。
- migration 抛错或目标 schema 校验失败时，不写入失败步骤结果。
- 文件版本大于当前 schema version 时抛错，避免旧代码覆盖新格式数据。
- 不支持 semver migration、range migration、`projectVersion`。

## File Format

typedstash 唯一管理的持久化字段是顶层 `__version`：

```json
{
	"__version": 2,
	"name": "alice",
	"count": 1
}
```

规则：

- `__version` 是正整数。
- 文件缺少 `__version` 时按 version 1 处理。
- 公开 API 不暴露 `__version`：`store` getter、iterator、`size`、`get`、`has` 都只返回用户数据。
- 公开 mutator 不能写入或删除 `__version` / `__version.*`。
- migration 输出里的 `__version` 会被剥离，由库按目标版本写入。
- `__internal__` 没有任何特殊含义，是普通用户数据。

## Failure Protection

迁移失败保护范围只覆盖 typedstash 管理的 JSON 文件：

- migration 函数抛错：保留上一个成功 checkpoint。
- 目标 schema 校验失败：保留上一个成功 checkpoint。
- 写盘使用 atomic write，避免半截 JSON。
- migration 内部的外部副作用，例如网络请求、数据库写入、其他文件写入，不在回滚保护范围内。

## Publish Shape

包名：`typedstash`

发布内容只包含构建产物：

```json
{
	"exports": {
		"types": "./dist/index.d.ts",
		"default": "./dist/index.js"
	},
	"files": [
		"dist"
	]
}
```

`zod` 是 peer dependency，调用方必须安装。

## Test Contract

必须覆盖：

- zod schema valid/invalid/default/clearInvalidConfig。
- numeric migration 单步、多步、失败 checkpoint、future version、非法 version。
- `__version` 保留字段保护。
- `__internal__` 普通用户数据。
- package export e2e：build 后从 `typedstash` 包名导入。
- package publish lint：`publint --pack bun`。

目标命令：

```sh
bun test
bun run test:e2e
bun run typecheck
bun run publish:check
npm publish --dry-run --access public
```
