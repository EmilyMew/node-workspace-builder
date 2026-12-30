const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const { join, dirname } = require('node:path');
const { tmpdir } = require('node:os');
const { plan } = require('../out/pipeline/plan');
const { run, BuildQueue, cleanProjects } = require('../out/pipeline/run');
const { npmRunner } = require('../out/util/NpmHelper');
const { readWorkspace } = require('../out/util/PackReader');
const { sync } = require('../out/pipeline/sync');

const quiet = () => {};
const options = { includedPatterns: [], buildModulesWithoutInstall: false };
const read = path => fs.readFile(path, 'utf8');
async function put(path, value) {
  await fs.mkdir(dirname(path), { recursive: true });
  await fs.writeFile(path, value);
}

async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'nwb test '));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const pack = async (folder, fields, marker) => {
    const dir = join(root, folder);
    const pkg = { name: folder, version: '1.0.0', ...fields };
    await put(join(dir, 'package.json'), JSON.stringify(pkg));
    if (marker) await put(join(dir, marker), '');
    return { dir, pkg, watched: !!marker };
  };
  return { root, pack };
}

test('real npm builds a shared leaf once, then compiles against its output in another root', async t => {
  const { root, pack } = await fixture(t);
  const build = { files: ['dist'], main: 'dist/index.js', scripts: { build: 'node build.js' } };
  const leaf = await pack('leaf', { ...build, name: '@demo/leaf' });
  const mid = await pack('middle', { ...build, dependencies: { '@demo/leaf': '^1' } });
  const app = await pack('app', { dependencies: { middle: '1.x' } }, '.nodewebproject');
  const other = await pack('app2', { dependencies: { '@demo/leaf': '*' } }, '.nodedwswatcher');
  await put(join(leaf.dir, 'build.js'), `
    const fs = require('fs');
    fs.appendFileSync('count','x');
    fs.mkdirSync('dist',{recursive:true});
    fs.writeFileSync('dist/index.js', 'module.exports = 41;');
  `);
  await put(join(mid.dir, 'build.js'), `
    const fs = require('fs');
    fs.mkdirSync('dist',{recursive:true});
    fs.writeFileSync('dist/index.js', String(require('@demo/leaf') + 1));
  `);
  await put(join(leaf.dir, 'package-lock.json'), '{}');
  const packages = await readWorkspace([app.dir, other.dir, mid.dir, leaf.dir, root]);
  assert.equal(packages.length, 4);
  const contexts = plan(packages, options);
  await run(contexts, npmRunner('', quiet), quiet);
  assert.equal(await read(join(leaf.dir, 'count')), 'x');
  assert.equal(await read(join(app.dir, 'node_modules/middle/dist/index.js')), '42');
  for (const project of [app, other]) {
    assert.equal(await read(join(project.dir, 'node_modules/@demo/leaf/dist/index.js')), 'module.exports = 41;');
  }
  assert.equal(await read(join(leaf.dir, 'package-lock.json')), '{}');
  assert.equal(await read(join(mid.dir, 'dist/index.js')), '42');
  assert.equal(contexts[0].nextStage(), null);
  assert.ok(contexts[0].stages.every(stage => stage.startTime instanceof Date));
});

test('real npm installs missing file dependencies alongside an unpublished local package', async t => {
  const { pack } = await fixture(t);
  await pack('external', { main: 'index.js' });
  const lib = await pack('lib', { name: 'nwb-private-fixture', files: ['index.js'] });
  await put(join(lib.dir, 'index.js'), 'module.exports = 42');
  const app = await pack('app', {
    devDependencies: { external: 'file:../external' }, dependencies: { 'nwb-private-fixture': '*' }
  }, '.nodewebproject');
  const manifest = await read(join(app.dir, 'package.json'));
  const contexts = plan([app, lib], options);
  await run(contexts, npmRunner('', quiet), quiet);
  assert.equal(await read(join(app.dir, 'node_modules/nwb-private-fixture/index.js')), 'module.exports = 42');
  assert.equal(await read(join(app.dir, 'package.json')), manifest);
  assert.deepEqual(contexts.at(-1).depsToUpdateOrInstall, ['external']);
  await fs.access(join(app.dir, 'node_modules/external/package.json'));
  await run(plan([app, lib], options), assert.fail, quiet);
});

test('planning respects semver, selected projects, patterns and fresh manifests', async t => {
  const { root, pack } = await fixture(t);
  const lib = await pack('lib', {});
  const app = await pack('app', { dependencies: { lib: '^2' } }, '.nodewebproject');
  await pack('application', { dependencies: { lib: '*' } }, '.nodedwswatcher');
  const selected = () => readWorkspace([root]).then(packs => plan(packs, options, [app.dir]));
  assert.equal((await selected()).length, 1);
  await pack('lib', { version: '2.0.0' });
  assert.deepEqual((await selected()).map(c => c.project.dir), [lib.dir, app.dir]);
  assert.equal(plan(await readWorkspace([root]), { ...options, includedPatterns: ['^app$'] }).length, 1);
  await put(join(app.dir, 'package.json'), '{');
  await assert.rejects(readWorkspace([root]), /package.json/);
});

