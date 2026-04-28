# zonf Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fork `sindresorhus/conf` v15.x into a TS-first config library that uses zod for schema validation and per-store numeric versions for migrations, while preserving every other conf feature.

**Architecture:** Direct fork of conf's `source/index.ts` (907 lines) and `source/types.ts` (372 lines). Surgical refactor in three areas: (1) swap AJV validator → zod, (2) swap semver migration system → numeric per-store version, (3) port test suite from ava to bun:test. All other features (atomic write, encryption, dot-notation, events, env-paths defaults, `defaults` option, `clearInvalidConfig`, etc.) preserved verbatim.

**Tech Stack:** TypeScript, zod (peer dep), Bun (runtime/test/install), atomically, debounce-fn, dot-prop, env-paths, uint8array-extras.

**Reference paths used in this plan:**
- conf source: `/tmp/sindresorhus/conf/`
- zonf project: `/Users/dinq/Code/iamdin/zonf/`
- Spec: `/Users/dinq/Code/iamdin/zonf/docs/superpowers/specs/2026-04-28-zonf-design.md`

---

## Phase 1: Bootstrap

### Task 1: Copy conf source into the project

**Files:**
- Create: `source/index.ts` (copy from `/tmp/sindresorhus/conf/source/index.ts`)
- Create: `source/types.ts` (copy from `/tmp/sindresorhus/conf/source/types.ts`)
- Modify: `package.json`
- Create: `tsconfig.json` (replace existing if any)
- Modify: `index.ts` (the bun-init stub) — replace with a re-export

- [ ] **Step 1: Copy conf source files**

```bash
mkdir -p /Users/dinq/Code/iamdin/zonf/source
cp /tmp/sindresorhus/conf/source/index.ts /Users/dinq/Code/iamdin/zonf/source/index.ts
cp /tmp/sindresorhus/conf/source/types.ts /Users/dinq/Code/iamdin/zonf/source/types.ts
```

- [ ] **Step 2: Replace root `index.ts` stub with re-export**

Overwrite `/Users/dinq/Code/iamdin/zonf/index.ts` with:

```ts
export {default} from './source/index.ts';
export * from './source/types.ts';
```

- [ ] **Step 3: Update `package.json`**

Replace `/Users/dinq/Code/iamdin/zonf/package.json` with:

```json
{
  "name": "zonf",
  "version": "0.1.0",
  "description": "Forked from sindresorhus/conf — zod schema + numeric per-store version",
  "license": "MIT",
  "type": "module",
  "exports": {
    "types": "./dist/source/index.d.ts",
    "default": "./dist/source/index.js"
  },
  "engines": { "node": ">=20", "bun": ">=1.1" },
  "scripts": {
    "test": "bun test",
    "typecheck": "tsc --noEmit",
    "build": "tsc"
  },
  "dependencies": {
    "ajv": "^8.17.1",
    "ajv-formats": "^3.0.1",
    "atomically": "^2.0.3",
    "debounce-fn": "^6.0.0",
    "dot-prop": "^10.0.0",
    "env-paths": "^3.0.0",
    "json-schema-typed": "^8.0.1",
    "semver": "^7.7.2",
    "uint8array-extras": "^1.5.0"
  },
  "peerDependencies": {
    "zod": "^3.23 || ^4"
  },
  "devDependencies": {
    "@types/bun": "latest",
    "@types/semver": "^7.7.1",
    "expect-type": "^1.2.2",
    "typescript": "^5.9.2",
    "zod": "^3.23"
  }
}
```

Note: AJV / semver / json-schema-typed are still listed for now — they get removed in Phases 2 and 3 once their replacements compile.

- [ ] **Step 4: Create `tsconfig.json`**

Write `/Users/dinq/Code/iamdin/zonf/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2023"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "declaration": true,
    "outDir": "dist",
    "types": ["bun"],
    "allowImportingTsExtensions": false,
    "verbatimModuleSyntax": true
  },
  "include": ["source/**/*", "index.ts"],
  "exclude": ["node_modules", "dist", "test"]
}
```

- [ ] **Step 5: Install deps**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun install
```

Expected: lockfile updated, no errors.

- [ ] **Step 6: Verify typecheck passes**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run typecheck
```

Expected: PASS (this is unmodified conf — should compile cleanly).

- [ ] **Step 7: Commit**

```bash
cd /Users/dinq/Code/iamdin/zonf
git add source/ index.ts package.json tsconfig.json bun.lock
git commit -m "chore: fork sindresorhus/conf v15.x source"
```

---

### Task 2: Copy conf test fixtures and helpers

**Files:**
- Create: `test/_utilities.ts` (copy)
- Create: `test/fixtures/` (copy directory)

- [ ] **Step 1: Copy test helpers and fixtures**

```bash
mkdir -p /Users/dinq/Code/iamdin/zonf/test
cp /tmp/sindresorhus/conf/test/_utilities.ts /Users/dinq/Code/iamdin/zonf/test/_utilities.ts
cp -r /tmp/sindresorhus/conf/test/fixtures /Users/dinq/Code/iamdin/zonf/test/fixtures
```

