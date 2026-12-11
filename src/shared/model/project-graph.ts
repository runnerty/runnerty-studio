/**
 * The project as a map of chains: one node per chain of the plan, an edge for each `depends_chains` (the chain
 * waited for → the chain that starts after it, with the process when it names one), and the groups by queue and
 * by namespace. For the "map of chains" screen.
 */
import { isObject, type JsonPath } from '../jsonedit.ts';
import { indexChain } from './chain.ts';
import { afterChainText, describeTriggerText } from './graph.ts';
import { addTexts, englishText, say, type ModelText, type Texted } from './messages.ts';
import type { ProjectModel } from './project.ts';

export interface ProjectGraphNode extends Texted {
  /** The chain id (`#<plan index>` when it has none). */
  id: string;
  name?: string;
  fileId: string;
  /** Path of the chain in its file. */
  path: JsonPath;
  /**
   * How it starts, one line each: `schedule 0 7 * * 1-5 (Europe/Madrid)`, `POST /hooks/orders`, `after A › P`,
   * `on demand` (`texts.starts`: the same lines as texts of the model).
   */
  starts: string[];
  queue?: string;
  namespace?: string;
  /** `disable: true`: the engine does not load it. */
  disabled: boolean;
  /** Processes that run something: steps, processes and rows (a for_each container is not one; its rows are). */
  processes: number;
  /** Test files that run it (`chain: "ID"` or `"ID/PROCESS"`). */
  tests: string[];
}

export interface ProjectGraphEdge {
  /** The chain waited for. */
  from: string;
  /** The chain that starts after it. */
  to: string;
  /** The process of `from` it waits for (`{ "chain_id", "process_id" }`). */
  process?: string;
  /** Where the `depends_chains` item is. */
  fileId: string;
  path: JsonPath;
  /** False when `from` (or its process) is not in the plan: the engine answers unknown-chain / unknown-process. */
  known: boolean;
}

export interface ProjectGraph {
  nodes: ProjectGraphNode[];
  edges: ProjectGraphEdge[];
  /** Chains and processes by queue, with the limit of `general.queues.concurrency` (unlisted: one at a time). */
  queues: { name: string; concurrency?: number; chains: string[]; processes: string[] }[];
  /** Chains by namespace (`runnerty -n NAME` loads only those). */
  namespaces: { name: string; chains: string[] }[];
}

export function deriveProjectGraph(project: ProjectModel): ProjectGraph {
  const nodes: ProjectGraphNode[] = [];
  const edges: ProjectGraphEdge[] = [];
  const byId = new Map(project.chains.filter(chain => chain.id).map(chain => [chain.id!, chain]));
  for (const chain of project.chains) {
    const id = chain.id ?? `#${chain.planIndex}`;
    const value = chain.value ?? {};
    const index = indexChain(value);
    const starts: ModelText[] = [];
    for (const trigger of Array.isArray(value.triggers) ? value.triggers : []) {
      const object = isObject(trigger) ? trigger : {};
      const type = project.config.triggers.find(item => item.id === object.id)?.type ?? null;
      starts.push(describeTriggerText(object, type, project.config).text);
    }
    const depends = value.depends_chains;
    const list = Array.isArray(depends) ? depends : depends !== undefined ? [depends] : [];
    list.forEach((item, position) => {
      const path = [...chain.path, 'depends_chains', ...(Array.isArray(depends) ? [position] : [])];
      const from =
        typeof item === 'string' ? item : isObject(item) && typeof item.chain_id === 'string' ? item.chain_id : null;
      if (from === null) return;
      const process = isObject(item) && typeof item.process_id === 'string' ? item.process_id : undefined;
      const source = byId.get(from);
      const known =
        source !== undefined &&
        (process === undefined ||
          (source.value !== null && indexChain(source.value).main.some(entry => entry.id === process)));
      edges.push({ from, to: id, ...(process ? { process } : {}), fileId: chain.fileId, path, known });
      starts.push(afterChainText(from, process));
    });
    if (starts.length === 0) starts.push(say('start.onDemand'));
    const lines = value.disable === true ? [say('start.disabled'), ...starts] : starts;
    const node: ProjectGraphNode = {
      id,
      ...(chain.name !== undefined ? { name: chain.name } : {}),
      fileId: chain.fileId,
      path: chain.path,
      starts: lines.map(englishText),
      ...(typeof value.queue === 'string' && value.queue !== '' ? { queue: value.queue } : {}),
      ...(typeof value.namespace === 'string' && value.namespace !== '' ? { namespace: value.namespace } : {}),
      disabled: value.disable === true,
      processes: [...index.byKey.values()].filter(entry => entry.forEach !== 'container').length,
      tests: chain.id ? project.tests.filter(test => test.chains.includes(chain.id!)).map(test => test.fileId) : []
    };
    nodes.push(addTexts(node, { starts: lines }));
  }

  const queues = project.config.queues.map(queue => {
    const chains = queue.usedBy.filter(name => !name.includes(' › '));
    return {
      name: queue.name,
      ...(queue.concurrency !== undefined ? { concurrency: queue.concurrency } : {}),
      chains,
      processes: queue.usedBy.filter(name => name.includes(' › '))
    };
  });
  const namespaces = new Map<string, string[]>();
  for (const node of nodes)
    if (node.namespace) namespaces.set(node.namespace, [...(namespaces.get(node.namespace) ?? []), node.id]);
  return {
    nodes,
    edges,
    queues,
    namespaces: [...namespaces.entries()].map(([name, chains]) => ({ name, chains }))
  };
}
