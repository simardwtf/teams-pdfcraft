import { describe, expect, it, vi } from "vitest";
import { SignInRequiredError } from "../auth/tokens";
import type { SaveResult } from "../graph";
import { SaveQueue, type PendingSave, type SaveQueueState } from "./save-queue";

const saved = (name: string): SaveResult => ({
  item: { id: name, name, webUrl: `https://example.test/${name}` },
  attempts: 1,
  integrity: { unchanged: true, changes: [] },
});

function setup(upload: (save: PendingSave) => Promise<SaveResult>) {
  const states: SaveQueueState[] = [];
  const waiters: { status: SaveQueueState["status"]; count: number; resolve: () => void }[] = [];
  const onSaved = vi.fn();
  const uploadSpy = vi.fn(upload);
  const queue = new SaveQueue({
    upload: (save) => uploadSpy(save),
    isAuthError: (error) => error instanceof SignInRequiredError,
    onSaved,
    onState: (state) => {
      states.push(state);
      for (const w of waiters) if (state.status === w.status && --w.count === 0) w.resolve();
    },
  });
  /** Resolves once the queue has reported `status` `count` more times. */
  const reached = (status: SaveQueueState["status"], count = 1): Promise<void> => {
    const { promise, resolve } = Promise.withResolvers<void>();
    waiters.push({ status, count, resolve });
    return promise;
  };
  return { queue, states, onSaved, upload: uploadSpy, reached };
}

describe("SaveQueue", () => {
  it("keeps the signed bytes across a sign-in failure and uploads them once after resume", async () => {
    let signedIn = false;
    const bytes = new ArrayBuffer(8);
    const { queue, states, onSaved, upload, reached } = setup(async () => {
      if (!signedIn) throw new SignInRequiredError("Sign in again.");
      return saved("a_signed.pdf");
    });

    const paused = reached("auth-paused");
    queue.enqueue({ bytes, id: 1 });
    await paused;
    expect(states.at(-1)).toEqual({ status: "auth-paused", queued: 1 });
    expect(queue.pending).toBe(1);
    expect(onSaved).not.toHaveBeenCalled();

    signedIn = true;
    const done = reached("saved");
    queue.resume();
    await done;
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]?.[0].bytes).toBe(bytes);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(queue.pending).toBe(0);

    queue.resume(); // a later sign-in must not upload anything again
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("holds later saves behind a paused one and keeps their order", async () => {
    let signedIn = false;
    const order: number[] = [];
    const { queue, reached } = setup(async (save) => {
      if (!signedIn) throw new SignInRequiredError("Sign in again.");
      order.push(save.id as number);
      return saved(`s${String(save.id)}`);
    });
    const paused = reached("auth-paused");
    queue.enqueue({ bytes: new ArrayBuffer(1), id: 1 });
    queue.enqueue({ bytes: new ArrayBuffer(1), id: 2 });
    await paused;
    expect(queue.pending).toBe(2);
    signedIn = true;
    const both = reached("saved", 2);
    queue.resume();
    await both;
    expect(order).toEqual([1, 2]);
  });

  it("drops a save that failed for another reason and continues", async () => {
    const { queue, onSaved, reached } = setup(async (save) => {
      if (save.id === 1) throw new Error("boom");
      return saved("ok");
    });
    const failed = reached("error");
    const done = reached("saved");
    queue.enqueue({ bytes: new ArrayBuffer(1), id: 1 });
    queue.enqueue({ bytes: new ArrayBuffer(1), id: 2 });
    await Promise.all([failed, done]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(queue.pending).toBe(0);
  });
});
