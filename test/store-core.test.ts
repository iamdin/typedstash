/* eslint-disable no-new, @typescript-eslint/no-empty-function, @typescript-eslint/naming-convention */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Buffer} from 'node:buffer';
import {
	describe,
	it,
	before,
	after,
	beforeEach,
	afterEach,
} from 'node:test';
import assert from 'node:assert/strict';
import Store from '../source/index.ts';
import {
	createTempDirectory,
	runRegisteredCleanups,
	nextProjectName,
	createNullProtoObject,
} from './_utilities.ts';

const fixture = '🦄';
const encryptionInitializationVectorLength = 16;
const encryptionSeparatorCharacter = ':';

const decryptEncryptedConfig = ({
	filePath,
	encryptionKey,
	encryptionAlgorithm,
}: {
	filePath: string;
	encryptionKey: string;
	encryptionAlgorithm: 'aes-256-cbc' | 'aes-256-gcm' | 'aes-256-ctr';
}): string => {
	const data = fs.readFileSync(filePath);
	const initializationVector = data.subarray(0, encryptionInitializationVectorLength);
	const separatorByte = data[encryptionInitializationVectorLength];
	const separatorCodePoint = encryptionSeparatorCharacter.codePointAt(0);
	assert.ok(separatorCodePoint !== undefined);
	assert.strictEqual(separatorByte, separatorCodePoint);

	const password = crypto.pbkdf2Sync(encryptionKey, initializationVector, 10_000, 32, 'sha512');

	if (encryptionAlgorithm === 'aes-256-gcm') {
		const authenticationTagLength = 16;
		const authenticationTagStart = data.length - authenticationTagLength;
		const ciphertext = data.subarray(encryptionInitializationVectorLength + 1, authenticationTagStart);
		const authenticationTag = data.subarray(authenticationTagStart);
		const decipher = crypto.createDecipheriv(encryptionAlgorithm, password, initializationVector);
		decipher.setAuthTag(authenticationTag);
		return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString();
	}

	const ciphertext = data.subarray(encryptionInitializationVectorLength + 1);
	const decipher = crypto.createDecipheriv(encryptionAlgorithm, password, initializationVector);
	return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString();
};

afterEach(() => {
	runRegisteredCleanups();
});

