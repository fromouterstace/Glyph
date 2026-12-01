type Window = { startedAt: number; count: number };

export class BoundedWindowRateLimit {
  private readonly entries = new Map<string, Window>();

  constructor(
    private readonly maximum: number,
    private readonly durationMs: number,
    private readonly maximumKeys: number,
  ) {}

  take(key: string, now = Date.now()) {
    const current = this.entries.get(key);
    if (!current || now - current.startedAt >= this.durationMs) {
      this.entries.set(key, { startedAt: now, count: 1 });
    } else if (current.count >= this.maximum) {
      return false;
    } else {
      current.count += 1;
    }
    this.prune(now);
    return true;
  }

  private prune(now: number) {
    if (this.entries.size <= this.maximumKeys) return;
    for (const [key, value] of this.entries) {
      if (now - value.startedAt >= this.durationMs) this.entries.delete(key);
    }
    while (this.entries.size > this.maximumKeys) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }
}
