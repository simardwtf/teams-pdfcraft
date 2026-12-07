import type { SaveId } from "../engine/bridge";
import type { SaveResult } from "../graph";

export interface PendingSave {
  bytes: ArrayBuffer;
  id?: SaveId;
}

export type SaveQueueState =
  | { status: "idle" }
  | { status: "saving"; sent: number; total: number; queued: number }
  | { status: "saved"; result: SaveResult }
  /** Sign-in is needed; the save (and any after it) is kept and retried by resume(). */
  | { status: "auth-paused"; queued: number }
  | { status: "error"; error: unknown };

export interface SaveQueueDeps {
  upload(save: PendingSave, onProgress: (sent: number, total: number) => void): Promise<SaveResult>;
  /** True for errors that mean "sign in again". Such a save never reached Graph's upload, so retrying cannot duplicate it. */
  isAuthError(error: unknown): boolean;
  onSaved(save: PendingSave, result: SaveResult): void;
  onState(state: SaveQueueState): void;
}

/**
 * Uploads PdfCraft saves one at a time, in order. A sign-in failure keeps the
 * failed save at the head of the queue and pauses; resume() retries it. Other
 * failures drop that save (reported) and continue with the next one.
 */
export class SaveQueue {
  readonly #deps: SaveQueueDeps;
  readonly #queue: PendingSave[] = [];
  #running = false;
  #paused = false;

  constructor(deps: SaveQueueDeps) {
    this.#deps = deps;
  }

  get pending(): number {
    return this.#queue.length;
  }

  enqueue(save: PendingSave): void {
    this.#queue.push(save);
    void this.#drain();
  }

  /** After a successful sign-in: retry the paused save(s). */
  resume(): void {
    if (!this.#paused) return;
    this.#paused = false;
    void this.#drain();
  }

  async #drain(): Promise<void> {
    if (this.#running || this.#paused) return;
    this.#running = true;
    try {
      for (let next = this.#queue[0]; next && !this.#paused; next = this.#queue[0]) {
        const total = next.bytes.byteLength;
        this.#deps.onState({ status: "saving", sent: 0, total, queued: this.#queue.length - 1 });
        try {
          const result = await this.#deps.upload(next, (sent, all) =>
            this.#deps.onState({ status: "saving", sent, total: all, queued: this.#queue.length - 1 }),
          );
          this.#queue.shift();
          this.#deps.onSaved(next, result);
          this.#deps.onState({ status: "saved", result });
        } catch (error) {
          if (this.#deps.isAuthError(error)) {
            this.#paused = true;
            this.#deps.onState({ status: "auth-paused", queued: this.#queue.length });
          } else {
            this.#queue.shift();
            this.#deps.onState({ status: "error", error });
          }
        }
      }
    } finally {
      this.#running = false;
    }
  }
}
