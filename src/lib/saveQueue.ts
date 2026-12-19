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

  // A conditional transaction owns its own retry decision. Never silently
  // replay a failed Apply from the workspace's generic Retry button.
  async transaction<T>(operation: () => Promise<T>): Promise<T> {
    // Another continuation may have enqueued a regular write between
    // flush resolving and our resumption. Always start as the queue head.
    do { await this.flush(); } while (this.running || this.failed || this.pending.size);
    let outcome: { value: T } | undefined;
    this.enqueue(async () => {
      try {
        outcome = { value: await operation() };
      } catch {
        // Rejection is local to this action. The remaining queue can drain.
      }
    });
    await this.running;
    if (!outcome) throw new Error("Transaction failed");
    return outcome.value;
  }

  private async drain() {
    // Publish the running promise before invoking a possibly synchronous write.
    await Promise.resolve();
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
