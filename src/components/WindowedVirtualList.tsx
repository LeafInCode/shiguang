import React, { useEffect, useMemo, useRef, useState } from 'react';

function binarySearchFirstBottomAfter(
  offsets: number[],
  heights: number[],
  targetY: number
): number {
  let lo = 0;
  let hi = offsets.length - 1;
  let ans = offsets.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] + heights[mid] >= targetY) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

function binarySearchLastTopBefore(offsets: number[], targetY: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] <= targetY) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function useContainerViewportMetrics(
  containerRef: React.RefObject<HTMLDivElement | null>,
  defaultWidth = 375
): { containerWidth: number; viewportWidth: number; relTop: number; viewportHeight: number } {
  const [metrics, setMetrics] = useState(() => ({
    containerWidth:
      typeof window !== 'undefined' ? Math.min(960, Math.max(280, window.innerWidth - 32)) : defaultWidth,
    viewportWidth: typeof window !== 'undefined' ? window.innerWidth : defaultWidth,
    relTop: 0,
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;

    const measure = () => {
      rafId = null;
      const el = containerRef.current;
      const rect = el ? el.getBoundingClientRect() : null;
      const nextWidth = el && rect ? Math.round(rect.width) : metrics.containerWidth;
      const nextRelTop = rect ? Math.round(-rect.top) : 0;
      const nextVh = window.innerHeight || 800;
      const nextVw = window.innerWidth || defaultWidth;

      setMetrics((prev) => {
        if (
          prev.containerWidth === nextWidth &&
          prev.viewportWidth === nextVw &&
          prev.viewportHeight === nextVh &&
          Math.abs(prev.relTop - nextRelTop) < 8
        ) {
          return prev;
        }
        return {
          containerWidth: nextWidth > 0 ? nextWidth : prev.containerWidth,
          viewportWidth: nextVw,
          relTop: nextRelTop,
          viewportHeight: nextVh,
        };
      });
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(schedule);
      ro.observe(containerRef.current);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return metrics;
}

export interface VirtualFixedRowListProps<T> {
  rows: T[];
  getRowKey: (row: T) => string;
  getRowHeight: (row: T, containerWidth: number, viewportWidth: number) => number;
  renderRow: (
    row: T,
    index: number,
    containerWidth: number,
    viewportWidth: number,
    isPinned?: boolean
  ) => React.ReactNode;
  isStickyRow?: (row: T) => boolean;
  stickyHeaderClassName?: string;
  overscanPx?: number;
  directRenderThreshold?: number;
  className?: string;
}

/**
 * Deterministic windowed DOM list for large photo grids: mounts ONLY rows near the current
 * viewport (+ overscan buffer) so DOM node count stays O(1) even with 10,000+ photos.
 */
export function VirtualFixedRowList<T>({
  rows,
  getRowKey,
  getRowHeight,
  renderRow,
  isStickyRow,
  stickyHeaderClassName = 'sticky top-24 sm:top-16 z-20',
  overscanPx = 900,
  directRenderThreshold = 18,
  className = '',
}: VirtualFixedRowListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { containerWidth, viewportWidth, relTop, viewportHeight } =
    useContainerViewportMetrics(containerRef);

  const layout = useMemo(() => {
    const offsets: number[] = new Array(rows.length);
    const heights: number[] = new Array(rows.length);
    let total = 0;
    for (let i = 0; i < rows.length; i++) {
      offsets[i] = total;
      const h = Math.max(1, getRowHeight(rows[i], containerWidth, viewportWidth));
      heights[i] = h;
      total += h;
    }
    return { offsets, heights, totalHeight: total };
  }, [rows, getRowHeight, containerWidth, viewportWidth]);

  if (rows.length <= directRenderThreshold) {
    return (
      <div ref={containerRef} className={className}>
        {rows.map((row, idx) => {
          const sticky = Boolean(isStickyRow?.(row));
          return sticky ? (
            <div key={getRowKey(row)} className={stickyHeaderClassName}>
              {renderRow(row, idx, containerWidth, viewportWidth)}
            </div>
          ) : (
            <React.Fragment key={getRowKey(row)}>
              {renderRow(row, idx, containerWidth, viewportWidth)}
            </React.Fragment>
          );
        })}
      </div>
    );
  }

  const minY = Math.max(0, relTop - overscanPx);
  const maxY = Math.max(0, relTop + viewportHeight + overscanPx);
  const startIdx = Math.max(
    0,
    Math.min(
      rows.length,
      binarySearchFirstBottomAfter(layout.offsets, layout.heights, minY)
    )
  );
  const rawEndIdx = binarySearchLastTopBefore(layout.offsets, maxY);
  const endIdx = Math.max(startIdx - 1, Math.min(rows.length - 1, rawEndIdx));

  // Find the active section header that has scrolled above the viewport top
  let activeStickyIdx = -1;
  if (isStickyRow && relTop > 0) {
    const topBarOffset = viewportWidth >= 640 ? 64 : 96;
    const viewportTopIdx = binarySearchLastTopBefore(layout.offsets, relTop + topBarOffset);
    for (let i = Math.min(rows.length - 1, viewportTopIdx); i >= 0; i--) {
      if (isStickyRow(rows[i])) {
        activeStickyIdx = i;
        break;
      }
    }
  }

  const topSpacer = startIdx < rows.length ? layout.offsets[startIdx] : layout.totalHeight;
  const bottomSpacer =
    endIdx >= startIdx && endIdx < rows.length
      ? Math.max(0, layout.totalHeight - (layout.offsets[endIdx] + layout.heights[endIdx]))
      : 0;

  const visibleSlice: React.ReactNode[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const row = rows[i];
    visibleSlice.push(
      <React.Fragment key={getRowKey(row)}>
        {renderRow(row, i, containerWidth, viewportWidth)}
      </React.Fragment>
    );
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {activeStickyIdx >= 0 && (
        <div className={`${stickyHeaderClassName} pointer-events-none h-0 overflow-visible`}>
          <div className="pointer-events-auto">
            {renderRow(rows[activeStickyIdx], activeStickyIdx, containerWidth, viewportWidth, true)}
          </div>
        </div>
      )}
      {topSpacer > 0 && <div aria-hidden="true" style={{ height: `${topSpacer}px` }} />}
      {visibleSlice}
      {bottomSpacer > 0 && <div aria-hidden="true" style={{ height: `${bottomSpacer}px` }} />}
    </div>
  );
}

export interface VirtualVariableListProps<T> {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  estimatedItemHeight?: number;
  gapY?: number;
  overscanPx?: number;
  directRenderThreshold?: number;
  className?: string;
}

/**
 * Dynamically measured sliding-window virtualizer for variable-height cards (Story & Elder albums).
 * Caches true mounted element heights via ResizeObserver to preserve smooth scroll geometry.
 */
export function VirtualVariableList<T>({
  items,
  getKey,
  renderItem,
  estimatedItemHeight = 460,
  gapY = 48,
  overscanPx = 1100,
  directRenderThreshold = 10,
  className = '',
}: VirtualVariableListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { relTop, viewportHeight } = useContainerViewportMetrics(containerRef);
  const measuredHeightsRef = useRef<Map<string, number>>(new Map());
  const itemElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const observerRef = useRef<ResizeObserver | null>(null);
  const [measureVersion, setMeasureVersion] = useState(0);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    const scheduleTick = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setMeasureVersion((v) => v + 1);
      });
    };

    const ro = new ResizeObserver((entries) => {
      let dirty = false;
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.vkey;
        if (!key) continue;
        const measured = Math.round(entry.target.getBoundingClientRect().height);
        if (measured <= 0) continue;
        const prev = measuredHeightsRef.current.get(key);
        if (prev === undefined || Math.abs(prev - measured) > 2) {
          measuredHeightsRef.current.set(key, measured);
          dirty = true;
        }
      }
      if (dirty) scheduleTick();
    });

    observerRef.current = ro;
    for (const el of itemElementsRef.current.values()) {
      ro.observe(el);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      observerRef.current = null;
    };
  }, []);

  const layout = useMemo(() => {
    void measureVersion;
    const offsets: number[] = new Array(items.length);
    const heights: number[] = new Array(items.length);
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      offsets[i] = total;
      const key = getKey(items[i]);
      const h = (measuredHeightsRef.current.get(key) ?? estimatedItemHeight) + (i < items.length - 1 ? gapY : 0);
      heights[i] = h;
      total += h;
    }
    return { offsets, heights, totalHeight: total };
  }, [items, getKey, estimatedItemHeight, gapY, measureVersion]);

  const registerItemNode = (key: string) => (node: HTMLDivElement | null) => {
    const prevNode = itemElementsRef.current.get(key);
    if (prevNode && prevNode !== node) {
      observerRef.current?.unobserve(prevNode);
      itemElementsRef.current.delete(key);
    }
    if (node) {
      itemElementsRef.current.set(key, node);
      observerRef.current?.observe(node);
      const measured = Math.round(node.getBoundingClientRect().height);
      if (measured > 0) {
        const prevH = measuredHeightsRef.current.get(key);
        if (prevH === undefined || Math.abs(prevH - measured) > 2) {
          measuredHeightsRef.current.set(key, measured);
        }
      }
    }
  };

  if (items.length <= directRenderThreshold) {
    return (
      <div ref={containerRef} className={className}>
        {items.map((item, idx) => {
          const key = getKey(item);
          return (
            <div
              key={key}
              data-vkey={key}
              ref={registerItemNode(key)}
              style={idx < items.length - 1 ? { paddingBottom: `${gapY}px` } : undefined}
            >
              {renderItem(item, idx)}
            </div>
          );
        })}
      </div>
    );
  }

  const minY = Math.max(0, relTop - overscanPx);
  const maxY = Math.max(0, relTop + viewportHeight + overscanPx);
  const startIdx = Math.max(
    0,
    Math.min(
      items.length,
      binarySearchFirstBottomAfter(layout.offsets, layout.heights, minY)
    )
  );
  const rawEndIdx = binarySearchLastTopBefore(layout.offsets, maxY);
  const endIdx = Math.max(startIdx - 1, Math.min(items.length - 1, rawEndIdx));

  const topSpacer = startIdx < items.length ? layout.offsets[startIdx] : layout.totalHeight;
  const bottomSpacer =
    endIdx >= startIdx && endIdx < items.length
      ? Math.max(0, layout.totalHeight - (layout.offsets[endIdx] + layout.heights[endIdx]))
      : 0;

  const visibleSlice: React.ReactNode[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const item = items[i];
    const key = getKey(item);
    visibleSlice.push(
      <div
        key={key}
        data-vkey={key}
        ref={registerItemNode(key)}
        style={i < items.length - 1 ? { paddingBottom: `${gapY}px` } : undefined}
      >
        {renderItem(item, i)}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={className}>
      {topSpacer > 0 && <div aria-hidden="true" style={{ height: `${topSpacer}px` }} />}
      {visibleSlice}
      {bottomSpacer > 0 && <div aria-hidden="true" style={{ height: `${bottomSpacer}px` }} />}
    </div>
  );
}
