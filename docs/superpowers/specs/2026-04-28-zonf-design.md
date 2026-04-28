# zonf 设计

> Fork of [`sindresorhus/conf`](https://github.com/sindresorhus/conf) v15.x with two targeted changes: zod schema validation, numeric per-store version.

## 1. 起源与定位

zonf 是 conf 的最小化 fork，只为解决两个使用痛点：

1. conf 的 schema 走 JSON Schema (AJV)，在 TS-first 项目里类型推导很弱
2. conf 的 migrations 走 semver，要求和 app 版本号绑定，不适合每个 store 各自演进

除此之外的一切（atomic write、events、iterator、`set(object)`、proxy、dot-prop 路径、env-paths 默认目录、`defaults`、`encryptionKey` 等）一律保留 conf 原貌，连接口名也不改。

工具链：
- **Runtime**: Node ≥ 20
- **Build / test / install**: Bun
- **Language**: TypeScript

## 2. 改动一：schema 换成 zod

### 原 conf API

```ts
new Conf({
  projectName: 'foo',
  schema: {
    foo: { type: 'number', minimum: 1, maximum: 100, default: 50 },
    bar: { type: 'string', format: 'url' },
  },
})
```

`schema` 是 JSON Schema 的 `properties` 对象，运行时由 AJV 校验。

### 改后

```ts
import { z } from 'zod'

new Store({
  projectName: 'foo',
  schema: z.object({
    foo: z.number().min(1).max(100).default(50),
    bar: z.string().url(),
  }),
})
```

`schema` 接受一个 `z.ZodType`（通常是 `z.ZodObject`）。

### 实现影响

删除依赖：`ajv`、`ajv-formats`、`json-schema-typed`。

代码层面：
- `_validate(data)` 内部从 `this._ajv.validate(...)` 改成 `this._schema.safeParse(data)`
- `_get(key)` / `_set(key, value)` 写盘前的 partial check 改成 zod 的 `pick`/`partial`/`safeParse` 组合
- `defaults` option **保留**（conf 原本就有，跟 zod `.default()` 共存：option 里给的 defaults 优先，缺失字段再走 zod `.default()`）

类型层面：
- `Store<T>` 的 `T` 从原来调用方手动声明的接口，改成由 `z.infer<typeof schema>` 推导，构造时自动绑定
- 所有 `get/set/has/delete/reset` 的 key 类型 = `keyof T`，value 类型 = `T[K]`

## 3. 改动二：版本系统换成数字

### 原 conf API

```ts
new Conf({
  projectName: 'foo',
  projectVersion: '2.1.0',                    // 通常 = package.json version
  migrations: {
    '0.0.1': store => store.set('debugPhase', true),
    '1.0.0': store => {
      store.delete('debugPhase')
      store.set('phase', '1.0.0')
    },
    '>=2.0.0': store => store.set('phase', '>=2.0.0'),
  },
})
```

特点：semver 字符串作 key，支持 range；`projectVersion` 假设和 app 版本一致；migration 是命令式 `(store) => void`。

### 改后

```ts
const v1 = z.object({ foo: z.string() })
const v2 = z.object({ foo: z.string(), bar: z.number().default(0) })
const v3 = z.object({ name: z.string(), bar: z.number() })   // foo 改名 name

new Store({
  projectName: 'foo',
  schemas: [v1, v2, v3] as const,             // 当前版本 = schemas.length = 3
  migrations: [
    (d) => ({ ...d, bar: 0 }),                // v1 → v2
    (d) => ({ name: d.foo, bar: d.bar }),     // v2 → v3
  ],
})
```

特点：
- **每个 store 自己的 version**，和 app 版本完全解耦
- 版本号是数组下标（数字），单调递增
- migration 是**纯函数** `(oldData) => newData`，不操作 store
- 每步迁移完用对应版本的 schema 校验一次（防止迁移函数写错导致脏数据落盘）

构造时校验（必要的结构性检查，conf 同等位置也是直接 throw）：
- `schemas` 至少 1 个元素
- `migrations.length === schemas.length - 1`（不一致直接 `throw new Error(...)`）

### 文件格式

新增 `__version` 字段在最外层：

```json
{
  "__version": 3,
  "name": "alice",
  "bar": 42
}
```

- 由库管理，用户 schema **约定**不包含 `__version` 字段（README 明确说明；不做运行时检查）
- 文件中 `__version` 缺失时按 `1` 处理（兼容旧文件 / 第一次启动）
- `__version > schemas.length`（文件版本比代码新）：**不抛错**，跳过迁移直接用当前 schema 校验，行为对齐 conf（conf 在 stored > project 时也只是 no-op）

### 加载流程

```
1. 文件不存在
   → defaults = currentSchema.parse({})（依赖 zod .default() 链）
   → 写入 { __version: schemas.length, ...defaults }
   → return defaults

2. 文件存在
   a. 读 + JSON.parse → raw
   b. version = raw.__version ?? 1，data = raw 去掉 __version
   c. schemas[version - 1].parse(data)（旧 schema 校验，确认文件没坏）
   d. for i = version; i < schemas.length; i++:
        data = migrations[i - 1](data)
        schemas[i].parse(data)            // 每步校验
   e. 如果 version 变了 → atomic 写回（带新 __version）
   f. return data
```

### 实现影响

删除依赖：`semver`。

代码层面：
- `_migrations` 字段类型变更
- `_versionInUse` / `_currentVersion` 改成数字
- semver 比较 (`semver.lte`) 直接换成 `<=`
- `beforeEachMigration` 回调签名调整（`fromVersion` / `toVersion` 从 string 变 number）

新增类型：

```ts
type Schemas = readonly [z.ZodType, ...z.ZodType[]]   // 至少一个

type MigrationsFor<S extends Schemas> = {
  // 长度 = S.length - 1
  // index i 的迁移：z.infer<S[i]> → z.infer<S[i + 1]>
}

type Current<S extends Schemas> = z.infer<S[LastIndex<S>]>
```

调用方写错 migration 类型时 TS 编译报错。

## 4. 保留不动的特性

来自 conf 原版，按原样工作：

| 特性 | 说明 |
|---|---|
| `cwd` / `configName` / `fileExtension` | 自定义路径与文件名 |
| `env-paths` 默认目录 | 不传 `cwd` 时按 OS 标准目录算 |
| `accessPropertiesByDotNotation` | `store.get('a.b.c')`（`dot-prop`） |
| atomic write | `atomically` 库，防 crash 损坏 |
| `onDidChange(key, cb)` / `onDidAnyChange(cb)` | 事件订阅 |
| iterator | `for (const [k, v] of store)` |
| `set(object)` 批量 | 一次写多个 key |
| `set(key, value)` proxy 替代 | `store.foo = 'bar'`（受 `accessPropertiesByDotNotation` 控制） |
| `clear()` / `reset(...keys)` | 重置到 defaults |
| `store` getter / `size` / `path` | 全量、计数、路径 |
| `clearInvalidConfig` | 文件损坏时是否清空（默认 true） |
| `migrations` 上的 `beforeEachMigration` 钩子 | 仅签名换数字 |
| 文件权限 `configFileMode` | 透传 |
| 序列化器 `serialize` / `deserialize` | 透传 |

## 5. 移除的特性

无。conf 所有 option 均保留。

## 6. 依赖对比

只有"被 zod / 数字版本直接顶替"的依赖会消失，其它一概不动：

| 依赖 | conf | zonf | 说明 |
|---|---|---|---|
| `ajv` | ✓ | ✗ | 被 zod 顶替 |
| `ajv-formats` | ✓ | ✗ | 同上 |
| `json-schema-typed` | ✓ | ✗ | 同上 |
| `semver` | ✓ | ✗ | 数字版本不需要 |
| `zod` | — | ✓ peer dep | 新增 |
| `atomically` | ✓ | ✓ | |
| `debounce-fn` | ✓ | ✓ | |
| `dot-prop` | ✓ | ✓ | |
| `env-paths` | ✓ | ✓ | |
| `uint8array-extras` | ✓ | ✓ | 加密保留 |

## 7. 项目结构

```
zonf/
  source/
    index.ts              # Store class + types export（fork 自 conf source/index.ts）
    types.ts              # Options / Schemas / Migrations / Current 类型
  test/
    index.test.ts         # fork 自 conf test/index.ts，删 schema/migration 旧用例，加 zod/numeric 用例
  package.json
  tsconfig.json
  README.md
  LICENSE                 # 保留 conf 原 MIT + 加 zonf 自己的 copyright
```

依赖管理与脚本：

```jsonc
{
  "scripts": {
    "test": "bun test",
    "build": "bun run tsc",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "atomically": "^2.0.3",
    "debounce-fn": "^6.0.0",
    "dot-prop": "^10.0.0",
    "env-paths": "^3.0.0",
    "uint8array-extras": "^1.5.0"
  },
  "peerDependencies": {
    "zod": "^3.23 || ^4"
  },
  "devDependencies": {
    "@types/bun": "latest",
    "typescript": "^5.9.2",
    "zod": "^3.23"
  },
  "engines": { "node": ">=20", "bun": ">=1.1" }
}
```

## 8. 测试策略

测试 runner：`bun:test`（`import { test, expect } from 'bun:test'`）。

- 沿用 conf 现有 ~3000 行 test 套件（fork 后改用 bun:test 写法，跑通证明保留特性没坏）
- 删除：JSON Schema 校验测试、semver migration 测试
- 新增：
  - zod schema 校验：合法 / 非法 / `.default()` 推导
  - 数字版本迁移：单步、跨多步、`__version` 缺失按 1 处理、`__version > schemas.length` 跳过迁移
  - 类型层（`expect-type`）：`Store<S>` 推导、`get/set` key 推导、`migrations` 数组类型推导

## 9. 不在 v1 范围

- 多进程文件锁（设计 hook，调用方未来传 `lock: true` 切到 `proper-lockfile`）
- 加密
- 异步 API
- 自定义版本号 key（始终是 `__version`）

## 10. License 合规

conf 是 MIT。fork 时：
- 保留原 LICENSE 文件（注明 Sindre Sorhus 的 copyright）
- 在 LICENSE 末尾追加 zonf 自己的 copyright 行
- README 顶部注明 "Forked from sindresorhus/conf"
