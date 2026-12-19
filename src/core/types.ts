/** All boxes are fractions of the frame (0 to 1), so they survive any resize. */
export interface Box { x: number; y: number; w: number; h: number }

export interface Person {
  id: string; name: string; relation: string; note: string;
  /** 128-number face signatures. Photos themselves are not needed for matching. */
  descriptors: number[][];
  thumb?: string;
  lastSeen?: number;
}
/** Long-term: somewhere an item has been, and on which days. Pictures are only kept short-term. */
export interface Place { id: string; item: string; place: string; room: string; days: string[]; ts: number }
/** Long-term: something the caregiver wants remembered. `topic` is the word or phrase that brings it up. */
export interface Fact { id: string; topic: string; text: string }

/** Short-term. */
export interface Sighting {
  id: string; item: string; place: string; room: string;
  ts: number; thumb?: string; source: 'device' | 'cloud';
}
export interface LogEvent { id: string; ts: number; type: 'arrived' | 'left' | 'asked' | 'help' | 'moment'; text: string; personId?: string }

export interface DetectedFace { box: Box; descriptor: number[] }
export interface DetectedObject { box: Box; label: string; score: number }

export interface Settings { wearer: string; caregiver: string; phone: string; cloud: boolean; speak: boolean; boxes: boolean }

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
