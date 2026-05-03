import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import delay from 'delay';
import Store from '../source/index.ts';
import {createTempDirectory} from './_utilities.ts';

const onceChange = async (events: EventTarget, timeout = 3000): Promise<void> => new Promise((resolve, reject) => {
	const timeoutId = setTimeout(() => {
		events.removeEventListener('change', onChange);
		reject(new Error('Timed out waiting for change event'));
	}, timeout);

	const onChange = (): void => {
		clearTimeout(timeoutId);
		resolve();
	};

	events.addEventListener('change', onChange, {once: true});
});

describe('Advanced Store behavior', () => {
	it('`watch` option watches for config file changes by another process', async () => {
		if (process.env.CI) {
			return;
		}

		const cwd = createTempDirectory();
		const watchedStore = new Store({cwd, watch: true});
		const writerStore = new Store({cwd});
		watchedStore.set('foo', '👾');

		let checks = 0;
		const checkFoo = (newValue: unknown, oldValue: unknown): void => {
			assert.strictEqual(newValue, '🐴');
			assert.strictEqual(oldValue, '👾');
			checks++;
		};

		assert.strictEqual(writerStore.get('foo'), '👾');
		assert.strictEqual(watchedStore.path, writerStore.path);
		watchedStore.onDidChange('foo', checkFoo);

		const changePromise = onceChange(watchedStore.events);

		await delay(50);
		writerStore.set('foo', '🐴');

		await changePromise;
		assert.strictEqual(checks, 1);

		watchedStore._closeWatcher();
		writerStore._closeWatcher();
	});

	it('`watch` option watches for config file changes by file write', async () => {
		if (process.env.CI) {
			return;
		}

		const cwd = createTempDirectory();
		const store = new Store({cwd, watch: true});
		store.set('foo', '🐴');

		let checks = 0;
		const checkFoo = (newValue: unknown, oldValue: unknown): void => {
			assert.strictEqual(newValue, '🦄');
			assert.strictEqual(oldValue, '🐴');
			checks++;
		};

		store.onDidChange('foo', checkFoo);

		const changePromise = onceChange(store.events);

		await delay(50);
		const writePath = path.join(cwd, 'config.json');
		fs.writeFileSync(writePath, JSON.stringify({foo: '🦄'}));
		fs.statSync(writePath);

		await changePromise;
		assert.strictEqual(checks, 1);

		store._closeWatcher();
	});

	it('`watch` option detects encrypted changes', async () => {
		if (process.env.CI) {
			return;
		}

		const cwd = createTempDirectory();
		const store = new Store({cwd, watch: true, encryptionKey: 'secret-key'});
		const writer = new Store({cwd, encryptionKey: 'secret-key'});
		writer.set('foo', 'bar');

		const changePromise = onceChange(store.events);
		const history: Array<{newValue: unknown; oldValue: unknown}> = [];
		store.onDidChange('foo', (newValue, oldValue) => {
			history.push({newValue, oldValue});
		});

		writer.set('foo', 'baz');
		await changePromise;

		assert.deepStrictEqual(history, [{newValue: 'baz', oldValue: 'bar'}]);

		store._closeWatcher();
		writer._closeWatcher();
	});
});
