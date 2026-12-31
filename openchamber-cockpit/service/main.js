// service/main.ts
import { randomBytes as randomBytes2, randomUUID as randomUUID4, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { isAbsolute, join as join5 } from "node:path";

// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = /* @__PURE__ */ new WeakMap();
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== void 0)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1e3));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);

// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_IDLE_MS = 10 * 6e4;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);

// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_HOST_TIMEOUT_MS = 3e4;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
var MENTIONS_IDLE_MS = 10 * 6e4;
var ServiceHostError = class extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
};
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== void 0)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message) => call("sessions.answerForm", { sessionId, formId, values, ...message === void 0 ? {} : { message } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    readLocale: () => call("locale.read", {}).then(({ locale }) => locale),
    opencodePlugin: {
      getOptions: () => call("opencodePlugin.getOptions", {}),
      setOptions: (options, update) => {
        const input = { options };
        if (update?.unset !== void 0)
          input.unset = update.unset;
        if (update?.replace !== void 0)
          input.replace = update.replace;
        return call("opencodePlugin.setOptions", input);
      }
    },
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target, mark) => call("marks.set", { target, mark }),
    notify: (input) => call("notifications.send", input),
    providerAccounts: {
      list: () => call("providerAccounts.list", {}).then(({ providers }) => providers),
      activate: (input) => call("providerAccounts.activate", input)
    }
  };
};

// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "TOO_MANY_NOTIFICATIONS",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);

// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 6e4;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 6e4;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 6e4;
var TRACKER_PROVIDER_IDLE_MS = 10 * 6e4;
var QUOTA_PROVIDER_IDLE_MS = 10 * 6e4;

// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);

// service/coverage-fleet-store.ts
import { randomBytes } from "node:crypto";

// service/desktop-control.ts
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

// service/task-board-error.ts
var TaskBoardError = class extends Error {
  status;
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
};
function isSessionId(value) {
  return typeof value === "string" && /^ses_[a-z0-9_-]{1,120}$/i.test(value);
}

