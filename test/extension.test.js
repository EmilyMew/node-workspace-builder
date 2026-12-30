const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const Module = require('node:module');
const { setTimeout: wait } = require('node:timers/promises');

function loadExtension(vscode) {
  const load = Module._load;
  try {
    Module._load = function (id, ...args) {
      return id === 'vscode' ? vscode : load.call(this, id, ...args);
    };
    return require('../out/extension');
  } finally {
    Module._load = load;
  }
}

test('extension commands, trust, save batching, generated files and disposal', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'nwb extension '));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const app = join(root, 'app');
  const lib = join(root, 'lib');
  for (const dir of [app, lib]) await fs.mkdir(dir);
  await fs.writeFile(join(app, 'package.json'), JSON.stringify({ dependencies: { lib: '*' } }));
  await fs.writeFile(join(lib, 'package.json'), JSON.stringify({
    name: 'lib', version: '1.0.0', files: ['dist'], scripts: { build: 'node build.js' }
  }));
  await fs.writeFile(join(lib, 'build.js'), `
    const fs = require('fs');
    fs.mkdirSync('dist',{recursive:true});
    fs.writeFileSync('dist/out', fs.readFileSync('src'));
  `);
  await fs.writeFile(join(lib, 'src'), 'first');
  const target = join(app, 'node_modules/lib/dist/out');
  const commands = new Map();
  const errors = [];
  let changed;
  let runs = 0;
  const disposable = { dispose() {} };
  const event = () => disposable;
  const vscode = {
    commands: { registerCommand(id, fn) { commands.set(id, fn); return disposable; } },
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ uri: { fsPath: root } }],
      getConfiguration: () => ({ get: (key, fallback) => ({
        autoBuildOnStartUp: false, autoBuildOnSave: true
      })[key] ?? fallback }),
      onDidChangeWorkspaceFolders: event, onDidChangeConfiguration: event,
      createFileSystemWatcher: () => ({
        ...disposable, onDidCreate: event, onDidDelete: event,
        onDidChange(fn) { changed = fn; return disposable; }
      })
    },
    ProgressLocation: { Notification: 1 },
    window: {
      createOutputChannel: () => ({ ...disposable, appendLine() {} }),
      withProgress: async (_, fn) => { runs++; await fn({ report() {} }); },
      showErrorMessage: text => errors.push(text)
    }
  };
  const context = { subscriptions: [] };
  await loadExtension(vscode).activate(context);
  assert.equal(runs, 0);
  assert.equal(commands.size, 5);
  const command = name => commands.get('node-workspace-builder.' + name)({ fsPath: app });
  await command('watchProject');
  assert.deepEqual(errors, []);
  assert.equal(await fs.readFile(target, 'utf8'), 'first');
  await fs.writeFile(join(lib, 'src'), 'next');
  for (let i = 0; i < 3; i++) changed({ fsPath: join(lib, 'src') });
  for (let i = 0; i < 100 && await fs.readFile(target, 'utf8') !== 'next'; i++) await wait(100);
  assert.equal(await fs.readFile(target, 'utf8'), 'next');
  changed({ fsPath: join(lib, 'dist/out') });
  changed({ fsPath: target });
  await wait(350);
  assert.equal(runs, 2);
  vscode.workspace.isTrusted = false;
  await command('cleanProject');
  assert.equal(runs, 2);
  vscode.workspace.isTrusted = true;
  await command('cleanWorkspace');
  await assert.rejects(fs.access(target), { code: 'ENOENT' });
  changed({ fsPath: join(lib, 'src') });
  for (const subscription of context.subscriptions) subscription.dispose();
  await wait(350);
  assert.equal(runs, 3);
  assert.deepEqual(errors, []);
});
