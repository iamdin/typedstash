import {expect, test} from 'bun:test';
import {expectTypeOf} from 'expect-type';
import {z} from 'zod';
import Store, {type MigrationsFor} from '../source/index.ts';

test('Store<T> is inferred from schema', () => {
	const schema = z.object({
		foo: z.string().default('hello'),
		bar: z.number().default(1),
	});
	type Config = z.infer<typeof schema>;

	expectTypeOf<Config['foo']>().toEqualTypeOf<string>();
	expectTypeOf<Config['bar']>().toEqualTypeOf<number>();

	const store = new Store({cwd: '/tmp/typedstash-types-test', schema});

	expectTypeOf(store.get('foo')).toEqualTypeOf<string>();
	expectTypeOf(store.get('bar')).toEqualTypeOf<number>();
	expect(true).toBe(true);
});

test('numeric migrations can be checked against adjacent schemas', () => {
	const v1 = z.object({foo: z.string()});
	const v2 = z.object({foo: z.string(), bar: z.number()});
	const schemas = [v1, v2] as const;

	if (false) {
		new Store({
			cwd: '/tmp/typedstash-types-test-2',
			schemas,
			migrations: [
				data => {
					expectTypeOf(data.foo).toEqualTypeOf<string>();
					return {...data, bar: 0};
				},
			],
		});
	}

	const migrations = [
		(data: z.infer<typeof v1>) => {
			expectTypeOf(data.foo).toEqualTypeOf<string>();
			return {...data, bar: 0};
		},
	] satisfies MigrationsFor<typeof schemas>;

	expect(migrations).toHaveLength(1);
});

test('migration return type must satisfy next schema', () => {
	if (false) {
		const v1 = z.object({foo: z.string()});
		const v2 = z.object({foo: z.string(), bar: z.number()});
		const schemas = [v1, v2] as const;

		// @ts-expect-error - bar must be a number for v2.
		new Store({
			cwd: '/tmp/typedstash-types-test-3',
			schemas,
			migrations: [
				data => ({...data, bar: 'wrong'}),
			],
		});
	}

	expect(true).toBe(true);
});

test('migration count must match schema transitions', () => {
	if (false) {
		const v1 = z.object({foo: z.string()});
		const v2 = z.object({foo: z.string(), bar: z.number()});
		const schemas = [v1, v2] as const;

		// @ts-expect-error - one migration is required for two schemas.
		new Store({
			cwd: '/tmp/typedstash-types-test-4',
			schemas,
			migrations: [],
		});
	}

	expect(true).toBe(true);
});
