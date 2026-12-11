import { create } from 'zustand';

const KEY = 'zpl-designer-rulers';

const load = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};

interface RulerStore {
  show: boolean;
  toggle(): void;
}

/** Rulers along the top and left edges of each label on the canvas. On by default; the choice is remembered. */
export const useRulerStore = create<RulerStore>((set, get) => ({
  show: load(),
  toggle() {
    const show = !get().show;
    try { localStorage.setItem(KEY, show ? 'on' : 'off'); } catch { /* the choice just is not remembered */ }
    set({ show });
  },
}));
