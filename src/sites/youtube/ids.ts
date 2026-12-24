/**
 * The only free-form strings a snapshot may carry are ids, and only after
 * these checks: a value that is not shaped like an id is dropped.
 */
import type { VideoId } from './types';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export function toVideoId(value: unknown): VideoId | null {
  return typeof value === 'string' && VIDEO_ID.test(value)
    ? (value as VideoId)
    : null;
}
