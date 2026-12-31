import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function runningCheckSource() {
    const source = readFileSync('src/scripts/server-setup.sh', 'utf8');
    const start = source.indexOf('# Try to find if server is already running');
    const end = source.indexOf('if [[ -z $SERVER_RUNNING_PROCESS ]]; then');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
}

function detectRunning(pidfile: string | undefined, script: string) {
    const snippet = runningCheckSource();
    const result = spawnSync('bash', ['-c', `${snippet}
if [[ -z $SERVER_RUNNING_PROCESS ]]; then
  printf 'NOT_RUNNING\\n'
else
  printf 'RUNNING\\n'
fi
`], {
        encoding: 'utf8',
        timeout: 10000,
        env: {
            ...process.env,
            SERVER_PIDFILE: pidfile ?? join(tmpdir(), 'open-remote-ssh-missing.pid'),
            SERVER_SCRIPT: script,
        },
    });
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(0);
    return result.stdout.trim();
}

describe.skipIf(process.platform === 'win32')('server already-running check', () => {
    it('does not treat a stale pid as running when those digits appear in the server path', () => {
        const directory = mkdtempSync(join(tmpdir(), 'open-remote-ssh-running-'));
        const stalePid = '999991';
        const script = join(directory, 'bin', `deadbeef${stalePid}cafebabe`, 'bin', 'codium-server');
        const pidfile = join(directory, 'server.pid');

        try {
            writeFileSync(pidfile, `${stalePid}\n`);
            expect(detectRunning(pidfile, script)).toBe('NOT_RUNNING');
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it('detects a live server from the pidfile', () => {
        const directory = mkdtempSync(join(tmpdir(), 'open-remote-ssh-running-'));
        const script = join(directory, 'bin', 'codium-server');
        const pidfile = join(directory, 'server.pid');
        mkdirSync(join(directory, 'bin'), { recursive: true });
        writeFileSync(script, '#!/bin/sh\nsleep 30\n');
        chmodSync(script, 0o755);

        const child = spawn(script, ['--start-server'], { stdio: 'ignore' });
        try {
            expect(child.pid).toBeGreaterThan(0);
            writeFileSync(pidfile, `${child.pid}\n`);
            spawnSync('bash', ['-c', 'sleep 0.2']);
            expect(detectRunning(pidfile, script)).toBe('RUNNING');
        } finally {
            child.kill('SIGTERM');
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it('ignores a reused pid that is not the server script', () => {
        const directory = mkdtempSync(join(tmpdir(), 'open-remote-ssh-running-'));
        const script = join(directory, 'bin', 'codium-server');
        const pidfile = join(directory, 'server.pid');
        const child = spawn('sleep', ['30'], { stdio: 'ignore' });

        try {
            expect(child.pid).toBeGreaterThan(0);
            writeFileSync(pidfile, `${child.pid}\n`);
            expect(detectRunning(pidfile, script)).toBe('NOT_RUNNING');
        } finally {
            child.kill('SIGTERM');
            rmSync(directory, { recursive: true, force: true });
        }
    });
});