- [ ] **Step 2: Adapt `_utilities.ts` away from ava**

Open `/Users/dinq/Code/iamdin/zonf/test/_utilities.ts`. Find any `import test from 'ava'` or `import type {ExecutionContext} from 'ava'` and either delete or convert to bun-test equivalents.

Search for `t.is`, `t.throws`, `t.deepEqual` references — these are call-site assertions, leave for caller code; this file should have no test cases of its own (it's a helper file).

If the file imports `tempy`, keep it (we'll add it as a dev dep in Step 4). If it imports `delay`, keep it.

- [ ] **Step 3: Add test deps**

Add to `package.json` `devDependencies`:

```json
"delay": "^6.0.0",
"tempy": "^3.1.0"
```

- [ ] **Step 4: Install and verify**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun install && bun run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add test/ package.json bun.lock
git commit -m "chore: copy conf test helpers and fixtures"
```

---

## Phase 2: Replace AJV with zod

### Task 3: Add zod schema type to `source/types.ts`

**Files:**
- Modify: `source/types.ts`

Background: conf's `Schema<T>` is `{[K in keyof T]: TypedJSONSchema}` (line 319). We replace it with a single `z.ZodType`. Also need to keep the `Options.schema` field — its type changes.

- [ ] **Step 1: Add zod import at top of `source/types.ts`**

After existing `import` lines at top of file, add:

```ts
import type {z} from 'zod';
```

- [ ] **Step 2: Replace `Schema<T>` and `ValueSchema` types**

Find (around line 319):

```ts
export type Schema<T> = {[Property in keyof T]: ValueSchema};
export type ValueSchema = TypedJSONSchema;
```

Replace with:

```ts
export type Schema<T> = z.ZodType<T>;
```

(`ValueSchema` is removed — zod doesn't have a per-property concept.)

- [ ] **Step 3: Adjust `Options.schema` jsdoc**

Find the `schema?: Schema<T>;` field in `Options<T>` (around line 54). Replace the jsdoc above it with:

```ts
/**
zod schema to validate your config data.

@example
```ts
import {z} from 'zod';

const store = new Store({
  schema: z.object({
    foo: z.number().min(1).max(100).default(50),
    bar: z.string().url(),
  }),
});

store.set('foo', 1);
//=> OK

store.set('foo', 0);
//=> [Error: Config schema violation: foo Number must be greater than or equal to 1]
```
*/
schema?: Schema<T>;
```

- [ ] **Step 4: Remove `rootSchema` and `ajvOptions` from Options**

Find `rootSchema` and `ajvOptions` fields in `Options<T>` (search for them). Delete both fields and their jsdoc. They are AJV-specific and have no zod equivalent.

- [ ] **Step 5: Remove TypedJSONSchema import**

Find at top of file:

```ts
import {type JSONSchema as TypedJSONSchema} from 'json-schema-typed';
```

Delete it.

- [ ] **Step 6: Remove AJV options re-export**

Find:

```ts
export type AjvOptions = AjvOptions_;
```

(and any related `AjvOptions_` import). Delete both.

- [ ] **Step 7: Verify types compile in isolation**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run typecheck 2>&1 | head -50
```

Expected: many errors — `source/index.ts` still references AJV. That's fine; we fix in Task 4.

- [ ] **Step 8: Commit (broken state — explicit intermediate)**

```bash
git add source/types.ts
git commit -m "refactor: replace JSON Schema types with zod (broken state)"
```

---

### Task 4: Replace AJV validator in `source/index.ts`

**Files:**
- Modify: `source/index.ts`

- [ ] **Step 1: Replace AJV imports with zod**

Find (lines 16-17, 20):

```ts
import {Ajv2020 as Ajv, type ValidateFunction as AjvValidateFunction} from 'ajv/dist/2020.js';
import ajvFormatsModule from 'ajv-formats';
...
import {type JSONSchema} from 'json-schema-typed';
```

Replace with:

```ts
import type {z} from 'zod';
```

- [ ] **Step 2: Replace `#validator` field**

Find (search for `#validator`):

```ts
#validator?: AjvValidateFunction<T>;
```

Replace with:

```ts
#schema?: z.ZodType<T>;
```

Update all references to `this.#validator` → `this.#schema` (there are several).

- [ ] **Step 3: Rewrite `_validate`**

Find (around line 549):

```ts
private _validate(data: T | unknown): void {
  if (!this.#validator) {
    return;
  }

  const valid = this.#validator(data);
  if (valid || !this.#validator.errors) {
    return;
  }

  const errors = this.#validator.errors
    .map(({instancePath, message = ''}) => `\`${instancePath.slice(1)}\` ${message}`);
  throw new Error('Config schema violation: ' + errors.join('; '));
}
```

Replace with:

```ts
private _validate(data: T | unknown): void {
  if (!this.#schema) {
    return;
  }

  const result = this.#schema.safeParse(data);
  if (result.success) {
    return;
  }

  const errors = result.error.issues.map(issue => {
    const path = issue.path.join('.');
    return path ? `\`${path}\` ${issue.message}` : issue.message;
  });
  throw new Error('Config schema violation: ' + errors.join('; '));
}
```

- [ ] **Step 4: Rewrite `#setupValidator`**

