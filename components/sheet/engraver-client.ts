import type { EngravedSheet, EngraveRequest } from "./engraving";
import type { WorkerReply, WorkerRequest } from "./engraver.worker";
import { SteadyEngraver } from "./steady-engraver";

interface Job {
  request: EngraveRequest;
  signal: AbortSignal;
  resolve(sheet: EngravedSheet): void;
  reject(error: unknown): void;
}

/**
 * One worker for the whole app, one job at a time, so a job nobody waits for any more is dropped
 * before it starts. When workers are blocked or fail to load, engraving moves to the main thread.
 */
class EngraverClient {
  private worker: Worker | null = null;
  private workerFailed = false;
  private readonly onMainThread = new SteadyEngraver(async () =>
    (await import("./load-engraver")).loadEngraver(),
  );
  private readonly queue: Job[] = [];
  private current: { id: number; job: Job } | null = null;
  private serial = 0;

  engrave(request: EngraveRequest, signal: AbortSignal): Promise<EngravedSheet> {
    return new Promise((resolve, reject) => {
      this.queue.push({ request, signal, resolve, reject });
      this.next();
    });
  }

  private next() {
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) return;
    if (job.signal.aborted) {
      job.reject(job.signal.reason);
      this.next();
      return;
    }
    this.current = { id: ++this.serial, job };
    const worker = this.startWorker();
    if (worker)
      worker.postMessage({ ...job.request, job: this.current.id } satisfies WorkerRequest);
    else void this.runOnMainThread(job);
  }

  private startWorker(): Worker | null {
    if (this.worker || this.workerFailed) return this.worker;
    try {
      this.worker = new Worker(new URL("./engraver.worker.ts", import.meta.url), {
        type: "module",
      });
      this.worker.addEventListener("message", ({ data }: MessageEvent<WorkerReply>) => {
        if (data.job !== this.current?.id) return;
        if ("sheet" in data) this.finish((job) => job.resolve(data.sheet));
        else if (data.fatal) this.giveUpOnWorker();
        else this.finish((job) => job.reject(new Error(data.error)));
      });
      this.worker.addEventListener("error", () => this.giveUpOnWorker());
    } catch {
      this.workerFailed = true;
    }
    return this.worker;
  }

  private giveUpOnWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.workerFailed = true;
    if (this.current) void this.runOnMainThread(this.current.job);
  }

  private async runOnMainThread(job: Job) {
    try {
      const sheet = await this.onMainThread.engrave(job.request);
      this.finish(() => job.resolve(sheet));
    } catch (error) {
      this.finish(() => job.reject(error));
    }
  }

  private finish(settle: (job: Job) => void) {
    if (!this.current) return;
    const { job } = this.current;
    this.current = null;
    settle(job);
    this.next();
  }
}

let client: EngraverClient | null = null;

export function engrave(request: EngraveRequest, signal: AbortSignal): Promise<EngravedSheet> {
  client ??= new EngraverClient();
  return client.engrave(request, signal);
}
