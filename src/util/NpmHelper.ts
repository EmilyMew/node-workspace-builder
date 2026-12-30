import spawn = require('cross-spawn');
import { existsSync, statSync } from 'fs';
import { delimiter, dirname, join, resolve } from 'path';

export type RunNpm = (cwd: string, args: string[]) => Promise<void>;

function executable(setting: string): string {
  if (!setting) return 'npm';
  const location = resolve(setting);
  if (!statSync(location).isDirectory()) return location;
  const name = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const direct = join(location, name);
  return existsSync(direct) ? direct : join(location, 'bin', name);
}

export function npmRunner(setting: string, log: (text: string) => void): RunNpm {
  return (cwd, args) => new Promise<void>((resolve, reject) => {
    const command = executable(setting);
    const env = { ...process.env };
    if (setting) env.PATH = dirname(command) + delimiter + (env.PATH ?? '');
    log(`[${cwd}] npm ${args.join(' ')}`);
    const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding('utf8').on('data', text => log(text.trimEnd()));
    }
    child.once('error', error => reject(new Error(`${cwd}: ${error.message}. Check npmPath or PATH.`)));
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${cwd}: npm ${args.join(' ')} failed (${signal ?? code})`));
    });
  });
}
