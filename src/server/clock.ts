/**
 * Injectable Clock for Unimous.
 * Allows simulating past or future time for lifecycle and acceptance testing without waiting.
 */
class Clock {
  private offsetMs = 0;
  private frozenTimestamp: number | null = null;

  public now(): number {
    if (this.frozenTimestamp !== null) {
      return this.frozenTimestamp;
    }
    return Date.now() + this.offsetMs;
  }

  public setOffset(offsetMs: number): void {
    this.offsetMs = offsetMs;
    this.frozenTimestamp = null;
  }

  public setTimestamp(timestamp: number): void {
    this.frozenTimestamp = timestamp;
  }

  public advance(ms: number): void {
    if (this.frozenTimestamp !== null) {
      this.frozenTimestamp += ms;
    } else {
      this.offsetMs += ms;
    }
  }

  public reset(): void {
    this.offsetMs = 0;
    this.frozenTimestamp = null;
  }
}

export const serverClock = new Clock();
