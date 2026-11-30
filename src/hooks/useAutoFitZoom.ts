import { useCallback, useEffect, useRef, useState } from 'react';

export function useAutoFitZoom({
  contentWidthPx,
  horizontalPadding = 32,
  maxAutoZoom = 0.92,
  minZoom = 0.24,
  maxZoom = 1.4,
  active = true,
}: {
  contentWidthPx: number;
  horizontalPadding?: number;
  maxAutoZoom?: number;
  minZoom?: number;
  maxZoom?: number;
  active?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [fitZoom, setFitZoom] = useState<number>(() => {
    if (typeof window === 'undefined') return 0.76;
    const est = (window.innerWidth - 48) / contentWidthPx;
    return Math.min(maxAutoZoom, Math.max(minZoom, Number(est.toFixed(2))));
  });
  const [manualZoom, setManualZoom] = useState<number | null>(null);

  const measure = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (width <= 0) return;
    const pad = width < 520 ? 18 : horizontalPadding;
    const available = Math.max(180, width - pad);
    const computed = Math.min(maxAutoZoom, Math.max(minZoom, Number((available / contentWidthPx).toFixed(2))));
    setFitZoom(computed);
  }, [contentWidthPx, horizontalPadding, maxAutoZoom, minZoom]);

  useEffect(() => {
    if (!active) return;
    const el = containerRef.current;
    if (!el) return;

    measure();
    const raf = window.requestAnimationFrame(measure);

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => {
        window.cancelAnimationFrame(raf);
        window.removeEventListener('resize', measure);
      };
    }

    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(el);

    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [active, measure]);

  const zoom = manualZoom ?? fitZoom;

  const zoomOut = useCallback(() => {
    setManualZoom((prev) => {
      const base = prev ?? fitZoom;
      return Math.max(minZoom, Number((base - 0.1).toFixed(2)));
    });
  }, [fitZoom, minZoom]);

  const zoomIn = useCallback(() => {
    setManualZoom((prev) => {
      const base = prev ?? fitZoom;
      return Math.min(maxZoom, Number((base + 0.1).toFixed(2)));
    });
  }, [fitZoom, maxZoom]);

  const resetFit = useCallback(() => {
    setManualZoom(null);
  }, []);

  return {
    containerRef,
    zoom,
    fitZoom,
    isManual: manualZoom !== null,
    zoomIn,
    zoomOut,
    resetFit,
  };
}
