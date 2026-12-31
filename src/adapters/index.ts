import type { Adapter, Browser } from '../types.ts';
import { chrome } from './chrome.ts';
import { chromium } from './chromium.ts';
import { firefox, iztok } from './firefox.ts';
import { safari } from './safari.ts';

const ADAPTERS: Record<Browser, Adapter> = { chromium, chrome, firefox, iztok, safari };

export function getAdapter(b: Browser): Adapter {
  return ADAPTERS[b];
}
