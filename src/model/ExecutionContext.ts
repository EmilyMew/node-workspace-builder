/*
 * $Id:$
 * Copyright 2019 Emily36107@outlook.com All rights reserved.
 */

import Dep from "./Dep";
import ExecutionStage from "./ExecutionStage";
import Package from "./Package";

/**
 * Execution context model.
 *
 * @author Emily Wang
 * @since 2026.12.31
 */
export default class ExecutionContext {
  public startTime: Date;
  public cleanStart: boolean;
  public projectPkg: Package | null;
  public dependencies: Dep[];
  public depsToUpdateOrInstall: string[];
  public stages: ExecutionStage[];
  public currentStage: ExecutionStage | null;

  constructor() {
    this.startTime = new Date();
    this.cleanStart = false;
    this.projectPkg = null;
    this.dependencies = [];
    this.depsToUpdateOrInstall = [];
    this.stages = [];
    this.currentStage = null;
  }

  nextStage() {
    this.currentStage = this.currentStage === null ? this.currentStage = this.stages[0] : this.stages[this.stages.indexOf(this.currentStage) + 1];
    return this.currentStage;
  }
}