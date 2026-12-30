import { createHash, randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import { dirname, join } from 'path';
import Pack from '../model/Pack';
import { checkedPath, inspect, packagePath } from '../util/paths';

const inventory = '.node-workspace-builder.json';

async function destination(project: string, module: Pack): Promise<string | undefined> {
  const target = packagePath(project, module.pkg.name!);
  for (const dir of new Set([join(project, 'node_modules'), dirname(target), target])) {
    if (!(await inspect(dir))?.isSymbolicLink()) continue;
    // npm workspaces may already point directly to the source.
    if (dir === target && await fs.realpath(dir) === await fs.realpath(module.dir)) return;
    throw new Error(`Refusing to write through link: ${dir}`);
  }
  return target;
}

async function outputs(module: Pack): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  async function collect(entry: string): Promise<void> {
    const path = await checkedPath(module.dir, entry);
    const stat = await fs.lstat(path);
    if (stat.isDirectory()) {
      for (const child of await fs.readdir(path)) await collect(entry + '/' + child);
    } else if (stat.isFile() && entry !== inventory) {
      files.set(entry, path);
    } else {
      throw new Error(`Unsupported output: ${path}`);
    }
  }
  const entries = module.pkg.files;
  if (!Array.isArray(entries) || !entries.length) {
    throw new Error(`${module.dir}: list build outputs in package.json "files".`);
  }
  for (const entry of [...entries, 'package.json']) {
    await collect(entry.replace(/^\.\//, '').replace(/\/$/, ''));
  }
  return files;
}

function digest(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

async function replace(path: string, data: Buffer, mode?: number): Promise<void> {
  await fs.mkdir(dirname(path), { recursive: true });
  const temp = path + '.' + randomBytes(8).toString('hex');
  try {
    await fs.writeFile(temp, data, { flag: 'wx', mode });
    await fs.rename(temp, path);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

// Only remove unchanged files from our previous run, never the dependency tree.
async function prune(target: string, keep: Map<string, string>): Promise<void> {
  const index = await checkedPath(target, inventory);
  if (!(await inspect(index))) return;
  const previous = JSON.parse(await fs.readFile(index, 'utf8'));
  for (const [entry, hash] of Object.entries(previous)) {
    if (keep.has(entry)) continue;
    const path = await checkedPath(target, entry);
    if ((await inspect(path))?.isFile() && digest(await fs.readFile(path)) === hash) {
      await fs.unlink(path);
    }
  }
  if (!keep.size) await fs.unlink(index);
}

export async function clean(project: string, module: Pack): Promise<void> {
  const target = await destination(project, module);
  if (target) await prune(target, new Map());
}

export async function sync(project: string, module: Pack): Promise<void> {
  const target = await destination(project, module);
  if (!target) return;
  const files = await outputs(module);
  const hashes = new Map<string, string>();
  for (const [entry, source] of files) {
    const path = await checkedPath(target, entry);
    const data = await fs.readFile(source);
    await replace(path, data, (await fs.stat(source)).mode);
    hashes.set(entry, digest(data));
  }
  await prune(target, hashes);
  await replace(join(target, inventory), Buffer.from(JSON.stringify(Object.fromEntries(hashes))));
}
