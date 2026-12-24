/** Ignore concurrent selection requests while a native dialog or save is in flight. */
export class SelectionGate {
  private active = false;

  async run<T>(operation: () => Promise<T>): Promise<T | null> {
    if (this.active) return null;
    this.active = true;
    try { return await operation(); }
    finally { this.active = false; }
  }
}