// service/desktop-control.ts
var SCHEDULER_UNAVAILABLE = "Could not reach the OpenChamber Desktop scheduler.";
var MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
var CHATS_DESTINATION = "openchamber:chats";
var LAUNCHER_LEAD_TIME_MS = 15e3;
var WIND_DOWN_PROMPT = "End this On-Call shift now. You have 5 minutes to wind down. Stop starting new work, create any tickets needed for important findings or follow-ups, free up any resources you occupy, and send the same wind-down instruction to every active worker chat under you so they stop their automations and jobs too. Once complete, call cpk_complete_wind_down and stop yourself.";
var DesktopResponseError = class extends Error {
  status;
  detail;
  constructor(status, detail) {
    super("Desktop did not accept the request.");
    this.status = status;
    this.detail = detail;
  }
};
function record(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
}
function object(value) {
  const result = record(value);
  if (result) return result;
  throw new Error("Expected a JSON object.");
}
async function getDesktopPort(directory) {
  const settings = join(dirname(dirname(directory)), "settings.json");
  const port = object(JSON.parse(await readFile(settings, "utf8"))).desktopLocalPort;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TaskBoardError("The Desktop port must be a whole number from 1 to 65535.", 503);
  }
  return port;
}
async function readBoundedJson(response) {
  if (!response.body) return JSON.parse(await response.text());
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("The Desktop response is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
async function postControl(port, action, input, timeout) {
  const response = await fetch(`http://127.0.0.1:${port}/api/openchamber/control`, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json", connection: "close" },
    body: JSON.stringify({ action, input }),
    signal: AbortSignal.timeout(timeout)
  });
  const data = await readBoundedJson(response);
  if (response.status !== 200)
    throw new DesktopResponseError(response.status, record(data)?.error);
  return object(data);
}
async function desktopControl(directory, action, input) {
  const timeout = action === "schedule.status" ? 2500 : 8e3;
  try {
    const port = await getDesktopPort(directory);
    try {
      return await postControl(port, action, input, timeout);
    } catch (error) {
      if (error instanceof DesktopResponseError) throw error;
      const current = await getDesktopPort(directory);
      if (current === port) throw error;
      return await postControl(current, action, input, timeout);
    }
  } catch (error) {
    if (error instanceof TaskBoardError) throw error;
    if (error instanceof DesktopResponseError) {
      const { status, detail } = error;
      if (status === 404 && detail === "Project not found")
        throw new TaskBoardError("Desktop could not find the launcher project.", 404);
      if (status === 400 && typeof detail === "string" && detail.startsWith("unknown model: "))
        throw new TaskBoardError("Desktop does not recognize the launcher model.", 400);
      if (status === 404 && action === "schedule.delete") return { deleted: false };
    }
    throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
  }
}
async function desktopSchedulerStatus(directory) {
  const data = await desktopControl(directory, "schedule.status", {});
  const counts = [data.enabledScheduledTasksCount, data.runningScheduledTasksCount];
  if (!counts.every(
    (count) => typeof count === "number" && Number.isSafeInteger(count) && count >= 0
  )) {
    throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
  }
  return { available: true };
}
async function sendWindDownPrompt(directory, target) {
  try {
    await desktopControl(directory, "session.send", {
      ...target,
      prompt: WIND_DOWN_PROMPT
    });
    return true;
  } catch {
    return false;
  }
}
function launcherPromptDigest(prompt) {
  return createHash("sha256").update(prompt).digest("hex");
}
function exactText(value, limit) {
  return typeof value === "string" && value.length > 0 && value.length <= limit && value.trim() === value && !value.includes("\0");
}
function validateLauncherStart(startsAt) {
  if (!Number.isSafeInteger(startsAt) || startsAt <= Date.now() + LAUNCHER_LEAD_TIME_MS || startsAt % 6e4 !== 0) {
    throw new TaskBoardError("Choose a whole-minute launcher start more than 15 seconds away.");
  }
}
function coverageLauncherTarget(input) {
  const { projectId, model, prompt } = record(input) ?? {};
  if (!exactText(projectId, 1024) || !exactText(prompt, 2e4))
    throw new TaskBoardError("The coverage launcher needs a valid project and prompt.");
  if (!exactText(model, 1024) || !/^[^/\s]+\/\S+$/.test(model))
    throw new TaskBoardError("Choose a native model for the coverage launcher.");
  if (projectId !== CHATS_DESTINATION)
    throw new TaskBoardError("Choose the Desktop Chats destination for coverage.", 409);
  return { projectId, model, prompt };
}
function oneTimeFields(startsAt) {
  const when = new Date(startsAt).toISOString();
  return { once: when.slice(0, 10), time: when.slice(11, 16), timezone: "UTC" };
}
async function createCoverageLauncher(directory, launcher) {
  const { projectId, model, prompt } = coverageLauncherTarget(launcher);
  const { name, startsAt } = launcher;
  if (!exactText(name, 80)) throw new TaskBoardError("The coverage launcher needs a valid name.");
  validateLauncherStart(startsAt);
  const created = await desktopControl(directory, "schedule.create", {
    projectId,
    name,
    model,
    prompt,
    ...oneTimeFields(startsAt),
    permissionAutoAccept: false
  });
  const task = record(created.task);
  if (typeof task?.id !== "string" || !task.id) {
    throw new TaskBoardError("Desktop did not return a task ID for the launcher.", 503);
  }
  return task.id;
}
async function moveCoverageLauncher(directory, projectId, taskId, startsAt) {
  validateLauncherStart(startsAt);
  await desktopControl(directory, "schedule.update", {
    projectId,
    taskId,
    ...oneTimeFields(startsAt)
  });
}
async function deleteCoverageLauncher(directory, projectId, taskId) {
  try {
    await desktopControl(directory, "schedule.delete", { projectId, taskId });
  } catch {
    await desktopControl(directory, "schedule.toggle", { projectId, taskId, disabled: true });
  }
}
async function createWindDownTask(directory, {
  projectId,
  targetSessionId,
  name,
  endsAt
}) {
  if (!Number.isSafeInteger(endsAt) || endsAt <= Date.now() + LAUNCHER_LEAD_TIME_MS) return null;
  try {
    const created = await desktopControl(directory, "schedule.create", {
      projectId,
      targetSessionId,
      name,
      prompt: WIND_DOWN_PROMPT,
      ...oneTimeFields(endsAt)
    });
    const id = record(created.task)?.id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}
async function readLauncherSessionId(directory, projectId, taskId) {
  try {
    const listing = await desktopControl(directory, "schedule.list", { projectId });
    if (!Array.isArray(listing.tasks)) return null;
    const task = listing.tasks.map(record).find((entry) => entry?.id === taskId);
    const sessionId = record(task?.state)?.lastSessionId;
    return typeof sessionId === "string" && sessionId ? sessionId : null;
  } catch {
    return null;
  }
}
async function disableSessionSchedules(directory, projectId, sessionIds) {
  if (sessionIds.size === 0) return;
  try {
    const listing = await desktopControl(directory, "schedule.list", { projectId });
    if (!Array.isArray(listing.tasks)) return;
    for (const entry of listing.tasks.map(record)) {
      if (entry && typeof entry.id === "string" && typeof entry.targetSessionId === "string" && sessionIds.has(entry.targetSessionId)) {
        await deleteCoverageLauncher(directory, projectId, entry.id).catch(() => {
        });
      }
    }
  } catch {
  }
}

// service/coverage-store.ts
function requirePositiveInt(value, message) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new TaskBoardError(message);
  return value;
}
function planFutureLaunchers(stored, requested, now) {
  if (requested.some(({ starts_at }) => starts_at <= now))
    throw new TaskBoardError("Edited launch times must be in the future.");
  const active = stored.find(
    ({ disabled_at, starts_at, effective_ends_at }) => disabled_at === null && starts_at <= now && now < effective_ends_at
  );
  if (active && requested.some(({ starts_at }) => starts_at < active.effective_ends_at))
    throw new TaskBoardError("New shifts must start after the current shift ends.", 409);
  const future = stored.filter(
    ({ disabled_at, starts_at }) => disabled_at === null && starts_at > now
  );
  const existing = new Map(future.map((shift) => [shift.starts_at, shift]));
  const requestedStarts = new Set(requested.map(({ starts_at }) => starts_at));
  const movable = future.filter(
    ({ starts_at, native_task_id }) => native_task_id && !requestedStarts.has(starts_at)
  ).sort((a, b) => a.starts_at - b.starts_at);
  if (movable.some(({ starts_at }) => starts_at <= now + LAUNCHER_LEAD_TIME_MS))
    throw new TaskBoardError("An upcoming launcher is too close to its start to change.", 409);
  const keep = [];
  const move = [];
  const create = [];
  for (const next of [...requested].sort((a, b) => a.starts_at - b.starts_at)) {
    const same = existing.get(next.starts_at);
    if (same?.native_task_id) {
      keep.push({ shift: same, ends_at: next.ends_at });
      continue;
    }
    if (next.starts_at <= now + LAUNCHER_LEAD_TIME_MS)
      throw new TaskBoardError("Choose a new launch time more than 15 seconds away.");
    const reusable = movable.shift();
    if (reusable)
      move.push({ shift: reusable, starts_at: next.starts_at, ends_at: next.ends_at });
    else create.push(next);
  }
  return { keep, move, create, remove: movable };
}
function prepareCoverageStore(db, write, now) {
  const bumpRevision = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  const readRevision = db.prepare("SELECT coverage_revision FROM app_state WHERE id = 1");
  const readWindow = db.prepare(`
        SELECT id, revision, mode, timezone, date_range, starts_on, starts_at_time, ends_on, ends_at_time,
            starts_at, ends_at, project_id, model, prompt_digest, cancelled_at
        FROM coverage_windows WHERE id = ?
    `);
  const readShifts = db.prepare(`
        SELECT id, window_id, occurrence, mode, timezone, starts_at, ends_at, effective_ends_at,
            launcher_name, native_task_id, disabled_at, lead_session_id, lead_registered_at,
            wind_down_task_id, ended_at, wind_down_requested_at, wind_down_completed_at, sessions_stopped_at
        FROM coverage_shifts WHERE window_id = ?
        ORDER BY starts_at, occurrence
    `);
  const checkShiftOverlap = db.prepare(`
        SELECT 1 FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE window.id <> $exclude AND window.cancelled_at IS NULL
            AND shift.disabled_at IS NULL AND shift.native_task_id IS NOT NULL
            AND shift.starts_at < $ends AND shift.effective_ends_at > $starts
        LIMIT 1
    `);
  const displayWindow = db.prepare(`
        WITH candidates AS (
            SELECT window.id, window.mode, window.timezone,
                min(shift.starts_at) AS starts_at,
                max(shift.effective_ends_at) AS ends_at,
                max(shift.starts_at <= $now AND shift.effective_ends_at > $now) AS active,
                min(shift.starts_at) FILTER (WHERE shift.starts_at > $now) AS next_start
            FROM coverage_windows AS window
            JOIN coverage_shifts AS shift ON shift.window_id = window.id
            WHERE window.cancelled_at IS NULL
                AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL
            GROUP BY window.id
            HAVING max(shift.effective_ends_at) > $now
        )
        SELECT id, mode, timezone, starts_at, ends_at FROM candidates
        ORDER BY active DESC, CASE WHEN NOT active THEN next_start END NULLS LAST, starts_at
        LIMIT 1
    `);
  const displayShifts = db.prepare(`
        SELECT starts_at, effective_ends_at AS ends_at, ends_at AS planned_ends_at, mode, timezone
        FROM coverage_shifts
        WHERE window_id = ? AND native_task_id IS NOT NULL AND disabled_at IS NULL
        ORDER BY starts_at
    `);
  const previousCoverage = db.prepare(`
        SELECT mode, timezone, date_range, starts_on, starts_at_time, ends_on, ends_at_time, starts_at
        FROM coverage_windows AS window
        WHERE EXISTS (
            SELECT 1 FROM coverage_shifts WHERE window_id = window.id AND native_task_id IS NOT NULL
        )
        ORDER BY created_at DESC, rowid DESC LIMIT 1
    `);
  const insertWindow = db.prepare(`
        INSERT INTO coverage_windows (
            id, revision, mode, timezone, date_range, starts_on, starts_at_time,
            ends_on, ends_at_time, starts_at, ends_at, project_id, model, prompt_digest
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  const insertShift = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, occurrence, mode, timezone, starts_at, ends_at, launcher_name, native_task_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
  const updateWindow = db.prepare(`
        UPDATE coverage_windows
        SET revision = revision + 1, mode = ?, timezone = ?, date_range = ?,
            starts_on = ?, starts_at_time = ?, ends_on = ?, ends_at_time = ?,
            starts_at = ?, ends_at = ?
        WHERE id = ? AND revision = ? AND cancelled_at IS NULL
    `);
  const updateShiftBounds = db.prepare(`
        UPDATE coverage_shifts SET starts_at = ?, ends_at = ?, mode = ?, timezone = ?
        WHERE id = ? AND window_id = ?
    `);
  const disableShiftRow = db.prepare(`
        UPDATE coverage_shifts SET disabled_at = ? WHERE id = ? AND window_id = ? AND disabled_at IS NULL
    `);
  const maxOccurrence = db.prepare(
    "SELECT coalesce(max(occurrence), 0) AS max_occ FROM coverage_shifts WHERE window_id = ?"
  );
  const endShiftRow = db.prepare(`
        UPDATE coverage_shifts
        SET ended_at = ?, wind_down_requested_at = coalesce(wind_down_requested_at, ?)
        WHERE id = ? AND window_id = ? AND ended_at IS NULL AND starts_at <= ? AND ? < ends_at
    `);
  const handoffStaleShift = db.prepare(`
        UPDATE coverage_shifts
        SET ended_at = coalesce(ended_at, min(?, ends_at)), wind_down_requested_at = ?
        WHERE id = ? AND wind_down_requested_at IS NULL AND wind_down_completed_at IS NULL
    `);
  const cancelWindowRow = db.prepare(`
        UPDATE coverage_windows SET cancelled_at = ?
        WHERE id = ? AND revision = ? AND cancelled_at IS NULL
    `);
  const readLeadTarget = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.lead_session_id,
            shift.lead_registered_at AS registered_at, shift.native_task_id,
            shift.starts_at, shift.ends_at, shift.launcher_name,
            window.project_id, window.model, window.prompt_digest,
            (window.cancelled_at IS NULL AND shift.disabled_at IS NULL
                AND shift.starts_at <= $now AND $now < shift.effective_ends_at) AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.id = $id
    `);
  const readActiveLeadTarget = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.lead_session_id,
            shift.lead_registered_at AS registered_at, shift.native_task_id,
            shift.starts_at, shift.ends_at, shift.launcher_name,
            window.project_id, window.model, window.prompt_digest,
            1 AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE window.cancelled_at IS NULL AND shift.disabled_at IS NULL
            AND shift.native_task_id IS NOT NULL
            AND shift.starts_at <= $now AND $now < shift.effective_ends_at
        ORDER BY shift.starts_at DESC LIMIT 1
    `);
  const readStaleLeads = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.lead_session_id,
            shift.wind_down_task_id, window.project_id
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.id <> ? AND shift.starts_at < ?
            AND shift.lead_session_id IS NOT NULL
            AND shift.ended_at IS NULL AND shift.wind_down_completed_at IS NULL
    `);
  const otherLeadShift = db.prepare(`
        SELECT 1 FROM coverage_shifts WHERE lead_session_id = ?
        UNION ALL
        SELECT 1 FROM fleet_runs WHERE worker_session_id = ?
        LIMIT 1
    `);
  const saveLead = db.prepare(
    "UPDATE coverage_shifts SET lead_session_id = ?, lead_registered_at = ? WHERE id = ?"
  );
  const saveWindDownTask = db.prepare(`
        UPDATE coverage_shifts SET wind_down_task_id = ?
        WHERE id = ? AND ended_at IS NULL AND wind_down_task_id IS NULL
    `);
  const readLeadBySession = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.starts_at, shift.ends_at,
            shift.ended_at, shift.wind_down_task_id, shift.wind_down_completed_at,
            window.project_id, window.cancelled_at
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.lead_session_id = ?
    `);
  const markWindDownComplete = db.prepare(`
        UPDATE coverage_shifts
        SET wind_down_completed_at = ?,
            ended_at = coalesce(ended_at, min(?, ends_at))
        WHERE id = ? AND wind_down_completed_at IS NULL
    `);
  const readPendingForceStops = db.prepare(`
        SELECT shift.id AS shift_id, shift.lead_session_id, shift.ends_at,
            shift.wind_down_requested_at, shift.wind_down_completed_at,
            window.project_id
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.lead_session_id IS NOT NULL AND shift.sessions_stopped_at IS NULL
    `);
  const markStopped = db.prepare(`
        UPDATE coverage_shifts
        SET sessions_stopped_at = ?,
            wind_down_completed_at = coalesce(wind_down_completed_at, ?),
            ended_at = coalesce(ended_at, min(?, ends_at))
        WHERE id = ? AND sessions_stopped_at IS NULL
    `);
  const callerCompletedShift = db.prepare(`
        SELECT EXISTS (
            SELECT 1 FROM coverage_shifts WHERE lead_session_id = $caller AND wind_down_completed_at IS NOT NULL
            UNION ALL
            SELECT 1 FROM fleet_runs AS f JOIN coverage_shifts AS s ON s.id = f.shift_id
            WHERE f.worker_session_id = $caller AND (s.wind_down_completed_at IS NOT NULL OR f.hidden_at IS NOT NULL)
        ) AS has_completed,
        EXISTS (
            SELECT 1 FROM coverage_shifts WHERE lead_session_id = $caller AND wind_down_completed_at IS NULL
            UNION ALL
            SELECT 1 FROM fleet_runs AS f JOIN coverage_shifts AS s ON s.id = f.shift_id
            WHERE f.worker_session_id = $caller AND s.wind_down_completed_at IS NULL AND f.hidden_at IS NULL
        ) AS has_open
    `);
  function getCoverage(id) {
    const row = readWindow.get(id);
    if (!row) throw new TaskBoardError("Coverage window not found.", 404);
    const { date_range, ...window2 } = row;
    const shifts = readShifts.all(id);
    return {
      ...window2,
      date_range: Boolean(date_range),
      shifts
    };
  }
  function toReservation(window2) {
    const stamp = now();
    const active = window2.shifts.find(
      (shift) => window2.cancelled_at === null && shift.disabled_at === null && shift.native_task_id !== null && shift.starts_at <= stamp && stamp < shift.effective_ends_at
    );
    return {
      id: window2.id,
      revision: window2.revision,
      mode: window2.mode,
      timezone: window2.timezone,
      date_range: window2.date_range,
      starts_on: window2.starts_on,
      starts_at_time: window2.starts_at_time,
      ends_on: window2.ends_on,
      ends_at_time: window2.ends_at_time,
      starts_at: window2.starts_at,
      ends_at: window2.ends_at,
      cancelled_at: window2.cancelled_at,
      active_shift: active ? {
        shift_id: active.id,
        starts_at: active.starts_at,
        ends_at: active.ends_at,
        has_lead: active.lead_session_id !== null,
        ended_at: active.ended_at
      } : null,
      shifts: window2.shifts.map(
        ({
          id,
          occurrence,
          starts_at,
          ends_at,
          effective_ends_at,
          native_task_id,
          disabled_at
        }) => ({
          id,
          occurrence,
          starts_at,
          ends_at,
          effective_ends_at,
          native_task_id,
          disabled_at
        })
      )
    };
  }
  function leadCandidate(shiftId, caller, stamp = now()) {
    const row = shiftId === void 0 ? readActiveLeadTarget.get({ now: stamp }) : readLeadTarget.get({
      now: stamp,
      id: requirePositiveInt(shiftId, "A valid coverage shift ID is required.")
    });
    if (!row) {
      throw new TaskBoardError(
        shiftId === void 0 ? "No active coverage shift found." : "Coverage shift not found.",
        shiftId === void 0 ? 409 : 404
      );
    }
    if (row.lead_session_id !== null && row.lead_session_id !== caller)
      throw new TaskBoardError("This shift already has a registered Lead.", 409);
    if (!row.active || !row.native_task_id)
      throw new TaskBoardError(
        "SHIFT_ENDED: This On-Call shift is not active. Stop calling Cockpit.",
        409
      );
    return row;
  }
  return {
    getCoverage,
    coverageReservation: (id) => toReservation(getCoverage(id)),
    coverageSetup() {
      const previous = previousCoverage.get();
      return {
        previous: previous ? { ...previous, date_range: Boolean(previous.date_range) } : null
      };
    },
    coverageDisplay() {
      const revision = readRevision.get()?.coverage_revision;
      const saved = displayWindow.get({ now: now() });
      if (!saved) return { revision, window: null };
      const shifts = displayShifts.all(saved.id).map(({ starts_at, ends_at, planned_ends_at, mode, timezone }) => ({
        starts_at,
        ends_at,
        ...planned_ends_at !== ends_at ? { planned_ends_at } : {},
        ...mode === saved.mode ? {} : { mode },
        ...timezone === saved.timezone ? {} : { timezone }
      }));
      return {
        revision,
        window: { ...saved, shifts }
      };
    },
    assertNoCoverageOverlap(excludeId, shifts) {
      for (const shift of shifts) {
        if (checkShiftOverlap.get({
          exclude: excludeId,
          starts: shift.starts_at,
          ends: shift.ends_at
        })) {
          throw new TaskBoardError(
            "A coverage window is already scheduled for this time.",
            409
          );
        }
      }
    },
    saveCoverageWindow(id, plan, target, shifts) {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
        throw new TaskBoardError("A valid coverage reservation ID is required.");
      if (target.projectId !== CHATS_DESTINATION)
        throw new TaskBoardError("Choose the Desktop Chats destination for coverage.", 409);
      return write(() => {
        insertWindow.run(
          id,
          plan.mode,
          plan.timezone,
          Number(plan.date_range),
          plan.starts_on,
          plan.starts_at_time,
          plan.ends_on,
          plan.ends_at_time,
          plan.starts_at,
          plan.ends_at,
          target.projectId,
          target.model,
          target.promptDigest
        );
        for (const shift of shifts) {
          insertShift.run(
            id,
            shift.occurrence,
            plan.mode,
            plan.timezone,
            shift.starts_at,
            shift.ends_at,
            shift.launcher_name,
            shift.native_task_id
          );
        }
        bumpRevision.run();
        return toReservation(getCoverage(id));
      });
    },
    nextCoverageOccurrence(id) {
      return (maxOccurrence.get(id)?.max_occ ?? 0) + 1;
    },
    markShiftsDisabled(windowId, shiftIds) {
      write(() => {
        const stamp = now();
        for (const shiftId of shiftIds) disableShiftRow.run(stamp, shiftId, windowId);
        bumpRevision.run();
      });
    },
    commitCoverageEdit(id, expectedRevision, plan, changes) {
      return write(() => {
        const stamp = now();
        const updated = updateWindow.run(
          plan.mode,
          plan.timezone,
          Number(plan.date_range),
          plan.starts_on,
          plan.starts_at_time,
          plan.ends_on,
          plan.ends_at_time,
          plan.starts_at,
          plan.ends_at,
          id,
          expectedRevision
        );
        if (updated.changes !== 1)
          throw new TaskBoardError(
            "Coverage settings changed. Refresh and try again.",
            409
          );
        for (const shiftId of changes.removed) disableShiftRow.run(stamp, shiftId, id);
        for (const item of changes.kept) {
          const existing = getCoverage(id).shifts.find((s) => s.id === item.id);
          if (existing)
            updateShiftBounds.run(
              existing.starts_at,
              item.ends_at,
              plan.mode,
              plan.timezone,
              item.id,
              id
            );
        }
        for (const item of changes.moved) {
          updateShiftBounds.run(
            item.starts_at,
            item.ends_at,
            plan.mode,
            plan.timezone,
            item.id,
            id
          );
        }
        for (const item of changes.created) {
          insertShift.run(
            id,
            item.occurrence,
            plan.mode,
            plan.timezone,
            item.starts_at,
            item.ends_at,
            item.launcher_name,
            item.native_task_id
          );
        }
        bumpRevision.run();
        return toReservation(getCoverage(id));
      });
    },
    endActiveShift(windowId, shiftId) {
      const id = requirePositiveInt(shiftId, "A valid coverage shift ID is required.");
      return write(() => {
        const window2 = getCoverage(windowId);
        if (window2.cancelled_at !== null)
          throw new TaskBoardError("This coverage window is already cancelled.", 409);
        const shift = window2.shifts.find((s) => s.id === id);
        if (!shift) throw new TaskBoardError("Coverage shift not found.", 404);
        const stamp = now();
        const changed = endShiftRow.run(stamp, stamp, id, windowId, stamp, stamp).changes === 1;
        if (changed) bumpRevision.run();
        return {
          changed,
          project_id: window2.project_id,
          lead_session_id: shift.lead_session_id,
          wind_down_task_id: shift.wind_down_task_id,
          reservation: toReservation(getCoverage(windowId))
        };
      });
    },
    commitCoverageCancellation(windowId, expectedRevision, disabledIds) {
      return write(() => {
        const window2 = getCoverage(windowId);
        if (window2.cancelled_at !== null) return toReservation(window2);
        if (window2.revision !== expectedRevision)
          throw new TaskBoardError(
            "Coverage settings changed. Refresh and try again.",
            409
          );
        const stamp = now();
        for (const shiftId of disabledIds) disableShiftRow.run(stamp, shiftId, windowId);
        for (const shift of window2.shifts) {
          if (shift.disabled_at === null && shift.ended_at === null && shift.starts_at <= stamp && stamp < shift.ends_at) {
            endShiftRow.run(stamp, stamp, shift.id, windowId, stamp, stamp);
          }
        }
        cancelWindowRow.run(stamp, windowId, expectedRevision);
        bumpRevision.run();
        return toReservation(getCoverage(windowId));
      });
    },
    leadCandidate,
    staleActiveLeads(excludeShiftId, currentStart) {
      return readStaleLeads.all(excludeShiftId, currentStart);
    },
    markStaleShiftWindDown(shiftId) {
      return write(() => {
        const stamp = now();
        const changed = handoffStaleShift.run(stamp, stamp, shiftId).changes === 1;
        if (changed) bumpRevision.run();
        return changed;
      });
    },
    registerCoverageLead(shiftId, taskId, sessionId) {
      return write(() => {
        const stamp = now();
        const current = leadCandidate(shiftId, sessionId, stamp);
        if (current.lead_session_id === sessionId) return current.registered_at;
        if (current.native_task_id !== taskId || otherLeadShift.get(sessionId, sessionId))
          throw new TaskBoardError(
            "This chat cannot be registered as Lead for this shift.",
            409
          );
        saveLead.run(sessionId, stamp, shiftId);
        bumpRevision.run();
        return stamp;
      });
    },
    saveWindDownTaskId(shiftId, taskId) {
      return write(() => saveWindDownTask.run(taskId, shiftId).changes === 1);
    },
    completeWindDown(caller) {
      return write(() => {
        const row = readLeadBySession.get(caller);
        if (!row)
          throw new TaskBoardError("Only a registered Lead can complete wind-down.", 403);
        if (row.wind_down_completed_at !== null) {
          throw new TaskBoardError(
            "SHIFT_ENDED: Wind-down was already completed for this shift. Stop calling Cockpit.",
            409
          );
        }
        const stamp = now();
        if (row.ended_at === null && row.cancelled_at === null && stamp < row.ends_at) {
          throw new TaskBoardError("This shift has not entered wind-down yet.", 409);
        }
        markWindDownComplete.run(stamp, stamp, row.shift_id);
        bumpRevision.run();
        return {
          shift_id: row.shift_id,
          completed_at: stamp,
          project_id: row.project_id,
          wind_down_task_id: row.wind_down_task_id
        };
      });
    },
    pendingForceStops(graceMs, settleMs) {
      const rows = readPendingForceStops.all();
      return rows.map((row) => ({
        ...row,
        due_at: row.wind_down_completed_at !== null ? row.wind_down_completed_at + settleMs : (row.wind_down_requested_at ?? row.ends_at) + graceMs
      }));
    },
    markSessionsStopped(shiftId) {
      return write(() => {
        const stamp = now();
        const changed = markStopped.run(stamp, stamp, stamp, shiftId).changes === 1;
        if (changed) bumpRevision.run();
        return changed;
      });
    },
    isCallerWindDownCompleted(caller) {
      const row = callerCompletedShift.get({ caller });
      return row?.has_completed === 1 && row?.has_open === 0;
    },
    isKnownOnCallSession(sessionId) {
      return Boolean(otherLeadShift.get(sessionId, sessionId));
    }
  };
}

// service/coverage-fleet-store.ts
var fleetId = (value) => requirePositiveInt(value, "A valid shift or worker ID is required.");
var SHIFT_ENDED_ERROR = "SHIFT_ENDED: This On-Call shift has ended. Shut down your workers and jobs and stop calling Cockpit.";
function workerText(value, minimum, maximum) {
  const text = typeof value === "string" ? value.trim() : "";
  if (typeof value !== "string" || text.length < minimum || text.length > maximum || text.includes("\0"))
    throw new TaskBoardError(`Enter text between ${minimum} and ${maximum} characters.`);
  return text;
}
function automationKey(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(value))
    throw new TaskBoardError("A valid automation ID is required.");
  return value;
}
function scheduleIdValue(value, allowNull) {
  if (allowNull && value === null) return null;
  if (typeof value !== "string" || !/^[!-~]{1,120}$/.test(value))
    throw new TaskBoardError("A valid schedule ID is required.");
  return value;
}
function prepareCoverageFleet(db, write, now) {
  const stack = db.prepare(`
        SELECT cards_shift_id, fleet_revision, shift.starts_at, shift.timezone
        FROM app_state LEFT JOIN coverage_shifts AS shift ON shift.id = cards_shift_id
        WHERE app_state.id = 1
    `);
  const active = db.prepare(`
        SELECT shift.id FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.starts_at <= $now AND shift.effective_ends_at > $now
            AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL
            AND window.cancelled_at IS NULL
        ORDER BY shift.starts_at DESC LIMIT 1
    `);
  const shift = db.prepare(
    "SELECT lead_session_id, cards_reset_at, wind_down_completed_at FROM coverage_shifts WHERE id = ?"
  );
  const callerLatestShift = db.prepare(`
        SELECT id FROM (
            SELECT id, wind_down_completed_at, starts_at FROM coverage_shifts WHERE lead_session_id = $caller
            UNION ALL
            SELECT shift.id, shift.wind_down_completed_at, shift.starts_at
            FROM fleet_runs AS worker
            JOIN coverage_shifts AS shift ON shift.id = worker.shift_id
            WHERE worker.worker_session_id = $caller AND worker.hidden_at IS NULL
        )
        ORDER BY (wind_down_completed_at IS NULL) DESC, starts_at DESC, id DESC
        LIMIT 1
    `);
  const markReset = db.prepare(
    "UPDATE coverage_shifts SET cards_reset_at = ? WHERE id = ? AND cards_reset_at IS NULL"
  );
  const selectStack = db.prepare(
    "UPDATE app_state SET cards_shift_id = ?, fleet_revision = fleet_revision + 1 WHERE id = 1"
  );
  const currentWorkers = db.prepare(`
        SELECT id, worker_session_id, title, summary, status, reported_at
        FROM fleet_runs WHERE shift_id = ? AND hidden_at IS NULL ORDER BY id
    `);
  const currentAgentWorkers = db.prepare(`
        SELECT id AS worker_id, worker_session_id, title, summary, status, schedule_id, reported_at
        FROM fleet_runs WHERE shift_id = ? AND hidden_at IS NULL ORDER BY id
    `);
  const findWorker = db.prepare(
    "SELECT id, hidden_at, schedule_id FROM fleet_runs WHERE shift_id = ? AND worker_session_id = ?"
  );
  const insertWorker = db.prepare(
    "INSERT INTO fleet_runs (shift_id, worker_session_id, title, schedule_id) VALUES (?, ?, ?, ?) RETURNING id"
  );
  const getWorker = db.prepare(`
        SELECT worker.*, shift.lead_session_id, window.project_id
        FROM fleet_runs AS worker
        JOIN coverage_shifts AS shift ON shift.id = worker.shift_id
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE worker.id = ?
    `);
  const update = db.prepare(
    "UPDATE fleet_runs SET title = ?, summary = ?, status = ?, schedule_id = ?, reported_at = ? WHERE id = ?"
  );
  const updateScheduleId = db.prepare("UPDATE fleet_runs SET schedule_id = ? WHERE id = ?");
  const hide = db.prepare(
    "UPDATE fleet_runs SET hidden_at = ?, status = 'finished', schedule_id = NULL WHERE id = ?"
  );
  const bump = db.prepare(
    "UPDATE app_state SET fleet_revision = fleet_revision + 1 WHERE id = 1 AND cards_shift_id = ?"
  );
  const currentAutomations = db.prepare(`
        SELECT automation.worker_id, automation.automation_id, automation.label,
            automation.outcome, automation.detail, automation.last_run_at, automation.last_success_at
        FROM worker_automations AS automation
        JOIN fleet_runs AS worker ON worker.id = automation.worker_id
        WHERE worker.shift_id = ? AND worker.hidden_at IS NULL
        ORDER BY worker.id,
            (automation.outcome = 'failed') DESC,
            (automation.last_run_at IS NULL) ASC,
            automation.last_run_at DESC,
            automation.rowid ASC
    `);
  const findAutomation = db.prepare(
    "SELECT label, report_token FROM worker_automations WHERE worker_id = ? AND automation_id = ?"
  );
  const findAutomationByToken = db.prepare(`
        SELECT automation.worker_id, automation.automation_id, worker.shift_id, worker.hidden_at
        FROM worker_automations AS automation
        JOIN fleet_runs AS worker ON worker.id = automation.worker_id
        WHERE automation.report_token = ?
    `);
  const insertAutomation = db.prepare(
    "INSERT INTO worker_automations (worker_id, automation_id, label, report_token) VALUES (?, ?, ?, ?)"
  );
  const readShiftWorkers = db.prepare(
    "SELECT worker_session_id FROM fleet_runs WHERE shift_id = ? ORDER BY id"
  );
  const updateAutomation = db.prepare(`
        UPDATE worker_automations SET outcome = $outcome, detail = $detail,
            last_run_at = max(coalesce(last_run_at, $stamp), $stamp),
            last_success_at = CASE WHEN $outcome IN ('ok', 'updated')
                THEN max(coalesce(last_run_at, $stamp), $stamp) ELSE last_success_at END
        WHERE worker_id = $worker AND automation_id = $key
    `);
  function activeShift(stamp) {
    return active.get({ now: stamp })?.id;
  }
  function requireActiveShift(id, stamp = now()) {
    if (id !== activeShift(stamp)) throw new TaskBoardError(SHIFT_ENDED_ERROR, 409);
  }
  function requireLead(id, caller) {
    const found = shift.get(id);
    if (found?.lead_session_id !== caller)
      throw new TaskBoardError(
        "Only the registered Lead can manage this shift\u2019s cards.",
        403
      );
    return found;
  }
  function readWorker(id) {
    const worker = getWorker.get(id);
    if (!worker) throw new TaskBoardError("Worker card not found.", 404);
    return worker;
  }
  function requireAutomationOwner(id, caller) {
    const worker = readWorker(id);
    if (worker.worker_session_id !== caller)
      throw new TaskBoardError("Only the worker can report its automation.", 403);
    requireActiveShift(worker.shift_id);
    if (worker.hidden_at !== null)
      throw new TaskBoardError("This worker card was removed.", 409);
    return worker;
  }
  return {
    workerSessionsForShift: (shiftId) => readShiftWorkers.all(shiftId).map((row) => row.worker_session_id),
    fleetSnapshot() {
      const state = stack.get();
      const id = state.cards_shift_id;
      const workers = [];
      if (id !== null) {
        const byWorker = /* @__PURE__ */ new Map();
        const automations = currentAutomations.all(id);
        for (const { worker_id, ...automation } of automations) {
          const entries2 = byWorker.get(worker_id);
          if (entries2) entries2.push(automation);
          else byWorker.set(worker_id, [automation]);
        }
        const cards = currentWorkers.all(id);
        for (const card of cards)
          workers.push({ ...card, automations: byWorker.get(card.id) ?? [] });
      }
      return {
        shift_id: id,
        revision: state.fleet_revision,
        off_shift: id !== activeShift(now()),
        starts_at: state.starts_at,
        timezone: state.timezone,
        workers
      };
    },
    listFleetWorkers(caller, shiftId) {
      const id = shiftId !== void 0 ? fleetId(shiftId) : callerLatestShift.get({ caller })?.id;
      if (id === void 0) {
        throw new TaskBoardError(
          "Only a registered Lead or Worker can read shift workers.",
          403
        );
      }
      const found = shift.get(id);
      const isLead = found?.lead_session_id === caller;
      const self = found && !isLead ? findWorker.get(id, caller) : void 0;
      if (!found || !isLead && (!self || self.hidden_at !== null)) {
        throw new TaskBoardError(
          "Only a registered Lead or Worker can read shift workers.",
          403
        );
      }
      if (found.wind_down_completed_at !== null)
        throw new TaskBoardError(SHIFT_ENDED_ERROR, 409);
      const byWorker = /* @__PURE__ */ new Map();
      const automations = currentAutomations.all(id);
      for (const { worker_id, ...automation } of automations) {
        const list = byWorker.get(worker_id);
        if (list) list.push(automation);
        else byWorker.set(worker_id, [automation]);
      }
      const cards = currentAgentWorkers.all(id);
      const visible = isLead ? cards : cards.filter((card) => card.worker_session_id === caller);
      return {
        shift_id: id,
        workers: visible.map((card) => ({
          ...card,
          automations: byWorker.get(card.worker_id) ?? []
        }))
      };
    },
    resetFleetCards(caller, shiftId) {
      return write(() => {
        const stamp = now();
        const activeId = activeShift(stamp);
        if (shiftId === void 0 && activeId === void 0)
          throw new TaskBoardError(SHIFT_ENDED_ERROR, 409);
        const id = fleetId(shiftId === void 0 ? activeId : shiftId);
        const found = requireLead(id, caller);
        requireActiveShift(id, stamp);
        if (found.cards_reset_at !== null) return id;
        markReset.run(stamp, id);
        selectStack.run(id);
        return id;
      });
    },
    registerFleetWorker(caller, session, name, shiftId, scheduleId) {
      if (!isSessionId(session)) throw new TaskBoardError("A known worker chat is required.");
      if (session === caller)
        throw new TaskBoardError("The Lead chat cannot register itself as a worker.");
      const title = workerText(name, 1, 120);
      const schedule = scheduleId === void 0 ? void 0 : scheduleIdValue(scheduleId, false);
      return write(() => {
        const stamp = now();
        const displayed = stack.get()?.cards_shift_id;
        if (shiftId === void 0 && displayed === null)
          throw new TaskBoardError(
            "Display the active shift before registering a worker.",
            409
          );
        const id = fleetId(shiftId === void 0 ? displayed : shiftId);
        requireLead(id, caller);
        requireActiveShift(id, stamp);
        const existing = findWorker.get(id, session);
        if (existing) {
          if (existing.hidden_at !== null)
            throw new TaskBoardError("This worker card was removed.", 409);
          if (schedule !== void 0 && existing.schedule_id !== schedule) {
            updateScheduleId.run(schedule, existing.id);
          }
          return existing.id;
        }
        if (id !== displayed)
          throw new TaskBoardError(
            "Display the active shift before registering a worker.",
            409
          );
        const created = insertWorker.get(id, session, title, schedule ?? null)?.id;
        bump.run(id);
        return created;
      });
    },
    updateFleetWorker(caller, worker, changes) {
      const id = fleetId(worker);
      if (changes.title === void 0 && changes.summary === void 0 && changes.status === void 0 && changes.schedule_id === void 0)
        throw new TaskBoardError("Choose a worker card field to update.");
      return write(() => {
        const saved = readWorker(id);
        if (saved.worker_session_id !== caller && saved.lead_session_id !== caller)
          throw new TaskBoardError("This chat cannot update that worker card.", 403);
        requireActiveShift(saved.shift_id);
        const title = changes.title === void 0 ? saved.title : workerText(changes.title, 1, 120);
        const summary = changes.summary === void 0 ? saved.summary : workerText(changes.summary, 0, 600);
        const status = changes.status === void 0 ? saved.status : changes.status;
        const schedule = changes.schedule_id === void 0 ? saved.schedule_id : scheduleIdValue(changes.schedule_id, true);
        if (status !== "running" && status !== "sleeping" && status !== "finished")
          throw new TaskBoardError("Choose running, sleeping, or finished.", 400);
        if (saved.hidden_at !== null || saved.status === "finished" && status !== "finished")
          throw new TaskBoardError("This worker card cannot reopen.", 409);
        const visibleChanged = status !== saved.status || title !== saved.title || summary !== saved.summary;
        if (visibleChanged || schedule !== saved.schedule_id) {
          update.run(
            title,
            summary,
            status,
            schedule,
            visibleChanged ? now() : saved.reported_at,
            id
          );
          if (visibleChanged) bump.run(saved.shift_id);
        }
        return id;
      });
    },
    removeFleetWorker(caller, worker) {
      const id = fleetId(worker);
      return write(() => {
        const saved = readWorker(id);
        requireLead(saved.shift_id, caller);
        requireActiveShift(saved.shift_id);
        if (saved.hidden_at === null) {
          hide.run(now(), id);
          bump.run(saved.shift_id);
        }
        return {
          worker_id: id,
          worker_session_id: saved.worker_session_id,
          schedule_id: saved.schedule_id,
          project_id: saved.project_id
        };
      });
    },
    registerFleetAutomation(caller, worker, automation, label) {
      const id = fleetId(worker);
      const key = automationKey(automation);
      const title = workerText(label, 1, 120);
      return write(() => {
        const saved = requireAutomationOwner(id, caller);
        const prior = findAutomation.get(id, key);
        if (prior?.label === title) {
          return { automation_id: key, report_token: prior.report_token };
        }
        if (prior || saved.status === "finished")
          throw new TaskBoardError("This automation cannot be registered.", 409);
        const reportToken = randomBytes(32).toString("hex");
        insertAutomation.run(id, key, title, reportToken);
        bump.run(saved.shift_id);
        return { automation_id: key, report_token: reportToken };
      });
    },
    reportFleetAutomation(caller, worker, automation, outcome, detail) {
      const id = fleetId(worker);
      const key = automationKey(automation);
      if (outcome !== "ok" && outcome !== "updated" && outcome !== "failed")
        throw new TaskBoardError(
          "Choose ok, updated, or failed for the automation outcome."
        );
      const text = detail === void 0 ? null : workerText(detail, 0, 400);
      return write(() => {
        const saved = requireAutomationOwner(id, caller);
        const result = updateAutomation.run({
          worker: id,
          key,
          outcome,
          detail: text,
          stamp: now()
        });
        if (!result.changes)
          throw new TaskBoardError(
            "Register the automation before reporting a run.",
            404
          );
        bump.run(saved.shift_id);
        return key;
      });
    },
    reportAutomationByToken(token, outcome, detail) {
      if (!/^[a-f0-9]{64}$/.test(token)) throw new TaskBoardError("Unauthorized", 403);
      return write(() => {
        const row = findAutomationByToken.get(token);
        if (!row) throw new TaskBoardError("Invalid automation token.", 403);
        requireActiveShift(row.shift_id);
        if (row.hidden_at !== null)
          throw new TaskBoardError("This worker card was removed.", 409);
        if (outcome !== "ok" && outcome !== "updated" && outcome !== "failed")
          throw new TaskBoardError(
            "Choose ok, updated, or failed for the automation outcome."
          );
        const text = detail === void 0 ? null : workerText(detail, 0, 400);
        updateAutomation.run({
          worker: row.worker_id,
          key: row.automation_id,
          outcome,
          detail: text,
          stamp: now()
        });
        bump.run(row.shift_id);
        return { worker_id: row.worker_id, automation_id: row.automation_id };
      });
    }
  };
}
function applyFleetAction(fleet, action, caller, input, reportingFilePath) {
  const {
    shift_id,
    worker_id,
    worker_session_id,
    title,
    summary,
    status,
    schedule_id,
    automation_id,
    label,
    detail
  } = input;
  switch (action) {
    case "reset":
      return { shift_id: fleet.resetFleetCards(caller, shift_id) };
    case "register-worker":
      return {
        worker_id: fleet.registerFleetWorker(
          caller,
          worker_session_id,
          title,
          shift_id,
          schedule_id
        )
      };
    case "update-worker":
      return {
        worker_id: fleet.updateFleetWorker(caller, worker_id, {
          title,
          summary,
          status,
          schedule_id
        })
      };
    case "remove-worker":
      return { worker_id: fleet.removeFleetWorker(caller, worker_id).worker_id };
    case "register-automation": {
      const registered = fleet.registerFleetAutomation(
        caller,
        worker_id,
        automation_id,
        label
      );
      return {
        ...registered,
        report_path: "/automations/report",
        ...reportingFilePath ? { reporting_file: reportingFilePath } : {}
      };
    }
    case "report-automation":
      return {
        automation_id: fleet.reportFleetAutomation(
          caller,
          worker_id,
          automation_id,
          status,
          detail
        )
      };
    default:
      throw new TaskBoardError("Route not found.", 404);
  }
}

// service/coverage-launch.ts
import { randomUUID } from "node:crypto";
import { readFile as readFile2 } from "node:fs/promises";
import { join as join3 } from "node:path";

// service/coverage-plan.ts
var DAY = 864e5;
var MINUTE = 6e4;
var MAX_COVERAGE_DAYS = 14;
function coverageLauncherName(id, occurrence) {
  return `On-Call launcher \xB7 ${id}:${occurrence}`;
}
function timezoneFormatter(timeZone, message, includeTime = false) {
  if (typeof timeZone !== "string" || !timeZone || timeZone.length > 100 || /^[+-]/.test(timeZone)) {
    throw new TaskBoardError(message);
  }
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...includeTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new TaskBoardError(message);
  }
}
function parseCalendarDate(value, formatMessage, validMessage) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    throw new TaskBoardError(formatMessage);
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value)
    throw new TaskBoardError(validMessage);
  return value;
}
function coverageClock(timeZone) {
  return timezoneFormatter(timeZone, "Choose a valid coverage timezone.", true);
}
function wallClock(clock, instant) {
  const fields = Object.fromEntries(
    clock.formatToParts(instant).map(({ type, value }) => [type, value])
  );
  return {
    day: `${fields.year.padStart(4, "0")}-${fields.month}-${fields.day}`,
    time: `${fields.hour}:${fields.minute}`
  };
}
function minuteOnDay(clock, day, time) {
  const validDay = parseCalendarDate(
    day,
    "Enter a coverage date as YYYY-MM-DD.",
    "Choose a valid coverage date."
  );
  if (typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new TaskBoardError("Enter a coverage time as HH:MM.");
  }
  const local = Date.parse(`${validDay}T${time}:00Z`);
  const offsets = new Set(
    [local - DAY, local, local + DAY].map((instant) => {
      const wall = wallClock(clock, instant);
      return Date.parse(`${wall.day}T${wall.time}:00Z`) - instant;
    })
  );
  const matches = [...offsets].filter(Number.isFinite).map((offset) => local - offset).filter((instant) => {
    const wall = wallClock(clock, instant);
    return wall.day === validDay && wall.time === time;
  });
  if (matches.length !== 1) {
    throw new TaskBoardError(
      "This coverage time is skipped or repeated in the saved timezone."
    );
  }
  return { day: validDay, time, instant: matches[0] };
}
function* coverageShifts(plan) {
  if (plan.mode === "continuous") {
    yield { starts_at: plan.starts_at, ends_at: plan.ends_at };
    return;
  }
  const clock = coverageClock(plan.timezone);
  let day = plan.starts_on;
  while (true) {
    const start = Math.max(plan.starts_at, minuteOnDay(clock, day, "09:00").instant);
    const end = Math.min(plan.ends_at, minuteOnDay(clock, day, "17:00").instant);
    if (start < end) yield { starts_at: start, ends_at: end };
    if (day === plan.ends_on) return;
    day = new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);
  }
}
function planCoverage(input, now) {
  if (input.mode !== "business_hours" && input.mode !== "continuous") {
    throw new TaskBoardError("Choose 24/7 or 09:00\u201317:00 coverage.");
  }
  if (input.starts_now !== void 0 && typeof input.starts_now !== "boolean") {
    throw new TaskBoardError("Start now must be true or false.");
  }
  if (typeof input.date_range !== "boolean") {
    throw new TaskBoardError("Choose Single day or Date range.");
  }
  const clock = coverageClock(input.timezone);
  const end = minuteOnDay(clock, input.ends_on, input.ends_at_time);
  const nextMinute = Math.ceil((now + MINUTE) / MINUTE) * MINUTE;
  const start = input.starts_now ? { ...wallClock(clock, nextMinute), instant: nextMinute } : minuteOnDay(clock, input.starts_on, input.starts_at_time);
  if (start.instant <= now || start.instant >= end.instant || start.day > end.day) {
    throw new TaskBoardError("Coverage must start in the future and end after it starts.");
  }
  if (!input.date_range && start.day !== end.day) {
    throw new TaskBoardError("Choose Date range for coverage across multiple dates.");
  }
  const spanDays = (Date.parse(end.day) - Date.parse(start.day)) / DAY + 1;
  if (spanDays > MAX_COVERAGE_DAYS) {
    throw new TaskBoardError(`Coverage windows can span at most ${MAX_COVERAGE_DAYS} days.`);
  }
  const plan = {
    mode: input.mode,
    timezone: clock.resolvedOptions().timeZone,
    date_range: input.date_range,
    starts_on: start.day,
    ends_on: end.day,
    starts_at_time: start.time,
    ends_at_time: end.time,
    starts_at: start.instant,
    ends_at: end.instant
  };
  const first = coverageShifts(plan).next();
  if (first.done) throw new TaskBoardError("The window does not include an On-Call shift.");
  if (input.starts_now && first.value.starts_at !== start.instant) {
    throw new TaskBoardError("Start now needs to begin within the chosen On-Call hours.");
  }
  return { ...plan, first_shift: first.value };
}

// service/prompt-rendering.ts
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { join as join2 } from "node:path";
import { parseEnv } from "node:util";
var maxFileBytes = 64 * 1024;
var templateName = /^(?:architecture|prompt-[a-z0-9-]{1,80})\.md$/;
var workerBase = "prompt-worker.md";
var placeholder = /\{\{([A-Za-z_][A-Za-z0-9_.-]*)\}\}/g;
function entries(directory) {
  const info = lstatSync(directory, { throwIfNoEntry: false });
  if (!info) return [];
  if (!info.isDirectory()) throw new TaskBoardError("Use a local On-Call prompt directory.", 503);
  return readdirSync(directory, { withFileTypes: true });
}
function readInput(directory, name) {
  try {
    const path = join2(directory, name);
    if (lstatSync(path).isSymbolicLink()) throw new Error();
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.size > maxFileBytes) throw new Error();
      const content = readFileSync(fd);
      if (content.length > maxFileBytes) throw new Error();
      return content.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    throw new TaskBoardError(`Could not read ${name} as a local file of at most 64 KiB.`, 503);
  }
}
function removeOldFiles(directory, keep) {
  for (const file of entries(directory)) {
    if (templateName.test(file.name) && !file.isDirectory() && !keep.has(file.name))
      rmSync(join2(directory, file.name), { force: true });
  }
}
function renderPrompts(directory) {
  const source = join2(directory, "prompts");
  const output = join2(directory, "rendered-prompts");
  let staging;
  try {
    const inputs = entries(source);
    const names = inputs.map(({ name }) => name).filter((name) => name !== workerBase && templateName.test(name)).sort();
    if (!names.length) {
      removeOldFiles(output, /* @__PURE__ */ new Set());
      return null;
    }
    const values = inputs.some(({ name }) => name === ".env") ? parseEnv(readInput(source, ".env")) : {};
    const templates = new Map(names.map((name) => [name, readInput(source, name).trim()]));
    const base = names.some((name) => name.startsWith("prompt-worker-")) ? readInput(source, workerBase).trim() : "";
    const rendered = /* @__PURE__ */ new Map();
    for (const [name, template] of templates) {
      if (!template) throw new TaskBoardError(`Prompt ${name} is empty.`, 503);
      const worker = name.startsWith("prompt-worker-");
      if (worker && !base) throw new TaskBoardError(`Add ${workerBase} for ${name}.`, 503);
      const text = worker ? `${base}

${template}` : template;
      let bytes = Buffer.byteLength(text);
      const final = text.replaceAll(placeholder, (match, key) => {
        const value = Object.hasOwn(values, key) ? values[key] : void 0;
        if (value === void 0)
          throw new TaskBoardError(`Missing prompt key ${key} for ${name}.`, 503);
        bytes += Buffer.byteLength(value) - match.length;
        if (bytes > 2 * maxFileBytes)
          throw new TaskBoardError(`Rendered prompt ${name} is too large.`, 503);
        return value;
      });
      rendered.set(name, `${final}
`);
    }
    mkdirSync(output, { recursive: true, mode: 448 });
    entries(output);
    if (process.platform !== "win32") chmodSync(output, 448);
    staging = mkdtempSync(join2(directory, ".rendered-prompts-"));
    for (const [name, text] of rendered)
      writeFileSync(join2(staging, name), text, { mode: 384, flag: "wx" });
    for (const name of rendered.keys()) renameSync(join2(staging, name), join2(output, name));
    removeOldFiles(output, new Set(rendered.keys()));
    return { prompts_dir: output, files: [...rendered.keys()] };
  } catch (error) {
    try {
      removeOldFiles(output, /* @__PURE__ */ new Set());
    } catch {
      throw new TaskBoardError("Could not clear outdated On-Call prompt files.", 503);
    }
    if (error instanceof TaskBoardError) throw error;
    throw new TaskBoardError("Could not prepare the On-Call prompt files.", 503);
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true });
  }
}
function refreshPrompts(directory) {
  try {
    renderPrompts(directory);
  } catch (error) {
    console.warn(
      error instanceof TaskBoardError ? error.message : "Could not prepare On-Call prompts."
    );
  }
}

// service/coverage-launch.ts
var WIND_DOWN_GRACE_MS = 5 * 6e4;
var COMPLETE_SETTLE_MS = 1e4;
var coverageQueue = Promise.resolve();
function serialized(operation) {
  const run = coverageQueue.then(operation, operation);
  coverageQueue = run.then(
    () => void 0,
    () => void 0
  );
  return run;
}
async function configuredLauncher(directory) {
  let target;
  try {
    const raw = await readFile2(join3(directory, "coverage-launcher.json"), "utf8");
    target = coverageLauncherTarget(JSON.parse(raw));
  } catch (error) {
    if (error instanceof TaskBoardError) throw error;
    throw new TaskBoardError("The native coverage launcher is not configured.", 503);
  }
  const marker = "{{COCKPIT_PROMPTS_DIR}}";
  if (target.prompt.includes(marker)) {
    const prepared = renderPrompts(directory);
    if (!prepared) throw new TaskBoardError("No On-Call prompt templates are configured.", 503);
    target = coverageLauncherTarget({
      ...target,
      prompt: target.prompt.replaceAll(marker, () => prepared.prompts_dir)
    });
  } else {
    refreshPrompts(directory);
  }
  return { ...target, promptDigest: launcherPromptDigest(target.prompt) };
}
function createCoverage(board, directory, input) {
  return serialized(async () => {
    const id = input.id === void 0 ? randomUUID() : input.id;
    if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
      throw new TaskBoardError("A valid coverage reservation ID is required.");
    const plan = planCoverage(input, Date.now());
    const shifts = [...coverageShifts(plan)];
    board.assertNoCoverageOverlap(id, shifts);
    const target = await configuredLauncher(directory);
    const created = [];
    try {
      for (const [index, shift] of shifts.entries()) {
        const occurrence = index + 1;
        const name = coverageLauncherName(id, occurrence);
        const taskId = await createCoverageLauncher(directory, {
          ...target,
          name,
          startsAt: shift.starts_at
        });
        created.push({
          occurrence,
          starts_at: shift.starts_at,
          ends_at: shift.ends_at,
          launcher_name: name,
          native_task_id: taskId
        });
      }
      return board.saveCoverageWindow(id, plan, target, created);
    } catch (error) {
      let cleanupFailed = false;
      for (const entry of created) {
        try {
          await deleteCoverageLauncher(directory, target.projectId, entry.native_task_id);
        } catch {
          cleanupFailed = true;
        }
      }
      if (cleanupFailed) {
        throw new TaskBoardError(
          "Coverage was only partially scheduled and cleanup failed. Check OpenChamber Scheduled tasks.",
          503
        );
      }
      throw error;
    }
  });
}
function editCoverage(board, directory, id, input) {
  return serialized(async () => {
    const expectedRevision = requirePositiveInt(
      input.expected_revision,
      "A coverage revision is required."
    );
    if (input.starts_now === true)
      throw new TaskBoardError("Choose a scheduled start when editing coverage.");
    const saved = board.getCoverage(id);
    if (saved.cancelled_at !== null)
      throw new TaskBoardError("This coverage window is no longer editable.", 409);
    if (saved.revision !== expectedRevision)
      throw new TaskBoardError("Coverage settings changed. Refresh and try again.", 409);
    const now = Date.now();
    const plan = planCoverage(input, now);
    const requested = [...coverageShifts(plan)];
    board.assertNoCoverageOverlap(id, requested);
    const diff = planFutureLaunchers(saved.shifts, requested, now);
    const target = diff.create.length > 0 ? await configuredLauncher(directory) : void 0;
    if (diff.move.length > 0 && !target) refreshPrompts(directory);
    const removed = [];
    try {
      for (const shift of diff.remove) {
        if (shift.native_task_id)
          await deleteCoverageLauncher(directory, saved.project_id, shift.native_task_id);
        removed.push(shift.id);
      }
      const moved = [];
      for (const item of diff.move) {
        if (!item.shift.native_task_id) continue;
        validateLauncherStart(item.shift.starts_at);
        await moveCoverageLauncher(
          directory,
          saved.project_id,
          item.shift.native_task_id,
          item.starts_at
        );
        moved.push({ id: item.shift.id, starts_at: item.starts_at, ends_at: item.ends_at });
      }
      const created = [];
      let nextOccurrence = board.nextCoverageOccurrence(id);
      for (const shift of diff.create) {
        if (!target) break;
        const occurrence = nextOccurrence++;
        const name = coverageLauncherName(id, occurrence);
        const taskId = await createCoverageLauncher(directory, {
          ...target,
          name,
          startsAt: shift.starts_at
        });
        created.push({
          occurrence,
          starts_at: shift.starts_at,
          ends_at: shift.ends_at,
          launcher_name: name,
          native_task_id: taskId
        });
      }
      return board.commitCoverageEdit(id, expectedRevision, plan, {
        kept: diff.keep.map(({ shift, ends_at }) => ({ id: shift.id, ends_at })),
        moved,
        removed,
        created
      });
    } catch (error) {
      if (removed.length > 0) board.markShiftsDisabled(id, removed);
      throw error;
    }
  });
}
function endCoverageShift(board, directory, windowId, shiftId) {
  return serialized(async () => {
    const result = board.endActiveShift(windowId, shiftId);
    if (result.changed && result.lead_session_id) {
      await sendWindDownPrompt(directory, {
        sessionId: result.lead_session_id,
        projectId: result.project_id
      });
      if (result.wind_down_task_id) {
        await deleteCoverageLauncher(
          directory,
          result.project_id,
          result.wind_down_task_id
        ).catch(() => {
        });
      }
    }
    return result.reservation;
  });
}
function cancelCoverageWindow(board, directory, id, expectedRevision) {
  return serialized(async () => {
    const revision = requirePositiveInt(expectedRevision, "A coverage revision is required.");
    const saved = board.getCoverage(id);
    if (saved.cancelled_at !== null) return board.coverageReservation(id);
    if (saved.revision !== revision)
      throw new TaskBoardError("Coverage settings changed. Refresh and try again.", 409);
    const now = Date.now();
    const active = saved.shifts.find(
      (shift) => shift.disabled_at === null && shift.ended_at === null && shift.starts_at <= now && now < shift.ends_at
    );
    if (active) {
      const ended = board.endActiveShift(id, active.id);
      if (ended.changed && ended.lead_session_id) {
        await sendWindDownPrompt(directory, {
          sessionId: ended.lead_session_id,
          projectId: saved.project_id
        });
        if (ended.wind_down_task_id) {
          await deleteCoverageLauncher(
            directory,
            saved.project_id,
            ended.wind_down_task_id
          ).catch(() => {
          });
        }
      }
    }
    const future = saved.shifts.filter(
      (shift) => shift.disabled_at === null && shift.starts_at > now
    );
    const disabledIds = [];
    try {
      for (const shift of future) {
        if (shift.native_task_id) {
          await deleteCoverageLauncher(directory, saved.project_id, shift.native_task_id);
        }
        disabledIds.push(shift.id);
      }
    } catch (error) {
      if (disabledIds.length > 0) board.markShiftsDisabled(id, disabledIds);
      throw error;
    }
    return board.commitCoverageCancellation(id, revision, disabledIds);
  });
}
async function registerLead(board, directory, shiftId, caller, sessionControl) {
  const shift = board.leadCandidate(shiftId, caller);
  let registeredAt = shift.registered_at;
  if (registeredAt === null) {
    const taskId = shift.native_task_id;
    if (!taskId) throw new TaskBoardError("The shift launcher is not confirmed.", 409);
    registeredAt = board.registerCoverageLead(shift.shift_id, taskId, caller);
    for (const stale of board.staleActiveLeads(shift.shift_id, shift.starts_at)) {
      if (board.markStaleShiftWindDown(stale.shift_id)) {
        await sendWindDownPrompt(directory, {
          sessionId: stale.lead_session_id,
          projectId: stale.project_id
        });
        if (stale.wind_down_task_id) {
          await deleteCoverageLauncher(
            directory,
            stale.project_id,
            stale.wind_down_task_id
          ).catch(() => {
          });
        }
      }
    }
    const spawnerId = await readLauncherSessionId(directory, shift.project_id, taskId);
    if (spawnerId && spawnerId !== caller) {
      await sessionControl?.stop(spawnerId).catch(() => {
      });
    }
    const windDownTaskId = await createWindDownTask(directory, {
      projectId: shift.project_id,
      targetSessionId: caller,
      name: `On-Call wind-down \xB7 ${shift.shift_id}`,
      endsAt: shift.ends_at
    });
    if (windDownTaskId && !board.saveWindDownTaskId(shift.shift_id, windDownTaskId)) {
      await deleteCoverageLauncher(directory, shift.project_id, windDownTaskId).catch(
        () => {
        }
      );
    }
  }
  return { shift_id: shift.shift_id, lead_session_id: caller, registered_at: registeredAt };
}
async function completeLeadWindDown(board, directory, caller) {
  const completed = board.completeWindDown(caller);
  if (completed.wind_down_task_id) {
    await deleteCoverageLauncher(
      directory,
      completed.project_id,
      completed.wind_down_task_id
    ).catch(() => {
    });
  }
  return {
    shift_id: completed.shift_id,
    completed_at: completed.completed_at,
    message: "Wind-down recorded. End your turn now."
  };
}
async function removeWorkerAndStop(board, directory, sessionControl, caller, workerId) {
  const removed = board.removeFleetWorker(caller, workerId);
  const [stopped] = await Promise.all([
    sessionControl ? sessionControl.stop(removed.worker_session_id).then(
      (result) => !(result && typeof result === "object" && "stopped" in result && result.stopped === false)
    ).catch(() => false) : Promise.resolve(false),
    directory ? disableSessionSchedules(
      directory,
      removed.project_id,
      /* @__PURE__ */ new Set([removed.worker_session_id])
    ) : Promise.resolve()
  ]);
  return { worker_id: removed.worker_id, stopped };
}
async function sweepDueForceStops(board, directory, sessionControl, now = Date.now(), graceMs = WIND_DOWN_GRACE_MS, settleMs = COMPLETE_SETTLE_MS) {
  const pending = board.pendingForceStops(graceMs, settleMs);
  const stopped = [];
  for (const shift of pending) {
    if (shift.due_at > now) continue;
    const sessions = /* @__PURE__ */ new Set([
      shift.lead_session_id,
      ...board.workerSessionsForShift(shift.shift_id)
    ]);
    await disableSessionSchedules(directory, shift.project_id, sessions);
    for (const id of sessions) {
      await sessionControl?.stop(id).catch(() => {
      });
    }
    board.markSessionsStopped(shift.shift_id);
    stopped.push(shift.shift_id);
  }
  return stopped;
}

// service/reporting-address.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import {
  closeSync as closeSync2,
  constants as constants2,
  fstatSync as fstatSync2,
  openSync as openSync2,
  readFileSync as readFileSync2,
  renameSync as renameSync2,
  rmSync as rmSync2,
  writeFileSync as writeFileSync2
} from "node:fs";
import { join as join4 } from "node:path";
var MAX_ADDRESS_BYTES = 256;
function reportingFile(directory) {
  return join4(directory, "reporting.json");
}
function publishReportingAddress(file, port, token) {
  const temporary = `${file}.${randomUUID2()}`;
  try {
    writeFileSync2(temporary, JSON.stringify({ port, token, pid: process.pid }), {
      mode: 384,
      flag: "wx"
    });
    renameSync2(temporary, file);
  } finally {
    rmSync2(temporary, { force: true });
  }
}
function readReportingAddress(file) {
  const fd = openSync2(file, constants2.O_RDONLY | constants2.O_NOFOLLOW | constants2.O_NONBLOCK);
  try {
    const stat = fstatSync2(fd);
    if (!stat.isFile() || stat.size > MAX_ADDRESS_BYTES || process.getuid && (stat.uid !== process.getuid() || (stat.mode & 63) !== 0)) {
      throw new Error("Invalid reporting file.");
    }
    const data = JSON.parse(readFileSync2(fd, "utf8"));
    if (!data || typeof data !== "object") throw new Error("Invalid reporting address.");
    const { port, token, pid } = data;
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || typeof pid !== "number" || !Number.isInteger(pid) || pid < 1) {
      throw new Error("Invalid reporting address.");
    }
    process.kill(pid, 0);
    return { port, token };
  } finally {
    closeSync2(fd);
  }
}
function removeReportingAddress(file, token) {
  if (readReportingAddress(file).token === token) rmSync2(file, { force: true });
}

// service/task-board.ts
import { readFileSync as readFileSync3 } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// ticket-key.ts
function parseTicketId(value) {
  if (typeof value !== "string") return null;
  const match = /^CPK[:-]([1-9]\d*)$/i.exec(value.trim());
  const id = Number(match?.[1]);
  return Number.isSafeInteger(id) ? id : null;
}

// service/on-call-reports.ts
function reportBucket(value) {
  if (value === "attention" || value === "backlog") return value;
  throw new TaskBoardError("Choose an On-Call report bucket.");
}
function reportStatus(value) {
  if (value === "fyi" || value === "action_required") return value;
  throw new TaskBoardError("Choose FYI or Action required.");
}
function optionalObservationRef(value) {
  if (value === void 0 || value === null) return null;
  if (typeof value !== "string" || !value.trim() || value.length > 200 || [...value].some((character) => character.charCodeAt(0) < 32)) {
    throw new TaskBoardError("Observation identifiers must be text of 1 to 200 characters.");
  }
  return value.trim();
}
function parseReportObservation(input) {
  if (input === void 0) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TaskBoardError("Enter an observation with its time.");
  }
  const { observed_at, trigger_id, finding_key } = input;
  if (typeof observed_at !== "number" || !Number.isSafeInteger(observed_at) || observed_at < 0 || !Number.isFinite(new Date(observed_at).getTime())) {
    throw new TaskBoardError("Observation time must be UTC milliseconds.");
  }
  return {
    observed_at,
    trigger_id: optionalObservationRef(trigger_id),
    finding_key: optionalObservationRef(finding_key)
  };
}
function reportCard(row) {
  return {
    key: `CPK:${row.id}`,
    title: row.title,
    origin: row.origin,
    bucket: row.bucket,
    report_status: row.report_status,
    priority_rank: row.priority_rank,
    resolved: row.resolved === 1,
    approval_needed: row.approval_needed === 1,
    activity_at: row.activity_at
  };
}
function pageStart(cursor, revision, bucket) {
  if (cursor === void 0) return { rank: 0, id: 0 };
  const match = typeof cursor === "string" && /^(\d+):(attention|backlog):(\d+):(\d+)$/.exec(cursor);
  if (!match || Number(match[1]) !== revision || match[2] !== bucket) {
    throw new TaskBoardError("The On-Call list changed. Refresh before loading more.", 409);
  }
  const rank = Number(match[3]);
  const id = Number(match[4]);
  if (!Number.isSafeInteger(rank) || rank < 1 || !Number.isSafeInteger(id) || id < 1) {
    throw new TaskBoardError("The page cursor is invalid.");
  }
  return { rank, id };
}
function prepareOnCallReports(database) {
  const revision = database.prepare("SELECT on_call_revision FROM app_state WHERE id = 1");
  const bump = database.prepare(
    "UPDATE app_state SET on_call_revision = on_call_revision + 1 WHERE id = 1"
  );
  const columns = `
        tickets.id, tickets.title, tickets.origin, place.on_call_bucket AS bucket, place.report_status, place.priority_rank,
        place.sort_rank, tickets.resolved_at IS NOT NULL AS resolved,
        coalesce(tickets.observed_at, tickets.created_at) AS activity_at,
        EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = tickets.id AND pending_token IS NOT NULL) AS approval_needed
    `;
  const read = database.prepare(`
        SELECT ${columns}, tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.creator, tickets.created_at, tickets.observed_at, tickets.trigger_id, tickets.finding_key,
            place.archived_at IS NOT NULL AS archived
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.deleted_at IS NULL AND place.ticket_id = ?
    `);
  const page = database.prepare(`
        SELECT ${columns}
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.on_call_bucket = ? AND place.archived_at IS NULL AND place.deleted_at IS NULL
            AND (place.sort_rank, place.ticket_id) > (?, ?)
        ORDER BY place.sort_rank, place.ticket_id LIMIT ?
    `);
  const nextRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ?
    `);
  const count = database.prepare(`
        SELECT count(*) AS total FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ? AND archived_at IS NULL AND deleted_at IS NULL
    `);
  const insert = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, sort_rank, priority_rank, on_call_bucket, report_status)
        VALUES (?, 'on_call', ?, ?, 'backlog', ?)
    `);
  const update = database.prepare(`
        UPDATE ticket_placements
        SET on_call_bucket = ?, report_status = ?, sort_rank = ?, priority_rank = ?,
            archived_at = CASE WHEN ? THEN coalesce(archived_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END
        WHERE ticket_id = ? AND board = 'on_call'
    `);
  return {
    snapshot({
      bucket: value = "backlog",
      cursor,
      limit = 25
    }) {
      const bucket = reportBucket(value);
      if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new TaskBoardError("Choose a page size from 1 to 100.");
      }
      const version = revision.get()?.on_call_revision;
      const start = pageStart(cursor, version, bucket);
      const rows = page.all(bucket, start.rank, start.id, limit + 1);
      const last = rows[limit - 1];
      return {
        revision: version,
        bucket,
        tickets: rows.slice(0, limit).map(reportCard),
        total: count.get(bucket)?.total,
        next_cursor: rows.length > limit ? `${version}:${bucket}:${last.sort_rank}:${last.id}` : null
      };
    },
    require(id) {
      const report = read.get(id);
      if (!report) throw new TaskBoardError("On-Call report not found.", 404);
      return report;
    },
    place(id, status, priority) {
      insert.run(id, nextRank.get("backlog")?.rank, priority, status);
    },
    updatePlacement(id, previous, bucket, status, priority, archived) {
      const rank = previous.bucket === bucket ? previous.sort_rank : nextRank.get(bucket)?.rank;
      update.run(bucket, status, rank, priority, Number(archived), id);
    },
    bumpRevision: () => void bump.run()
  };
}

// service/sprint-store.ts
var DAY2 = 864e5;
var SPRINT_COLUMNS = "id, name, starts_on, ends_on, timezone, row_version";
function sprintFields(input) {
  const { name, timezone } = input;
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed || trimmed.length > 60 || typeof name === "string" && name.includes("\0")) {
    throw new TaskBoardError("Enter a sprint name between 1 and 60 characters.");
  }
  const startsOn = parseCalendarDate(
    input.starts_on,
    "Enter dates as YYYY-MM-DD.",
    "Choose a valid calendar date."
  );
  const endsOn = parseCalendarDate(
    input.ends_on,
    "Enter dates as YYYY-MM-DD.",
    "Choose a valid calendar date."
  );
  if (endsOn < startsOn)
    throw new TaskBoardError("The sprint must end on or after its start date.");
  const zone = timezoneFormatter(timezone, "Choose a valid sprint timezone.").resolvedOptions().timeZone;
  return { name: trimmed, starts_on: startsOn, ends_on: endsOn, timezone: zone };
}
function activeSprints(sprints, now) {
  const dates = /* @__PURE__ */ new Map();
  const active = [];
  for (const sprint of sprints) {
    let today = dates.get(sprint.timezone);
    if (today === void 0) {
      const parts = Object.fromEntries(
        timezoneFormatter(sprint.timezone, "Choose a valid sprint timezone.").formatToParts(now).map(({ type, value }) => [type, value])
      );
      today = `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
      dates.set(sprint.timezone, today);
    }
    if (sprint.starts_on <= today && today <= sprint.ends_on) {
      const start = Date.parse(sprint.starts_on);
      active.push({
        id: sprint.id,
        day: (Date.parse(today) - start) / DAY2 + 1,
        length: (Date.parse(sprint.ends_on) - start) / DAY2 + 1
      });
    }
  }
  return active;
}
function prepareSprintStore(database) {
  const readAll = database.prepare(
    `SELECT ${SPRINT_COLUMNS} FROM sprints ORDER BY starts_on DESC, id DESC`
  );
  const readOne = database.prepare(`SELECT ${SPRINT_COLUMNS} FROM sprints WHERE id = ?`);
  const readTicketSprints = database.prepare(`
        SELECT sprints.id, sprints.name, sprints.starts_on, sprints.ends_on, sprints.timezone, sprints.row_version
        FROM sprint_memberships AS membership JOIN sprints ON sprints.id = membership.sprint_id
        WHERE membership.ticket_id = ?
        ORDER BY sprints.starts_on DESC, sprints.id DESC
    `);
  const readMemberships = database.prepare(
    "SELECT ticket_id, sprint_id FROM sprint_memberships ORDER BY ticket_id, sprint_id"
  );
  const insert = database.prepare(`
        INSERT INTO sprints(name, starts_on, ends_on, timezone) VALUES (?, ?, ?, ?)
        RETURNING ${SPRINT_COLUMNS}
    `);
  const edit = database.prepare(`
        UPDATE sprints
        SET name = ?, starts_on = ?, ends_on = ?, timezone = ?, row_version = row_version + 1
        WHERE id = ?
        RETURNING ${SPRINT_COLUMNS}
    `);
  const assign = database.prepare(`
        INSERT INTO sprint_memberships(ticket_id, sprint_id) VALUES (?, ?)
        ON CONFLICT(ticket_id, sprint_id) DO NOTHING
    `);
  const remove = database.prepare(
    "DELETE FROM sprint_memberships WHERE ticket_id = ? AND sprint_id = ?"
  );
  function requireSprint(id) {
    const sprintId = requirePositiveInt(id, "Choose a sprint from the Task board.");
    const row = readOne.get(sprintId);
    if (!row) throw new TaskBoardError("Sprint not found.", 404);
    return { ...row };
  }
  return {
    all: () => readAll.all().map((row) => ({ ...row })),
    require: requireSprint,
    forTicket: (id) => readTicketSprints.all(id).map((row) => ({ ...row })),
    membershipIds() {
      const memberships = /* @__PURE__ */ new Map();
      for (const row of readMemberships.all()) {
        const ticketId2 = row.ticket_id;
        const sprintId = row.sprint_id;
        const existing = memberships.get(ticketId2);
        if (existing) existing.push(sprintId);
        else memberships.set(ticketId2, [sprintId]);
      }
      return memberships;
    },
    create(input) {
      const { name, starts_on, ends_on, timezone } = sprintFields(input);
      const row = insert.get(name, starts_on, ends_on, timezone);
      if (!row) throw new Error("The database did not return the new sprint.");
      return { ...row };
    },
    update(id, input) {
      const previous = requireSprint(id);
      if (!Number.isSafeInteger(input.expected_row_version)) {
        throw new TaskBoardError("A sprint revision is required.");
      }
      if (input.expected_row_version !== previous.row_version) {
        throw new TaskBoardError(
          "This sprint changed. Refresh the board before editing it again.",
          409
        );
      }
      const { name, starts_on, ends_on, timezone } = sprintFields(input);
      const row = edit.get(name, starts_on, ends_on, timezone, previous.id);
      if (!row) throw new Error("The database did not return the updated sprint.");
      return { ...row };
    },
    assign(ticketId2, sprintId) {
      return assign.run(ticketId2, requireSprint(sprintId).id).changes === 1;
    },
    clear(ticketId2, sprintId) {
      return remove.run(ticketId2, requireSprint(sprintId).id).changes === 1;
    }
  };
}

