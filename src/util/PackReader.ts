import { promises as fs } from 'fs';
import { join, resolve } from 'path';
import { ignoredDirectories, markers } from '../constant/PathConstants';
import Pack from '../model/Pack';
import Package from '../model/Package';

export async function readPackage(file: string): Promise<Package> {
  const contents = await fs.readFile(file, 'utf8');
  try {
    const pkg = JSON.parse(contents.replace(/^\uFEFF/, ''));
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
      throw new Error('Expected a package object');
    }
    return pkg;
  } catch (error) {
    throw new Error(`${file}: ${error}`);
  }
}

// Take a fresh snapshot. No require cache, shared maps or symlink traversal.
export async function readWorkspace(roots: string[]): Promise<Pack[]> {
  const packages: Pack[] = [];
  const seen = new Set<string>();
  async function visit(dir: string): Promise<void> {
    if (seen.has(dir)) return;
    seen.add(dir);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files = entries.filter(entry => entry.isFile()).map(entry => entry.name);
    if (files.includes('package.json')) {
      const pkg = await readPackage(join(dir, 'package.json'));
      packages.push({ dir, pkg, watched: markers.some(marker => files.includes(marker)) });
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !ignoredDirectories.has(entry.name)) {
        await visit(join(dir, entry.name));
      }
    }
  }
  for (const root of roots) await visit(resolve(root));
  return packages;
}
