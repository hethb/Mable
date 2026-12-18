import type { ObjectDetector } from '@mediapipe/tasks-vision';
import type { DetectedFace, DetectedObject } from './types';

type FaceApi = typeof import('@vladmandic/face-api');
const OBJECT_MODEL = '/models/efficientdet_lite2.tflite';

let face: FaceApi;
let objects: ObjectDetector | null = null;

export async function loadModels(onStep: (msg: string) => void): Promise<{ objects: boolean }> {
  onStep('Loading face recognition');
  if (!face) {
    const f = await import('@vladmandic/face-api');
    const tf = f.tf as unknown as { setBackend(b: string): Promise<boolean>; ready(): Promise<void> };
    if (!(await tf.setBackend('webgl').catch(() => false))) await tf.setBackend('cpu');
    await tf.ready();
    await Promise.all([f.nets.ssdMobilenetv1, f.nets.faceLandmark68Net, f.nets.faceRecognitionNet].map((n) => n.loadFromUri('/models')));
    face = f;
  }
  onStep('Loading object detection');
  if (!objects) {
    const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks('/wasm');
    const modelAssetPath = OBJECT_MODEL;
    const make = (delegate: 'GPU' | 'CPU') => ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath, delegate }, runningMode: 'IMAGE', scoreThreshold: 0.35, maxResults: 12 });
    // Faces still work without this model (if its download failed during npm install).
    objects = await make('GPU').catch(() => make('CPU')).catch((e) => { console.warn('Object detection unavailable', e); return null; });
  }
  return { objects: !!objects };
}

/** SSD rather than the faster TinyFaceDetector, which misses close-up and tilted faces. */
export async function detectFaces(src: HTMLCanvasElement): Promise<DetectedFace[]> {
  const found = await face.detectAllFaces(src, new face.SsdMobilenetv1Options({ minConfidence: 0.35 })).withFaceLandmarks().withFaceDescriptors();
  return found.map(({ detection: { box }, descriptor }) => ({
    box: { x: box.x / src.width, y: box.y / src.height, w: box.width / src.width, h: box.height / src.height },
    descriptor: Array.from(descriptor),
  }));
}

export function detectObjects(src: HTMLCanvasElement): DetectedObject[] {
  if (!objects) return [];
  return objects.detect(src).detections.flatMap((d) => {
    const b = d.boundingBox, c = d.categories[0];
    return b && c ? [{ label: c.categoryName, score: c.score, box: { x: b.originX / src.width, y: b.originY / src.height, w: b.width / src.width, h: b.height / src.height } }] : [];
  });
}

export const biggest = <T extends { box: { w: number; h: number } }>(xs: T[]) => [...xs].sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0] as T | undefined;

export function draw(src: CanvasImageSource, sw: number, sh: number, maxSide: number): HTMLCanvasElement {
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext('2d', { willReadFrequently: true })!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** A small picture of `src`, cropped to `box` with some room around it, or whole with the box outlined. */
export function thumb(src: HTMLCanvasElement, box?: { x: number; y: number; w: number; h: number }, crop = false): string {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  if (box && crop) {
    const side = Math.max(box.w * src.width, box.h * src.height) * 1.5;
    c.width = c.height = 160;
    g.drawImage(src, (box.x + box.w / 2) * src.width - side / 2, (box.y + box.h / 2) * src.height - side / 2, side, side, 0, 0, 160, 160);
  } else {
    c.width = 320; c.height = Math.round((320 * src.height) / src.width);
    g.drawImage(src, 0, 0, c.width, c.height);
    if (box) { g.strokeStyle = '#ffd1dc'; g.lineWidth = 4; g.strokeRect(box.x * c.width, box.y * c.height, box.w * c.width, box.h * c.height); }
  }
  return c.toDataURL('image/jpeg', 0.7);
}

/** 12x12 grey version, for spotting when the scene has really changed. */
export function fingerprint(src: HTMLCanvasElement): number[] {
  const c = document.createElement('canvas'); c.width = c.height = 12;
  const g = c.getContext('2d')!; g.drawImage(src, 0, 0, 12, 12);
  const d = g.getImageData(0, 0, 12, 12).data, out: number[] = [];
  for (let i = 0; i < d.length; i += 4) out.push((d[i] + d[i + 1] + d[i + 2]) / 3);
  return out;
}
export const changed = (a: number[] | null, b: number[]) => !a || a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length > 12;