describe('Store', () => {
	let config: Store;
	let configWithoutDotNotation: Store;
	let keepAliveTimer: NodeJS.Timeout;

	// Workaround for Node.js test runner bug
	// See: https://github.com/nodejs/node/issues/49952
	before(() => {
		keepAliveTimer = setInterval(() => {}, 100_000);
	});

	after(() => {
		clearInterval(keepAliveTimer);
	});

	beforeEach(() => {
		config = new Store({cwd: createTempDirectory()});
		configWithoutDotNotation = new Store({cwd: createTempDirectory(), accessPropertiesByDotNotation: false});
	});

	it('.get()', () => {
		assert.strictEqual(config.get('foo'), undefined);
		assert.strictEqual(config.get('foo', '🐴'), '🐴');
		config.set('foo', fixture);
		assert.strictEqual(config.get('foo'), fixture);
	});

	it('.get() - `defaults` option', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			defaults: {
				foo: 42,
				nested: {
					bar: 55,
				},
			},
		});

		assert.strictEqual(store.get('foo'), 42);
		assert.strictEqual(store.get('nested.bar'), 55);
	});

	it('.set()', () => {
		config.set('foo', fixture);
		config.set('baz.boo', fixture);
		assert.strictEqual(config.get('foo'), fixture);
		assert.strictEqual(config.get('baz.boo'), fixture);
	});

	it('.set() - with object', () => {
		config.set({
			foo1: 'bar1',
			foo2: 'bar2',
			baz: {
				boo: 'foo',
				foo: {
					bar: 'baz',
				},
			},
		});
		assert.strictEqual(config.get('foo1'), 'bar1');
		assert.strictEqual(config.get('foo2'), 'bar2');
		assert.deepStrictEqual(config.get('baz'), {boo: 'foo', foo: {bar: 'baz'}});
		assert.strictEqual(config.get('baz.boo'), 'foo');
		assert.deepStrictEqual(config.get('baz.foo'), {bar: 'baz'});
		assert.strictEqual(config.get('baz.foo.bar'), 'baz');
	});

	it('.set() - with undefined', () => {
		assert.throws(() => {
			config.set('foo', undefined);
		}, {message: 'Use `delete()` to clear values'});
	});

	it('.set() - with unsupported values', () => {
		assert.throws(() => {
			config.set('a', () => {});
		}, {message: /not supported by JSON/});

		assert.throws(() => {
			config.set('a', Symbol('a'));
		}, {message: /not supported by JSON/});

		assert.throws(() => {
			config.set({
				a: undefined,
			});
		}, {message: /not supported by JSON/});

		assert.throws(() => {
			config.set({
				a() {},
			});
		}, {message: /not supported by JSON/});

		assert.throws(() => {
			config.set({
				a: Symbol('a'),
			});
		}, {message: /not supported by JSON/});
	});

	it('.set() - invalid key', () => {
		assert.throws(() => {
			// For our tests to fail and TypeScript to compile, we'll ignore this TS error.
			// @ts-expect-error
			config.set(1, 'unicorn');
		}, {message: 'Expected `key` to be of type `string` or `object`, got number'});
	});

	it('.has()', () => {
		config.set('foo', fixture);
		config.set('baz.boo', fixture);
		assert.ok(config.has('foo'));
		assert.ok(config.has('baz.boo'));
		assert.ok(!config.has('missing'));
	});

	it('.appendToArray()', () => {
		// Test appending to non-existent key creates array
		config.appendToArray('newArray', 'first');
		assert.deepStrictEqual(config.get('newArray'), ['first']);

		// Test appending to existing array
		config.set('items', ['a', 'b']);
		config.appendToArray('items', 'c');
		assert.deepStrictEqual(config.get('items'), ['a', 'b', 'c']);

		// Test appending objects
		config.set('objects', [{id: 1}, {id: 2}]);
		config.appendToArray('objects', {id: 3});
		assert.deepStrictEqual(config.get('objects'), [{id: 1}, {id: 2}, {id: 3}]);

		// Test with nested arrays using dot notation
		config.set('nested.items', [1, 2]);
		config.appendToArray('nested.items', 3);
		assert.deepStrictEqual(config.get('nested.items'), [1, 2, 3]);

		// Test creating nested array that doesn't exist
		config.appendToArray('deeply.nested.array', 'value');
		assert.deepStrictEqual(config.get('deeply.nested.array'), ['value']);
	});

	it('.appendToArray() - error when key is not array', () => {
		// Test error when existing value is not an array
		config.set('notArray', 'string value');
		assert.throws(() => {
			config.appendToArray('notArray', 'item');
		}, {message: /already set to a non-array value/});

		// Test with number
		config.set('numberValue', 42);
		assert.throws(() => {
			config.appendToArray('numberValue', 'item');
		}, {message: /already set to a non-array value/});

		// Test with object
		config.set('objectValue', {foo: 'bar'});
		assert.throws(() => {
			config.appendToArray('objectValue', 'item');
		}, {message: /already set to a non-array value/});

		// Test with nested non-array
		config.set('nested.notArray', false);
		assert.throws(() => {
			config.appendToArray('nested.notArray', 'item');
		}, {message: /already set to a non-array value/});
	});

	it('.appendToArray() - without dot notation', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			accessPropertiesByDotNotation: false,
		});

		// Test basic functionality without dot notation
		store.appendToArray('items', 'first');
		assert.deepStrictEqual(store.get('items'), ['first']);

		// Dot notation key should be treated as literal
		store.appendToArray('nested.items', 'value');
		assert.deepStrictEqual(store.get('nested.items'), ['value']);
	});

	it('.appendToArray() - value validation', () => {
		// Test that unsupported JSON types throw appropriate errors
		config.set('items', ['valid']);

		assert.throws(() => {
			config.appendToArray('items', () => {});
		}, {message: /not supported by JSON/});

		assert.throws(() => {
			config.appendToArray('items', Symbol('test'));
		}, {message: /not supported by JSON/});

		assert.throws(() => {
			config.appendToArray('items', undefined);
		}, {message: /not supported by JSON/});
	});

	it('.appendToArray() - change events', () => {
		let changeCallCount = 0;
		let lastNewValue;
		let lastOldValue;

		const unsubscribe = config.onDidChange('items', (newValue, oldValue) => {
			changeCallCount++;
			lastNewValue = newValue;
			lastOldValue = oldValue;
		});

		// First append should create array and fire change event
		config.appendToArray('items', 'first');
		assert.strictEqual(changeCallCount, 1);
		assert.deepStrictEqual(lastNewValue, ['first']);
		assert.strictEqual(lastOldValue, undefined);

		// Second append should fire change event with updated array
		config.appendToArray('items', 'second');
		assert.strictEqual(changeCallCount, 2);
		assert.deepStrictEqual(lastNewValue, ['first', 'second']);
		assert.deepStrictEqual(lastOldValue, ['first']);

		unsubscribe();
	});

	it('.appendToArray() - empty arrays', () => {
		// Test appending to explicitly set empty array
		config.set('empty', []);
		config.appendToArray('empty', 'item');
		assert.deepStrictEqual(config.get('empty'), ['item']);

		// Test multiple appends to empty array
		config.set('multi', []);
		config.appendToArray('multi', 'a');
		config.appendToArray('multi', 'b');
		config.appendToArray('multi', 'c');
		assert.deepStrictEqual(config.get('multi'), ['a', 'b', 'c']);
	});

	it('.reset() - `defaults` option', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			defaults: {
				foo: 42,
				bar: 99,
			},
		});

		store.set('foo', 77);
		store.set('bar', 0);
		store.reset('foo', 'bar');
		assert.strictEqual(store.get('foo'), 42);
		assert.strictEqual(store.get('bar'), 99);
	});

	it('.reset() - falsy `defaults` option', () => {
		const defaultsValue: {
			foo: number;
			bar: string;
			fox: boolean;
			bax: boolean;
		} = {
			foo: 0,
			bar: '',
			fox: false,
			bax: true,
		};
		const store = new Store({
			cwd: createTempDirectory(),
			defaults: defaultsValue,
		});

		store.set('foo', 5);
		store.set('bar', 'exist');
		store.set('fox', true);
		store.set('fox', false);

		store.reset('foo', 'bar', 'fox', 'bax');

		assert.strictEqual(store.get('foo'), 0);
		assert.strictEqual(store.get('bar'), '');
		assert.strictEqual(store.get('fox'), false);
		assert.strictEqual(store.get('bax'), true);
	});

	it('.delete()', () => {
		config.set('foo', 'bar');
		config.set('baz.boo', true);
		config.set('baz.foo.bar', 'baz');
		config.delete('foo');
		assert.strictEqual(config.get('foo'), undefined);
		config.delete('baz.boo');
		assert.notStrictEqual(config.get('baz.boo'), true);
		config.delete('baz.foo');
		assert.notDeepStrictEqual(config.get('baz.foo'), {bar: 'baz'});
		config.set('foo.bar.baz', {awesome: 'icecream'});
		config.set('foo.bar.zoo', {awesome: 'redpanda'});
		config.delete('foo.bar.baz');
		assert.strictEqual(config.get('foo.bar.zoo.awesome'), 'redpanda');
	});

	it('.clear()', () => {
		config.set('foo', 'bar');
		config.set('foo1', 'bar1');
		config.set('baz.boo', true);
		config.clear();
		assert.strictEqual(config.size, 0);
	});

	it('.clear() - `defaults` option', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			defaults: {
				foo: 42,
				bar: 99,
			},
		});

		store.set('foo', 2);
		store.clear();
		assert.strictEqual(store.get('foo'), 42);
		assert.strictEqual(store.get('bar'), 99);
	});

	it('.clear() - change events', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			defaults: {
				foo: 42,
				bar: 'hello',
			},
		});

		// Set some values and extra keys
		store.set('foo', 100);
		store.set('baz', 'extra');

		// Track change events during clear
		const events: Array<{newValue: any; oldValue: any}> = [];
		const unsubscribe = store.onDidAnyChange((newValue, oldValue) => {
			events.push({
				newValue: structuredClone(newValue),
				oldValue: structuredClone(oldValue),
			});
		});

		// Clear should emit exactly one change event with final state
		store.clear();

		unsubscribe();

		assert.strictEqual(events.length, 1, 'Should emit exactly one change event');
		assert.deepStrictEqual(events[0]!.newValue, {foo: 42, bar: 'hello'}, 'Should emit final state with defaults');
		assert.deepStrictEqual(events[0]!.oldValue, {foo: 100, bar: 'hello', baz: 'extra'}, 'Should emit correct old state');
	});

	it('.clear() - without dot notation', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			accessPropertiesByDotNotation: false,
			defaults: {
				foo: 42,
				'nested.key': 'value',
			},
		});

		// Set some values
		store.set('foo', 100);
		store.set('other', 'test');

		// Clear should restore defaults correctly without dot notation
		store.clear();

		assert.strictEqual(store.get('foo'), 42);
		assert.strictEqual(store.get('nested.key'), 'value'); // Should be literal key, not nested
		assert.strictEqual(store.get('other'), undefined);
		assert.strictEqual(store.size, 2);
	});

	it('.clear() - validation error', () => {
		// Test that clear() validates default values and throws for invalid JSON types
		// Note: Invalid defaults can be set during construction but cause errors when used
		const store = new Store({
			cwd: createTempDirectory(),
			defaults: {
				foo: 42,
				bad() {}, // Invalid JSON type
			},
		});

		// Constructor succeeds, but invalid default is not included in store
		assert.strictEqual(store.get('foo'), 42);
		assert.strictEqual(store.get('bad' as any), undefined);

		// Clear() should validate defaults and throw for invalid types
		assert.throws(() => {
			store.clear();
		}, {message: /not supported by JSON/});
	});

	it('.size', () => {
		config.set('foo', 'bar');
		assert.strictEqual(config.size, 1);
	});

	it('.store', () => {
		config.set('foo', 'bar');
		config.set('baz.boo', true);
		assert.deepStrictEqual(config.store, createNullProtoObject({
			foo: 'bar',
			baz: {
				boo: true,
			},
		}));
	});

	it('`defaults` option', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			defaults: {
				foo: 'bar',
			},
		});

		assert.strictEqual(store.get('foo'), 'bar');
	});

	it('`configName` option', () => {
		const configName = 'alt-config';
		const store = new Store<{foo: string | undefined}>({
			cwd: createTempDirectory(),
			configName,
		});
		assert.strictEqual(store.get('foo'), undefined);
		store.set('foo', fixture);
		assert.strictEqual(store.get('foo'), fixture);
		assert.strictEqual(path.basename(store.path, '.json'), configName);
		assert.ok(fs.existsSync(store.path));
	});

	it('no `suffix` option', () => {
		const store = new Store({projectName: nextProjectName()});
		assert.ok(store.path.includes('-nodejs'));
		store.clear();
	});

	it('with `suffix` option set to empty string', () => {
		const projectSuffix = '';
		const projectName = 'typedstash-temp1-project';
		const store = new Store({projectSuffix, projectName});
		const configPathSegments = store.path.split(path.sep);
		const configRootIndex = configPathSegments.indexOf(projectName);
		assert.ok(configRootIndex !== -1 && configRootIndex < configPathSegments.length);
	});

	it('with `projectSuffix` option set to non-empty string', () => {
		const projectSuffix = 'new-projectSuffix';
		const projectName = 'typedstash-temp2-project';
		const store = new Store({projectSuffix, projectName});
		const configPathSegments = store.path.split(path.sep);
		const expectedRootName = `${projectName}-${projectSuffix}`;
		const configRootIndex = configPathSegments.indexOf(expectedRootName);
		assert.ok(configRootIndex !== -1 && configRootIndex < configPathSegments.length);
	});

	it('`fileExtension` option', () => {
		const fileExtension = 'alt-ext';
		const store = new Store({
			cwd: createTempDirectory(),
			fileExtension,
		});
		assert.strictEqual(store.get('foo'), undefined);
		store.set('foo', fixture);
		assert.strictEqual(store.get('foo'), fixture);
		assert.strictEqual(path.extname(store.path), `.${fileExtension}`);
	});

	it('`fileExtension` option = empty string', () => {
		const configName = 'unicorn';
		const store = new Store({
			cwd: createTempDirectory(),
			fileExtension: '',
			configName,
		});
		assert.strictEqual(path.basename(store.path), configName);
	});

	it('`serialize` and `deserialize` options', () => {
		const serialized = `foo:${fixture}`;
		const deserialized = {foo: fixture};
		let serializeCallCount = 0;
		let deserializeCallCount = 0;

		const serialize = (value: unknown): string => {
			serializeCallCount++;
			assert.deepStrictEqual(value, deserialized);
			return serialized;
		};

		const deserialize = (value: unknown) => {
			deserializeCallCount++;
			assert.strictEqual(value, serialized);
			return deserialized;
		};

		const store = new Store({
			cwd: createTempDirectory(),
			serialize,
			deserialize,
		});

		assert.deepStrictEqual(store.store, createNullProtoObject({}));
		store.store = deserialized;
		assert.deepStrictEqual(store.store, createNullProtoObject(deserialized));
		assert.strictEqual(serializeCallCount, 1);
		assert.strictEqual(deserializeCallCount, 1);
	});

	it('`projectName` option', () => {
		const projectName = 'typedstash-fixture-project-name';
		const store = new Store({projectName});
		assert.strictEqual(store.get('foo'), undefined);
		store.set('foo', fixture);
		assert.strictEqual(store.get('foo'), fixture);
		assert.ok(store.path.includes(projectName));
		fs.rmSync(store.path, {force: true});
	});

	it('ensure `.store` is always an object', () => {
		const cwd = createTempDirectory();
		const store = new Store({cwd});

		fs.rmSync(cwd, {force: true, recursive: true});

		assert.doesNotThrow(() => {
			store.get('foo');
		});
	});

	it('instance is iterable', () => {
		config.set({
			foo: fixture,
			bar: fixture,
		});
		assert.deepStrictEqual(
			[...config],
			[['foo', fixture], ['bar', fixture]],
		);
	});

	it('`cwd` option overrides `projectName` option', () => {
		const cwd = createTempDirectory();

		assert.doesNotThrow(() => {
			const store: Store = new Store({cwd, projectName: ''});
			assert.ok(store.path.startsWith(cwd));
			assert.strictEqual(store.get('foo'), undefined);
			store.set('foo', fixture);
			assert.strictEqual(store.get('foo'), fixture);
			fs.rmSync(store.path, {force: true});
		});
	});

	it('encryption', () => {
		const store = new Store({
			cwd: createTempDirectory(),
			encryptionKey: 'abc123',
		});

		assert.strictEqual(store.get('foo'), undefined);
		assert.strictEqual(store.get('foo', '🐴'), '🐴');
		store.set('foo', fixture);
		store.set('baz.boo', fixture);
		assert.strictEqual(store.get('foo'), fixture);
		assert.strictEqual(store.get('baz.boo'), fixture);
	});

	it('encryption - aes-256-gcm', () => {
		const cwd = createTempDirectory();
		const encryptionKey = 'abc123';
		const store = new Store({
			cwd,
			encryptionKey,
			encryptionAlgorithm: 'aes-256-gcm',
		});

		store.set('foo', fixture);

		const data = decryptEncryptedConfig({
			filePath: path.join(cwd, 'config.json'),
			encryptionKey,
			encryptionAlgorithm: 'aes-256-gcm',
		});

		assert.strictEqual(JSON.parse(data).foo, fixture);
	});

	it('encryption - aes-256-gcm - empty serialized payload', () => {
		const cwd = createTempDirectory();
		const encryptionKey = 'abc123';
		const serialize = (value: Record<string, unknown>): string => {
			if (Object.keys(value).length === 0) {
				return '';
			}

			return JSON.stringify(value);
		};

		const deserialize = (value: string): Record<string, unknown> => {
			if (value === '') {
				return {};
			}

			const parsed: Record<string, unknown> = JSON.parse(value) as Record<string, unknown>;
			return parsed;
		};

		const store = new Store({
			cwd,
			encryptionKey,
			encryptionAlgorithm: 'aes-256-gcm',
			serialize,
			deserialize,
		});

		store.store = {};

		const reloaded = new Store({
			cwd,
			encryptionKey,
			encryptionAlgorithm: 'aes-256-gcm',
			serialize,
			deserialize,
		});

		assert.deepStrictEqual(reloaded.store, createNullProtoObject({}));
	});

	it('encryption - aes-256-gcm - plaintext upgrade fails', () => {
		const cwd = createTempDirectory();
		const configPath = path.join(cwd, 'config.json');
		fs.writeFileSync(configPath, JSON.stringify({foo: fixture}, null, '\t'));

		assert.throws(() => {
			new Store({
				cwd,
				encryptionKey: 'abc123',
				encryptionAlgorithm: 'aes-256-gcm',
			});
		}, {message: 'Failed to decrypt config data.'});
	});

	it('encryption - aes-256-ctr', () => {
		const cwd = createTempDirectory();
		const encryptionKey = 'abc123';
		const store = new Store({
			cwd,
			encryptionKey,
			encryptionAlgorithm: 'aes-256-ctr',
		});

		store.set('foo', fixture);

		const data = decryptEncryptedConfig({
			filePath: path.join(cwd, 'config.json'),
			encryptionKey,
			encryptionAlgorithm: 'aes-256-ctr',
		});

		assert.strictEqual(JSON.parse(data).foo, fixture);
	});

	it('encryption - aes-256-ctr - plaintext upgrade fails', () => {
		const cwd = createTempDirectory();

		const config = new Store({cwd});
		config.set('foo', fixture);

		assert.throws(() => {
			new Store({
				cwd,
				encryptionKey: 'abc123',
				encryptionAlgorithm: 'aes-256-ctr',
			});
		});
	});

	it('encryption - aes-256-cbc - plaintext upgrade succeeds', () => {
		const cwd = createTempDirectory();
		const configPath = path.join(cwd, 'config.json');

		fs.writeFileSync(configPath, JSON.stringify({foo: fixture}, null, '\t'));

		const config = new Store({cwd, encryptionKey: 'abc123'});
		assert.strictEqual(config.get('foo'), fixture);
	});

	it('encryption - corrupt file', () => {
		const cwd = createTempDirectory();

		const before = new Store({
			cwd,
			encryptionKey: 'abc123',
			clearInvalidConfig: true,
		});

		before.set('foo', fixture);
		assert.strictEqual(before.get('foo'), fixture);

		fs.appendFileSync(path.join(cwd, 'config.json'), 'corrupt file');

		const after = new Store({
			cwd,
			encryptionKey: 'abc123',
			clearInvalidConfig: true,
		});

		assert.strictEqual(after.get('foo'), undefined);
	});

	it('encryption - invalid separator fails', () => {
		const cwd = createTempDirectory();
		const encryptionKey = 'abc123';
		const configPath = path.join(cwd, 'config.json');

		const before = new Store({
			cwd,
			encryptionKey,
		});

		before.set('foo', fixture);

		const data = fs.readFileSync(configPath);
		data[encryptionInitializationVectorLength] = 'x'.codePointAt(0) ?? 0;
		fs.writeFileSync(configPath, data);

		assert.throws(() => {
			new Store({
				cwd,
				encryptionKey,
			});
		}, {name: 'SyntaxError'});
	});

	it('onDidChange()', () => {
		let fooChecks = 0;
		let bazChecks = 0;

		const checkFoo = (newValue: unknown, oldValue: unknown): void => {
			assert.strictEqual(newValue, '🐴');
			assert.strictEqual(oldValue, fixture);
			fooChecks++;
		};

		const checkBaz = (newValue: unknown, oldValue: unknown): void => {
			assert.strictEqual(newValue, '🐴');
			assert.strictEqual(oldValue, fixture);
			bazChecks++;
		};

		config.set('foo', fixture);
		let unsubscribe = config.onDidChange('foo', checkFoo);
		config.set('foo', '🐴');
		unsubscribe();
		config.set('foo', fixture);

		config.set('baz.boo', fixture);
		unsubscribe = config.onDidChange('baz.boo', checkBaz);
		config.set('baz.boo', '🐴');
		unsubscribe();
		config.set('baz.boo', fixture);

		const checkUndefined = (newValue: unknown, oldValue: unknown): void => {
			assert.strictEqual(oldValue, fixture);
			assert.strictEqual(newValue, undefined);
		};

		const checkSet = (newValue: unknown, oldValue: unknown): void => {
			assert.strictEqual(oldValue, undefined);
			assert.strictEqual(newValue, '🐴');
		};

		unsubscribe = config.onDidChange('foo', checkUndefined);
		config.delete('foo');
		unsubscribe();
		unsubscribe = config.onDidChange('foo', checkSet);
		config.set('foo', '🐴');
		unsubscribe();
		config.set('foo', fixture);

		assert.strictEqual(fooChecks, 1);
		assert.strictEqual(bazChecks, 1);
	});

	it('onDidAnyChange()', () => {
		let checkFooCount = 0;
		let checkBazCount = 0;

		const checkFoo = (newValue: unknown, oldValue: unknown): void => {
			assert.deepStrictEqual(newValue, createNullProtoObject({foo: '🐴'}));
			assert.deepStrictEqual(oldValue, createNullProtoObject({foo: fixture}));
			checkFooCount++;
		};

		const checkBaz = (newValue: unknown, oldValue: unknown): void => {
			assert.deepStrictEqual(newValue, createNullProtoObject({
				foo: fixture,
				baz: {boo: '🐴'},
			}));
			assert.deepStrictEqual(oldValue, createNullProtoObject({
				foo: fixture,
				baz: {boo: fixture},
			}));
			checkBazCount++;
		};

		config.set('foo', fixture);
		let unsubscribe = config.onDidAnyChange(checkFoo);
		config.set('foo', '🐴');
		unsubscribe();
		config.set('foo', fixture);

		config.set('baz.boo', fixture);
		unsubscribe = config.onDidAnyChange(checkBaz);
		config.set('baz.boo', '🐴');
		unsubscribe();
		config.set('baz.boo', fixture);

		const checkUndefined = (newValue: unknown, oldValue: unknown): void => {
			assert.deepStrictEqual(oldValue, createNullProtoObject({
				foo: '🦄',
				baz: {boo: '🦄'},
			}));

			assert.deepStrictEqual(newValue, createNullProtoObject({
				baz: {boo: fixture},
			}));
		};

		const checkSet = (newValue: unknown, oldValue: unknown): void => {
			assert.deepStrictEqual(oldValue, createNullProtoObject({
				baz: {boo: fixture},
			}));

			assert.deepStrictEqual(newValue, createNullProtoObject({
				baz: {boo: '🦄'},
				foo: '🐴',
			}));
		};

		unsubscribe = config.onDidAnyChange(checkUndefined);
		config.delete('foo');
		unsubscribe();
		unsubscribe = config.onDidAnyChange(checkSet);
		config.set('foo', '🐴');
		unsubscribe();
		config.set('foo', fixture);

		assert.strictEqual(checkFooCount, 1);
		assert.strictEqual(checkBazCount, 1);
	});

	// See #32
	it('doesn\'t write to disk upon instantiation if and only if the store didn\'t change', () => {
		let exists = fs.existsSync(config.path);
		assert.strictEqual(exists, false);

		const store = new Store({
			cwd: createTempDirectory(),
			defaults: {
				foo: 'bar',
			},
		});
		exists = fs.existsSync(store.path);
		assert.strictEqual(exists, true);
	});

	it('`clearInvalidConfig` option - invalid data', () => {
		const store = new Store({cwd: createTempDirectory(), clearInvalidConfig: false});
		fs.writeFileSync(store.path, '🦄');
		fs.statSync(store.path);

		assert.throws(() => {
			// eslint-disable-next-line @typescript-eslint/no-unused-expressions
			store.store;
		}, {name: 'SyntaxError'});
	});

	it('`clearInvalidConfig` option - valid data', () => {
		const store = new Store({cwd: createTempDirectory(), clearInvalidConfig: false});
		store.set('foo', 'bar');
		assert.deepStrictEqual(store.store, createNullProtoObject({foo: 'bar'}));
	});

	it('.get() - without dot notation', () => {
		assert.strictEqual(configWithoutDotNotation.get('foo'), undefined);
		assert.strictEqual(configWithoutDotNotation.get('foo', '🐴'), '🐴');
		configWithoutDotNotation.set('foo', fixture);
		assert.strictEqual(configWithoutDotNotation.get('foo'), fixture);
	});

	it('.set() - without dot notation', () => {
		configWithoutDotNotation.set('foo', fixture);
		configWithoutDotNotation.set('baz.boo', fixture);
		assert.strictEqual(configWithoutDotNotation.get('foo'), fixture);
		assert.strictEqual(configWithoutDotNotation.get('baz.boo'), fixture);
	});

	it('.set() - with object - without dot notation', () => {
		configWithoutDotNotation.set({
			foo1: 'bar1',
			foo2: 'bar2',
			baz: {
				boo: 'foo',
				foo: {
					bar: 'baz',
				},
			},
		});
		assert.strictEqual(configWithoutDotNotation.get('foo1'), 'bar1');
		assert.strictEqual(configWithoutDotNotation.get('foo2'), 'bar2');
		assert.deepStrictEqual(configWithoutDotNotation.get('baz'), {boo: 'foo', foo: {bar: 'baz'}});
		assert.strictEqual(configWithoutDotNotation.get('baz.boo'), undefined);
		assert.strictEqual(configWithoutDotNotation.get('baz.foo.bar'), undefined);
	});

	it('.has() - without dot notation', () => {
		configWithoutDotNotation.set('foo', fixture);
		configWithoutDotNotation.set('baz.boo', fixture);
		assert.ok(configWithoutDotNotation.has('foo'));
		assert.ok(configWithoutDotNotation.has('baz.boo'));
		assert.ok(!configWithoutDotNotation.has('missing'));
	});

	it('.delete() - without dot notation', () => {
		configWithoutDotNotation.set('foo', 'bar');
		configWithoutDotNotation.set('baz.boo', true);
		configWithoutDotNotation.set('baz.foo.bar', 'baz');
		configWithoutDotNotation.delete('foo');
		assert.strictEqual(configWithoutDotNotation.get('foo'), undefined);
		configWithoutDotNotation.delete('baz.boo');
		assert.notStrictEqual(configWithoutDotNotation.get('baz.boo'), true);
		configWithoutDotNotation.delete('baz.foo');
		assert.notDeepStrictEqual(configWithoutDotNotation.get('baz.foo'), {bar: 'baz'});
		configWithoutDotNotation.set('foo.bar.baz', {awesome: 'icecream'});
		configWithoutDotNotation.set('foo.bar.zoo', {awesome: 'redpanda'});
		configWithoutDotNotation.delete('foo.bar.baz');
		assert.deepStrictEqual(configWithoutDotNotation.get('foo.bar.zoo'), {awesome: 'redpanda'});
	});
});
