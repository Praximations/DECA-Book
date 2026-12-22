// Runs the add-on's tests inside a real VS Code, against the pretend workspace in stub-server.mjs.
//
//   VSCODE_EXECUTABLE=/path/to/code node test/run-vscode.mjs
//
// Without VSCODE_EXECUTABLE it downloads VS Code with the @vscode/test-electron package, if that is installed.
// On Linux without a screen, put `xvfb-run -a` in front. Exits 0 when every test passed, 1 otherwise.
// Optional: DECA_SCREENSHOT=/path/shot.png saves a picture of the screen (needs ImageMagick's `import`),
//           DECA_WINDOW=1600x1000 sizes the window first (needs `xdotool`),
//           DECA_TEST_DIR=/some/folder keeps the test profile and workspace there instead of a temp folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startStub } from './stub-server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const extensionDir = path.resolve(here, '..');

async function findVSCode() {
  if (process.env.VSCODE_EXECUTABLE) return process.env.VSCODE_EXECUTABLE;
  let tools;
  try { tools = await import('@vscode/test-electron'); } catch {
    console.error('Set VSCODE_EXECUTABLE to the VS Code program, or run: npm install --no-save @vscode/test-electron');
    process.exit(1);
  }
  return tools.downloadAndUnzipVSCode();
}

const exe = await findVSCode();
// Everything the test makes goes in its own "deca-live-test" folder, which is the only thing it ever deletes.
const root = path.join(process.env.DECA_TEST_DIR ? path.resolve(process.env.DECA_TEST_DIR) : fs.mkdtempSync(path.join(os.tmpdir(), 'deca-live-vscode-')), 'deca-live-test');
fs.rmSync(root, { recursive: true, force: true });
const dirs = { work: path.join(root, 'DECA-Book'), user: path.join(root, 'user-data'), extensions: path.join(root, 'extensions') };

// A small folder that looks like the host's DECA-Book folder while the workspace is running.
const stub = await startStub();
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const lock = path.join(dirs.work, '.live', 'host.lock');
write(path.join(dirs.work, 'live.config.json'), JSON.stringify({ branch: 'main', port: 4321 }, null, 1));
write(lock, JSON.stringify({ pid: process.pid, port: stub.port }));
write(path.join(dirs.work, '.live', 'secret.json'), JSON.stringify({ passcode: stub.passcode, cookieSecret: 'not-used-by-the-stub' }));
write(path.join(dirs.work, 'src', 'pages', 'p07-findings.html'), Array.from({ length: 30 }, (_, i) => `<!-- line ${i + 1} -->`).join('\n') + '\n');
write(path.join(dirs.work, 'scripts', 'live.mjs'), "console.log('pretend host');\n");
write(path.join(dirs.work, 'scripts', 'live-sync.mjs'), "import fs from 'node:fs';\nfs.writeFileSync('sync-ran.json', JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));\nconsole.log('pretend sync:', process.argv.slice(2));\n");
write(path.join(root, 'outside.txt'), 'this file is outside the folder and must never be opened\n');
stub.onRestart = () => write(lock, JSON.stringify({ pid: process.pid, port: stub.port }));

// A clean profile: no welcome pages, no update checks, a known window size.
write(path.join(dirs.user, 'User', 'settings.json'), JSON.stringify({
  'workbench.startupEditor': 'none', 'workbench.tips.enabled': false, 'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoCheckUpdates': false, 'extensions.autoUpdate': false,
  'extensions.ignoreRecommendations': true, 'chat.disableAIFeatures': true, 'git.enabled': false, 'window.restoreWindows': 'none',
}, null, 1));
const windowSize = { mode: 1, x: 0, y: 0, width: 1600, height: 1000 };
write(path.join(dirs.user, 'User', 'globalStorage', 'storage.json'), JSON.stringify({ windowsState: { lastActiveWindow: { uiState: windowSize }, lastPluginDevelopmentHostWindow: { uiState: windowSize }, openedWindows: [] } }));

const report = path.join(root, 'report.txt');
const args = [
  dirs.work,
  `--extensionDevelopmentPath=${extensionDir}`,
  `--extensionTestsPath=${path.join(here, 'vscode-suite.js')}`,
  `--user-data-dir=${dirs.user}`,
  `--extensions-dir=${dirs.extensions}`,
  '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-updates',
];
if (process.platform === 'linux') args.push('--disable-gpu');
if (process.platform === 'linux' && process.getuid && process.getuid() === 0) args.push('--no-sandbox'); // Chromium refuses to run as root otherwise
const env = { ...process.env, DECA_STUB_URL: stub.url, DECA_LIVE_CHECK_MS: '1500', DECA_TEST_REPORT: report };
delete env.ELECTRON_RUN_AS_NODE;

console.log(`VS Code: ${exe}\nFolder:  ${dirs.work}\nStub:    ${stub.url}\n`);
const child = spawn(exe, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
child.stdout.on('data', (d) => { output += d; });
child.stderr.on('data', (d) => { output += d; });
const timeout = setTimeout(() => { console.error('Timed out after 5 minutes: stopping VS Code.'); child.kill('SIGKILL'); }, 5 * 60 * 1000);

child.on('exit', async (code, signal) => {
  clearTimeout(timeout);
  await stub.close();
  const passed = code === 0 && fs.existsSync(report);
  if (fs.existsSync(report)) console.log(fs.readFileSync(report, 'utf8'));
  if (!passed || process.env.DECA_VERBOSE) console.log(`--- VS Code output ---\n${output.slice(-6000)}`);
  console.log(`VS Code exited with ${signal || code}. Workspace sign-ins seen: ${stub.logins}, requests seen: ${stub.log.length}.`);
  if (!process.env.DECA_TEST_DIR) fs.rmSync(root, { recursive: true, force: true });
  process.exit(passed ? 0 : 1);
});
