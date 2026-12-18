// Puts every model the browser needs into public/, so nothing is fetched from elsewhere at runtime.
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';

const face = 'node_modules/@vladmandic/face-api/model';
mkdirSync('public/models', { recursive: true });
for (const f of readdirSync(face))
  if (/^(ssd_mobilenetv1|face_landmark_68_model|face_recognition)/.test(f)) cpSync(`${face}/${f}`, `public/models/${f}`);
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/wasm', { recursive: true });

const out = 'public/models/efficientdet_lite2.tflite';
const url = process.env.OBJECT_MODEL_URL
  || 'https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite2/resolve/main/efficientdet_lite2_float16.tflite';
if (!existsSync(out)) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = Buffer.from(await r.arrayBuffer());
    if (data.subarray(4, 8).toString() !== 'TFL3') throw new Error('not a TFLite file');
    writeFileSync(out, data);
  } catch (e) {
    console.warn(`\nObject model not downloaded (${e.cause?.code ?? e.message}). Faces will still work, objects will not.\nSave this file as ${out}:\n${url}\n`);
  }
}
console.log('Models are in public/');
