import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test} from 'bun:test';
import {z} from 'zod';
import Store from '../source/index.ts';

const freshCwd = (): string => mkdtempSync(join(tmpdir(), 'typedstash-mig-'));
const readConfig = (cwd: string): Record<string, unknown> => JSON.parse(readFileSync(join(cwd, 'config.json'), 'utf8')) as Record<string, unknown>;

test('migration that throws does not write failed first step', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'before'}));

	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string(), bar: z.number()});

	expect(() => new Store({
		cwd,
		schemas: [v1, v2] as const,
		migrations: [
			() => {
				throw new Error('boom');
			},
		],
	})).toThrow(/migration to version 2/);

	expect(readConfig(cwd)).toEqual({foo: 'before'});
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
			data => ({...data, bar: 'not-a-number'}),
		],
	})).toThrow(/migration to version 2/);

	expect(readConfig(cwd)).toEqual({foo: 'x'});
});

test('failed later migration preserves last successful checkpoint', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'x'}));

	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string(), bar: z.number()});
	const v3 = z.object({name: z.string(), bar: z.number()});

	expect(() => new Store({
		cwd,
		schemas: [v1, v2, v3] as const,
		migrations: [
			data => ({...data, bar: 7}),
			() => {
				throw new Error('boom');
			},
		],
	})).toThrow(/migration to version 3/);

	expect(readConfig(cwd)).toEqual({foo: 'x', bar: 7, __version: 2});
});

test('version persists on disk after migration', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'x'}));

	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string(), bar: z.number()});

	new Store({
		cwd,
		schemas: [v1, v2] as const,
		migrations: [data => ({...data, bar: 7})],
	});

	expect(readConfig(cwd)).toEqual({foo: 'x', bar: 7, __version: 2});
});

test('normal writes preserve managed version after migration', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'x'}));

	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string().default(''), bar: z.number().default(0)});

	const store = new Store({
		cwd,
		schemas: [v1, v2] as const,
		migrations: [data => ({...data, bar: 7})],
	});

	store.set('foo' as never, 'y' as never);
	expect(readConfig(cwd)).toEqual({foo: 'y', bar: 7, __version: 2});

	store.clear();
	expect(readConfig(cwd).__version).toBe(2);
});

test('existing current-version file without version is backfilled', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 'x'}));

	const v1 = z.object({foo: z.string()});
	const store = new Store({
		cwd,
		schemas: [v1] as const,
		migrations: [],
	});

	expect(store.store).toEqual({foo: 'x'});
	expect(readConfig(cwd)).toEqual({foo: 'x', __version: 1});
});

test('current-version file persists zod defaults without running migrations', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({__version: 1}));

	const v1 = z.object({foo: z.string().default('hi')});
	const store = new Store({
		cwd,
		schemas: [v1] as const,
		migrations: [],
	});

	expect(store.get('foo' as never)).toBe('hi');
	expect(readConfig(cwd)).toEqual({foo: 'hi', __version: 1});
});

for (const invalidVersion of [0, -1, 1.5, '2'] as const) {
	test(`invalid version ${String(invalidVersion)} throws without rewriting`, () => {
		const cwd = freshCwd();
		const original = {__version: invalidVersion, foo: 'x'};
		writeFileSync(join(cwd, 'config.json'), JSON.stringify(original));

		const v1 = z.object({foo: z.string()});

		expect(() => new Store({cwd, schemas: [v1] as const, migrations: []})).toThrow(/Invalid __version/);
		expect(readConfig(cwd)).toEqual(original);
	});
}

test('fresh file initializes at current version', () => {
	const cwd = freshCwd();
	const v1 = z.object({foo: z.string().default('init')});
	const v2 = z.object({foo: z.string().default('init'), bar: z.number().default(0)});

	const store = new Store({
		cwd,
		schemas: [v1, v2] as const,
		migrations: [
			() => {
				throw new Error('fresh file should not migrate');
			},
		],
	});

	expect(store.get('foo' as never)).toBe('init');
	expect(store.get('bar' as never)).toBe(0);
	expect(readConfig(cwd).__version).toBe(2);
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
			data => ({...data, b: 2}),
			data => ({...data, c: 3}),
		],
		beforeEachMigration: (_store, context) => {
			calls.push({
				from: context.fromVersion,
				to: context.toVersion,
				final: context.finalVersion,
				versions: context.versions,
			});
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
	expect(readConfig(cwd)).toEqual({foo: 'hi', __version: 1});
});
