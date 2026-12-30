/** Tells everything on the page, and in other tabs, that something was saved. */
class Changes {
  private readonly listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;

  constructor(private readonly name: string) {}

  /** A channel does not hear its own messages, so nothing is reported twice. */
  private otherTabs() {
    if (!this.channel && typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(this.name);
      this.channel.onmessage = () => this.notify();
    }
    return this.channel;
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  report() {
    this.notify();
    this.otherTabs()?.postMessage(null);
  }

  /** Returns how to stop. */
  listen(listener: () => void): () => void {
    this.otherTabs();
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}

/** The learner's pieces, progress and favourites. */
export const libraryChanges = new Changes("piano-lessons-library");
/** The scores on the server: uploaded, renamed, made public or deleted. */
export const scoreChanges = new Changes("piano-lessons-scores");
