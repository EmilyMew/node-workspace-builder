import { promises as fs } from 'fs';
import { join, relative, sep, isAbsolute } from 'path';
import { ignoredDirectories } from '../constant/PathConstants';

export function inside(root: string, file: string): boolean {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

export function packagePath(project: string, name: string): string {
  if (!/^(@[\w~-][\w.~_-]*\/)?[\w~-][\w.~_-]*$/.test(name) || name === 'node_modules') {
    throw new Error(`Invalid package name: ${name}`);
  }
  return join(project, 'node_modules', name);
}

export async function inspect(path: string) {
  try {
    return await fs.lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

// Check every component, including intermediate directories and junctions.
export async function checkedPath(root: string, entry: string): Promise<string> {
  const parts = entry.replace(/^\.\//, '').replace(/\/$/, '').split('/');
  let path = root;
  for (const part of parts) {
    if (!part || part === '.' || part === '..' || /[\\:*?"<>|]/.test(part) ||
        ignoredDirectories.has(part.toLowerCase()) || part === 'package-lock.json') {
      throw new Error(`Unsafe or unsupported files entry: ${entry}`);
    }
    path = join(path, part);
    if ((await inspect(path))?.isSymbolicLink()) throw new Error(`Refusing to follow link: ${path}`);
  }
  return path;
}
