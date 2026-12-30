import { basename } from 'path';
import { satisfies } from 'semver';
import ExecutionContext from '../model/ExecutionContext';
import Pack from '../model/Pack';

export interface BuildOptions {
  includedPatterns: string[];
  buildModulesWithoutInstall: boolean;
}

// Resolve the entire graph before starting npm. One task per package directory,
// even when several watched projects consume the same module.
export function plan(packages: Pack[], options: BuildOptions, selected?: string[]): ExecutionContext[] {
  const patterns = options.includedPatterns.map(pattern => new RegExp(pattern));
  const included = (pack: Pack) => !patterns.length || patterns.some(pattern =>
    pattern.test(pack.pkg.name || '') || pattern.test(basename(pack.dir)));
  const candidates = packages.filter(included);
  const projects = packages.filter(pack => pack.watched && (!selected || selected.includes(pack.dir)));
  if (selected?.some(dir => !projects.some(pack => pack.dir === dir))) {
    throw new Error('Select a watched project folder or its package.json.');
  }

  const ordered = new Map<Pack, ExecutionContext>();
  const visiting = new Set<Pack>();
  const modules = new Set<Pack>();

  function visit(project: Pack): Pack[] {
    if (visiting.has(project)) {
      throw new Error('Circular workspace dependency: ' +
        [...visiting, project].map(pack => pack.pkg.name || pack.dir).join(' -> '));
    }
    const previous = ordered.get(project);
    if (previous) return previous.localModules;

    visiting.add(project);
    const context = new ExecutionContext(project);
    const local = new Set<Pack>();
    for (const [name, range] of Object.entries(project.pkg.dependencies ?? {})) {
      const matches = candidates.filter(pack => pack.pkg.name === name &&
        pack.pkg.version && satisfies(pack.pkg.version, range));
      if (matches.length > 1) throw new Error(`Multiple workspace packages match ${name}@${range}`);
      const dependency = matches[0];
      if (!dependency) continue;
      modules.add(dependency);
      for (const nested of visit(dependency)) {
        // Preserve flattened dependencies without overriding a direct version constraint.
        if (!Object.prototype.hasOwnProperty.call(context.dependencies, nested.pkg.name!)) local.add(nested);
      }
      local.add(dependency);
    }
    visiting.delete(project);
    context.localModules.push(...local);
    ordered.set(project, context);
    return context.localModules;
  }

  const roots = projects.filter(included);
  for (const project of roots) visit(project);
  for (const [pack, context] of ordered) {
    if (roots.includes(pack) || !options.buildModulesWithoutInstall) {
      context.stages.push({ kind: 'install' });
    }
    if (context.localModules.length) context.stages.push({ kind: 'sync', tasks: context.localModules });
    if (modules.has(pack) && pack.pkg.scripts?.build) {
      context.stages.push({ kind: 'build' });
    }
  }
  return [...ordered.values()];
}

// Contexts are already in dependency order. A rebuilt module makes each of
// its consumers dirty, including consumers of the newly rebuilt consumers.
export function affected(contexts: ExecutionContext[], changed: string[]): ExecutionContext[] {
  const dirty = new Set(changed);
  return contexts.filter(context => {
    const sync = context.stages.find(stage => stage.kind === 'sync');
    if (sync?.kind === 'sync') {
      sync.tasks = sync.tasks.filter(module => dirty.has(module.dir));
      if (sync.tasks.length) dirty.add(context.project.dir);
    }
    return dirty.has(context.project.dir);
  });
}
