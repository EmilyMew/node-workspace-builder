/*
 * $Id:$
 * Copyright 2019 Emily36107@outlook.com All rights reserved.
 */
import { promises as fs } from 'fs';
import { basename, dirname, join, sep } from 'path';
import * as vscode from 'vscode';
import { ignoredDirectories, markers } from './constant/PathConstants';
import Pack from './model/Pack';
import { affected, plan } from './pipeline/plan';
import { BuildQueue, cleanProjects, run } from './pipeline/run';
import { npmRunner } from './util/NpmHelper';
import { readWorkspace } from './util/PackReader';
import { inside } from './util/paths';

const section = 'node-workspace-builder';
const settings = () => vscode.workspace.getConfiguration(section);
const roots = () => (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath);

function selection(uri?: vscode.Uri, uris?: vscode.Uri[]): string[] {
  const active = uri ?? vscode.window.activeTextEditor?.document.uri;
  const files = uris?.length ? uris : active ? [active] : [];
  if (!files.length) throw new Error('Select a project folder or package.json.');
  return files.map(file => basename(file.fsPath) === 'package.json' ? dirname(file.fsPath) : file.fsPath);
}

async function watch(packages: Pack[], selected: string[]) {
  for (const dir of selected) {
    const pack = packages.find(item => item.dir === dir);
    if (!pack) throw new Error(`Select a workspace folder containing package.json: ${dir}`);
    if (!pack.watched) {
      await fs.writeFile(join(dir, markers[0]), '', { flag: 'wx' });
      pack.watched = true;
    }
  }
}

type Action = 'build' | 'clean' | 'watch' | 'refresh';

export function activate(context: vscode.ExtensionContext) {
  const output = vscode.window.createOutputChannel('Node Workspace Builder');
  const queue = new BuildQueue();
  let modules: Pack[] = [];
  let built = false;
  let disposed = false;

  function submit(action: Action, selected?: string[], changed?: string[]) {
    return queue.enqueue(async () => {
      if (disposed || !vscode.workspace.isTrusted) return;
      const config = settings();
      const packages = await readWorkspace(roots());
      if (action === 'watch' && selected) await watch(packages, selected);
      const options = {
        includedPatterns: config.get<string[]>('includedPatterns', []),
        buildModulesWithoutInstall: config.get('buildModulesWithoutInstall', false)
      };
      const contexts = plan(packages, options, selected);
      const discovered = contexts.flatMap(item => item.localModules);
      const byPath = new Map((selected ? modules : []).map(pack => [pack.dir, pack]));
      for (const pack of discovered) byPath.set(pack.dir, pack);
      modules = [...byPath.values()].sort((a, b) => b.dir.length - a.dir.length);
      if (action === 'refresh') {
        built = false;
        return;
      }
      // The first save after a cold start needs all prerequisite outputs.
      const tasks = changed && built ? affected(contexts, changed) : contexts;
      if (!tasks.length) return;
      const wasBuilt = built;
      built = false;

      if (config.get('showOutput')) output.show(true);
      const npm = npmRunner(config.get('npmPath', '') || '', text => output.appendLine(text));
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: action === 'clean' ? 'Cleaning workspace' : 'Building workspace'
      }, async progress => {
        if (action === 'clean') return cleanProjects(tasks, selected);
        await run(tasks, npm, message => {
          output.appendLine(message);
          progress.report({ message });
        });
      });
      built = action !== 'clean' && (wasBuilt || !selected);
    }).catch(error => {
      built = false;
      output.appendLine(String(error));
      void vscode.window.showErrorMessage(`Node Workspace Builder: ${error.message ?? error}`);
    });
  }

  function command(name: string, action: Action, targeted = false) {
    return vscode.commands.registerCommand(`${section}.${name}`, (uri?: vscode.Uri, uris?: vscode.Uri[]) => {
      try {
        return submit(action, targeted ? selection(uri, uris) : undefined);
      } catch (error) {
        return vscode.window.showWarningMessage(String(error));
      }
    });
  }

  // Coalesce editor saves and external changes. Ignore our own output writes.
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  function onChange(uri: vscode.Uri) {
    const file = uri.fsPath;
    if (!settings().get('autoBuildOnSave') || file.split(sep).some(part => ignoredDirectories.has(part))) return;
    if (['package-lock.json', ...markers].includes(basename(file))) return;
    const module = modules.find(pack => inside(pack.dir, file));
    if (module?.pkg.scripts?.build && Array.isArray(module.pkg.files) && module.pkg.files.some(entry => entry !== 'package.json' &&
        inside(join(module.dir, entry), file))) return;
    if (basename(file) === 'package.json') pending.add('*');
    else if (module) pending.add(module.dir);
    else return;

    clearTimeout(timer);
    timer = setTimeout(() => {
      const changed = pending.has('*') ? undefined : [...pending];
      pending.clear();
      void submit('build', undefined, changed);
    }, 200);
  }

  const watcher = vscode.workspace.createFileSystemWatcher('**/*');
  context.subscriptions.push(
    output, watcher, watcher.onDidChange(onChange), watcher.onDidCreate(onChange), watcher.onDidDelete(onChange),
    command('buildWorkspace', 'build'), command('cleanWorkspace', 'clean'),
    command('watchProject', 'watch', true), command('buildProject', 'build', true),
    command('cleanProject', 'clean', true),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      if (settings().get('autoBuildOnFoldersChanged')) void submit('build');
      else void submit('refresh');
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration(`${section}.includedPatterns`)) void submit('build');
    }),
    { dispose() { disposed = true; clearTimeout(timer); } }
  );

  // Even with startup builds disabled, the first source edit must be detected.
  return submit(settings().get('autoBuildOnStartUp') ? 'build' : 'refresh');
}
