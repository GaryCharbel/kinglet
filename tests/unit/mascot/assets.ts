/**
 * Where the real art lives, resolved from this file so the tests give the
 * same result whatever directory they are started from.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const asset = (name: string): string =>
  resolve(import.meta.dirname, '../../../assets/mascot', name);

export const SHEET_JSON_PATH = asset('sheet.json');
export const SHEET_PNG_PATH = asset('sheet.png');

/** The real metadata, freshly read: safe to change in a test. */
export const readSheetJson = (): unknown =>
  JSON.parse(readFileSync(SHEET_JSON_PATH, 'utf8'));