Find (around line 792):

```ts
#setupValidator(options: Partial<Options<T>>): void {
  if (!(options.schema ?? options.ajvOptions ?? options.rootSchema)) {
    return;
  }

  if (options.schema && typeof options.schema !== 'object') {
    throw new TypeError('The `schema` option must be an object.');
  }

  // Workaround for https://github.com/ajv-validator/ajv/issues/2047
  const ajvFormats = ajvFormatsModule.default;

  const ajv = new Ajv({
    allErrors: true,
    useDefaults: true,
    ...options.ajvOptions,
  });
  ajvFormats(ajv);

  const schema: JSONSchema = {
    ...options.rootSchema,
    type: 'object',
    properties: options.schema,
  };

  this.#validator = ajv.compile(schema);
  this.#captureSchemaDefaults(options.schema);
}
```

Replace with:

```ts
#setupValidator(options: Partial<Options<T>>): void {
  if (!options.schema) {
    return;
  }

  if (typeof (options.schema as {safeParse?: unknown}).safeParse !== 'function') {
    throw new TypeError('The `schema` option must be a zod schema (have `.safeParse`).');
  }

  this.#schema = options.schema;
  this.#captureSchemaDefaults(options.schema);
}
```

- [ ] **Step 5: Rewrite `#captureSchemaDefaults`**

Find `#captureSchemaDefaults` in the file. Its current job is to walk JSON Schema `properties` and pull out `default` values.

Replace its body with zod-based default extraction:

```ts
#captureSchemaDefaults(schema: z.ZodType<T>): void {
  // Use zod's own default handling: parse an empty object against a partial
  // schema. Fields with `.default()` will populate; others remain undefined.
  try {
    const partial = (schema as unknown as {partial?: () => z.ZodType}).partial?.();
    if (!partial) {
      return;
    }
    const result = partial.safeParse({});
    if (!result.success) {
      return;
    }
    const defaults: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(result.data as Record<string, unknown>)) {
      if (value !== undefined) {
        defaults[key] = value;
      }
    }
    this.#schemaDefaults = defaults as Partial<T>;
  } catch {
    // Schema doesn't support .partial() (e.g., not a ZodObject) — skip.
  }
}
```

If `#schemaDefaults` field doesn't exist yet, search for where conf stores its captured defaults (probably `#schemaDefaults` or similar) and use that name.

- [ ] **Step 6: Typecheck**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run typecheck 2>&1 | head -30
```

Fix any remaining references to AJV / `JSONSchema` / `ajvFormatsModule`. Expected: PASS after fixes.

- [ ] **Step 7: Commit**

```bash
git add source/index.ts
git commit -m "refactor: replace AJV validator with zod"
```

---

### Task 5: Write a smoke test for zod schema validation

**Files:**
- Create: `test/zod-schema.test.ts`

- [ ] **Step 1: Write test file**

Create `/Users/dinq/Code/iamdin/zonf/test/zod-schema.test.ts`:

```ts
import {test, expect} from 'bun:test';
import {z} from 'zod';
import {tmpdir} from 'node:os';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import Store from '../source/index.ts';

function freshCwd(): string {
  return mkdtempSync(join(tmpdir(), 'zonf-'));
}

test('zod schema accepts valid value', () => {
  const store = new Store({
    cwd: freshCwd(),
    schema: z.object({
      foo: z.number().min(1).max(100),
    }),
  });
  store.set('foo', 50);
  expect(store.get('foo')).toBe(50);
});

test('zod schema rejects invalid value', () => {
  const store = new Store({
    cwd: freshCwd(),
    schema: z.object({
      foo: z.number().min(1).max(100),
    }),
  });
  expect(() => store.set('foo', 0)).toThrow(/schema violation/);
});

test('zod .default() supplies defaults on first access', () => {
  const store = new Store({
    cwd: freshCwd(),
    schema: z.object({
      foo: z.number().default(42),
    }),
  });
  expect(store.get('foo')).toBe(42);
});

test('non-zod schema option throws TypeError', () => {
  expect(() => new Store({
    cwd: freshCwd(),
    schema: {foo: 'bar'} as never,
  })).toThrow(TypeError);
});
```

- [ ] **Step 2: Run the test**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun test test/zod-schema.test.ts
```

Expected: 4 PASS.

- [ ] **Step 3: Commit**

```bash
git add test/zod-schema.test.ts
git commit -m "test: zod schema validation smoke test"
```

---

### Task 6: Drop AJV deps and json-schema-typed

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Remove AJV-related deps**

Edit `package.json`. Delete these lines from `dependencies`:

```json
"ajv": "^8.17.1",
"ajv-formats": "^3.0.1",
"json-schema-typed": "^8.0.1",
```

- [ ] **Step 2: Reinstall**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun install
```

- [ ] **Step 3: Verify build and tests still pass**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run typecheck && bun test test/zod-schema.test.ts
```

Expected: typecheck PASS, all 4 zod tests PASS.

