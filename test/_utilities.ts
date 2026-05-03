import process from 'node:process';
import fs from 'node:fs';
import {temporaryDirectory} from 'tempy';

const scheduledCleanups = new Set<string>();
const pendingCleanups = new Set<() => void>();
let projectNameSequence = 0;

process.on('exit', () => {
	for (const directory of scheduledCleanups) {
		fs.rmSync(directory, {force: true, recursive: true});
	}

	scheduledCleanups.clear();
});

export const nextProjectName = (): string => {
	projectNameSequence++;
	return `typedstash-project-${projectNameSequence}`;
};

export const registerCleanup = (cleanup: () => void): void => {
	pendingCleanups.add(cleanup);
};

export const runRegisteredCleanups = (): void => {
	for (const cleanup of pendingCleanups) {
		cleanup();
	}

	pendingCleanups.clear();
};

export const createTempDirectory = (): string => {
	const directory = temporaryDirectory();
	registerCleanup(() => {
		fs.rmSync(directory, {force: true, recursive: true});
	});
	scheduledCleanups.add(directory);
	return directory;
};

export const createNullProtoObject = <T extends Record<string, unknown>>(obj: T): T =>
	Object.assign(Object.create(null), obj) as T;
