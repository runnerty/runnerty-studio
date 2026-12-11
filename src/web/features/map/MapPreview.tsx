/** A small, static picture of the map of chains (the Overview's card): the same layout, drawn as an SVG. */
import { useEffect, useState } from 'react';
import { useT } from '../../i18n/index.ts';
import { layoutMap, mapSignature } from './layout.ts';
import type { MapLayout } from './layout.ts';
import { unknownKey, useMapData } from './model.ts';
import { EDGE_COLORS, edgeLook } from './look.ts';

export function MapPreview({ height = 168, onOpen }: { height?: number; onOpen?: (chain?: string) => void }) {
  const t = useT('map');
  const common = useT('common');
  const data = useMapData();
  const signature = mapSignature(data, 'none');
  const [layout, setLayout] = useState<MapLayout | null>(null);
  useEffect(() => {
    let alive = true;
    void layoutMap(data, 'none').then(result => alive && setLayout(result));
    return () => {
      alive = false;
    };
    // The picture depends on the signature only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  if (!layout || !data.chains.length) return <div style={{ height }} aria-hidden="true" />;
  const rects = [...layout.rects.values()];
  const width = Math.max(...rects.map(r => r.x + r.width), 1);
  const tall = Math.max(...rects.map(r => r.y + r.height), 1);
  const pad = 24;
  const ids = new Set(data.chains.map(c => c.id));
  const center = (key: string, side: 'in' | 'out') => {
    const r = layout.rects.get(key);
    return r ? { x: side === 'out' ? r.x + r.width : r.x, y: r.y + r.height / 2 } : null;
  };
  return (
    <svg
      role="img"
      aria-label={t('preview.label', {
        chains: common('count.chains', { count: data.chains.length }),
        links: t('summary.links', { count: data.edges.length })
      })}
      viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${tall + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet"
      width="100%"
      height={height}
    >
      {data.edges.map(edge => {
        const a = center(ids.has(edge.from) ? edge.from : unknownKey(edge.from), 'out');
        const b = center(edge.to, 'in');
        if (!a || !b) return null;
        const look = edgeLook(edge);
        const mid = (a.x + b.x) / 2;
        return (
          <path
            key={edge.id}
            d={`M${a.x},${a.y} C${mid},${a.y} ${mid},${b.y} ${b.x},${b.y}`}
            fill="none"
            stroke={look.color === EDGE_COLORS.end ? 'color-mix(in srgb, var(--rs-ink) 35%, transparent)' : look.color}
            strokeWidth={3}
            strokeDasharray={look.dash ? '10 8' : undefined}
          />
        );
      })}
      {data.chains.map(chain => {
        const r = layout.rects.get(chain.id);
        if (!r) return null;
        const problem = chain.problems?.error
          ? 'var(--rs-error)'
          : chain.problems?.warning
            ? 'var(--rs-warning)'
            : null;
        return (
          <g
            key={chain.id}
            onClick={onOpen ? () => onOpen(chain.id) : undefined}
            style={onOpen ? { cursor: 'pointer' } : undefined}
          >
            <title>{chain.id}</title>
            <rect
              x={r.x}
              y={r.y}
              width={r.width}
              height={r.height}
              rx={16}
              fill="var(--rs-tile)"
              stroke={
                chain.fileState === 'new'
                  ? 'var(--rs-accent-line)'
                  : 'color-mix(in srgb, var(--rs-ink) 16%, transparent)'
              }
              strokeWidth={3}
            />
            <rect
              x={r.x + 22}
              y={r.y + 24}
              width={Math.min(r.width - 70, chain.id.length * 13)}
              height={14}
              rx={7}
              fill="color-mix(in srgb, var(--rs-ink) 55%, transparent)"
            />
            <rect
              x={r.x + 22}
              y={r.y + 52}
              width={r.width * 0.5}
              height={9}
              rx={4.5}
              fill="color-mix(in srgb, var(--rs-ink) 18%, transparent)"
            />
            {problem && <circle cx={r.x + r.width - 24} cy={r.y + 31} r={8} fill={problem} />}
          </g>
        );
      })}
      {data.unknown.map(id => {
        const r = layout.rects.get(unknownKey(id));
        if (!r) return null;
        return (
          <rect
            key={id}
            x={r.x}
            y={r.y}
            width={r.width}
            height={r.height}
            rx={16}
            fill="var(--rs-error-soft)"
            stroke="var(--rs-error)"
            strokeWidth={3}
            strokeDasharray="10 8"
          />
        );
      })}
    </svg>
  );
}