// service/tag-store.ts
function tagInputs(input) {
  if (!Array.isArray(input) || input.length > 12) {
    throw new TaskBoardError("Use at most 12 tags per ticket.");
  }
  const names = /* @__PURE__ */ new Map();
  for (const value of input) {
    const label = typeof value === "string" ? value.trim().normalize("NFC") : "";
    if (!label || label.length > 40 || label.includes("\0")) {
      throw new TaskBoardError("Use a tag name between 1 and 40 characters.");
    }
    const normalized = label.toLowerCase();
    if (!names.has(normalized)) names.set(normalized, label);
  }
  return names;
}
function tagRow(row) {
  return { id: row.id, name: row.name };
}
function prepareTagStore(database) {
  const readTicketTags = database.prepare(`
        SELECT tags.id, tags.name, tags.normalized_name
        FROM ticket_tags AS link JOIN tags ON tags.id = link.tag_id
        WHERE link.ticket_id = ? ORDER BY tags.normalized_name
    `);
  const readBoardTags = database.prepare(`
        SELECT tags.id, tags.name, link.ticket_id
        FROM ticket_tags AS link
        JOIN tags ON tags.id = link.tag_id
        JOIN ticket_placements AS placement ON placement.ticket_id = link.ticket_id
        WHERE placement.board = 'task' AND placement.deleted_at IS NULL
        ORDER BY tags.normalized_name, tags.id
    `);
  const readLabel = database.prepare("SELECT id FROM tags WHERE normalized_name = ?");
  const insertLabel = database.prepare(
    "INSERT INTO tags(name, normalized_name) VALUES (?, ?) RETURNING id"
  );
  const attach = database.prepare("INSERT INTO ticket_tags(ticket_id, tag_id) VALUES (?, ?)");
  const detach = database.prepare("DELETE FROM ticket_tags WHERE ticket_id = ? AND tag_id = ?");
  return {
    forTicket: (id) => readTicketTags.all(id).map(tagRow),
    forTaskBoard() {
      const labels = /* @__PURE__ */ new Map();
      const byTicket = /* @__PURE__ */ new Map();
      for (const row of readBoardTags.all()) {
        const tag = tagRow(row);
        const id = row.ticket_id;
        labels.set(tag.id, tag);
        const attached = byTicket.get(id);
        if (attached) attached.push(tag);
        else byTicket.set(id, [tag]);
      }
      return { labels: [...labels.values()], byTicket };
    },
    replace(id, input) {
      const next = tagInputs(input);
      const prior = readTicketTags.all(id);
      let changed = false;
      for (const row of prior) {
        if (!next.delete(row.normalized_name)) {
          detach.run(id, row.id);
          changed = true;
        }
      }
      for (const [normalized, label] of next) {
        const row = readLabel.get(normalized) ?? insertLabel.get(label, normalized);
        if (!row) throw new Error("The database did not return the tag.");
        attach.run(id, row.id);
        changed = true;
      }
      return changed;
    }
  };
}