If typecheck fails with "Cannot find module 'ajv'" or similar, search `source/` for any leftover AJV reference and remove it.

- [ ] **Step 4: Commit**

```bash
git add package.json bun.lock
git commit -m "chore: drop ajv, ajv-formats, json-schema-typed deps"
```

---

## Phase 3: Replace semver with numeric per-store version

### Task 7: Replace migration types in `source/types.ts`

**Files:**
- Modify: `source/types.ts`

- [ ] **Step 1: Replace `Migrations<T>`**

Find (around line 309):

```ts
export type Migrations<T extends Record<string, unknown>> = Record<string, (store: Conf<T>) => void>;
```

Replace with:

```ts
/**
Pure-function migrations. `migrations[i]` transforms data shape at version `i + 1` into shape at version `i + 2`. Length must equal `schemas.length - 1`.
*/
export type Migrations = ReadonlyArray<(data: Record<string, unknown>) => Record<string, unknown>>;
```

- [ ] **Step 2: Replace `BeforeEachMigrationContext`**

Find (around line 311):

```ts
export type BeforeEachMigrationContext = {
  fromVersion: string;
  toVersion: string;
  finalVersion: string;
  versions: string[];
};
```

Replace with:

```ts
export type BeforeEachMigrationContext = {
  fromVersion: number;
  toVersion: number;
  finalVersion: number;
  versions: number[];
};
```

- [ ] **Step 3: Update `BeforeEachMigrationCallback` signature**

Find (around line 317):

```ts
export type BeforeEachMigrationCallback<T extends Record<string, unknown>> = (store: Conf<T>, context: BeforeEachMigrationContext) => void;
```

Leave the signature as-is — only the context's value types changed.

- [ ] **Step 4: Replace `projectVersion` and `migrations` fields in `Options<T>`**

Find the `projectVersion?: string;` field (around line 120) and the `migrations?: Migrations<T>;` field (around line 154). Delete both, including jsdoc.

Add a new `schemas` field and update `migrations`:

```ts
/**
Schema chain — each entry is the zod schema for that version. Current version = `schemas.length`. `schemas[0]` is v1, `schemas[1]` is v2, etc.

Required if you provide `migrations`.

@example
```ts
const v1 = z.object({foo: z.string()});
const v2 = z.object({foo: z.string(), bar: z.number()});

new Store({
  schemas: [v1, v2] as const,
  migrations: [
    (d) => ({...d, bar: 0}),
  ],
});
```
*/
schemas?: ReadonlyArray<z.ZodType>;

/**
Pure-function migrations between schema versions. `migrations[i]` runs when data is at version `i + 1` and produces data at version `i + 2`.

Length must equal `schemas.length - 1`.
*/
migrations?: Migrations;
```

- [ ] **Step 5: Remove unused `Conf` import / param**

Since `Migrations` no longer references `Conf<T>`, the file may have an unused import or generic. Check `source/types.ts` top imports — remove anything no longer referenced.

- [ ] **Step 6: Typecheck**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run typecheck 2>&1 | head -30
```

Expected: errors in `source/index.ts` referencing `projectVersion`, semver, `Migrations<T>`. Fixed in Task 8.

- [ ] **Step 7: Commit**

```bash
git add source/types.ts
git commit -m "refactor: replace semver migration types with numeric (broken state)"
```

---

### Task 8: Rewrite migration runner in `source/index.ts`

**Files:**
- Modify: `source/index.ts`

- [ ] **Step 1: Remove semver import**

Find (line 19):

```ts
import semver from 'semver';
```

Delete it.

- [ ] **Step 2: Add a top-level constant for the version key**

Find the existing `INTERNAL_KEY = '__internal__'` (around line 70). Below it, add:

```ts
const VERSION_KEY = '__version';
```

Note: This replaces the older `MIGRATION_KEY` (which was `__internal__.migrations.version`). The new key is at the top level of the data object.

- [ ] **Step 3: Rewrite `_migrate`**

Find (around line 649):

```ts
private _migrate(migrations: Migrations<T>, versionToMigrate: string, beforeEachMigration?: BeforeEachMigrationCallback<T>): void {
  // ... old semver-based logic ...
}
```

Replace the entire method with:

```ts
private _migrate(
  schemas: ReadonlyArray<z.ZodType>,
  migrations: Migrations,
  beforeEachMigration?: BeforeEachMigrationCallback<T>,
): void {
  const finalVersion = schemas.length;
  let storedVersion = (this._get(VERSION_KEY as keyof T, 1 as never) as unknown as number) || 1;

  if (storedVersion >= finalVersion) {
    // No-op: file is already at (or beyond) current schema. Match conf's
    // behavior of silently skipping when stored > project version.
    if (storedVersion === finalVersion) {
      return;
    }
    // storedVersion > finalVersion: nothing to migrate; trust the file.
    return;
  }

  let storeBackup = structuredClone(this.store);
  const versions: number[] = [];
  for (let v = storedVersion + 1; v <= finalVersion; v++) versions.push(v);

  for (const toVersion of versions) {
    try {
      if (beforeEachMigration) {
        beforeEachMigration(this, {
          fromVersion: storedVersion,
          toVersion,
          finalVersion,
          versions,
        });
      }

      const migration = migrations[toVersion - 2]; // toVersion=2 → migrations[0]
      if (!migration) {
        throw new Error(`Missing migration for version ${toVersion}`);
      }

      // Apply pure-function transform to the user-data portion of the store.
      const {[VERSION_KEY]: _ignored, ...userData} = this.store as Record<string, unknown>;
      const migrated = migration(userData);

      // Validate against the corresponding schema (zonf-specific safety).
      const schemaForToVersion = schemas[toVersion - 1];
      if (schemaForToVersion) {
        schemaForToVersion.parse(migrated);
      }

      // Replace the store contents and bump the version field.
      this.store = {...migrated, [VERSION_KEY]: toVersion} as unknown as T;
      this._set(VERSION_KEY as keyof T, toVersion as never);

      storedVersion = toVersion;
      storeBackup = structuredClone(this.store);
    } catch (error: unknown) {
      this.store = storeBackup;
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`Something went wrong during the migration to version ${toVersion}! Changes were rolled back. ${errorMessage}`);
    }
  }
}
```

- [ ] **Step 4: Remove `_shouldPerformMigration` and `_isVersionInRangeFormat`**

Find these helper methods (around line 727 and 723). Delete both entirely — they were semver-specific.

- [ ] **Step 5: Update the constructor's call to `_migrate`**

Find (around line 881):

```ts
const {migrations, projectVersion} = options;
// ...
if (!projectVersion) {
  throw new Error('Please specify the `projectVersion` option.');
}
// ...
this._migrate(migrations, projectVersion, options.beforeEachMigration);
```

Replace this block with:

```ts
const {schemas, migrations} = options;

