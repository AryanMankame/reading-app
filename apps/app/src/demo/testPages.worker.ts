/** Renders test pages off the main thread (OffscreenCanvas), so pre-rendering never janks a turn. */
import { drawTestPage, type TestPageSpec } from './drawTestPage';

interface Request {
  id: number;
  spec: TestPageSpec;
}

self.addEventListener('message', (event: MessageEvent<Request>) => {
  const { id, spec } = event.data;
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(spec.width * spec.pixelRatio)),
    Math.max(1, Math.round(spec.height * spec.pixelRatio)),
  );
  drawTestPage(canvas.getContext('2d')!, spec);
  const bitmap = canvas.transferToImageBitmap();
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage({ id, bitmap }, [bitmap]);
});