test('cycles and ambiguous packages fail before execution', async t => {
  const { pack } = await fixture(t);
  const a = await pack('a', { dependencies: { b: '*' } }, '.nodewebproject');
  const b = await pack('b', { dependencies: { a: '*' } });
  assert.throws(() => plan([a, b], options), /a -> b -> a/);
  assert.throws(() => plan([a, b, { ...b }], options), /Multiple workspace/);
});

test('module install is optional, project installs still run and failures stop the pipeline', async t => {
  const { pack } = await fixture(t);
  const lib = await pack('lib', { devDependencies: { tool: '^2' }, scripts: { build: 'compile' } });
  const app = await pack('app', { dependencies: { lib: '*', external: '^1' } }, '.nodewebproject');
  const contexts = plan([app, lib], options);
  const calls = [];
  const npm = async (dir, args) => { calls.push([dir, args[0]]); throw Error('failed'); };
  await assert.rejects(run(contexts, npm, quiet), /failed/);
  assert.deepEqual(calls, [[lib.dir, 'install']]);
  await put(join(lib.dir, 'node_modules/tool/package.json'), '{"version":"2.1.0"}');
  await assert.rejects(run(plan([app, lib], options), npm, quiet), /failed/);
  assert.deepEqual(calls[1], [lib.dir, 'run']);
  const skip = plan([app, lib], { ...options, buildModulesWithoutInstall: true });
  assert.deepEqual(skip.map(c => c.stages.map(s => s.kind)), [['build'], ['install', 'sync']]);
  await assert.rejects(run(skip, async (dir, args) => {
    if (args[0] === 'install') throw Error(dir);
  }, quiet), error => error.message === app.dir);
});

test('clean and resync preserve original outputs, edits, lockfiles and unrelated packages', async t => {
  const { pack } = await fixture(t);
  const lib = await pack('lib', { files: ['dist/'] });
  const app = await pack('app', { dependencies: { lib: '*' } }, '.nodewebproject');
  const dest = join(app.dir, 'node_modules/lib/dist');
  await put(join(lib.dir, 'dist/old'), 'old');
  await put(join(lib.dir, 'dist/new'), 'compiled');
  await put(join(app.dir, 'package-lock.json'), '{}');
  await put(join(app.dir, 'node_modules/other/file'), 'unrelated');
  await sync(app.dir, lib);
  await fs.unlink(join(lib.dir, 'dist/old'));
  await sync(app.dir, lib);
  await assert.rejects(fs.access(join(dest, 'old')), { code: 'ENOENT' });
  await put(join(dest, 'new'), 'edited');
  await cleanProjects(plan([lib, app], options));
  assert.equal(await read(join(dest, 'new')), 'edited');
  assert.equal(await read(join(lib.dir, 'dist/new')), 'compiled');
  assert.equal(await read(join(app.dir, 'package-lock.json')), '{}');
  assert.equal(await read(join(app.dir, 'node_modules/other/file')), 'unrelated');
  await assert.rejects(fs.access(join(app.dir, 'node_modules/lib/package.json')), { code: 'ENOENT' });
});

test('unsafe names, traversal, missing outputs and redirected writes fail closed', async t => {
  const { root, pack } = await fixture(t);
  const app = await pack('app', {});
  const lib = await pack('lib', { files: ['../app'] });
  await assert.rejects(sync(app.dir, lib), /Unsafe/);
  lib.pkg.files = ['dist'];
  await assert.rejects(sync(app.dir, lib), /ENOENT/);
  await put(join(lib.dir, 'dist/file'), 'compiled');
  lib.pkg.name = '../escape';
  await assert.rejects(sync(app.dir, lib), /Invalid package name/);
  lib.pkg.name = 'lib';
  await fs.mkdir(join(app.dir, 'node_modules'));
  await fs.symlink(root, join(app.dir, 'node_modules/lib'), 'junction');
  await assert.rejects(sync(app.dir, lib), /link/);
});

test('queue is serial and a failed npm process cannot strand the next build', async t => {
  const { root } = await fixture(t);
  const queue = new BuildQueue();
  const events = [];
  await put(join(root, 'package.json'), JSON.stringify({ scripts: { build: 'node -e "process.exit(7)"' } }));
  const failed = queue.enqueue(async () => {
    events.push(1);
    try { await npmRunner('', quiet)(root, ['run', 'build']); }
    finally { events.push(2); }
  });
  const next = queue.enqueue(async () => { events.push(3); });
  await assert.rejects(failed, /failed/);
  await next;
  assert.deepEqual(events, [1, 2, 3]);
});

test('incremental builds propagate to consumers and skip independent siblings', async t => {
  const { affected } = require('../out/pipeline/plan');
  const { pack } = await fixture(t);
  const leaf = await pack('leaf', {});
  const mid = await pack('mid', { dependencies: { leaf: '*' } });
  const other = await pack('other', {});
  const app = await pack('app', { dependencies: { mid: '*', other: '*' } }, '.nodewebproject');
  const contexts = affected(plan([leaf, mid, other, app], options), [leaf.dir]);
  assert.deepEqual(contexts.map(c => c.project.dir), [leaf.dir, mid.dir, app.dir]);
  assert.deepEqual(contexts.at(-1).stages.find(s => s.kind === 'sync').tasks, [leaf, mid]);
});
