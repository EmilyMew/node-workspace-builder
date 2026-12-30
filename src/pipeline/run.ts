import ExecutionContext from '../model/ExecutionContext';
import { RunNpm } from '../util/NpmHelper';
import { clean, sync } from './sync';
import { install } from './install';

export async function run(contexts: ExecutionContext[], npm: RunNpm, report: (text: string) => void) {
  for (const context of contexts) {
    const { dir } = context.project;
    for (let stage = context.nextStage(); stage; stage = context.nextStage()) {
      report(`${stage.kind} ${dir}`);
      switch (stage.kind) {
        case 'install':
          await install(context, npm);
          break;
        case 'sync':
          for (const module of stage.tasks) await sync(dir, module);
          break;
        case 'build':
          await npm(dir, ['run', 'build']);
          break;
      }
    }
  }
}

export async function cleanProjects(contexts: ExecutionContext[], selected?: string[]) {
  for (const { project, localModules } of contexts) {
    if (!project.watched || (selected && !selected.includes(project.dir))) continue;
    for (const module of localModules) await clean(project.dir, module);
  }
}

// Each caller sees its own failure. The next job can always start.
export class BuildQueue {
  private tail = Promise.resolve();

  enqueue(job: () => Promise<void>): Promise<void> {
    const result = this.tail.then(job);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
