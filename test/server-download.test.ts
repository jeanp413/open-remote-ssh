import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateBashInstallScript, parseLocalDownloadMarker, resolveServerDownloadUrl, type ServerInstallOptions } from '../src/serverSetup';

describe.skipIf(process.platform === 'win32')('local server download', () => {
    it.each([
        ['always', 'alpine', 'alpine'],
        ['auto', 'alpine', 'alpine'],
        ['always', 'debian', 'linux'],
        ['auto', 'debian', 'linux'],
    ] as const)('%s on %s requests the %s archive', async (mode, distro, platform) => {
        const directory = mkdtempSync(join(tmpdir(), 'open-remote-ssh-download-'));
        try {
            const options: ServerInstallOptions = {
                id: 'test', quality: 'stable', commit: 'abc', version: '1',
                extensionIds: [], envVariables: [], sendEnvVars: {}, useSocketPath: false,
                serverApplicationName: 'codium-server', serverDataFolderName: '.vscodium-server',
                serverDownloadUrlTemplate: 'https://example.invalid/server-${os}-${arch}.tar.gz',
                serverValidation: 'strict', serverPlatform: 'linux', serverArch: 'x64',
                scriptPreventExit: false, localServerDownload: mode,
            };
            const scripts = join(directory, 'lib', 'scripts');
            mkdirSync(scripts, { recursive: true });
            const source = readFileSync('src/scripts/server-setup.sh', 'utf8');
            writeFileSync(join(scripts, 'server-setup.sh'), source.replace('/etc/os-release', '"$HOME/os-release"'));
            writeFileSync(join(directory, 'os-release'), `ID=${distro}\n`);

            // Fail the remote download and stop when the installer waits for the transfer.
            const stub = `
wget() { echo "remote=\${!#}"; return 1; }
sleep() { exit 0; }
`;
            const result = spawnSync('bash', ['-c', stub + generateBashInstallScript(options, directory)], {
                encoding: 'utf8', timeout: 10000,
                env: { ...process.env, HOME: directory, XDG_RUNTIME_DIR: directory },
            });
            expect(result.error).toBeUndefined();
            expect(result.status).toBe(0);
            const expected = `https://example.invalid/server-${platform}-x64.tar.gz`;
            if (mode === 'auto') {
                expect(result.stdout).toContain(`remote=${expected}`);
            } else {
                expect(result.stdout).not.toContain('remote=');
            }
            const request = parseLocalDownloadMarker(result.stdout, options.id);
            expect.assert(request);
            expect(await resolveServerDownloadUrl(options, request)).toBe(expected);
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    });
});
