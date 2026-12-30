import type { EngravedSheet, EngraveRequest } from "./engraving";
import { loadEngraver } from "./load-engraver";
import { SteadyEngraver } from "./steady-engraver";

export interface WorkerRequest extends EngraveRequest {
  job: number;
}
export type WorkerReply =
  | { job: number; sheet: EngravedSheet }
  | { job: number; error: string; fatal: boolean };

const reply = (message: WorkerReply) => self.postMessage(message);

const engraver = new SteadyEngraver(loadEngraver);

self.addEventListener("message", async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    await engraver.ready();
  } catch (error) {
    reply({ job: data.job, error: String(error), fatal: true });
    return;
  }
  try {
    reply({ job: data.job, sheet: await engraver.engrave(data) });
  } catch (error) {
    reply({ job: data.job, error: String(error), fatal: false });
  }
});
