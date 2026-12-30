import fs from 'node:fs';
import path from 'node:path';

const EMPTY = () => ({ version: 1, users: [], players: [], tournaments: [], games: {}, sessions: {} });

/** Bitta JSON fayldagi ma'lumotlar bazasi. Yozish atomar: avval .tmp, keyin rename. */
export class Store {
  constructor(file) {
    this.file = file;
    this.timer = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data = this.#load();
  }

  #load() {
    if (!fs.existsSync(this.file) && !fs.existsSync(this.file + '.bak')) return EMPTY();
    for (const f of [this.file, this.file + '.bak']) {
      try {
        const data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(f, 'utf8')) };
        if (f === this.file) fs.copyFileSync(f, this.file + '.bak');
        return data;
      } catch {
        if (f === this.file && fs.existsSync(f)) fs.renameSync(f, `${f}.buzilgan-${Date.now()}`);
      }
    }
    return EMPTY();
  }

  save() {
    this.timer ??= setTimeout(() => {
      try {
        this.flush();
      } catch (e) {
        console.error('Ma\'lumotni saqlab bo\'lmadi:', e.message);
        this.save();
      }
    }, 250);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}
