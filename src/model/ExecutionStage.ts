/*
 * $Id:$
 * Copyright 2019 Emily36107@outlook.com All rights reserved.
 */

import Pack from './Pack';

/**
 * Execution stage for one package.
 *
 * @author Emily Wang
 * @since 2026.12.31
 */
type ExecutionStage = { startTime?: Date } & (
  | { kind: 'install' }
  | { kind: 'sync'; tasks: Pack[] }
  | { kind: 'build' }
);

export default ExecutionStage;
