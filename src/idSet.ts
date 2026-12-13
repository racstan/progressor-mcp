// The replies the usage scan has already counted, so a reply Claude Code copied into another log
// (a resumed or forked chat, a compaction, a sub-agent seen from two chats) counts once, the way
// ccusage does it: by message id + request id. Memory rule s11: each reply is 8 bytes (a 53-bit hash of
// its two ids) in one flat table, about 2 MB for 100,000 replies, kept in a file (usage.ids) and read
// only while a scan needs it. A false match needs two different replies to share all 53 bits.
import { closeSync, mkdirSync, openSync, readSync, renameSync, fstatSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** A 53-bit hash of the key, never 0 (0 marks an empty slot). */
function hash(key: string): number {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
    b ^= b >>> 13;
  }
  const h = (a >>> 0) * 2_097_152 + ((b >>> 0) >>> 11);
  return h === 0 ? 1 : h;
}

const FIRST = 1 << 12;

export class IdSet {
  private table: Float64Array | undefined;
  private count = 0;
  private dirty = false;

  /** With a file: read from it when first used (a missing or unreadable file is an empty set). */
  constructor(private file?: string) {
    if (!file) this.table = new Float64Array(FIRST);
  }

  private load(): Float64Array {
    if (this.table) return this.table;
    let table = new Float64Array(FIRST);
    let fd: number | undefined;
    try {
      fd = openSync(this.file!, "r");
      const bytes = fstatSync(fd).size;
      const slots = bytes / 8;
      if (Number.isInteger(slots) && slots >= FIRST && (slots & (slots - 1)) === 0) {
        const read = new Float64Array(slots);
        if (readSync(fd, Buffer.from(read.buffer), 0, bytes, 0) === bytes) {
          table = read;
          for (const v of read) if (v !== 0) this.count++;
        }
      }
    } catch {
      // none yet, or unreadable: start empty
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    return (this.table = table);
  }

  get size(): number {
    this.load();
    return this.count;
  }

  /** Adds the key; false when it was already there. */
  add(key: string): boolean {
    let table = this.load();
    const h = hash(key);
    let at = h % table.length;
    while (table[at] !== 0) {
      if (table[at] === h) return false;
      at = (at + 1) % table.length;
    }
    table[at] = h;
    this.count++;
    this.dirty = true;
    if (this.count * 10 > table.length * 6) {
      const bigger = new Float64Array(table.length * 2);
      for (const v of table)
        if (v !== 0) {
          let to = v % bigger.length;
          while (bigger[to] !== 0) to = (to + 1) % bigger.length;
          bigger[to] = v;
        }
      table = this.table = bigger;
    }
    return true;
  }

  /** Writes the table when it changed. */
  save(file = this.file): void {
    if (!file || !this.dirty || !this.table) return;
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, Buffer.from(this.table.buffer, this.table.byteOffset, this.table.byteLength));
    renameSync(tmp, file);
    this.dirty = false;
  }

  /** Lets go of the table's memory; the next use reads the file again. */
  release(): void {
    if (this.file && !this.dirty) this.table = undefined;
    this.count = this.table ? this.count : 0;
  }
}
