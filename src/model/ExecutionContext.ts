/*
 * $Id:$
 * Copyright 2019 Emily36107@outlook.com All rights reserved.
 */

import ExecutionStage from './ExecutionStage';
import Pack from './Pack';

/**
 * Execution context for a package in a single workspace run.
 *
 * @author Emily Wang
 * @since 2026.12.31
 */
export default class ExecutionContext {
  readonly startTime = new Date();
  readonly projectPkg = this.project.pkg;
  readonly dependencies = { ...this.projectPkg.devDependencies, ...this.projectPkg.dependencies };
  readonly depsToUpdateOrInstall: string[] = [];
  readonly localModules: Pack[] = [];
  readonly stages: ExecutionStage[] = [];
  currentStage: ExecutionStage | null = null;
  private cursor = 0;

  constructor(readonly project: Pack) {}

  nextStage(): ExecutionStage | null {
    this.currentStage = this.stages[this.cursor++] ?? null;
    if (this.currentStage) {
      this.currentStage.startTime = new Date();
    }
    return this.currentStage;
  }
}
