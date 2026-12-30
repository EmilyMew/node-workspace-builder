/*
 * $Id:$
 * Copyright 2019 Emily36107@outlook.com All rights reserved.
 */

import BuildTask from "./BuildTask";

/**
 * Execution stage model.
 *
 * @author Emily Wang
 * @since 2026.12.31
 */
export default interface ExecutionStage {
  startTime: Date;
  version: string;
  tasks: BuildTask[];

}