// service/ticket-comments.ts
import { randomUUID as randomUUID3 } from "node:crypto";
function commentBody(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 8e3 || value.includes("\0")) {
    throw new TaskBoardError("Enter a comment of 1 to 8,000 characters.");
  }
  return value;
}
function commentRow(row) {
  return {
    id: row.id,
    author: row.author,
    body_md: row.body_md,
    pending_body_md: row.pending_body_md,
    pending_token: row.pending_token,
    approved_by: row.approved_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}
function changedDraft(row) {
  if (!row) throw new Error("SQLite did not return the comment draft.");
  return { changed: true, comment: commentRow(row) };
}
function publishedComments(comments) {
  return comments.filter(({ body_md }) => body_md !== null).map(({ pending_body_md: _draft, pending_token: _token, ...comment }) => comment);
}
function prepareTicketComments(database) {
  const all = database.prepare("SELECT * FROM ticket_comments WHERE ticket_id = ? ORDER BY id");
  const find = database.prepare("SELECT * FROM ticket_comments WHERE ticket_id = ? AND id = ?");
  const post = database.prepare(`
        INSERT INTO ticket_comments (ticket_id, author, body_md) VALUES (?, 'human', ?)
    `);
  const edit = database.prepare("UPDATE ticket_comments SET body_md = ? WHERE id = ?");
  const insertDraft = database.prepare(`
        INSERT INTO ticket_comments (ticket_id, author, pending_body_md, pending_token)
        VALUES (?, ?, ?, ?) RETURNING *
    `);
  const replaceDraft = database.prepare(`
        UPDATE ticket_comments SET pending_body_md = ?, pending_token = ? WHERE id = ? RETURNING *
    `);
  const approve = database.prepare(`
        UPDATE ticket_comments
        SET body_md = pending_body_md, pending_body_md = NULL, pending_token = NULL, approved_by = 'human'
        WHERE id = ?
    `);
  const discard = database.prepare(`
        UPDATE ticket_comments SET pending_body_md = NULL, pending_token = NULL WHERE id = ?
    `);
  const remove = database.prepare("DELETE FROM ticket_comments WHERE id = ?");
  function requireComment(ticket, id) {
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
      throw new TaskBoardError("Choose a comment.");
    }
    const row = find.get(ticket, id);
    if (!row) throw new TaskBoardError("Comment not found.", 404);
    return commentRow(row);
  }
  function dismissPending(comment) {
    if (comment.body_md === null) remove.run(comment.id);
    else discard.run(comment.id);
  }
  return {
    forTicket: (ticket) => all.all(ticket).map(commentRow),
    draft(ticket, author, input) {
      if (!isSessionId(author)) {
        throw new TaskBoardError("A known agent chat is required.", 403);
      }
      const body = commentBody(input.body_md);
      const id = input.comment_id;
      if (id === void 0) {
        return changedDraft(insertDraft.get(ticket, author, body, randomUUID3()));
      }
      const previous = requireComment(ticket, id);
      if (previous.author !== author) {
        throw new TaskBoardError(
          "Agents can only draft changes to their own comments.",
          403
        );
      }
      if (previous.pending_body_md === body || previous.pending_body_md === null && previous.body_md === body) {
        return { changed: false, comment: previous };
      }
      return changedDraft(replaceDraft.get(body, randomUUID3(), previous.id));
    },
    humanAction(ticket, input) {
      if (input.action === "post") {
        post.run(ticket, commentBody(input.body_md));
        return true;
      }
      const comment = requireComment(ticket, input.comment_id);
      if (input.action === "edit") {
        if (comment.author !== "human") {
          throw new TaskBoardError("Only your own comments can be edited directly.", 403);
        }
        if (input.expected_body_md !== comment.body_md) {
          throw new TaskBoardError("This comment changed since it was opened.", 409);
        }
        const body = commentBody(input.body_md);
        if (body === comment.body_md) return false;
        edit.run(body, comment.id);
        return true;
      }
      if (input.action !== "approve" && input.action !== "decline" && input.action !== "rewrite") {
        throw new TaskBoardError("Choose a comment action.");
      }
      if (!comment.pending_token || input.pending_token !== comment.pending_token) {
        throw new TaskBoardError(
          "The pending draft has changed. Load the current draft.",
          409
        );
      }
      if (input.action === "approve") approve.run(comment.id);
      else if (input.action === "decline") dismissPending(comment);
      else {
        post.run(ticket, commentBody(input.body_md));
        dismissPending(comment);
      }
      return true;
    }
  };
}

