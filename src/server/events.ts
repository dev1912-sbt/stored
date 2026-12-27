export type SseEventName = "hello" | "job" | "files-changed";

export interface SseWriter {
  write(chunk: string): void;
  end(): void;
}

export class EventHub {
  private readonly subscribers = new Set<SseWriter>();

  get size(): number {
    return this.subscribers.size;
  }

  subscribe(writer: SseWriter): () => void {
    this.subscribers.add(writer);
    return () => {
      this.subscribers.delete(writer);
    };
  }

  broadcast(event: SseEventName, data: unknown): void {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const writer of [...this.subscribers]) {
      try {
        writer.write(frame);
      } catch {
        this.subscribers.delete(writer);
        try {
          writer.end();
        } catch {
          // Stream is already gone.
        }
      }
    }
  }

  closeAll(): void {
    for (const writer of [...this.subscribers]) {
      this.subscribers.delete(writer);
      try {
        writer.end();
      } catch {
        // Stream is already gone.
      }
    }
  }
}
