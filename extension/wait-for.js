// wait_for: block until a page condition holds, so the model does not have to poll.
//
// Repo code, not a port. javascript_tool stops an evaluation after 40 s, so a model that
// wants to wait for something (a new chat message, a job finishing, an element appearing)
// ends up calling it in a loop, one model turn per 40 s of nothing. This tool does the loop
// here instead: it runs the caller's code through the official javascript_tool once per
// interval, so every check gets the official origin guard and result scrubbing, and replies
// once the result is non-empty (or has changed), the timeout passes, or the call is cancelled.
//
// Polling from the extension rather than from a timer inside the page is deliberate: Chrome
// throttles timers in background tabs down to one a minute, and a page-side loop dies with
// the page on a reload. An evaluate sent over CDP is subject to neither.
//
// The tool has the official result shape ({ output } | { error, errorCode }) so it can also
// run as a browser_batch action.

export const WAIT_FOR_LIMITS = {
  defaultTimeoutS: 270,
  maxTimeoutS: 3300,
  defaultIntervalS: 1,
  minIntervalS: 0.2,
  maxIntervalS: 300,
};

// The schema browser_batch coerces and tab-checks an action's input against.
export const WAIT_FOR_SCHEMA = {
  type: "object",
  properties: {
    tabId: { type: "number" },
    text: { type: "string" },
    until: { type: "string" },
    timeout: { type: "number" },
    interval: { type: "number" },
  },
  required: ["tabId", "text"],
};

// javascript_tool renders its result as text; these are the renderings of the values that
// mean "nothing yet": undefined, null, false, 0, NaN, "", [] and {}.
const EMPTY_OUTPUTS = new Set(["", "undefined", "null", "false", "0", "-0", "NaN", "[]", "{}"]);
export const isEmptyOutput = (text) => EMPTY_OUTPUTS.has(String(text ?? "").trim());

// A check that failed because the page was replaced under it says nothing about the
// condition: the next check runs on the new page. Anything else (the code throws, the tab is
// gone, the page is chrome://) will fail the same way again, so it ends the wait.
const MAX_TRANSIENT_FAILURES = 3;
const isTransient = (result) =>
  result.errorCode === "security_check_failed" || /navigated or closed/i.test(result.error ?? "");

const clamp = (value, fallback, min, max) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

function duration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}… [${text.length - max} more characters]` : text);

function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

/**
 * @param args      { tabId, text, until?, timeout?, interval? }
 * @param evaluate  async (javascriptToolArgs) => official javascript_tool result
 * @param options   { signal?, log?, now?, sleep? }  (now and sleep are for tests)
 */
export async function waitFor(args, evaluate, options = {}) {
  const { signal, log = () => {}, now = Date.now, sleep = abortableSleep } = options;
  const { tabId, text } = args ?? {};
  const until = args?.until ?? "non_empty";
  if (typeof text !== "string" || !text.trim())
    return { error: "wait_for: `text` (the JavaScript to check) is required", errorCode: "input_invalid" };
  if (until !== "non_empty" && until !== "changed")
    return { error: `wait_for: until must be "non_empty" or "changed", got ${JSON.stringify(until)}`, errorCode: "input_invalid" };

  const L = WAIT_FOR_LIMITS;
  const timeoutMs = clamp(args.timeout, L.defaultTimeoutS, 0, L.maxTimeoutS) * 1000;
  const intervalMs = clamp(args.interval, L.defaultIntervalS, L.minIntervalS, L.maxIntervalS) * 1000;
  const started = now();
  const deadline = started + timeoutMs;
  const elapsed = () => duration(now() - started);

  let checks = 0;
  let transientFailures = 0;
  let baseline; // until: "changed" — the first result, which later ones are compared with
  let last = "";
  log(`start until=${until} timeout=${timeoutMs / 1000}s interval=${intervalMs / 1000}s`);

  for (;;) {
    if (signal?.aborted) {
      log(`cancelled after ${elapsed()}, ${checks} checks`);
      return { error: `wait_for cancelled after ${elapsed()}`, errorCode: "wait_cancelled" };
    }

    const result = await evaluate({ action: "javascript_exec", tabId, text });
    checks++;

    if (result.error) {
      if (isTransient(result) && ++transientFailures <= MAX_TRANSIENT_FAILURES && now() < deadline) {
        await sleep(Math.min(intervalMs, Math.max(deadline - now(), 0)), signal);
        continue;
      }
      log(`error after ${elapsed()}, ${checks} checks: ${String(result.error).slice(0, 160)}`);
      const where = checks === 1 ? "on the first check, so nothing was waited for" : `after ${elapsed()} (check ${checks})`;
      return { error: `${result.error}\n\nwait_for stopped ${where}.`, errorCode: result.errorCode };
    }
    transientFailures = 0;
    last = result.output ?? "";

    if (until === "changed") {
      if (baseline === undefined) baseline = last;
      else if (last !== baseline) {
        log(`changed after ${elapsed()}, ${checks} checks`);
        return { output: `Changed after ${elapsed()}.\nBefore: ${clip(baseline, 300)}\nNow:\n${last}` };
      }
    } else if (!isEmptyOutput(last)) {
      log(`met after ${elapsed()}, ${checks} checks`);
      return { output: `Returned after ${elapsed()}:\n${last}` };
    }

    const remaining = deadline - now();
    if (remaining <= 0) {
      log(`timed out after ${elapsed()}, ${checks} checks`);
      const state =
        until === "changed"
          ? `the result did not change. It is still: ${clip(last, 300)}`
          : `the result was still empty (${clip(last, 100) || '""'})`;
      return { output: `Timed out after ${elapsed()}: ${state}\nCall wait_for again to keep waiting.` };
    }
    await sleep(Math.min(intervalMs, remaining), signal);
  }
}