// contracts.ts
var SOURCE_LABELS = {
  jira: "Jira",
  pr: "Pull request",
  confluence: "Confluence"
};
var MAX_TICKET_SOURCES = 12;
var RELATION_LABELS = {
  related: "Related to",
  blocks: "Blocks",
  blocked_by: "Blocked by",
  parent: "Parent",
  subtask: "Subtask"
};
var MAX_TICKET_LINKS = 12;

// service/ticket-links.ts
var storedKinds = {
  related: "related",
  blocks: "blocks",
  blocked_by: "blocks",
  parent: "parent",
  subtask: "parent"
};
function otherEnd(link, id) {
  return link.from_ticket === id ? link.to_ticket : link.from_ticket;
}
function identity({ from_ticket, to_ticket, kind }) {
  return `${from_ticket}:${to_ticket}:${kind}`;
}
function prepareTicketLinks(database) {
  const read = database.prepare(`
        SELECT link.from_ticket, link.to_ticket, link.kind, peer.title
        FROM ticket_links AS link
        JOIN tickets AS peer ON peer.id = CASE
            WHEN link.from_ticket = ? THEN link.to_ticket ELSE link.from_ticket END
        JOIN ticket_placements AS peer_place ON peer_place.ticket_id = peer.id
        WHERE (link.from_ticket = ? OR link.to_ticket = ?) AND peer_place.deleted_at IS NULL
        ORDER BY peer.id, link.kind, link.from_ticket
    `);
  const findTicket = database.prepare(`
        SELECT ticket_id AS id FROM ticket_placements WHERE ticket_id = ? AND deleted_at IS NULL
    `);
  const countLinks = database.prepare(`
        SELECT count(*) AS total FROM ticket_links AS link
        JOIN ticket_placements AS peer ON peer.ticket_id = CASE
            WHEN link.from_ticket = ? THEN link.to_ticket ELSE link.from_ticket END
        WHERE (link.from_ticket = ? OR link.to_ticket = ?) AND peer.deleted_at IS NULL
    `);
  const insert = database.prepare(`
        INSERT INTO ticket_links(from_ticket, to_ticket, kind) VALUES (?, ?, ?)
    `);
  const remove = database.prepare(`
        DELETE FROM ticket_links WHERE from_ticket = ? AND to_ticket = ? AND kind = ?
    `);
  function parseLinks(id, input) {
    if (!Array.isArray(input) || input.length > MAX_TICKET_LINKS) {
      throw new TaskBoardError(`Use at most ${MAX_TICKET_LINKS} relationships per ticket.`);
    }
    const links = /* @__PURE__ */ new Map();
    for (const value of input) {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TaskBoardError("Each relationship needs a ticket key and type.");
      }
      const { key, kind } = value;
      if (typeof kind !== "string" || !Object.hasOwn(RELATION_LABELS, kind)) {
        throw new TaskBoardError("Choose a relationship type.");
      }
      const other = parseTicketId(key);
      if (other === null) throw new TaskBoardError("Enter a ticket key such as CPK:42.");
      if (other === id) throw new TaskBoardError("A ticket cannot be linked to itself.");
      if (!findTicket.get(other)) throw new TaskBoardError("Linked ticket not found.", 404);
      const forward = kind === "related" ? id < other : kind === "blocks" || kind === "subtask";
      const link = {
        from_ticket: forward ? id : other,
        to_ticket: forward ? other : id,
        kind: storedKinds[kind]
      };
      links.set(identity(link), link);
    }
    return links;
  }
  function all(id) {
    return read.all(id, id, id).map((row) => ({
      from_ticket: row.from_ticket,
      to_ticket: row.to_ticket,
      kind: row.kind,
      title: row.title
    }));
  }
  return {
    forTicket(id) {
      return all(id).map((link) => {
        const forward = link.from_ticket === id;
        let kind = "related";
        if (link.kind === "blocks") kind = forward ? "blocks" : "blocked_by";
        if (link.kind === "parent") kind = forward ? "subtask" : "parent";
        return { kind, key: `CPK:${otherEnd(link, id)}`, title: link.title };
      });
    },
    replace(id, input) {
      const next = parseLinks(id, input);
      const affected = /* @__PURE__ */ new Set();
      for (const link of all(id)) {
        if (!next.delete(identity(link))) {
          remove.run(link.from_ticket, link.to_ticket, link.kind);
          affected.add(otherEnd(link, id));
        }
      }
      for (const link of next.values()) {
        insert.run(link.from_ticket, link.to_ticket, link.kind);
        const other = otherEnd(link, id);
        if (countLinks.get(other, other, other)?.total > MAX_TICKET_LINKS) {
          throw new TaskBoardError(
            `CPK:${other} already has ${MAX_TICKET_LINKS} relationships.`
          );
        }
        affected.add(other);
      }
      return affected;
    }
  };
}