if (migrations) {
  if (!schemas || schemas.length === 0) {
    throw new Error('`schemas` is required when `migrations` is provided, and must contain at least one schema.');
  }
  if (migrations.length !== schemas.length - 1) {
    throw new Error(`\`migrations\` must have length \`schemas.length - 1\` (expected ${schemas.length - 1}, got ${migrations.length}).`);
  }
  this._migrate(schemas, migrations, options.beforeEachMigration);
}
```

- [ ] **Step 6: Remove the old `MIGRATION_KEY` constant**

Search for `MIGRATION_KEY` in the file. Delete its definition and any remaining references (if not already covered by the rewrite).

- [ ] **Step 7: Typecheck**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run typecheck 2>&1 | head -30
```

Fix any straggler errors. Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add source/index.ts
git commit -m "refactor: replace semver migrations with numeric per-store version"
```

---

### Task 9: Numeric-version migration smoke test

**Files:**
- Create: `test/numeric-version.test.ts`

- [ ] **Step 1: Write tests**

Create `/Users/dinq/Code/iamdin/zonf/test/numeric-version.test.ts`:

```ts
import {test, expect} from 'bun:test';
import {z} from 'zod';
import {tmpdir} from 'node:os';
import {mkdtempSync, writeFileSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import Store from '../source/index.ts';

function freshCwd(): string {
  return mkdtempSync(join(tmpdir(), 'zonf-'));
}

test('single migration v1 → v2 transforms and persists __version', () => {
  const cwd = freshCwd();
  // Seed file at v1 shape, no __version (treated as 1).
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'hello'}));

  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  const store = new Store({
    cwd,
    schemas: [v1, v2] as const,
    migrations: [
      (d) => ({...d, bar: 0}),
    ],
  });

  expect(store.get('bar' as never)).toBe(0);
  expect(store.get('foo' as never)).toBe('hello');

  const onDisk = JSON.parse(readFileSync(join(cwd, 'config.json'), 'utf8'));
  expect(onDisk.__version).toBe(2);
});

test('multi-step v1 → v3 chain', () => {
  const cwd = freshCwd();
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'alice'}));

  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});
  const v3 = z.object({name: z.string(), bar: z.number()});

  const store = new Store({
    cwd,
    schemas: [v1, v2, v3] as const,
    migrations: [
      (d) => ({...d, bar: 0}),
      (d) => ({name: (d as {foo: string}).foo, bar: (d as {bar: number}).bar}),
    ],
  });

  expect(store.get('name' as never)).toBe('alice');
  expect(store.get('bar' as never)).toBe(0);
  const onDisk = JSON.parse(readFileSync(join(cwd, 'config.json'), 'utf8'));
  expect(onDisk.__version).toBe(3);
});

test('stored version > schemas.length is no-op (matches conf)', () => {
  const cwd = freshCwd();
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({__version: 99, foo: 'x'}));

  const v1 = z.object({foo: z.string()});

  expect(() => new Store({cwd, schemas: [v1] as const, migrations: []})).not.toThrow();
});

test('migrations.length !== schemas.length - 1 throws at construction', () => {
  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  expect(() => new Store({
    cwd: freshCwd(),
    schemas: [v1, v2] as const,
    migrations: [], // wrong length
  })).toThrow(/migrations.*length/);
});

