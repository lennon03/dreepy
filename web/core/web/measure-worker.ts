// The worker that works out the loudness of a song the browser decoded (built to /measure-worker.js, a module worker), off
// the page's thread. See measure-job.ts.
import { measureJob, type JobReply, type JobRequest } from "./measure-job";

const scope = self as unknown as { onmessage: ((e: MessageEvent<JobRequest>) => void) | null; postMessage(m: JobReply): void };
const job = measureJob();
scope.onmessage = ({ data }) => {
  try { scope.postMessage(job(data)); }
  catch (e) { scope.postMessage({ type: "error", error: e instanceof Error ? e.message : String(e) }); }
};
