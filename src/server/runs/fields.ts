import type { ChainShape, ProcessShape } from './chain-shape.ts';

/**
 * `general.api.chainsFieldsResponse` of the derived config: what `GET /chain/:id/:uId` answers.
 *
 * The engine's `pick` (lib/utils.ts) only returns the leaves that are listed: a path that ends in an object or a
 * list gives an empty object. So every field is a leaf path, built from the chain file (the names of the outputs
 * and files are only known there). `data_output` and `command_executed` are left out: large, and they may hold
 * secrets.
 */

export const CHAIN_FIELDS = [
  'id',
  'uId',
  'status',
  'executionId',
  'started_at',
  'ended_at',
  'retries_count',
  'retrying',
  'retryStarting'
] as const;

export const PROCESS_FIELDS = [
  'id',
  'status',
  'started_at',
  'ended_at',
  'retries',
  'retries_count',
  'queued',
  'ignore_reason',
  'msg_output',
  'err_output',
  'expectation_failed'
] as const;

export const PRODUCER_FIELDS = [
  'childs_chains_status',
  'childs_chains_total',
  'childs_chains_pending',
  'childs_chains_aborted'
] as const;

/** Fields of a row (a child chain of the `from` process). */
export const ROW_FIELDS = ['id', 'uId', 'execId', 'status', 'started_at', 'ended_at', 'startedBy.rowIndex'] as const;

// A name with a dot cannot be written as a path of `pick`: it is left out (its value is not shown).
const pathSafe = (name: string): boolean => name !== '' && !name.includes('.');

function outputFields(prefix: string, processes: ProcessShape[]): string[] {
  const names = new Set(processes.flatMap(process => process.outputs).filter(pathSafe));
  return [...names].map(name => `${prefix}execute_outputs.${name}`);
}

function fileFields(prefix: string, processes: ProcessShape[]): string[] {
  return processes
    .filter(process => pathSafe(process.id))
    .flatMap(process =>
      process.files
        .filter(pathSafe)
        .flatMap(file => [
          `${prefix}execution_files.${process.id}.${file}.path`,
          `${prefix}execution_files.${process.id}.${file}.name`
        ])
    );
}

/** The leaf paths for one chain. Rows are only listed when the chain has for_each processes. */
export function chainFields(shape: ChainShape): string[] {
  const fields: string[] = [...CHAIN_FIELDS];
  fields.push(...PROCESS_FIELDS.map(field => `processes.${field}`));
  fields.push(...PRODUCER_FIELDS.map(field => `processes.${field}`));
  fields.push(...outputFields('processes.', shape.processes));
  fields.push(...fileFields('', shape.processes));
  if (shape.forEach.length) {
    const row = 'processes.childs_chains.';
    const rowProcesses = shape.forEach.flatMap(forEach => forEach.processes);
    fields.push(...ROW_FIELDS.map(field => `${row}${field}`));
    fields.push(...PROCESS_FIELDS.map(field => `${row}processes.${field}`));
    fields.push(...outputFields(`${row}processes.`, rowProcesses));
    fields.push(...fileFields(row, rowProcesses));
  }
  return [...new Set(fields)];
}
