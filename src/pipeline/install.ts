import { join } from 'path';
import { satisfies, validRange } from 'semver';
import ExecutionContext from '../model/ExecutionContext';
import { RunNpm } from '../util/NpmHelper';
import { readPackage } from '../util/PackReader';
import { inspect, packagePath } from '../util/paths';

export async function install(context: ExecutionContext, npm: RunNpm): Promise<void> {
  const { project, dependencies, localModules, depsToUpdateOrInstall } = context;
  const nodeModules = join(project.dir, 'node_modules');
  if ((await inspect(nodeModules))?.isSymbolicLink()) {
    throw new Error(`Refusing to install through link: ${nodeModules}`);
  }
  const localPaths: string[] = [];
  for (const [name, range] of Object.entries(dependencies)) {
    const dir = packagePath(project.dir, name);
    const local = localModules.find(pack => pack.pkg.name === name);
    if (local) {
      localPaths.push(local.dir);
      continue;
    }
    const manifest = join(dir, 'package.json');
    if (await inspect(manifest)) {
      const installed = await readPackage(manifest);
      if (!validRange(range) || (installed.version && satisfies(installed.version, range))) continue;
    }
    depsToUpdateOrInstall.push(name);
  }
  if (!depsToUpdateOrInstall.length) return;

  // npm reads the external specs from package.json. Supply local paths as
  // overrides so a private workspace module need not exist in the registry.
  await npm(project.dir, ['install', '--no-save', '--no-audit', '--no-fund', ...localPaths]);
}