// source-url.ts
function knownPath({ hostname, pathname }, kind) {
  const jiraIssue = kind === "jira" && /\/browse\/[A-Z][A-Z0-9_]*-\d+\/?$/i.test(pathname);
  const pullRequest = kind === "pr" && (hostname === "github.com" && /^\/[^/]+\/[^/]+\/pull\/\d+\/?$/.test(pathname) || /\/-\/merge_requests\/\d+\/?$/.test(pathname) || hostname === "bitbucket.org" && /^\/[^/]+\/[^/]+\/pull-requests\/\d+\/?$/.test(pathname));
  if (jiraIssue || pullRequest) return pathname.replace(/\/$/, "");
  if (kind === "confluence") {
    return pathname.match(/^(.*\/wiki\/spaces\/[^/]+\/pages\/\d+)(?:\/[^/]*)?\/?$/)?.[1] ?? null;
  }
  return null;
}
function normalizeSourceUrl(value, kind) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^https?:\/\//i.test(text) || text.length > 2048 || text.includes("\\")) return null;
  for (const character of text) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return null;
  }
  const url = URL.parse(text);
  if (!url || url.username || url.password) return null;
  const pathname = knownPath(url, kind);
  if (pathname) {
    url.pathname = pathname;
    url.search = url.search.slice(1).split("&").filter((part) => !part.startsWith("utm_")).join("&");
  }
  return url.href.length <= 2048 ? url.href : null;
}

// service/ticket-sources.ts
function optionalText(value, limit, field) {
  if (value == null) return null;
  if (typeof value !== "string" || value.trim().length > limit || value.includes("\0")) {
    throw new TaskBoardError(`Use at most ${limit} characters for a link's ${field}.`);
  }
  return value.trim() || null;
}
function parseSources(input) {
  if (!Array.isArray(input) || input.length > MAX_TICKET_SOURCES) {
    throw new TaskBoardError(`Use at most ${MAX_TICKET_SOURCES} linked work items per ticket.`);
  }
  const sources = /* @__PURE__ */ new Map();
  for (const value of input) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TaskBoardError("Each linked work item must be a link.");
    }
    const { kind, url, title, context } = value;
    if (typeof kind !== "string" || !Object.hasOwn(SOURCE_LABELS, kind)) {
      throw new TaskBoardError("Choose Jira, Pull request, or Confluence for each link.");
    }
    const sourceKind = kind;
    const normalized = normalizeSourceUrl(url, sourceKind);
    if (!normalized) {
      throw new TaskBoardError(
        "Enter an HTTP or HTTPS URL without credentials (at most 2,048 characters)."
      );
    }
    sources.set(normalized, {
      kind: sourceKind,
      url: normalized,
      title: optionalText(title, 200, "title"),
      context: optionalText(context, 160, "context")
    });
  }
  return sources;
}
function prepareTicketSources(database) {
  const read = database.prepare(`
        SELECT kind, url, title, context FROM ticket_sources WHERE ticket_id = ? ORDER BY id
    `);
  const remove = database.prepare("DELETE FROM ticket_sources WHERE ticket_id = ? AND url = ?");
  const save = database.prepare(`
        INSERT INTO ticket_sources(ticket_id, kind, url, title, context) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(ticket_id, url) DO UPDATE
        SET kind = excluded.kind, title = excluded.title, context = excluded.context
        WHERE kind IS NOT excluded.kind OR title IS NOT excluded.title OR context IS NOT excluded.context
    `);
  return {
    forTicket: (ticketId2) => read.all(ticketId2).map((row) => ({ ...row })),
    replace(ticketId2, input) {
      const sources = parseSources(input);
      let changed = false;
      for (const { url } of read.all(ticketId2)) {
        if (!sources.has(url)) {
          remove.run(ticketId2, url);
          changed = true;
        }
      }
      for (const { kind, url, title, context } of sources.values()) {
        if (save.run(ticketId2, kind, url, title, context).changes > 0) changed = true;
      }
      return changed;
    }
  };
}

