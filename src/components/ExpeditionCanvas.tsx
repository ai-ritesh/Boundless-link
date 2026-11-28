import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { render } from '../game/render';
import type { PlayerIndex, Run } from '../game/expedition';

type Props = {
  run: RefObject<Run>;
  names: RefObject<[string | null, string | null]>;
  slot: PlayerIndex | null;
  preview?: boolean;
};

export default function ExpeditionCanvas({ run, names, slot, preview = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [renderError, setRenderError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = canvas.current!;
    const ctx = element.getContext('2d');
    if (!ctx) {
      setRenderError('This browser could not open the game graphics.');
      return;
    }
    const view = { x: 0, y: 0, ready: false };
    let w = 0;
    let h = 0;
    let ratio = 1;
    let frame: number;
    let last = 0;
    let displayed: Run['players'] | undefined;
    let resets = -1;
    const resize = () => {
      const bounds = element.getBoundingClientRect();
      w = bounds.width;
      h = bounds.height;
      ratio = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.round(w * ratio);
      const height = Math.round(h * ratio);
      if (element.width !== width) element.width = width;
      if (element.height !== height) element.height = height;
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    observer?.observe(element);
    window.addEventListener('resize', resize);
    resize();
    const draw = (now: number) => {
      const current = run.current;
      const smooth = 1 - Math.exp(-Math.min(50, now - last) / 27);
      last = now;
      if (!displayed || current.resets !== resets || current.tick === 0) {
        const [first, second] = current.players;
        displayed = second ? [{ ...first }, { ...second }] : [{ ...first }];
        if (resets !== current.resets) view.ready = false;
      } else {
        for (const [i, p] of current.players.entries()) {
          const prev = displayed[i] ?? p;
          displayed[i] = { ...p, x: prev.x + (p.x - prev.x) * smooth, y: prev.y + (p.y - prev.y) * smooth };
        }
      }
      resets = current.resets;
      if (w > 0 && h > 0) {
        try {
          ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
          render(ctx, w, h, { ...current, players: displayed }, view, now / 1000, slot, names.current, preview);
        } catch (error) {
          console.error('Boundless Link renderer failed', error);
          setRenderError('The game graphics stopped. Try reloading the view.');
          return;
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(frame);
    };
  }, [run, names, slot, preview, attempt]);

  return <>
    <canvas key={attempt} className="expedition-canvas" ref={canvas} aria-label={preview ? undefined : 'Boundless Link platforming course'} aria-hidden={preview || undefined} />
    {renderError && !preview && <div className="canvas-error" role="alert">
      <p>{renderError}</p>
      <button className="glass" onClick={() => { setRenderError(''); setAttempt(value => value + 1); }}>Reload game view</button>
    </div>}
  </>;
}
