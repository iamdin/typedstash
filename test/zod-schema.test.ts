import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test} from 'bun:test';
import {z} from 'zod';
import Store from '../source/index.ts';

const freshCwd = (): string => mkdtempSync(join(tmpdir(), 'typedstash-zod-'));

test('zod schema accepts valid value', () => {
	const store = new Store({
		cwd: freshCwd(),
		schema: z.object({
			foo: z.number().min(1).max(100).optional(),
		}),
	});

	store.set('foo', 50);

	expect(store.get('foo')).toBe(50);
});

test('zod schema rejects invalid value', () => {
	const store = new Store({
		cwd: freshCwd(),
		schema: z.object({
			foo: z.number().min(1).max(100).optional(),
		}),
	});

	expect(() => {
		store.set('foo', 0);
	}).toThrow(/schema violation/);
});

test('zod default supplies defaults on first access', () => {
	const store = new Store({
		cwd: freshCwd(),
		schema: z.object({
			foo: z.number().default(42),
		}),
	});

	expect(store.get('foo')).toBe(42);
});

test('defaults option overwrites zod default', () => {
	const store = new Store({
		cwd: freshCwd(),
		defaults: {
			foo: 'option-default',
		},
		schema: z.object({
			foo: z.string().default('schema-default'),
		}),
	});

	expect(store.get('foo')).toBe('option-default');
});

test('reset and clear use zod defaults', () => {
	const store = new Store({
		cwd: freshCwd(),
		schema: z.object({
			foo: z.string().default('schema-default'),
			bar: z.number().default(1),
		}),
	});

	store.set('foo', 'custom');
	store.reset('foo');
	expect(store.get('foo')).toBe('schema-default');

	store.set('foo', 'custom');
	store.set('bar', 2);
	store.clear();
	expect(store.store).toEqual({foo: 'schema-default', bar: 1});
});

test('zod schema rejects invalid data written externally', () => {
	const cwd = freshCwd();
	const store = new Store({
		cwd,
		schema: z.object({
			foo: z.string().optional(),
		}),
	});

	writeFileSync(join(cwd, 'config.json'), JSON.stringify({foo: 1}));

	expect(() => store.get('foo')).toThrow(/schema violation/);
});

test('clearInvalidConfig clears zod schema violations', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({enabled: 'not-boolean'}));

	const store = new Store({
		cwd,
		clearInvalidConfig: true,
		schema: z.object({
			enabled: z.boolean().optional(),
		}),
	});

	expect(store.store).toEqual({});
});

test('non-zod schema option throws TypeError', () => {
	expect(() => new Store({
		cwd: freshCwd(),
		schema: {foo: 'bar'} as never,
	})).toThrow(TypeError);
});
