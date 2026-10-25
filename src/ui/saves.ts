// Where saved games live in the browser: one autosave in local storage, and files the player keeps.
// Local storage can be closed to the page or full; then the game goes on without an autosave.

import type { SaveFile } from '../engine/save';

const KEY = 'world-2025-autosave';

/** The autosave as stored, or null where there is none or storage is closed. */
export function readAutosave(): unknown {
  try {
    const text = localStorage.getItem(KEY);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

export function writeAutosave(file: SaveFile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(file));
  } catch {
    // Storage closed or full: the autosave is skipped, and the save button still works.
  }
}

export function downloadSave(file: SaveFile, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}

/** A save file the player picks, parsed; null if it is not JSON. Never settles if they cancel. */
export function pickSave(): Promise<unknown> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        resolve(JSON.parse(await f.text()));
      } catch {
        resolve(null);
      }
    });
    input.click();
  });
}
