// Keep related commands ordered, including an upload followed by a card edit.
// Debounced entries can be cancelled before deletion or flushed before a backup.
type Write = () => Promise<unknown>;

export class SaveQueue {
  private pending = new Map<string, { timer: number; write: Write }>();
  private queue: Write[] = [];
  private running?: Promise<void>;
  private failed = false;

  constructor(private onFailure: (failed: boolean) => void) {}

  cancel(key: string) {
    window.clearTimeout(this.pending.get(key)?.timer);
    this.pending.delete(key);
  }

  schedule(key: string, write: Write, delay = 260) {
    this.cancel(key);
    const timer = window.setTimeout(() => {
      this.pending.delete(key);
      this.enqueue(write);
    }, delay);
    this.pending.set(key, { timer, write });
  }

  enqueue(write: Write) {
    this.queue.push(write);
    if (!this.failed && !this.running) this.running = this.drain();
  }

  private async drain() {
    try {
      while (this.queue.length) {
        await this.queue[0]();
        this.queue.shift();
      }
    } catch {
      // Keep the failed write at the front so dependent writes cannot overtake it.
      this.failed = true;
      this.onFailure(true);
    } finally {
      this.running = undefined;
    }
  }

  async flush() {
    do {
      for (const [key, { write }] of this.pending) {
        this.cancel(key);
        this.enqueue(write);
      }
      await this.running;
      if (this.failed) throw new Error("Workspace save failed");
    } while (this.pending.size || this.running);
  }

  retry() {
    this.failed = false;
    this.onFailure(false);
    if (this.queue.length && !this.running) this.running = this.drain();
  }
}