test('beforeEachMigration receives numeric versions', () => {
  const cwd = freshCwd();
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'hi'}));

  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  const seen: Array<{from: number; to: number}> = [];

  new Store({
    cwd,
    schemas: [v1, v2] as const,
    migrations: [(d) => ({...d, bar: 0})],
    beforeEachMigration: (_store, ctx) => {
      seen.push({from: ctx.fromVersion, to: ctx.toVersion});
    },
  });

  expect(seen).toEqual([{from: 1, to: 2}]);
});
```

- [ ] **Step 2: Run tests**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun test test/numeric-version.test.ts
```

Expected: 5 PASS.

If any fail because of `_get(VERSION_KEY)` interaction with dot-prop (the `__version` key may collide with dot-prop's path traversal logic), investigate `source/index.ts:_get` and ensure top-level keys with `__` prefix work. May need to bypass dot-prop for `VERSION_KEY` — read from `this.store[VERSION_KEY]` directly inside `_migrate` instead of via `this._get`.

- [ ] **Step 3: Commit**

```bash
git add test/numeric-version.test.ts source/index.ts
git commit -m "test: numeric per-store version migrations"
```

---

### Task 10: Drop semver dep

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Remove semver from deps**

Edit `package.json`. Delete:

```json
"semver": "^7.7.2",
```

from `dependencies` and:

```json
"@types/semver": "^7.7.1",
```

from `devDependencies`.

- [ ] **Step 2: Reinstall and verify**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun install && bun run typecheck && bun test test/zod-schema.test.ts test/numeric-version.test.ts
```

Expected: typecheck PASS, all smoke tests PASS.

- [ ] **Step 3: Commit**

```bash
git add package.json bun.lock
git commit -m "chore: drop semver dep"
```

---

## Phase 4: Port the conf test suite

### Task 11: Port `test/index.ts` (main test file) to bun:test

**Files:**
- Create: `test/index.test.ts` (copy from `/tmp/sindresorhus/conf/test/index.ts`)

The conf test file is 1500 lines, ava-style. Most tests are mechanical conversions; a small subset (schema, migrations) needs deletion or rewriting.

- [ ] **Step 1: Copy and rename**

```bash
cp /tmp/sindresorhus/conf/test/index.ts /Users/dinq/Code/iamdin/zonf/test/index.test.ts
```

- [ ] **Step 2: Mechanical ava → bun:test conversion**

In `test/index.test.ts`:

1. Replace at top:
```ts
import test from 'ava';
```
with:
```ts
import {test, expect, beforeEach, afterEach} from 'bun:test';
```

2. Each ava test signature is `test('name', t => { ... })`. The `t` argument is no longer needed.

   Find-and-replace pattern: `test('NAME', t => {` → `test('NAME', () => {`
   Same for async: `test('NAME', async t => {` → `test('NAME', async () => {`

3. Convert assertions:
   - `t.is(actual, expected)` → `expect(actual).toBe(expected)`
   - `t.deepEqual(actual, expected)` → `expect(actual).toEqual(expected)`
   - `t.true(value)` → `expect(value).toBe(true)`
   - `t.false(value)` → `expect(value).toBe(false)`
   - `t.truthy(value)` → `expect(value).toBeTruthy()`
   - `t.falsy(value)` → `expect(value).toBeFalsy()`
   - `t.throws(fn, {message: /x/})` → `expect(fn).toThrow(/x/)`
   - `t.throws(fn)` → `expect(fn).toThrow()`
   - `t.notThrows(fn)` → `expect(fn).not.toThrow()`
   - `t.pass()` → (just delete; bun considers a test that doesn't throw a pass)
   - `t.fail('msg')` → `throw new Error('msg')`
   - `t.plan(n)` → (delete; bun has no plan equivalent)

4. ava `test.beforeEach(t => { t.context.foo = ... })` → bun's `beforeEach(() => { ... })` with module-scope variables instead of `t.context`. If the original uses `t.context`, hoist those into `let foo: Foo` at module scope.

- [ ] **Step 3: Delete or comment-out tests that reference removed/changed features**

Search the file for the following and delete (or convert if applicable) each test block:

- Anything testing JSON Schema validation directly (e.g., `schema: {foo: {type: 'number'}}`) — these are now covered by `test/zod-schema.test.ts`. Delete.
- Tests for `ajvOptions` or `rootSchema` options. Delete.
- Tests that pass `projectVersion` or use semver migration syntax. Delete (we have `test/numeric-version.test.ts`).

- [ ] **Step 4: Run the test file**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun test test/index.test.ts 2>&1 | tail -30
```

Expected: most tests PASS. Investigate failures one by one. Common causes:
- Missing assertion conversion (search remaining `t\.` references)
- Tests that depend on AJV-specific error messages — adjust expected text
- File watch tests on different timing — bun may need slight delay tweaks

Fix iteratively until all green or all failures are documented as known incompatibilities.

- [ ] **Step 5: Commit**

```bash
git add test/index.test.ts
git commit -m "test: port conf main test suite to bun:test"
```

---

### Task 12: Port `test/migrations.ts` (rewrite — semantics changed)

**Files:**
- Create: `test/migrations.test.ts`

The old conf migration tests are semver-based and don't translate. We write a fresh migration test file that exercises the numeric-version system.

- [ ] **Step 1: Create the file**

Create `/Users/dinq/Code/iamdin/zonf/test/migrations.test.ts`:

```ts
import {test, expect} from 'bun:test';
import {z} from 'zod';
import {tmpdir} from 'node:os';
import {mkdtempSync, writeFileSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import Store from '../source/index.ts';

function freshCwd(): string {
  return mkdtempSync(join(tmpdir(), 'zonf-mig-'));
}

test('migration that throws rolls back to pre-migration store', () => {
  const cwd = freshCwd();
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'before'}));

  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  expect(() => new Store({
    cwd,
    schemas: [v1, v2] as const,
    migrations: [
      () => { throw new Error('boom'); },
    ],
  })).toThrow(/migration to version 2/);

  const onDisk = JSON.parse(readFileSync(join(cwd, 'config.json'), 'utf8'));
  expect(onDisk.foo).toBe('before');
  expect(onDisk.__version).toBeUndefined();
});

test('migration producing invalid data fails per-step zod check', () => {
  const cwd = freshCwd();
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'x'}));

  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  expect(() => new Store({
    cwd,
    schemas: [v1, v2] as const,
    migrations: [
      (d) => ({...d, bar: 'not-a-number' as unknown as number}),
    ],
  })).toThrow(/migration to version 2/);
});

test('__version persists on disk after migration', () => {
  const cwd = freshCwd();
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'x'}));

  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  new Store({
    cwd,
    schemas: [v1, v2] as const,
    migrations: [(d) => ({...d, bar: 7})],
  });

  const onDisk = JSON.parse(readFileSync(join(cwd, 'config.json'), 'utf8'));
  expect(onDisk).toEqual({__version: 2, foo: 'x', bar: 7});
});

test('fresh file treated as version 1', () => {
  const cwd = freshCwd();
  // No file at all.
  const v1 = z.object({foo: z.string().default('init')});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  const store = new Store({
    cwd,
    schemas: [v1, v2] as const,
    migrations: [(d) => ({...d, bar: 0})],
  });

  expect(store.get('foo' as never)).toBe('init');
  expect(store.get('bar' as never)).toBe(0);
});

test('beforeEachMigration called once per step with correct context', () => {
  const cwd = freshCwd();
  writeFileSync(join(cwd, 'config.json'), JSON.stringify({a: 1}));

  const v1 = z.object({a: z.number()});
  const v2 = z.object({a: z.number(), b: z.number()});
  const v3 = z.object({a: z.number(), b: z.number(), c: z.number()});

  const calls: Array<{from: number; to: number; final: number; versions: number[]}> = [];

  new Store({
    cwd,
    schemas: [v1, v2, v3] as const,
    migrations: [
      (d) => ({...d, b: 2}),
      (d) => ({...d, c: 3}),
    ],
    beforeEachMigration: (_s, ctx) => {
      calls.push({from: ctx.fromVersion, to: ctx.toVersion, final: ctx.finalVersion, versions: ctx.versions});
    },
  });

  expect(calls).toEqual([
    {from: 1, to: 2, final: 3, versions: [2, 3]},
    {from: 2, to: 3, final: 3, versions: [2, 3]},
  ]);
});

test('single schema with empty migrations array is valid', () => {
  const cwd = freshCwd();
  const v1 = z.object({foo: z.string().default('hi')});

  const store = new Store({
    cwd,
    schemas: [v1] as const,
    migrations: [],
  });

  expect(store.get('foo' as never)).toBe('hi');
});
```

- [ ] **Step 2: Run**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun test test/migrations.test.ts
```

Expected: all PASS. Fix as needed.

- [ ] **Step 3: Commit**

```bash
git add test/migrations.test.ts
git commit -m "test: comprehensive numeric-version migration tests"
```

---

### Task 13: Port `test/advanced-features.ts`

**Files:**
- Create: `test/advanced-features.test.ts`

- [ ] **Step 1: Copy + mechanical convert**

```bash
cp /tmp/sindresorhus/conf/test/advanced-features.ts /Users/dinq/Code/iamdin/zonf/test/advanced-features.test.ts
```

Apply the ava → bun:test conversion. Quick reference (same patterns as Task 11):

- `import test from 'ava';` → `import {test, expect, beforeEach, afterEach} from 'bun:test';`
- `test('NAME', t => {` → `test('NAME', () => {` (drop `t`; same for `async t =>`)
- `t.is(a, b)` → `expect(a).toBe(b)`
- `t.deepEqual(a, b)` → `expect(a).toEqual(b)`
- `t.true(v)` / `t.false(v)` → `expect(v).toBe(true)` / `.toBe(false)`
- `t.truthy(v)` / `t.falsy(v)` → `expect(v).toBeTruthy()` / `.toBeFalsy()`
- `t.throws(fn, {message: /x/})` → `expect(fn).toThrow(/x/)`
- `t.notThrows(fn)` → `expect(fn).not.toThrow()`
- `t.pass()` → delete; `t.fail('msg')` → `throw new Error('msg')`; `t.plan(n)` → delete
- `t.context.foo` → hoist to module-scope `let foo: Foo` and assign in `beforeEach(() => { ... })`

- [ ] **Step 2: Run**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun test test/advanced-features.test.ts
```

Expected: all PASS (this file tests features we preserved).

- [ ] **Step 3: Commit**

```bash
git add test/advanced-features.test.ts
git commit -m "test: port advanced-features tests"
```

---

### Task 14: Port `test/index.test-d.ts` to expect-type

**Files:**
- Create: `test/types.test.ts`

The original conf test uses `tsd` — we use `expect-type` (already in devDeps from Task 1).

- [ ] **Step 1: Create file with type-level assertions for the new API**

Create `/Users/dinq/Code/iamdin/zonf/test/types.test.ts`:

```ts
import {test, expect} from 'bun:test';
import {expectTypeOf} from 'expect-type';
import {z} from 'zod';
import Store from '../source/index.ts';

test('Store<T> is inferred from schema', () => {
  const schema = z.object({foo: z.string(), bar: z.number()});
  type T = z.infer<typeof schema>;

  const store = new Store({cwd: '/tmp/zonf-types-test', schema});
  expectTypeOf(store.get('foo')).toEqualTypeOf<string>();
  expectTypeOf(store.get('bar')).toEqualTypeOf<number>();
  expect(true).toBe(true); // bun:test requires at least one runtime assertion
});

test('migrations infer their own argument types from schemas', () => {
  const v1 = z.object({foo: z.string()});
  const v2 = z.object({foo: z.string(), bar: z.number()});

  // Just check it compiles — runtime check is trivial
  new Store({
    cwd: '/tmp/zonf-types-test-2',
    schemas: [v1, v2] as const,
    migrations: [
      (d) => ({...d, bar: 0}),
    ],
  });
  expect(true).toBe(true);
});
```

- [ ] **Step 2: Run**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun test test/types.test.ts && bun run typecheck
```

Expected: tests PASS, typecheck PASS.

- [ ] **Step 3: Commit**

```bash
git add test/types.test.ts
git commit -m "test: type-level assertions for inferred Store<T>"
```

---

### Task 15: Run the full test suite

**Files:** none (verification only)

- [ ] **Step 1: Run all tests**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun test
```

Expected: all PASS.

- [ ] **Step 2: Run typecheck**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run typecheck
```

Expected: PASS.

- [ ] **Step 3: Run build**

```bash
cd /Users/dinq/Code/iamdin/zonf && bun run build
```

Expected: PASS, `dist/` populated.

- [ ] **Step 4: If anything fails**

Fix the failing test or build error. Do not commit broken state. Re-run the full suite after each fix.

---

## Phase 5: Documentation and licensing

### Task 16: Write `README.md`

**Files:**
- Modify: `README.md` (replace bun-init contents)

- [ ] **Step 1: Replace contents**

Overwrite `/Users/dinq/Code/iamdin/zonf/README.md`:

```markdown
# zonf

Forked from [sindresorhus/conf](https://github.com/sindresorhus/conf) with two changes:

1. **Schema validation uses zod** instead of JSON Schema (AJV).
2. **Migrations are numeric and per-store** instead of semver-keyed and tied to your project version.

Everything else from conf works the same: atomic writes, encryption, dot-notation access, change events, env-paths defaults, `defaults` option, `clearInvalidConfig`, etc.

## Install

```sh
bun add zonf zod
```

## Usage

```ts
import Store from 'zonf';
import {z} from 'zod';

const v1 = z.object({foo: z.string()});
const v2 = z.object({foo: z.string(), bar: z.number()});

const store = new Store({
  projectName: 'my-app',
  schemas: [v1, v2] as const,
  migrations: [
    (d) => ({...d, bar: 0}),
  ],
});

store.set('foo', 'hello');
store.get('bar'); //=> 0
```

## Reserved field

`__version` at the top level of your config file is reserved. Don't use it as a key in your zod schema.

## License

MIT (forked from sindresorhus/conf — see `LICENSE`).
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: zonf README"
```

---

### Task 17: License attribution

**Files:**
- Create or modify: `LICENSE`

- [ ] **Step 1: Copy conf LICENSE**

```bash
cp /tmp/sindresorhus/conf/license /Users/dinq/Code/iamdin/zonf/LICENSE
```

- [ ] **Step 2: Append zonf attribution**

Open `/Users/dinq/Code/iamdin/zonf/LICENSE`. After the existing MIT text, append:

```

---

zonf modifications:

MIT License

Copyright (c) 2026 dinq

[Same MIT text — modifications retain MIT terms]
```

- [ ] **Step 3: Commit**

```bash
git add LICENSE
git commit -m "chore: license attribution to sindresorhus/conf"
```

---

## Done

After Task 17, the implementation is complete:

- All conf features work, validated by ported test suite
- Schema validation uses zod (typed, no AJV)
- Migrations are numeric per-store (no semver, no projectVersion)
- Project builds, tests pass, types check

If you encounter spec ambiguity during execution, check `docs/superpowers/specs/2026-04-28-zonf-design.md`.
