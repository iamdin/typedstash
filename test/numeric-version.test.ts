import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test} from 'bun:test';
import {z} from 'zod';
import Store from '../source/index.ts';

const freshCwd = (): string => mkdtempSync(join(tmpdir(), 'typedstash-version-'));
const readConfig = (cwd: string): Record<string, unknown> => JSON.parse(readFileSync(join(cwd, 'config.json'), 'utf8')) as Record<string, unknown>;

test('single migration v1 to v2 transforms and persists version', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'hello'}));

	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string(), bar: z.number()});

	const store = new Store({
		cwd,
		schemas: [v1, v2] as const,
		migrations: [
			data => ({...data, bar: 0}),
		],
	});

	expect(store.get('foo' as never)).toBe('hello');
	expect(store.get('bar' as never)).toBe(0);
	expect(readConfig(cwd).__version).toBe(2);
});

test('multi-step v1 to v3 chain', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'alice'}));

	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string(), bar: z.number()});
	const v3 = z.object({name: z.string(), bar: z.number()});

	const store = new Store({
		cwd,
		schemas: [v1, v2, v3] as const,
		migrations: [
			data => ({...data, bar: 0}),
			data => ({name: (data as {foo: string}).foo, bar: (data as {bar: number}).bar}),
		],
	});

	expect(store.get('name' as never)).toBe('alice');
	expect(store.get('bar' as never)).toBe(0);
	expect(readConfig(cwd).__version).toBe(3);
});

test('stored version newer than schemas throws to prevent downgrades', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({__version: 99, foo: 'x'}));

	const v1 = z.object({foo: z.string()});

	expect(() => new Store({cwd, schemas: [v1] as const, migrations: []})).toThrow(/newer than supported schema version/);
});

test('migrations length must match schema transitions', () => {
	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string(), bar: z.number()});

	expect(() => new Store({
		cwd: freshCwd(),
		schemas: [v1, v2] as const,
		migrations: [],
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
		migrations: [data => ({...data, bar: 0})],
		beforeEachMigration: (_store, context) => {
			seen.push({from: context.fromVersion, to: context.toVersion});
		},
	});

	expect(seen).toEqual([{from: 1, to: 2}]);
});

test('version is hidden from public store APIs', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({__version: 1, foo: 'hi'}));

	const v1 = z.object({foo: z.string()});
	const store = new Store({cwd, schemas: [v1] as const, migrations: []});

	expect(store.store).toEqual({foo: 'hi'});
	expect(store.get('__version' as never)).toBeUndefined();
	expect(store.has('__version' as never)).toBe(false);
	expect([...store]).toEqual([['foo', 'hi']]);
	expect(store.size).toBe(1);
});

test('version is hidden when dot-notation access is disabled', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({__version: 1, foo: 'hi'}));

	const v1 = z.object({foo: z.string()});
	const store = new Store({
		cwd,
		accessPropertiesByDotNotation: false,
		schemas: [v1] as const,
		migrations: [],
	});

	expect(store.store).toEqual({foo: 'hi'});
	expect(store.get('__version' as never)).toBeUndefined();
	expect(store.has('__version' as never)).toBe(false);
	expect(store.size).toBe(1);
});

test('public mutators reject managed version key', () => {
	const cwd = freshCwd();
	const v1 = z.object({foo: z.string().default('hi')});
	const store = new Store({cwd, schemas: [v1] as const, migrations: []});

	expect(() => {
		store.set('__version' as never, 99 as never);
	}).toThrow(/__version/);
	expect(() => {
		store.set({__version: 99} as never);
	}).toThrow(/__version/);
	expect(() => {
		store.store = {foo: 'bye', __version: 99} as never;
	}).toThrow(/__version/);
	expect(() => {
		store.delete('__version' as never);
	}).toThrow(/__version/);
	expect(() => {
		store.set('__version.foo' as never, 99 as never);
	}).toThrow(/__version/);
	expect(() => {
		store.delete('__version.foo' as never);
	}).toThrow(/__version/);
});

test('nested __version is ordinary user data', () => {
	const cwd = freshCwd();
	const store = new Store({cwd});

	store.set('metadata', {__version: 1});
	store.set('nested.__version', 2);

	expect(store.get('metadata.__version')).toBe(1);
	expect(store.get('nested.__version')).toBe(2);
	expect(readConfig(cwd)).toEqual({
		metadata: {
			__version: 1,
		},
		nested: {
			__version: 2,
		},
	});
});

test('__internal__ is ordinary user data', () => {
	const cwd = freshCwd();
	const store = new Store({cwd});

	store.set('__internal__', {value: 1});
	store.set('__internal__.migrations.version', 'user-owned');

	expect(store.get('__internal__.value')).toBe(1);
	expect(store.get('__internal__.migrations.version')).toBe('user-owned');
	expect(store.store).toEqual({
		__internal__: {
			value: 1,
			migrations: {
				version: 'user-owned',
			},
		},
	});
	expect(readConfig(cwd)).toEqual({
		__internal__: {
			value: 1,
			migrations: {
				version: 'user-owned',
			},
		},
	});
});

test('migration output cannot override managed version', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'x'}));

	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string()});

	new Store({
		cwd,
		schemas: [v1, v2] as const,
		migrations: [
			data => ({...data, __version: 99}),
		],
	});

	expect(readConfig(cwd)).toEqual({foo: 'x', __version: 2});
});
