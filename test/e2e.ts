import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test} from 'bun:test';
import {z} from 'zod';
import Store from 'typedstash';

const freshCwd = (): string => mkdtempSync(join(tmpdir(), 'typedstash-e2e-'));
const readConfig = (cwd: string): Record<string, unknown> => JSON.parse(readFileSync(join(cwd, 'config.json'), 'utf8')) as Record<string, unknown>;

test('packaged entry validates zod schema and persists defaults', () => {
	const cwd = freshCwd();

	const store = new Store({
		cwd,
		schema: z.object({
			volume: z.number().min(0).max(100).default(50),
			endpoint: z.string().url().optional(),
		}),
	});

	expect(store.get('volume')).toBe(50);
	store.set('endpoint', 'https://example.com');
	expect(readConfig(cwd)).toEqual({
		volume: 50,
		endpoint: 'https://example.com',
	});

	expect(() => {
		store.set('volume', 101);
	}).toThrow(/Config schema violation/);
});

test('packaged entry migrates existing data and preserves managed version across reopen', () => {
	const cwd = freshCwd();
	writeFileSync(join(cwd, 'config.json'), JSON.stringify({name: 'alice'}));

	const v1 = z.object({
		name: z.string(),
	});
	const v2 = z.object({
		name: z.string(),
		count: z.number(),
	});
	const v3 = z.object({
		displayName: z.string(),
		count: z.number().default(0),
	});

	const store = new Store({
		cwd,
		schemas: [v1, v2, v3] as const,
		migrations: [
			data => ({...data, count: 1}),
			data => ({
				displayName: data.name,
				count: data.count,
			}),
		],
	});

	expect(store.store).toEqual({
		displayName: 'alice',
		count: 1,
	});
	expect(readConfig(cwd)).toEqual({
		displayName: 'alice',
		count: 1,
		__version: 3,
	});

	store.set('count', 2);
	expect(readConfig(cwd)).toEqual({
		displayName: 'alice',
		count: 2,
		__version: 3,
	});

	const reopened = new Store({
		cwd,
		schemas: [v1, v2, v3] as const,
		migrations: [
			() => {
				throw new Error('migration should not rerun after current-version checkpoint');
			},
			() => {
				throw new Error('migration should not rerun after current-version checkpoint');
			},
		],
	});

	expect(reopened.store).toEqual({
		displayName: 'alice',
		count: 2,
	});
	expect(readConfig(cwd).__version).toBe(3);
});
