/** How the edges of the map look (the map, its legend and the Overview's preview). */
import { getT } from '../../i18n/index.ts';
import type { MapEdge } from './model.ts';

export const EDGE_COLORS = {
  end: 'var(--rs-map-edge)',
  process: 'var(--rs-map-edge-process)',
  rows: 'var(--rs-cyan)',
  unknown: 'var(--rs-error)'
} as const;

/** Stroke and label of a depends_chains edge. */
export function edgeLook(edge: MapEdge): { color: string; dash?: string; label?: string } {
  const t = getT('map');
  if (!edge.known)
    return {
      color: EDGE_COLORS.unknown,
      dash: '5 4',
      label: edge.process ? t('edge.unknownProcess', { process: edge.process }) : t('edge.unknownChain')
    };
  if (edge.rows)
    return {
      color: EDGE_COLORS.rows,
      dash: '2 4',
      label: edge.process ? t('edge.rowsOf', { process: edge.process }) : t('edge.rows')
    };
  if (edge.process) return { color: EDGE_COLORS.process, label: `› ${edge.process}` };
  return { color: EDGE_COLORS.end };
}