// service/task-board.ts
function transact(database, begin, operation) {
  database.exec(begin);
  try {
    const result = operation();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    if (database.isTransaction) database.exec("ROLLBACK");
    throw error;
  }
}
function ticketId(key) {
  const id = parseTicketId(key);
  if (id === null) throw new TaskBoardError("Enter a ticket key such as CPK:42.");
  return id;
}
function requiredText(value, max, message) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed || trimmed.length > max || typeof value === "string" && value.includes("\0")) {
    throw new TaskBoardError(message);
  }
  return trimmed;
}
function ticketTitle(value) {
  return requiredText(value, 200, "Enter a title between 1 and 200 characters.");
}
function ticketNotes(value) {
  if (typeof value !== "string" || value.length > 8e3) {
    throw new TaskBoardError("Notes must be text of at most 8,000 characters.");
  }
  return value;
}
function priorityRank(value) {
  if (value === null || value === 1 || value === 2 || value === 3) return value;
  throw new TaskBoardError("Choose Low, Medium, High, or no priority.");
}
function taskCard({
  key,
  title,
  lane_id,
  resolved,
  priority_rank,
  approval_needed
}, tags) {
  return {
    key,
    title,
    lane_id,
    resolved: resolved === 1,
    tags,
    priority_rank,
    approval_needed: approval_needed === 1
  };
}
function changedFieldNames(prior, values) {
  return Object.entries(values).filter(([name, value]) => prior[name] !== value).map(([name]) => name);
}
function requiredRow(row) {
  if (!row) throw new Error("SQLite query did not return the expected row.");
  return row;
}
function openTaskBoard(path, { now = () => /* @__PURE__ */ new Date() } = {}) {
  const database = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5e3 });
  const read = (operation) => transact(database, "BEGIN", operation);
  const write = (operation) => transact(database, "BEGIN IMMEDIATE", operation);
  try {
    database.exec("PRAGMA journal_mode = WAL");
    write(() => {
      const initialized = database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'app_state'").get();
      if (!initialized)
        database.exec(readFileSync3(new URL("schema.sql", import.meta.url), "utf8"));
    });
  } catch (error) {
    database.close();
    throw error;
  }
  const sprints = prepareSprintStore(database);
  const tags = prepareTagStore(database);
  const sources = prepareTicketSources(database);
  const links = prepareTicketLinks(database);
  const comments = prepareTicketComments(database);
  const reports = prepareOnCallReports(database);
  const nowMilliseconds = () => now().getTime();
  const coverage = prepareCoverageStore(database, write, nowMilliseconds);
  const coverageFleet = prepareCoverageFleet(database, write, nowMilliseconds);
  const awaitingApproval = `EXISTS (
        SELECT 1 FROM ticket_comments WHERE ticket_id = tickets.id AND pending_token IS NOT NULL
    ) AS approval_needed`;
  const publishedComments2 = `(
        SELECT count(*) FROM ticket_comments WHERE ticket_id = tickets.id AND body_md IS NOT NULL
    ) AS comment_count`;
  const cardColumns = `
        tickets.id, 'CPK:' || tickets.id AS key, tickets.title, tickets.origin, placement.lane_id,
        placement.priority_rank, tickets.resolved_at IS NOT NULL AS resolved,
        ${awaitingApproval}, ${publishedComments2},
        CASE WHEN EXISTS (SELECT 1 FROM ticket_sessions WHERE ticket_id = tickets.id)
            THEN 'available' END AS chat_availability,
        (
            SELECT 'CPK:' || link.from_ticket FROM ticket_links AS link
            JOIN ticket_placements AS blocker ON blocker.ticket_id = link.from_ticket
            WHERE link.to_ticket = tickets.id AND link.kind = 'blocks' AND blocker.deleted_at IS NULL
            ORDER BY link.from_ticket LIMIT 1
        ) AS blocked_by
    `;
  const readRevision = database.prepare(
    "SELECT task_board_revision AS revision FROM app_state WHERE id = 1"
  );
  const readLanes = database.prepare("SELECT id, name FROM task_board_lanes ORDER BY position");
  const readTickets = database.prepare(`
        SELECT ${cardColumns}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NULL AND placement.deleted_at IS NULL
        ORDER BY placement.lane_id, placement.sort_rank, placement.ticket_id
    `);
  const readArchived = database.prepare(`
        SELECT ${cardColumns}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NOT NULL AND placement.deleted_at IS NULL
        ORDER BY placement.archived_at DESC, placement.ticket_id DESC
    `);
  const readTicket2 = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, tickets.origin, placement.lane_id, placement.sort_rank, placement.priority_rank,
            tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.resolved_at IS NOT NULL AS resolved,
            placement.archived_at IS NOT NULL AS archived, ${awaitingApproval}, ${publishedComments2}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.deleted_at IS NULL AND placement.ticket_id = ?
    `);
  const readActivity = database.prepare(`
        SELECT id, kind, created_at, changed_fields FROM ticket_events
        WHERE ticket_id = ? ORDER BY id DESC LIMIT 50
    `);
  const readSessions = database.prepare(`
        SELECT session_ref, created_at FROM ticket_sessions
        WHERE ticket_id = ? ORDER BY created_at, session_ref
    `);
  const attachSession = database.prepare(`
        INSERT INTO ticket_sessions (ticket_id, session_ref) VALUES (?, ?)
        ON CONFLICT (ticket_id, session_ref) DO NOTHING
    `);
  const findLane = database.prepare("SELECT id FROM task_board_lanes WHERE id = ?");
  const nextLaneRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'task' AND lane_id = ?
    `);
  const insertTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md)
        VALUES (?, ?, ?, ?) RETURNING id, row_version
    `);
  const insertReportTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md, observed_at, trigger_id, finding_key)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id
    `);
  const insertPlacement = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank, priority_rank)
        VALUES (?, 'task', ?, ?, ?)
    `);
  const softDeletePlacement = database.prepare(`
        UPDATE ticket_placements
        SET deleted_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
        WHERE ticket_id = ? AND board = 'task' AND deleted_at IS NULL
    `);
  const bumpLinkedPeers = database.prepare(`
        UPDATE tickets
        SET row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id IN (
            SELECT CASE WHEN from_ticket = ? THEN to_ticket ELSE from_ticket END
            FROM ticket_links WHERE from_ticket = ? OR to_ticket = ?
        )
    `);
  const writeEvent = database.prepare(`
        INSERT INTO ticket_events (ticket_id, kind, changed_fields) VALUES (?, ?, ?)
    `);
  const bumpRevision = database.prepare(
    "UPDATE app_state SET task_board_revision = task_board_revision + 1 WHERE id = 1"
  );
  const updateContent = database.prepare(`
        UPDATE tickets
        SET title = ?, body_md = ?,
            resolved_at = CASE WHEN ? THEN coalesce(resolved_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END,
            row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id = ?
    `);
  const updatePlacement = database.prepare(`
        UPDATE ticket_placements
        SET lane_id = ?, sort_rank = ?, priority_rank = ?,
            archived_at = CASE WHEN ? THEN coalesce(archived_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END
        WHERE ticket_id = ?
    `);
  const updateLane = database.prepare(
    "UPDATE task_board_lanes SET name = ? WHERE id = ? AND name <> ?"
  );
  const bumpLinkedTicket = database.prepare(`
        UPDATE tickets SET row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id = ?
    `);
  const bumpDetail = database.prepare(
    "UPDATE tickets SET detail_revision = detail_revision + 1 WHERE id = ?"
  );
  function insertEvent(id, kind, fields) {
    writeEvent.run(id, kind, JSON.stringify(fields));
  }
  function replaceLinks(id, requested) {
    const affected = links.replace(id, requested);
    for (const other of affected) {
      bumpLinkedTicket.run(other);
      insertEvent(other, "edited", ["links"]);
    }
    return affected.size > 0;
  }
  function requireTask(id) {
    const ticket = readTicket2.get(id);
    if (!ticket) throw new TaskBoardError("Task ticket not found.", 404);
    return ticket;
  }
  function commentSnapshot(id, ticket) {
    return {
      detail_revision: ticket.detail_revision,
      comments: comments.forTicket(id)
    };
  }
  function commentTicket(id, board) {
    return board === "task" ? requireTask(id) : reports.require(id);
  }
  function noteCommentChange(id, prior, board) {
    bumpDetail.run(id);
    const current = commentTicket(id, board);
    const approvalChanged = current.approval_needed !== prior.approval_needed;
    if (board === "task" && (approvalChanged || current.comment_count !== prior.comment_count))
      bumpRevision.run();
    if (board === "on_call" && approvalChanged) reports.bumpRevision();
    return current;
  }
  function sessionsForTicket(id) {
    return readSessions.all(id).map(({ session_ref, created_at }) => ({
      session_ref,
      availability: "available",
      linked_at: created_at
    }));
  }
  function activity(id) {
    return readActivity.all(id).map((event) => ({
      id: event.id,
      kind: event.kind,
      created_at: event.created_at,
      changed_fields: JSON.parse(event.changed_fields)
    }));
  }
  function sharedDetail(id, row) {
    return {
      body_md: row.body_md,
      row_version: row.row_version,
      archived: row.archived === 1,
      sources: sources.forTicket(id),
      links: links.forTicket(id),
      sessions: sessionsForTicket(id),
      ...commentSnapshot(id, row),
      activity: activity(id)
    };
  }
  function reportDetail(id, report = reports.require(id)) {
    return {
      ...reportCard(report),
      ...sharedDetail(id, report),
      creator: report.creator,
      created_at: report.created_at,
      observation: report.observed_at === null ? null : {
        observed_at: report.observed_at,
        trigger_id: report.trigger_id,
        finding_key: report.finding_key
      }
    };
  }
  function detail(id, ticket = requireTask(id)) {
    return {
      ...taskCard(ticket, tags.forTicket(id)),
      ...sharedDetail(id, ticket),
      origin: ticket.origin,
      sprints: sprints.forTicket(id)
    };
  }
  function lane(value) {
    if (typeof value !== "string" || !findLane.get(value)) {
      throw new TaskBoardError("Choose a Task board lane.");
    }
    return value;
  }
  return {
    ...coverage,
    ...coverageFleet,
    fleetSnapshot: () => read(coverageFleet.fleetSnapshot),
    coverageDisplay: () => read(coverage.coverageDisplay),
    coverageSetup: () => read(coverage.coverageSetup),
    onCallSnapshot: (input = {}) => read(() => reports.snapshot(input)),
    createReport(input, actor = "human") {
      const title = ticketTitle(input.title);
      const notes = ticketNotes(input.body_md === void 0 ? "" : input.body_md);
      const status = reportStatus(input.report_status);
      const priority = priorityRank(
        input.priority_rank === void 0 ? null : input.priority_rank
      );
      const observation = parseReportObservation(input.observation);
      return write(() => {
        if (actor !== "human" && coverage.isCallerWindDownCompleted(actor)) {
          throw new TaskBoardError(
            "SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.",
            409
          );
        }
        const { id } = requiredRow(
          insertReportTicket.get(
            actor === "human" ? "manual" : "on_call",
            actor,
            title,
            notes,
            observation?.observed_at ?? null,
            observation?.trigger_id ?? null,
            observation?.finding_key ?? null
          )
        );
        reports.place(id, status, priority);
        if (input.sources !== void 0) sources.replace(id, input.sources);
        insertEvent(id, "created", []);
        reports.bumpRevision();
        return reportDetail(id);
      });
    },
    getReport(key) {
      const id = ticketId(key);
      return read(() => reportDetail(id));
    },
    updateReport(key, changes, actor = "human") {
      const id = ticketId(key);
      return write(() => {
        if (actor !== "human" && coverage.isCallerWindDownCompleted(actor)) {
          throw new TaskBoardError(
            "SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.",
            409
          );
        }
        const prior = reports.require(id);
        if (!Number.isSafeInteger(changes.expected_detail_revision)) {
          throw new TaskBoardError("A report revision is required.");
        }
        if (changes.expected_detail_revision !== prior.detail_revision) {
          throw new TaskBoardError(
            "This report changed since it was opened. Check the latest version.",
            409
          );
        }
        const title = changes.title === void 0 ? prior.title : ticketTitle(changes.title);
        const notes = changes.body_md === void 0 ? prior.body_md : ticketNotes(changes.body_md);
        const bucket = reportBucket(
          changes.bucket === void 0 ? prior.bucket : changes.bucket
        );
        const status = reportStatus(
          changes.report_status === void 0 ? prior.report_status : changes.report_status
        );
        const priority = priorityRank(
          changes.priority_rank === void 0 ? prior.priority_rank : changes.priority_rank
        );
        const resolved = changes.resolved === void 0 ? prior.resolved === 1 : changes.resolved;
        const archived = changes.archived === void 0 ? prior.archived === 1 : changes.archived;
        if (typeof resolved !== "boolean" || typeof archived !== "boolean") {
          throw new TaskBoardError("Report status and archive flags must be boolean.");
        }
        const fields = changedFieldNames(prior, {
          title,
          body_md: notes,
          bucket,
          report_status: status,
          priority_rank: priority,
          resolved: Number(resolved),
          archived: Number(archived)
        });
        if (changes.sources !== void 0 && sources.replace(id, changes.sources))
          fields.push("sources");
        if (fields.length === 0) return reportDetail(id, prior);
        updateContent.run(title, notes, Number(resolved), id);
        if (fields.some(
          (name) => ["bucket", "report_status", "priority_rank", "archived"].includes(name)
        )) {
          reports.updatePlacement(id, prior, bucket, status, priority, archived);
        }
        insertEvent(id, "edited", fields);
        reports.bumpRevision();
        return reportDetail(id);
      });
    },
    snapshot({
      sprint_id,
      tag_id,
      priority_rank = null
    } = {}) {
      return read(() => {
        const selectedPriority = priorityRank(priority_rank);
        const allSprints = sprints.all();
        const active = activeSprints(allSprints, now());
        const defaultSprint = active.at(-1)?.id ?? null;
        const selected = sprint_id === void 0 ? null : sprints.require(sprint_id).id;
        if (tag_id !== void 0 && (!Number.isSafeInteger(tag_id) || tag_id < 1)) {
          throw new TaskBoardError("Choose a tag from the board.");
        }
        const boardTags = tags.forTaskBoard();
        const selectedTag = boardTags.labels.find(({ id }) => id === tag_id)?.id ?? null;
        const memberships = sprints.membershipIds();
        const boardCard = (row) => ({
          ...taskCard(row, boardTags.byTicket.get(row.id) ?? []),
          sprint_ids: memberships.get(row.id) ?? [],
          origin: row.origin,
          comment_count: row.comment_count,
          chat_availability: row.chat_availability,
          blocked_by: row.blocked_by
        });
        const matchesFilters = (card) => (selectedTag === null || card.tags.some(({ id }) => id === selectedTag)) && (selectedPriority === null || card.priority_rank === selectedPriority);
        const cards = readTickets.all().map(boardCard).filter(matchesFilters);
        const visible = (card) => selected === null || card.sprint_ids.includes(selected);
        const summarySprint = selected ?? defaultSprint;
        const open = cards.filter((card) => !card.resolved);
        const inSprint = summarySprint === null ? 0 : open.filter((card) => card.sprint_ids.includes(summarySprint)).length;
        return {
          revision: requiredRow(readRevision.get()).revision,
          lanes: readLanes.all().map(({ id, name }) => ({ id, name })),
          tickets: cards.filter(visible),
          archived: readArchived.all().map(boardCard).filter(matchesFilters).filter(visible),
          tags: boardTags.labels,
          selected_tag_id: selectedTag,
          selected_priority_rank: selectedPriority,
          sprints: allSprints,
          active_sprint_id: defaultSprint,
          active_sprints: active,
          selected_sprint_id: selected,
          open_in_sprint: inSprint,
          open_outside_sprint: open.length - inSprint
        };
      });
    },
    createAgentTicket(input, caller) {
      const origin = input.origin;
      if (origin !== "agent" && origin !== "on_call") {
        throw new TaskBoardError('Specify ticket origin as "agent" or "on_call".');
      }
      if (origin === "agent" && coverage.isKnownOnCallSession(caller)) {
        throw new TaskBoardError(
          'On-Call sessions cannot create regular Task Board tickets. Use origin "on_call".',
          403
        );
      }
      if (origin === "on_call") return this.createReport(input, caller);
      const { title, body_md = "", priority_rank = null } = input;
      const name = ticketTitle(title);
      const notes = ticketNotes(body_md);
      const priority = priorityRank(priority_rank);
      return write(() => {
        const laneId = "backlog";
        const rank = requiredRow(nextLaneRank.get(laneId)).rank;
        const row = requiredRow(insertTicket.get("agent", caller, name, notes));
        const id = row.id;
        insertPlacement.run(id, laneId, rank, priority);
        if (input.tags !== void 0) tags.replace(id, input.tags);
        if (input.sources !== void 0) sources.replace(id, input.sources);
        insertEvent(id, "created", []);
        bumpRevision.run();
        return detail(id);
      });
    },
    createTicket(input) {
      const { title, body_md = "", sprint_id, priority_rank = null } = input;
      const name = ticketTitle(title);
      const notes = ticketNotes(body_md);
      const priority = priorityRank(priority_rank);
      return write(() => {
        const laneId = "backlog";
        const rank = requiredRow(nextLaneRank.get(laneId)).rank;
        const row = requiredRow(insertTicket.get("manual", "human", name, notes));
        const id = row.id;
        insertPlacement.run(id, laneId, rank, priority);
        if (sprint_id !== void 0 && sprint_id !== null) sprints.assign(id, sprint_id);
        if (input.tags !== void 0) tags.replace(id, input.tags);
        if (input.sources !== void 0) sources.replace(id, input.sources);
        insertEvent(id, "created", []);
        bumpRevision.run();
        return { key: `CPK:${id}`, row_version: row.row_version };
      });
    },
    deleteTicket(key, expectedRowVersion) {
      const id = ticketId(key);
      return write(() => {
        const previous = requireTask(id);
        if (!Number.isSafeInteger(expectedRowVersion)) {
          throw new TaskBoardError("A ticket revision is required.");
        }
        if (expectedRowVersion !== previous.row_version) {
          throw new TaskBoardError(
            "This ticket changed since it was opened. Check the latest version.",
            409
          );
        }
        softDeletePlacement.run(id);
        bumpLinkedPeers.run(id, id, id);
        insertEvent(id, "edited", ["deleted"]);
        bumpRevision.run();
        return { key: `CPK:${id}`, deleted: true };
      });
    },
    getTicket(key) {
      const id = ticketId(key);
      return read(() => detail(id));
    },
    getReportingTicket(key) {
      const id = ticketId(key);
      return read(() => {
        const task = readTicket2.get(id);
        return task ? detail(id, task) : reportDetail(id);
      });
    },
    attachAgentChat(key, ref) {
      const id = ticketId(key);
      return write(() => {
        const isTask = !!readTicket2.get(id);
        if (!isTask) reports.require(id);
        if (!isSessionId(ref)) throw new TaskBoardError("Invalid chat reference.");
        if (coverage.isCallerWindDownCompleted(ref)) {
          throw new TaskBoardError(
            "SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.",
            409
          );
        }
        const attached = attachSession.run(id, ref).changes > 0;
        if (attached) {
          bumpDetail.run(id);
          if (isTask) bumpRevision.run();
          insertEvent(id, "edited", ["sessions"]);
        }
        return { key: `CPK:${id}`, attached };
      });
    },
    commentAction(key, input, board = "task") {
      const id = ticketId(key);
      return write(() => {
        const prior = commentTicket(id, board);
        const changed = comments.humanAction(id, input);
        return commentSnapshot(id, changed ? noteCommentChange(id, prior, board) : prior);
      });
    },
    draftComment(key, author, input, board) {
      const id = ticketId(key);
      return write(() => {
        if (coverage.isCallerWindDownCompleted(author)) {
          throw new TaskBoardError(
            "SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.",
            409
          );
        }
        const targetBoard = board ?? (readTicket2.get(id) ? "task" : "on_call");
        const prior = commentTicket(id, targetBoard);
        const result = comments.draft(id, author, input);
        if (result.changed) noteCommentChange(id, prior, targetBoard);
        return result.comment;
      });
    },
    updateTicket(key, changes) {
      const id = ticketId(key);
      return write(() => {
        const previous = requireTask(id);
        if (!Number.isSafeInteger(changes.expected_row_version)) {
          throw new TaskBoardError("A ticket revision is required.");
        }
        if (changes.expected_row_version !== previous.row_version) {
          throw new TaskBoardError(
            "This ticket changed since it was opened. Check the latest version.",
            409
          );
        }
        const title = changes.title === void 0 ? previous.title : ticketTitle(changes.title);
        const notes = changes.body_md === void 0 ? previous.body_md : ticketNotes(changes.body_md);
        const laneId = changes.lane_id === void 0 ? previous.lane_id : lane(changes.lane_id);
        const resolved = changes.resolved === void 0 ? previous.resolved === 1 : changes.resolved;
        const archived = changes.archived === void 0 ? previous.archived === 1 : changes.archived;
        const priority = changes.priority_rank === void 0 ? previous.priority_rank : priorityRank(changes.priority_rank);
        if (typeof resolved !== "boolean" || typeof archived !== "boolean") {
          throw new TaskBoardError("Ticket status and archive flags must be boolean.");
        }
        const fields = changedFieldNames(previous, {
          title,
          body_md: notes,
          lane_id: laneId,
          resolved: Number(resolved),
          archived: Number(archived),
          priority_rank: priority
        });
        if (changes.remove_sprint_id !== void 0 && changes.remove_sprint_id === changes.sprint_id) {
          throw new TaskBoardError(
            "A sprint cannot be added and removed in the same edit."
          );
        }
        const removed = changes.remove_sprint_id !== void 0 && sprints.clear(id, changes.remove_sprint_id);
        const assigned = changes.sprint_id !== void 0 && changes.sprint_id !== null && sprints.assign(id, changes.sprint_id);
        if (removed || assigned) fields.push("sprint_id");
        if (changes.tags !== void 0 && tags.replace(id, changes.tags))
          fields.push("tags");
        if (changes.sources !== void 0 && sources.replace(id, changes.sources))
          fields.push("sources");
        if (changes.links !== void 0 && replaceLinks(id, changes.links))
          fields.push("links");
        if (fields.length === 0) return detail(id, previous);
        const rank = laneId === previous.lane_id ? previous.sort_rank : requiredRow(nextLaneRank.get(laneId)).rank;
        updateContent.run(title, notes, Number(resolved), id);
        if (fields.includes("lane_id") || fields.includes("archived") || fields.includes("priority_rank")) {
          updatePlacement.run(laneId, rank, priority, Number(archived), id);
        }
        insertEvent(id, "edited", fields);
        bumpRevision.run();
        return detail(id);
      });
    },
    renameLane(id, value) {
      const name = requiredText(value, 60, "Enter a lane name between 1 and 60 characters.");
      return write(() => {
        if (!findLane.get(id)) throw new TaskBoardError("Task board lane not found.", 404);
        if (updateLane.run(name, id, name).changes === 1) bumpRevision.run();
        return { id, name };
      });
    },
    createSprint(input) {
      return write(() => {
        const created = sprints.create(input);
        bumpRevision.run();
        return created;
      });
    },
    updateSprint(id, input) {
      return write(() => {
        const edited = sprints.update(id, input);
        bumpRevision.run();
        return edited;
      });
    },
    close() {
      database.close();
    }
  };
}

// service/main.ts
var MAX_BODY_BYTES = 128e3;
function respond(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}
function reportingSession(request) {
  const caller = request.headers["x-reporting-session"];
  if (!isSessionId(caller)) {
    throw new TaskBoardError("A known agent chat is required.", 403);
  }
  return caller;
}
function publishedTicket(ticket) {
  return {
    ...ticket,
    comments: publishedComments(ticket.comments)
  };
}
function permittedReportChanges(changes) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    throw new TaskBoardError("The report changes must be a JSON object.");
  }
  const { title, body_md, bucket, report_status, priority_rank, sources } = changes;
  return { title, body_md, bucket, report_status, priority_rank, sources };
}
async function readTicket(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      request.resume();
      throw new TaskBoardError("The request is too large.");
    }
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TaskBoardError("The request is not valid JSON.");
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new TaskBoardError("The request must be a JSON object.");
  }
  return data;
}
function createBoardServer(board, token, directory, reportingToken, {
  sessionControl,
  onScheduleChanged
} = {}) {
  if (!token) {
    throw new Error("A service bearer token is required.");
  }
  if (reportingToken === token) throw new Error("Reporting must use a separate bearer token.");
  const expected = Buffer.from(`Bearer ${token}`);
  const reporting = reportingToken ? Buffer.from(`Bearer ${reportingToken}`) : void 0;
  const instanceId = randomUUID4();
  const requireDesktopDir = (message = "Coverage is available in Desktop.") => {
    if (!directory || !isAbsolute(directory)) throw new TaskBoardError(message, 503);
    return directory;
  };
  return createServer({ requestTimeout: 15e3 }, async (request, response) => {
    const authHeader = request.headers.authorization ?? "";
    if (request.method === "POST" && request.url === "/automations/report") {
      try {
        const match = /^Bearer ([a-f0-9]{64})$/.exec(authHeader);
        if (!match) {
          respond(response, 401, { error: "Unauthorized" });
          return;
        }
        const { status, detail } = await readTicket(request);
        respond(response, 200, board.reportAutomationByToken(match[1], status, detail));
      } catch (error) {
        if (error instanceof TaskBoardError) {
          respond(response, error.status, { error: error.message });
        } else {
          console.error("Service request failed:", error);
          respond(response, 500, { error: "Could not complete the request." });
        }
      }
      return;
    }
    const provided = Buffer.from(authHeader);
    const matches = (bearer) => provided.length === bearer.length && timingSafeEqual(provided, bearer);
    const agent = reporting !== void 0 && matches(reporting);
    if (!agent && !matches(expected)) {
      respond(response, 401, { error: "Unauthorized" });
      return;
    }
    try {
      const target = request.url;
      if (!target?.startsWith("/") || target.startsWith("//")) {
        throw new TaskBoardError("The request path is invalid.");
      }
      const url = new URL(target, "http://127.0.0.1");
      const path = url.pathname;
      if (path.startsWith("/agent/") !== agent) {
        respond(response, 403, { error: "This credential cannot use that route." });
        return;
      }
      const ticket = /^\/tickets\/([^/]+)$/.exec(path);
      const comments = /^\/tickets\/([^/]+)\/comments$/.exec(path);
      const report = /^\/on-call\/reports\/([^/]+)$/.exec(path);
      const reportComments = /^\/on-call\/reports\/([^/]+)\/comments$/.exec(path);
      const agentReport = /^\/agent\/reports\/([^/]+)$/.exec(path);
      const agentComments = /^\/agent\/reports\/([^/]+)\/comments$/.exec(path);
      const agentTicket = /^\/agent\/tickets\/([^/]+)$/.exec(path);
      const lane = /^\/lanes\/([^/]+)$/.exec(path);
      const sprint = /^\/sprints\/(\d+)$/.exec(path);
      const coverage = /^\/coverage\/([0-9a-f-]{36})$/.exec(path);
      const coverageCancel = /^\/coverage\/([0-9a-f-]{36})\/cancel$/.exec(path);
      const coverageEndShift = /^\/coverage\/([0-9a-f-]{36})\/end-shift$/.exec(path);
      if (request.method === "POST" && path === "/agent/coverage/register-lead") {
        const caller = reportingSession(request);
        const dir = requireDesktopDir();
        const { shift_id } = await readTicket(request);
        const registered = await registerLead(board, dir, shift_id, caller, sessionControl);
        onScheduleChanged?.();
        respond(response, 200, registered);
      } else if (request.method === "POST" && path === "/agent/coverage/complete-wind-down") {
        const caller = reportingSession(request);
        const dir = requireDesktopDir();
        const completed = await completeLeadWindDown(board, dir, caller);
        onScheduleChanged?.();
        respond(response, 200, completed);
      } else if (request.method === "POST" && path === "/agent/coverage/render-prompts") {
        const caller = reportingSession(request);
        const dir = requireDesktopDir("On-Call prompts are available in Desktop.");
        const { shift_id } = await readTicket(request);
        const shift = board.leadCandidate(shift_id, caller);
        if (shift.lead_session_id !== caller)
          throw new TaskBoardError("Only the registered Lead can render prompts.", 403);
        if (!shift.active)
          throw new TaskBoardError(
            "SHIFT_ENDED: Only the active shift can render prompts.",
            409
          );
        const prepared = renderPrompts(dir);
        if (!prepared)
          throw new TaskBoardError("No On-Call prompt templates are configured.", 503);
        respond(response, 200, prepared);
      } else if (request.method === "POST" && path === "/agent/attach-chat") {
        const caller = reportingSession(request);
        const { cpk } = await readTicket(request);
        respond(response, 200, board.attachAgentChat(cpk, caller));
      } else if (request.method === "GET" && path === "/agent/fleet/workers") {
        const caller = reportingSession(request);
        const rawShift = url.searchParams.get("shift_id");
        const shiftId = rawShift === null ? void 0 : /^\d+$/.test(rawShift) ? Number(rawShift) : rawShift;
        respond(response, 200, board.listFleetWorkers(caller, shiftId));
      } else if (request.method === "POST" && path === "/agent/fleet/remove-worker") {
        const caller = reportingSession(request);
        const { worker_id } = await readTicket(request);
        respond(
          response,
          200,
          await removeWorkerAndStop(board, directory, sessionControl, caller, worker_id)
        );
      } else if (request.method === "POST" && path.startsWith("/agent/fleet/")) {
        const caller = reportingSession(request);
        const input = await readTicket(request);
        respond(
          response,
          200,
          applyFleetAction(
            board,
            path.slice("/agent/fleet/".length),
            caller,
            input,
            directory ? reportingFile(directory) : void 0
          )
        );
      } else if (request.method === "POST" && path === "/agent/tickets") {
        const caller = reportingSession(request);
        respond(
          response,
          201,
          publishedTicket(board.createAgentTicket(await readTicket(request), caller))
        );
      } else if (request.method === "POST" && path === "/agent/reports") {
        const caller = reportingSession(request);
        respond(
          response,
          201,
          publishedTicket(board.createReport(await readTicket(request), caller))
        );
      } else if (request.method === "GET" && agentTicket) {
        reportingSession(request);
        respond(
          response,
          200,
          publishedTicket(board.getReportingTicket(decodeURIComponent(agentTicket[1])))
        );
      } else if (request.method === "POST" && agentComments) {
        const caller = reportingSession(request);
        const comment = board.draftComment(
          decodeURIComponent(agentComments[1]),
          caller,
          await readTicket(request)
        );
        respond(response, 200, {
          comment_id: comment.id,
          pending: comment.pending_token !== null
        });
      } else if (request.method === "PATCH" && agentReport) {
        const caller = reportingSession(request);
        const { expected_detail_revision, changes } = await readTicket(request);
        const updated = board.updateReport(
          decodeURIComponent(agentReport[1]),
          {
            ...permittedReportChanges(changes),
            expected_detail_revision
          },
          caller
        );
        respond(response, 200, publishedTicket(updated));
      } else if (request.method === "GET" && path === "/health") {
        respond(response, 200, { ok: true, instance_id: instanceId });
      } else if (request.method === "GET" && path === "/on-call/workers") {
        respond(response, 200, board.fleetSnapshot());
      } else if (request.method === "GET" && path === "/coverage/native") {
        respond(response, 200, await desktopSchedulerStatus(requireDesktopDir()));
      } else if (request.method === "POST" && path === "/coverage/preview") {
        respond(response, 200, planCoverage(await readTicket(request), Date.now()));
      } else if (request.method === "GET" && path === "/coverage/current") {
        respond(response, 200, board.coverageDisplay());
      } else if (request.method === "GET" && path === "/coverage/setup") {
        respond(response, 200, board.coverageSetup());
      } else if (request.method === "POST" && path === "/coverage") {
        const dir = requireDesktopDir();
        respond(response, 200, await createCoverage(board, dir, await readTicket(request)));
      } else if (request.method === "GET" && coverage) {
        respond(response, 200, board.coverageReservation(coverage[1]));
      } else if (request.method === "PATCH" && coverage) {
        const dir = requireDesktopDir();
        const updated = await editCoverage(
          board,
          dir,
          coverage[1],
          await readTicket(request)
        );
        onScheduleChanged?.();
        respond(response, 200, updated);
      } else if (request.method === "POST" && coverageEndShift) {
        const dir = requireDesktopDir();
        const { shift_id } = await readTicket(request);
        const updated = await endCoverageShift(board, dir, coverageEndShift[1], shift_id);
        onScheduleChanged?.();
        respond(response, 200, updated);
      } else if (request.method === "POST" && coverageCancel) {
        const dir = requireDesktopDir();
        const { expected_revision } = await readTicket(request);
        const updated = await cancelCoverageWindow(
          board,
          dir,
          coverageCancel[1],
          expected_revision
        );
        onScheduleChanged?.();
        respond(response, 200, updated);
      } else if (request.method === "GET" && path === "/on-call-board") {
        const limit = url.searchParams.get("limit");
        respond(
          response,
          200,
          board.onCallSnapshot({
            bucket: url.searchParams.get("bucket") ?? void 0,
            cursor: url.searchParams.get("cursor") ?? void 0,
            limit: limit === null ? void 0 : Number(limit)
          })
        );
      } else if (request.method === "POST" && path === "/on-call/reports") {
        respond(response, 201, board.createReport(await readTicket(request)));
      } else if (request.method === "POST" && reportComments) {
        respond(
          response,
          200,
          board.commentAction(
            decodeURIComponent(reportComments[1]),
            await readTicket(request),
            "on_call"
          )
        );
      } else if (request.method === "GET" && report) {
        respond(response, 200, board.getReport(decodeURIComponent(report[1])));
      } else if (request.method === "PATCH" && report) {
        respond(
          response,
          200,
          board.updateReport(decodeURIComponent(report[1]), await readTicket(request))
        );
      } else if (request.method === "GET" && path === "/task-board") {
        const selected = url.searchParams.get("sprint_id");
        const tag = url.searchParams.get("tag_id");
        const priority = url.searchParams.get("priority_rank");
        respond(
          response,
          200,
          board.snapshot({
            sprint_id: selected === null ? void 0 : Number(selected),
            tag_id: tag === null ? void 0 : Number(tag),
            priority_rank: priority === null ? void 0 : Number(priority)
          })
        );
      } else if (request.method === "POST" && path === "/tickets") {
        respond(response, 201, board.createTicket(await readTicket(request)));
      } else if (request.method === "POST" && comments) {
        respond(
          response,
          200,
          board.commentAction(decodeURIComponent(comments[1]), await readTicket(request))
        );
      } else if (request.method === "GET" && ticket) {
        respond(response, 200, board.getTicket(decodeURIComponent(ticket[1])));
      } else if (request.method === "PATCH" && ticket) {
        respond(
          response,
          200,
          board.updateTicket(decodeURIComponent(ticket[1]), await readTicket(request))
        );
      } else if (request.method === "DELETE" && ticket) {
        const { expected_row_version } = await readTicket(request);
        respond(
          response,
          200,
          board.deleteTicket(decodeURIComponent(ticket[1]), expected_row_version)
        );
      } else if (request.method === "PATCH" && lane) {
        const { name } = await readTicket(request);
        respond(response, 200, board.renameLane(decodeURIComponent(lane[1]), name));
      } else if (request.method === "POST" && path === "/sprints") {
        respond(response, 201, board.createSprint(await readTicket(request)));
      } else if (request.method === "PATCH" && sprint) {
        respond(
          response,
          200,
          board.updateSprint(Number(sprint[1]), await readTicket(request))
        );
      } else {
        respond(response, 404, { error: "Not found" });
      }
    } catch (error) {
      if (error instanceof TaskBoardError) {
        respond(response, error.status, { error: error.message });
      } else if (error instanceof URIError) {
        respond(response, 400, { error: "The request path is invalid." });
      } else {
        console.error("Service request failed:", error);
        respond(response, 500, { error: "Could not complete the request." });
      }
    }
  });
}
function startBoardService(directory, port, token) {
  const board = openTaskBoard(join5(directory, "cockpit.sqlite"));
  refreshPrompts(directory);
  const reportingToken = randomBytes2(32).toString("hex");
  const file = reportingFile(directory);
  const serviceHost = createServiceHost({ env: process.env });
  const sessionControl = { stop: (id) => serviceHost.sessions.stop(id) };
  let stopTimer;
  let sweeping = false;
  let closed = false;
  function armForceStopTimer() {
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = void 0;
    if (closed || sweeping) return;
    try {
      const pending = board.pendingForceStops(WIND_DOWN_GRACE_MS, COMPLETE_SETTLE_MS);
      if (pending.length === 0) return;
      const nextDue = Math.min(...pending.map((entry) => entry.due_at));
      const delay = Math.min(Math.max(0, nextDue - Date.now()), 2147483647);
      stopTimer = setTimeout(() => {
        stopTimer = void 0;
        if (closed || sweeping) return;
        sweeping = true;
        void sweepDueForceStops(board, directory, sessionControl).catch(() => {
        }).finally(() => {
          sweeping = false;
          armForceStopTimer();
        });
      }, delay);
      stopTimer.unref();
    } catch {
    }
  }
  const server = createBoardServer(board, token, directory, reportingToken, {
    sessionControl,
    onScheduleChanged: armForceStopTimer
  });
  server.once("close", () => {
    closed = true;
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = void 0;
    board.close();
  });
  server.listen(port, "127.0.0.1", () => {
    armForceStopTimer();
    const address = server.address();
    if (!address || typeof address === "string") return;
    try {
      publishReportingAddress(file, address.port, reportingToken);
      server.once("close", () => {
        try {
          removeReportingAddress(file, reportingToken);
        } catch {
        }
      });
    } catch {
      console.error("Could not publish the reporting address.");
    }
  });
  return server;
}
if (import.meta.main) {
  const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
  const directory = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  if (!process.versions.electron || !Number.isInteger(port) || port < 1 || port > 65535 || !directory || !isAbsolute(directory) || !token) {
    throw new Error("Start this extension from OpenChamber Desktop.");
  }
  process.umask(63);
  const server = startBoardService(directory, port, token);
  process.once("SIGTERM", () => server.close());
}
export {
  createBoardServer,
  startBoardService
};
