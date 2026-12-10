/** How the edges of the map look (the map, its legend and the Overview's preview). */
import type { MapEdge } from './model.ts';

export const EDGE_COLORS = {
  end: 'rgba(255,255,255,0.42)',
  process: 'rgba(255,255,255,0.62)',
  rows: 'var(--rs-cyan)',
  unknown: 'var(--rs-error)'
} as const;

/** Stroke and label of a depends_chains edge. */
export function edgeLook(edge: MapEdge): { color: string; dash?: string; label?: string } {
  if (!edge.known)
    return {
      color: EDGE_COLORS.unknown,
      dash: '5 4',
      label: edge.process ? `› ${edge.process} · unknown` : 'unknown chain'
    };
  if (edge.rows)
    return { color: EDGE_COLORS.rows, dash: '2 4', label: edge.process ? `rows of ${edge.process}` : 'rows' };
  if (edge.process) return { color: EDGE_COLORS.process, label: `› ${edge.process}` };
  return { color: EDGE_COLORS.end };
}
