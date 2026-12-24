// service/main.ts
import { randomBytes, randomUUID as randomUUID3, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { isAbsolute as isAbsolute2, join as join5 } from "node:path";

// service/task-board-error.ts
var TaskBoardError = class extends Error {
  status;
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
};

// service/coverage-fleet-actions.ts
function applyFleetAction(board, action, caller, input) {
  const {
    shift_id,
    worker_id,
    worker_session_id,
    title,
    summary,
    status,
    automation_id,
    label,
    detail
  } = input;
  switch (action) {
    case "reset":
      return { shift_id: board.resetFleetCards(caller, shift_id) };
    case "register-worker":
      return {
        worker_id: board.registerFleetWorker(caller, worker_session_id, title, shift_id)
      };
    case "update-worker":
      return {
        worker_id: board.updateFleetWorker(caller, worker_id, { title, summary, status })
      };
    case "remove-worker":
      return { worker_id: board.removeFleetWorker(caller, worker_id) };
    case "register-automation":
      return {
        automation_id: board.registerFleetAutomation(
          caller,
          worker_id,
          automation_id,
          label
        )
      };
    case "report-automation":
      return {
        automation_id: board.reportFleetAutomation(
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
import { readFile as readFile2 } from "node:fs/promises";
import { join as join3 } from "node:path";

// service/desktop-control.ts
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Agent, request } from "node:http";
import { createConnection } from "node:net";
import { dirname, isAbsolute, join } from "node:path";
var SCHEDULER_UNAVAILABLE = "Could not reach the OpenChamber Desktop scheduler.";
var LAUNCHER_UNCONFIRMED = "Could not confirm the native coverage launcher.";
var MAX_RESPONSE_BYTES = 128e3;
var MAX_SCHEDULE_LIST_BYTES = 4 * 1024 * 1024;
var CHATS_DESTINATION = "openchamber:chats";
var CHATS_UNVERIFIED = "Desktop Chats could not be verified as a separate scheduling destination.";
var LAUNCHER_LEAD_TIME_MS = 15e3;
var DesktopResponseError = class extends Error {
  status;
  detail;
  constructor(status, detail) {
    super("Desktop did not accept the request.");
    this.status = status;
    this.detail = detail;
  }
};
var NativeLauncherRejectedError = class extends TaskBoardError {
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
  const override = await readFile(join(directory, "desktop-control.json"), "utf8").catch(
    (error) => {
      if (error.code !== "ENOENT") throw error;
      return void 0;
    }
  );
  const port = override === void 0 ? object(JSON.parse(await readFile(settings, "utf8"))).desktopLocalPort : object(JSON.parse(override)).port;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TaskBoardError("The Desktop port must be a whole number from 1 to 65535.", 503);
  }
  return port;
}
function desktopJson(agent, port, path, input, timeout = 2500, responseLimit = MAX_RESPONSE_BYTES, beforeSend) {
  const body = input === void 0 ? void 0 : JSON.stringify(input);
  return new Promise((resolve, reject) => {
    const call = request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: body === void 0 ? "GET" : "POST",
        agent,
        headers: body === void 0 ? void 0 : {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body)
        },
        signal: AbortSignal.timeout(timeout)
      },
      async (response) => {
        response.on("error", reject);
        try {
          const chunks = [];
          let size = 0;
          for await (const chunk of response) {
            size += chunk.length;
            if (size > responseLimit)
              throw new Error("The Desktop response is too large.");
            chunks.push(chunk);
          }
          const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (response.statusCode !== 200)
            throw new DesktopResponseError(response.statusCode, record(data)?.error);
          resolve(object(data));
        } catch (error) {
          reject(error);
        }
      }
    );
    call.once("error", reject);
    if (!beforeSend) {
      call.end(body);
      return;
    }
    call.once("socket", (socket) => {
      if (!call.reusedSocket || socket.destroyed || !socket.writable) {
        call.destroy(new Error("The verified connection closed before the write."));
        return;
      }
      try {
        beforeSend();
        call.end(body);
      } catch (error) {
        call.destroy();
        reject(error);
      }
    });
  });
}
async function verifyChatsScope(agent, port) {
  const { projects } = await desktopJson(agent, port, "/api/openchamber/control", {
    action: "projects.list",
    input: {}
  });
  if (!Array.isArray(projects)) throw new TaskBoardError(CHATS_UNVERIFIED, 409);
  const scopes = projects.map(record);
  const chats = scopes.filter((project) => project?.id === CHATS_DESTINATION);
  const root = chats[0]?.path;
  if (chats.length !== 1 || typeof root !== "string" || !isAbsolute(root))
    throw new TaskBoardError(CHATS_UNVERIFIED, 409);
  const normalized = root.replaceAll("\\", "/").replace(/\/+$/g, "") || root;
  const storageId = `path_${Buffer.from(normalized.trim(), "utf8").toString("base64url")}`;
  if (scopes.some((project) => project?.id === storageId))
    throw new TaskBoardError(CHATS_UNVERIFIED, 409);
  const identity2 = await desktopJson(
    agent,
    port,
    `/api/projects/${storageId}/identity`,
    void 0
  );
  if (identity2.projectId !== storageId || identity2.identity !== null)
    throw new TaskBoardError(CHATS_UNVERIFIED, 409);
}
async function verifiedControl(directory, instanceId, action, input, onWrite, ownedTask) {
  const changesOwnedTask = action === "schedule.toggle" || action === "schedule.update";
  const writesSchedule = action === "schedule.create" || changesOwnedTask;
  const sendsPrompt = action === "session.send";
  if (changesOwnedTask && (!ownedTask || !onWrite))
    throw new Error("Changing a native task requires a saved launcher and claim.");
  if (sendsPrompt && !onWrite)
    throw new Error("Sending a wind-down prompt requires a saved request.");
  let writeAttempted = false;
  async function check(port) {
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    const socket = createConnection({ host: "127.0.0.1", port });
    let assigned = false;
    agent.createConnection = (_options, callback) => {
      if (!assigned) {
        assigned = true;
        return socket;
      }
      queueMicrotask(() => callback?.(new Error("The verified connection closed."), socket));
      return void 0;
    };
    try {
      const probe = await desktopJson(agent, port, "/api/guests/cockpit/service/request", {
        method: "GET",
        path: "/health"
      });
      if (probe.status !== 200 || typeof probe.body !== "string" || object(JSON.parse(probe.body)).instance_id !== instanceId) {
        throw new TaskBoardError(
          "This port does not identify the Desktop running the extension.",
          503
        );
      }
      if (writesSchedule) await verifyChatsScope(agent, port);
      if (ownedTask) {
        const listing = await desktopJson(
          agent,
          port,
          "/api/openchamber/control",
          {
            action: "schedule.list",
            input: { projectId: ownedTask.launcher.projectId }
          },
          8e3,
          MAX_SCHEDULE_LIST_BYTES
        );
        const match = matchCoverageTask(listing, ownedTask.launcher, ownedTask.taskId);
        if (action === "schedule.toggle" && observedCancellation(match, ownedTask.launcher.startsAt))
          return {};
        if (match?.task.enabled !== true || !unstartedTaskState(match.state) || match.state.nextRunAt !== ownedTask.launcher.startsAt) {
          throw new TaskBoardError(
            "Desktop did not confirm the saved future launcher.",
            409
          );
        }
      }
      return await desktopJson(
        agent,
        port,
        "/api/openchamber/control",
        { action, input },
        action === "schedule.status" ? 2500 : 8e3,
        action === "schedule.list" ? MAX_SCHEDULE_LIST_BYTES : MAX_RESPONSE_BYTES,
        writesSchedule || sendsPrompt ? () => {
          onWrite?.();
          writeAttempted = true;
        } : void 0
      );
    } finally {
      agent.destroy();
    }
  }
  try {
    const port = await getDesktopPort(directory);
    try {
      return await check(port);
    } catch (error) {
      if (writeAttempted) throw error;
      const current = await getDesktopPort(directory);
      if (current === port) throw error;
      return await check(current);
    }
  } catch (error) {
    if (error instanceof TaskBoardError) throw error;
    if (action === "schedule.create" && writeAttempted && error instanceof DesktopResponseError) {
      const { status, detail } = error;
      if (status === 404 && detail === "Project not found")
        throw new NativeLauncherRejectedError(
          "Desktop could not find the launcher project.",
          404
        );
      if (status === 400 && typeof detail === "string" && detail.startsWith("unknown model: "))
        throw new NativeLauncherRejectedError(
          "Desktop does not recognize the launcher model.",
          400
        );
    }
    throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
  }
}
async function desktopSchedulerStatus(directory, instanceId) {
  const data = await verifiedControl(directory, instanceId, "schedule.status", {});
  const counts = [data.enabledScheduledTasksCount, data.runningScheduledTasksCount];
  if (!counts.every(
    (count) => typeof count === "number" && Number.isSafeInteger(count) && count >= 0
  )) {
    throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
  }
  return { available: true };
}
async function sendWindDownPrompt(directory, instanceId, target, claim) {
  let attempted = false;
  try {
    const result = await verifiedControl(
      directory,
      instanceId,
      "session.send",
      {
        ...target,
        prompt: "End this On-Call shift now. Stop starting new work. Ask every agent you spawned for this shift to wind down its own agents, tasks, and processes recursively. Stop this shift\u2019s recurring checks and waits, save any completed findings, and then stop yourself."
      },
      () => {
        claim();
        attempted = true;
      }
    );
    if (result.sessionId === target.sessionId && result.dispatchedAsCommand === false) {
      if (result.promptDispatched === true) return "accepted";
      if (result.promptDispatched === false) return "failed";
    }
    return "unconfirmed";
  } catch {
    return attempted ? "unconfirmed" : "failed";
  }
}
function launcherPromptDigest(prompt) {
  return createHash("sha256").update(prompt).digest("hex");
}
function exactText(value, limit) {
  return typeof value === "string" && value.length > 0 && value.length <= limit && value.trim() === value && !value.includes("\0");
}
function validateLauncherStart(startsAt) {
  if (!Number.isSafeInteger(startsAt) || startsAt <= Date.now() + LAUNCHER_LEAD_TIME_MS || startsAt % 6e4 !== 0 || startsAt >= 2534023008e5) {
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
async function scheduleCoverageLauncher(directory, instanceId, launcher, persistence) {
  const { projectId, model, prompt } = coverageLauncherTarget(launcher);
  const { name, startsAt } = launcher;
  if (!exactText(name, 80)) throw new TaskBoardError("The coverage launcher needs a valid name.");
  validateLauncherStart(startsAt);
  let attempted = false;
  let writtenId;
  try {
    const created = await verifiedControl(
      directory,
      instanceId,
      "schedule.create",
      {
        projectId,
        name,
        model,
        prompt,
        ...oneTimeFields(startsAt),
        permissionAutoAccept: false
      },
      () => {
        validateLauncherStart(startsAt);
        persistence?.claim();
        attempted = true;
      }
    );
    const id = record(created.task)?.id;
    writtenId = typeof id === "string" && id ? id : null;
  } catch (error) {
    if (!attempted || error instanceof TaskBoardError && error.status !== 503) throw error;
  }
  if (writtenId !== void 0) persistence?.acknowledge(writtenId);
  return readCoverageLauncher(
    directory,
    instanceId,
    {
      ...launcher,
      promptDigest: launcherPromptDigest(prompt)
    },
    writtenId
  );
}
function matchCoverageTask(result, { name, model, promptDigest, startsAt }, writtenId) {
  const modelSplit = model.indexOf("/");
  const { once, time, timezone } = oneTimeFields(startsAt);
  if (!Array.isArray(result.tasks)) throw new Error("Native schedule list is missing.");
  const matches = result.tasks.map(record).filter((task2) => task2?.name === name);
  const task = matches.length === 1 ? matches[0] : void 0;
  const schedule = record(task?.schedule);
  const execution = record(task?.execution);
  const state = record(task?.state);
  if (typeof task?.id === "string" && task.id && (writtenId === void 0 || task.id === writtenId) && !task.targetSessionId && !task.runInWorktree && !task.loopFile && schedule?.kind === "once" && schedule.date === once && schedule.time === time && schedule.timezone === timezone && typeof execution?.prompt === "string" && launcherPromptDigest(execution.prompt) === promptDigest && !execution.check && !execution.checkOnChange && !execution.permissionAutoAccept && !execution.useDefaults && !execution.agent && !execution.variant && !execution.goalEnabled && execution.providerID === model.slice(0, modelSplit) && execution.modelID === model.slice(modelSplit + 1))
    return { task, taskId: task.id, state };
}
function unstartedTaskState(state) {
  return state !== void 0 && state.lastRunAt == null && state.lastScheduledFor == null && state.lastSessionId == null && state.runningOwner == null && state.waitingForFolder == null && state.sendRetry == null && (state.lastStatus == null || state.lastStatus === "idle");
}
function observedCancellation(match, startsAt) {
  if (!match || !unstartedTaskState(match.state) || match.state.nextRunAt != null) return;
  if (match.task.enabled === false) return "disabled";
  if (match.task.enabled === true && Date.now() > startsAt + LAUNCHER_LEAD_TIME_MS)
    return "missed";
}
async function disableCoverageLauncher(directory, instanceId, launcher, taskId, claim) {
  if (claim) {
    if (launcher.projectId !== CHATS_DESTINATION)
      throw new TaskBoardError(CHATS_UNVERIFIED, 409);
    let attempted = false;
    try {
      await verifiedControl(
        directory,
        instanceId,
        "schedule.toggle",
        { projectId: launcher.projectId, taskId, disabled: true },
        () => {
          validateLauncherStart(launcher.startsAt);
          claim();
          attempted = true;
        },
        { launcher, taskId }
      );
    } catch (error) {
      if (!attempted) throw error;
    }
  }
  try {
    const listing = await verifiedControl(directory, instanceId, "schedule.list", {
      projectId: launcher.projectId
    });
    const result = observedCancellation(
      matchCoverageTask(listing, launcher, taskId),
      launcher.startsAt
    );
    if (result) return result;
  } catch {
  }
  throw new TaskBoardError("Could not confirm the native launcher was disabled.", 503);
}
async function moveCoverageLauncher(directory, instanceId, launcher, taskId, startsAt, claim) {
  if (claim) {
    if (launcher.projectId !== CHATS_DESTINATION)
      throw new TaskBoardError(CHATS_UNVERIFIED, 409);
    validateLauncherStart(launcher.startsAt);
    validateLauncherStart(startsAt);
    let attempted = false;
    try {
      await verifiedControl(
        directory,
        instanceId,
        "schedule.update",
        { projectId: launcher.projectId, taskId, ...oneTimeFields(startsAt) },
        () => {
          validateLauncherStart(launcher.startsAt);
          validateLauncherStart(startsAt);
          claim();
          attempted = true;
        },
        { launcher, taskId }
      );
    } catch (error) {
      if (!attempted) throw error;
    }
  }
  return readCoverageLauncher(directory, instanceId, { ...launcher, startsAt }, taskId);
}
async function readCoverageLauncher(directory, instanceId, launcher, writtenId) {
  const { projectId, startsAt } = launcher;
  try {
    const result = await verifiedControl(directory, instanceId, "schedule.list", { projectId });
    const receipt2 = observedLaunch(matchCoverageTask(result, launcher, writtenId), startsAt);
    if (receipt2) return receipt2;
  } catch {
  }
  throw new TaskBoardError(LAUNCHER_UNCONFIRMED, 503);
}
function observedLaunch(match, startsAt) {
  if (!match) return;
  const { task, taskId, state } = match;
  if (task.enabled === true && state?.nextRunAt === startsAt)
    return { taskId, nextRunAt: startsAt };
  if (startsAt <= Date.now() && state?.lastScheduledFor === startsAt && typeof state.lastRunAt === "number" && Number.isFinite(state.lastRunAt))
    return { taskId, nextRunAt: null, lastScheduledFor: startsAt };
}
async function readOriginalCoverageLauncher(directory, instanceId, launcher, taskId) {
  const listing = await verifiedControl(directory, instanceId, "schedule.list", {
    projectId: launcher.projectId
  });
  const match = matchCoverageTask(listing, launcher, taskId);
  if (observedLaunch(match, launcher.startsAt)) return "retained";
  const stopped = observedCancellation(match, launcher.startsAt);
  if (stopped) return stopped;
  throw new TaskBoardError("Could not verify the original native launcher.", 503);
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
function launcherFor(window, shift) {
  return {
    projectId: window.project_id,
    model: window.model,
    promptDigest: window.prompt_digest,
    name: shift.launcher_name,
    startsAt: shift.starts_at
  };
}
function requireMachineOnlyWrites(allowed) {
  if (!allowed)
    throw new TaskBoardError(
      "Desktop cannot yet guarantee that these schedules stay on this machine.",
      503
    );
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
    target.prompt = target.prompt.replaceAll(marker, () => prepared.prompts_dir);
    target = coverageLauncherTarget(target);
  } else {
    refreshPrompts(directory);
  }
  return { ...target, promptDigest: launcherPromptDigest(target.prompt) };
}
async function matchingLauncher(directory, launcher) {
  const target = await configuredLauncher(directory);
  if (target.projectId !== launcher.projectId || target.model !== launcher.model || target.promptDigest !== launcher.promptDigest)
    throw new TaskBoardError(
      "The configured launcher changed after this coverage was reserved.",
      409
    );
  return { ...launcher, prompt: target.prompt };
}
function coverageSnapshot({ prompt_digest: _digest, ...window }, allowWrites) {
  return {
    ...window,
    can_schedule: allowWrites && window.project_id === CHATS_DESTINATION && window.cancellation_requested_at === null
  };
}
async function reserveCoverage(board, directory, input, allowWrites) {
  if (typeof input.id !== "string")
    throw new TaskBoardError("A valid coverage reservation ID is required.");
  let target;
  try {
    const saved = board.getCoverage(input.id);
    target = {
      projectId: saved.project_id,
      model: saved.model,
      promptDigest: saved.prompt_digest
    };
  } catch (error) {
    if (!(error instanceof TaskBoardError) || error.status !== 404) throw error;
    requireMachineOnlyWrites(allowWrites);
    target = await configuredLauncher(directory);
  }
  return coverageSnapshot(board.reserveCoverage(input.id, input, target), allowWrites);
}
async function armCoverageShift(board, directory, instanceId, id, occurrence, allowWrites) {
  const window = board.getCoverage(id);
  const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
  if (!shift) throw new TaskBoardError("Coverage shift not found.", 404);
  if (!shift.native_task_id) {
    const launcher = launcherFor(window, shift);
    if (shift.attempted_at !== null) {
      const receipt2 = await readCoverageLauncher(
        directory,
        instanceId,
        launcher,
        shift.acknowledged ? shift.acknowledged_task_id : void 0
      );
      board.confirmCoverageLauncher(shift.id, receipt2);
    } else {
      requireMachineOnlyWrites(allowWrites);
      if (window.cancellation_requested_at !== null)
        throw new TaskBoardError("This coverage window is being cancelled.", 409);
      const target = await matchingLauncher(directory, launcher);
      try {
        const receipt2 = await scheduleCoverageLauncher(directory, instanceId, target, {
          claim() {
            if (!board.claimCoverageLauncher(shift.id))
              throw new TaskBoardError(
                "This native launcher is already being confirmed.",
                409
              );
          },
          acknowledge(taskId) {
            board.noteCoverageAcknowledgment(shift.id, taskId);
          }
        });
        board.confirmCoverageLauncher(shift.id, receipt2);
      } catch (error) {
        if (error instanceof NativeLauncherRejectedError)
          board.rejectCoverageLauncher(shift.id);
        throw error;
      }
    }
  }
  return coverageSnapshot(board.getCoverage(id), allowWrites);
}
function coverageEditSnapshot(board, id, allowWrites) {
  const window = coverageSnapshot(board.getCoverage(id), allowWrites);
  const pending = board.getCoverageEdit(id);
  const published = {
    window,
    ...board.coverageEditHadSkipped(id, window.revision) ? { skipped: true } : {}
  };
  if (!pending) return { ...published, edit: null };
  const { actions, ...draft } = pending;
  return {
    ...published,
    edit: {
      ...draft,
      actions: actions.map(
        ({ id: actionId, kind, attempted_at, confirmed_at, skipped_at }) => ({
          id: actionId,
          kind,
          attempted_at,
          confirmed_at,
          skipped_at
        })
      )
    }
  };
}
function publishReadyEdit(board, id, revision, allowWrites) {
  const draft = board.getCoverageEdit(id);
  if (draft?.revision === revision && draft.actions.every(({ confirmed_at }) => confirmed_at !== null))
    board.publishCoverageEdit(id, revision);
  return coverageEditSnapshot(board, id, allowWrites);
}
function reserveCoverageEdit(board, id, input, allowWrites) {
  requireMachineOnlyWrites(allowWrites);
  const revision = board.reserveCoverageEdit(id, input.expected_revision, input);
  return publishReadyEdit(board, id, revision, allowWrites);
}
async function applyCoverageEditAction(board, directory, instanceId, id, revision, actionId, allowWrites) {
  if (!Number.isSafeInteger(revision) || !Number.isSafeInteger(actionId))
    throw new TaskBoardError("A coverage revision and edit action are required.");
  const window = board.getCoverage(id);
  if (window.revision === revision) return coverageEditSnapshot(board, id, allowWrites);
  const edit = board.getCoverageEdit(id);
  if (!edit || edit.revision !== revision)
    throw new TaskBoardError("Coverage settings changed. Check the latest edit.", 409);
  const action = edit.actions.find(({ id: id2 }) => id2 === actionId);
  if (!action) throw new TaskBoardError("Coverage edit action not found.", 404);
  if (action.kind === "arm" && action.attempted_at === null && action.confirmed_at === null && board.skipExpiredCoverageEditArm(id, revision, actionId))
    return publishReadyEdit(board, id, revision, allowWrites);
  if (action.confirmed_at === null) {
    const claim = allowWrites && action.attempted_at === null ? () => {
      if (!board.claimCoverageEditAction(id, revision, actionId))
        throw new TaskBoardError(
          "The native edit is already pending or too close to its start.",
          409
        );
    } : void 0;
    const previous = action.previous_shift_id === null ? null : board.getCoverageEditShift(id, action.previous_shift_id);
    const next = action.next_shift_id === null ? null : board.getCoverageEditShift(id, action.next_shift_id);
    const now = Date.now();
    if (action.attempted_at === null && previous?.native_task_id && (previous.starts_at <= now || next !== null && next.starts_at <= now)) {
      const result = await readOriginalCoverageLauncher(
        directory,
        instanceId,
        launcherFor(window, previous),
        previous.native_task_id
      );
      if (board.keepUnsentCoverageEditOriginal(
        id,
        revision,
        actionId,
        previous.native_task_id,
        result
      ))
        return publishReadyEdit(board, id, revision, allowWrites);
    }
    if (action.kind === "disable") {
      if (!previous?.native_task_id)
        throw new TaskBoardError("The edit has no confirmed launcher to disable.", 409);
      const result = await disableCoverageLauncher(
        directory,
        instanceId,
        launcherFor(window, previous),
        previous.native_task_id,
        claim
      );
      board.confirmCoverageEditDisable(
        id,
        revision,
        actionId,
        previous.native_task_id,
        result
      );
    } else {
      if (!next) throw new TaskBoardError("The edit has no saved launch time.", 409);
      const launcher = launcherFor(window, next);
      let receipt2;
      if (action.kind === "move") {
        if (!previous?.native_task_id)
          throw new TaskBoardError("The edit has no confirmed launcher to move.", 409);
        if (claim) refreshPrompts(directory);
        receipt2 = await moveCoverageLauncher(
          directory,
          instanceId,
          launcherFor(window, previous),
          previous.native_task_id,
          next.starts_at,
          claim
        );
      } else if (claim) {
        try {
          receipt2 = await scheduleCoverageLauncher(
            directory,
            instanceId,
            await matchingLauncher(directory, launcher),
            {
              claim,
              acknowledge: (taskId) => board.noteCoverageAcknowledgment(next.id, taskId)
            }
          );
        } catch (error) {
          if (error instanceof NativeLauncherRejectedError)
            board.rejectCoverageEditArm(id, revision, actionId);
          throw error;
        }
      } else {
        if (action.attempted_at === null) requireMachineOnlyWrites(allowWrites);
        receipt2 = await readCoverageLauncher(
          directory,
          instanceId,
          launcher,
          next.acknowledged ? next.acknowledged_task_id : void 0
        );
      }
      board.confirmCoverageEditLauncher(id, revision, actionId, receipt2);
    }
  }
  return publishReadyEdit(board, id, revision, allowWrites);
}
function cancelCoverage(board, id, expectedRevision, allowWrites) {
  if (board.getCoverage(id).cancellation_requested_at === null)
    requireMachineOnlyWrites(allowWrites);
  board.reserveCancellation(id, expectedRevision);
  return coverageSnapshot(board.getCoverage(id), allowWrites);
}
async function disableCoverageShift(board, directory, instanceId, id, occurrence, allowWrites) {
  const window = board.getCoverage(id);
  if (board.cancellationAwaitingWindDown(id, window.revision))
    throw new TaskBoardError(
      "Cancellation is waiting for wind-down or the scheduled cutoff.",
      409
    );
  const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
  if (!shift) throw new TaskBoardError("Coverage shift not found.", 404);
  const requested = window.cancellation_requested_at;
  if (requested === null || shift.starts_at <= requested)
    throw new TaskBoardError("This shift is outside the requested cancellation.", 409);
  if (shift.attempted_at === null || shift.disabled_at !== null || shift.missed_at !== null)
    return coverageSnapshot(window, allowWrites);
  const launcher = launcherFor(window, shift);
  let taskId = shift.native_task_id;
  if (taskId === null) {
    const receipt2 = await readCoverageLauncher(
      directory,
      instanceId,
      launcher,
      shift.acknowledged ? shift.acknowledged_task_id : void 0
    );
    board.confirmCoverageLauncher(shift.id, receipt2);
    taskId = receipt2.taskId;
  }
  const storedTaskId = taskId;
  const result = await disableCoverageLauncher(
    directory,
    instanceId,
    launcher,
    storedTaskId,
    allowWrites && shift.disable_attempted_at === null ? () => {
      if (!board.claimDisable(shift.id, storedTaskId))
        throw new TaskBoardError(
          "The launcher is being disabled or is too close to its start.",
          409
        );
    } : void 0
  );
  board.confirmCancellation(id, window.revision, shift.id, storedTaskId, result);
  return coverageSnapshot(board.getCoverage(id), allowWrites);
}

// service/coverage-lead.ts
async function registerLead(board, shiftId, caller, verifyLead) {
  const shift = board.leadCandidate(shiftId, caller);
  let registeredAt = shift.registered_at;
  if (registeredAt === null) {
    const taskId = shift.native_task_id;
    if (!taskId) throw new TaskBoardError("The shift launcher is not confirmed.", 409);
    if (!verifyLead)
      throw new TaskBoardError(
        "Desktop cannot yet verify which chat belongs to this scheduled shift.",
        503
      );
    const verified = await verifyLead({
      taskId,
      sessionId: caller,
      projectId: shift.project_id,
      model: shift.model,
      promptDigest: shift.prompt_digest,
      name: shift.launcher_name,
      startsAt: shift.starts_at
    });
    if (!verified)
      throw new TaskBoardError(
        "Desktop has not confirmed this chat as the scheduled Lead.",
        409
      );
    registeredAt = board.registerCoverageLead(shift.shift_id, taskId, caller);
  }
  return { shift_id: shift.shift_id, lead_session_id: caller, registered_at: registeredAt };
}

// service/coverage-plan.ts
var DAY = 864e5;
var MINUTE = 6e4;
var MONTHLY_REPEATS = 3;
function coverageLauncherName(id, revision, occurrence) {
  return `On-Call launcher \xB7 ${id}:${revision}:${occurrence}`;
}
function coverageClock(timeZone) {
  if (typeof timeZone !== "string" || !timeZone || timeZone.length > 100 || /^[+-]/.test(timeZone)) {
    throw new TaskBoardError("Choose a valid coverage timezone.");
  }
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new TaskBoardError("Choose a valid coverage timezone.");
  }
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
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) {
    throw new TaskBoardError("Enter a coverage date as YYYY-MM-DD.");
  }
  if (typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new TaskBoardError("Enter a coverage time as HH:MM.");
  }
  const local = Date.parse(`${day}T${time}:00Z`);
  if (!Number.isFinite(local) || new Date(local).toISOString().slice(0, 10) !== day) {
    throw new TaskBoardError("Choose a valid coverage date.");
  }
  const offsets = new Set(
    [local - DAY, local, local + DAY].map((instant) => {
      const wall = wallClock(clock, instant);
      return Date.parse(`${wall.day}T${wall.time}:00Z`) - instant;
    })
  );
  const matches = [...offsets].filter(Number.isFinite).map((offset) => local - offset).filter((instant) => {
    const wall = wallClock(clock, instant);
    return wall.day === day && wall.time === time;
  });
  if (matches.length !== 1) {
    throw new TaskBoardError(
      "This coverage time is skipped or repeated in the saved timezone."
    );
  }
  return { day, time, instant: matches[0] };
}
function* coverageWindows(plan, clock = coverageClock(plan.timezone)) {
  let cutoff = plan.repeat ? minuteOnDay(clock, plan.ends_on, plan.ends_at_time).instant : plan.ends_at;
  yield {
    starts_on: plan.starts_on,
    ends_on: plan.ends_on,
    starts_at: plan.starts_at,
    ends_at: cutoff
  };
  if (!plan.repeat) return;
  const anchor = /* @__PURE__ */ new Date(`${plan.starts_on}T00:00:00Z`);
  const duration = Date.parse(plan.ends_on) - anchor.getTime();
  for (let month = 1; month <= MONTHLY_REPEATS; month++) {
    const date = new Date(anchor);
    date.setUTCMonth(anchor.getUTCMonth() + month + 1, 0);
    date.setUTCDate(Math.min(anchor.getUTCDate(), date.getUTCDate()));
    const starts_on = date.toISOString().split("T")[0];
    const ends_on = new Date(date.getTime() + duration).toISOString().split("T")[0];
    const starts_at = minuteOnDay(clock, starts_on, plan.starts_at_time).instant;
    if (starts_at < cutoff) throw new TaskBoardError("Monthly coverage windows overlap.");
    cutoff = minuteOnDay(clock, ends_on, plan.ends_at_time).instant;
    yield { starts_on, ends_on, starts_at, ends_at: cutoff };
  }
}
function* coverageShifts(plan) {
  const clock = coverageClock(plan.timezone);
  for (const window of coverageWindows(plan, clock)) {
    if (plan.mode === "continuous") {
      yield { starts_at: window.starts_at, ends_at: window.ends_at };
      continue;
    }
    let day = window.starts_on;
    while (true) {
      const start = Math.max(window.starts_at, minuteOnDay(clock, day, "09:00").instant);
      const end = Math.min(window.ends_at, minuteOnDay(clock, day, "17:00").instant);
      if (start < end) yield { starts_at: start, ends_at: end };
      if (day === window.ends_on) break;
      day = new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);
    }
  }
}
function planCoverage(input, now, preserveMonthlyAnchor = false) {
  if (input.mode !== "business_hours" && input.mode !== "continuous") {
    throw new TaskBoardError("Choose 24/7 or 09:00\u201317:00 coverage.");
  }
  if (input.starts_now !== void 0 && typeof input.starts_now !== "boolean") {
    throw new TaskBoardError("Start now must be true or false.");
  }
  if (input.date_range !== void 0 && typeof input.date_range !== "boolean") {
    throw new TaskBoardError("Choose Single day or Date range.");
  }
  if (input.repeat !== void 0 && typeof input.repeat !== "boolean") {
    throw new TaskBoardError("Choose whether coverage repeats monthly.");
  }
  const clock = coverageClock(input.timezone);
  const end = minuteOnDay(clock, input.ends_on, input.ends_at_time);
  const nextMinute = Math.ceil((now + MINUTE) / MINUTE) * MINUTE;
  const start = input.starts_now ? { ...wallClock(clock, nextMinute), instant: nextMinute } : minuteOnDay(clock, input.starts_on, input.starts_at_time);
  if (!preserveMonthlyAnchor && start.instant <= now || start.instant >= end.instant || start.day > end.day) {
    throw new TaskBoardError("Coverage must start in the future and end after it starts.");
  }
  const plan = {
    mode: input.mode,
    timezone: clock.resolvedOptions().timeZone,
    date_range: input.date_range === true || start.day !== end.day,
    repeat: input.repeat === true,
    starts_on: start.day,
    ends_on: end.day,
    starts_at_time: start.time,
    ends_at_time: end.time,
    starts_at: start.instant,
    ends_at: end.instant
  };
  if (plan.repeat) {
    for (const window of coverageWindows(plan, clock)) plan.ends_at = window.ends_at;
  }
  const first = coverageShifts(plan).next();
  if (first.done) throw new TaskBoardError("The window does not include an On-Call shift.");
  if (input.starts_now && first.value.starts_at !== start.instant) {
    throw new TaskBoardError("Start now needs to begin within the chosen On-Call hours.");
  }
  return { ...plan, first_shift: first.value };
}

// service/coverage-wind-down.ts
async function endCoverageShift(board, directory, instanceId, window, shift, revision, cancelWindow = false) {
  const request2 = board.reserveWindDown(window, shift, revision, cancelWindow);
  if (!request2.send) return request2.receipt;
  const { requestedAt, ...target } = request2.send;
  const delivery = await sendWindDownPrompt(directory, instanceId, target, () => {
    board.assertWindDownActive(window, shift, requestedAt);
  });
  return board.finishWindDown(window, shift, requestedAt, delivery);
}

// service/reporting-address.ts
import { randomUUID } from "node:crypto";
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
  const temporary = `${file}.${randomUUID()}`;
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

// service/coverage-cancellation-store.ts
function prepareBlockingCoverageShift(db) {
  return db.prepare(`
        SELECT 1 FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND shift.starts_at <= ? AND shift.effective_ends_at > ?
            AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL LIMIT 1
    `);
}
function prepareCoverageCancellation(db, write, now) {
  const getWindow = db.prepare(`
        SELECT revision, effective_ends_at AS ends_at, cancellation_requested_at, cancelled_at,
            EXISTS (SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL) AS has_edit
        FROM coverage_effective_windows AS window
        WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
  const hasActiveOrImminentShift = prepareBlockingCoverageShift(db);
  const waitingForWindDown = db.prepare(`
        SELECT 1 FROM coverage_windows AS window
        JOIN coverage_shifts AS active ON active.id = window.wind_down_cancel_shift_id
        WHERE window.id = ? AND window.revision = ? AND window.cancelled_at IS NULL
            AND active.effective_ends_at > ?
    `);
  const request2 = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
  const claim = db.prepare(`
        UPDATE coverage_shifts SET disable_attempted_at = ?
        WHERE id = ? AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND disable_attempted_at IS NULL AND starts_at > ?
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancelled_at IS NULL
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
                    AND NOT EXISTS (SELECT 1 FROM coverage_shifts AS active
                        WHERE active.id = window.wind_down_cancel_shift_id AND active.effective_ends_at > ?)
            )
    `);
  const confirm = db.prepare(`
        UPDATE coverage_shifts
        SET disabled_at = max(?, coalesce(disable_attempted_at, 0)),
            missed_at = max(?, starts_at)
        WHERE window_id = ? AND window_revision = ? AND id = ?
            AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
            )
    `);
  const finish = db.prepare(`
        UPDATE coverage_windows AS window SET cancelled_at = max(?, cancellation_requested_at)
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NOT NULL
            AND cancelled_at IS NULL AND NOT EXISTS (
                SELECT 1 FROM coverage_shifts
                WHERE window_id = window.id AND window_revision = window.revision
                    AND starts_at > window.cancellation_requested_at
                    AND attempted_at IS NOT NULL AND disabled_at IS NULL AND missed_at IS NULL
            )
    `);
  const bump = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  return {
    cancellationAwaitingWindDown(id, revision) {
      return Boolean(waitingForWindDown.get(id, revision, now()));
    },
    reserveCancellation(id, revision) {
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1)
        throw new TaskBoardError("A coverage revision is required.");
      write(() => {
        const window = getWindow.get(id);
        if (!window) throw new TaskBoardError("Coverage window not found.", 404);
        if (window.revision !== revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest window.",
            409
          );
        if (window.cancelled_at !== null) return;
        if (window.has_edit)
          throw new TaskBoardError(
            "Check the pending edit before cancelling coverage.",
            409
          );
        const stamp = now();
        if (waitingForWindDown.get(id, revision, stamp))
          throw new TaskBoardError(
            "Cancellation is waiting for wind-down or the scheduled cutoff.",
            409
          );
        if (window.cancellation_requested_at === null) {
          if (window.ends_at <= stamp)
            throw new TaskBoardError("This coverage window has already ended.", 409);
          if (hasActiveOrImminentShift.get(
            id,
            revision,
            stamp + LAUNCHER_LEAD_TIME_MS,
            stamp
          ))
            throw new TaskBoardError(
              "A shift is active or about to start. Check it before cancelling.",
              409
            );
          request2.run(stamp, id, revision);
          bump.run();
        }
        if (finish.run(stamp, id, revision).changes) bump.run();
      });
    },
    claimDisable(id, taskId) {
      return write(() => {
        const stamp = now();
        const claimed = claim.run(stamp, id, taskId, stamp + LAUNCHER_LEAD_TIME_MS, stamp).changes === 1;
        if (claimed) bump.run();
        return claimed;
      });
    },
    confirmCancellation(id, revision, shift, taskId, result) {
      write(() => {
        const stamp = now();
        const disabled = result === "disabled" ? stamp : null;
        const missed = result === "missed" ? stamp : null;
        if (confirm.run(disabled, missed, id, revision, shift, taskId).changes) bump.run();
        if (finish.run(stamp, id, revision).changes) bump.run();
      });
    }
  };
}

// service/coverage-edit-plan.ts
function planFutureLaunchers(stored, requested, now) {
  if (requested.some(({ starts_at }) => starts_at <= now))
    throw new TaskBoardError("Edited launch times must be in the future.");
  const active = stored.find(
    ({ starts_at, ends_at, effective_ends_at, attempted_at }) => attempted_at !== null && starts_at <= now && now < (effective_ends_at ?? ends_at)
  );
  if (active && requested.some(({ starts_at }) => starts_at < (active.effective_ends_at ?? active.ends_at)))
    throw new TaskBoardError("New shifts must start after the current shift ends.", 409);
  if (stored.some(
    ({ attempted_at, native_task_id }) => attempted_at !== null && native_task_id === null
  ))
    throw new TaskBoardError("Check unconfirmed launchers before editing coverage.", 409);
  const future = stored.filter(({ starts_at }) => starts_at > now);
  const existing = new Map(future.map((shift) => [shift.starts_at, shift]));
  const requestedStarts = new Set(requested.map(({ starts_at }) => starts_at));
  const movable = future.filter(
    ({ starts_at, native_task_id }) => native_task_id !== null && !requestedStarts.has(starts_at)
  ).sort((a, b) => a.starts_at - b.starts_at);
  if (movable.some(({ starts_at }) => starts_at <= now + LAUNCHER_LEAD_TIME_MS))
    throw new TaskBoardError("An upcoming launcher is too close to its start to change.", 409);
  const shifts = [...requested].sort((a, b) => a.starts_at - b.starts_at).map((shift) => {
    const same = existing.get(shift.starts_at);
    if (same?.native_task_id) {
      if (requested.some(
        ({ starts_at }) => same.starts_at < starts_at && starts_at < same.ends_at
      ))
        throw new TaskBoardError(
          "A retained launcher could overlap another proposed shift.",
          409
        );
      return { shift, prior: same, action: "keep" };
    }
    if (shift.starts_at <= now + LAUNCHER_LEAD_TIME_MS)
      throw new TaskBoardError("Choose a new launch time more than 15 seconds away.");
    const prior = movable.shift();
    return prior ? { shift, prior, action: "move" } : { shift, prior: same, action: "arm" };
  });
  return { shifts, disable: movable };
}

// service/coverage-store.ts
var MAX_DAILY_SHIFTS = 366;
function prepareCoverageOverlap(database) {
  const candidates = database.prepare(`
        SELECT timezone, repeat, starts_on, ends_on, starts_at_time, ends_at_time, starts_at, ends_at,
            EXISTS (SELECT 1 FROM coverage_revision_shifts AS membership
                JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                    AND shift.starts_at < $ends AND shift.ends_at > $starts
                    AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
            ) AS attempted_overlap
        FROM coverage_windows AS window
        WHERE id <> $id AND cancelled_at IS NULL AND superseded_at IS NULL
            AND ((starts_at < $ends AND ends_at > $starts) OR attempted_overlap)
            AND (project_id = $project OR EXISTS (
                SELECT 1 FROM coverage_revision_shifts AS membership
                JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                    AND shift.attempted_at IS NOT NULL
            ))
    `);
  return (id, project, plan, after = plan.starts_at) => {
    for (const { starts_at, ends_at: ends } of coverageWindows(plan)) {
      if (ends <= after) continue;
      const starts = Math.max(starts_at, after);
      for (const row of candidates.all({ id, project, starts, ends })) {
        if (row.attempted_overlap || !row.repeat) return true;
        const saved = row;
        for (const window of coverageWindows({ ...saved, repeat: true })) {
          if (window.starts_at < ends && window.ends_at > starts) return true;
        }
      }
    }
    return false;
  };
}
function prepareCoverageStore(database, write, now) {
  const readWindow = database.prepare(`
        SELECT id, revision, mode, timezone, date_range, repeat, starts_on, starts_at_time, ends_on, ends_at_time,
            starts_at, ends_at, project_id, model, prompt_digest, request_fields,
            cancellation_requested_at, cancelled_at, effective_ends_at
        FROM coverage_effective_windows WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
  const readShifts = database.prepare(`
        SELECT id, occurrence, starts_at, ends_at, effective_ends_at, attempted_at, rejected_at, acknowledged,
            acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for,
            disable_attempted_at, disabled_at, missed_at, launcher_name
        FROM coverage_shifts AS shift WHERE window_id = ? AND window_revision = ?
            AND NOT EXISTS (SELECT 1 FROM coverage_edit_actions
                WHERE next_shift_id = shift.id AND skipped_at IS NOT NULL)
        ORDER BY starts_at, occurrence
    `);
  const displayWindow = database.prepare(`
        WITH candidates AS (
            SELECT window.id, window.revision, window.mode, window.timezone, window.repeat,
                window.starts_at, window.effective_ends_at AS ends_at,
                max(shift.starts_at <= $now AND shift.effective_ends_at > $now) AS active,
                min(shift.starts_at) FILTER (WHERE shift.starts_at > $now) AS next_start
            FROM coverage_effective_windows AS window
            JOIN coverage_revision_shifts AS membership
                ON membership.window_id = window.id AND membership.window_revision = window.revision
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE window.cancelled_at IS NULL AND window.staged_at IS NULL AND window.superseded_at IS NULL
                AND window.effective_ends_at > $now
                AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
            GROUP BY window.id, window.revision
        )
        SELECT id, revision, mode, timezone, repeat, starts_at, ends_at FROM candidates
        ORDER BY active DESC, CASE WHEN NOT active THEN next_start END NULLS LAST, starts_at, revision DESC
        LIMIT 1
    `);
  const displayShifts = database.prepare(`
        SELECT shift.starts_at, shift.effective_ends_at AS ends_at, shift.ends_at AS planned_ends_at,
            coalesce(shift.retained_mode, original.mode) AS mode,
            coalesce(shift.retained_timezone, original.timezone) AS timezone
        FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE membership.window_id = ? AND membership.window_revision = ? AND shift.native_task_id IS NOT NULL
            AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
        ORDER BY shift.starts_at
    `);
  const pendingWindow = database.prepare(`
        SELECT id FROM coverage_windows AS window WHERE ends_at > ? AND cancellation_requested_at IS NULL
            AND staged_at IS NULL AND superseded_at IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL
            )
            AND EXISTS (
                SELECT 1 FROM coverage_shifts AS shift
                WHERE window_id = window.id AND window_revision = window.revision
                    AND native_task_id IS NULL
                    AND (attempted_at IS NOT NULL OR (? AND window.project_id = ? AND starts_at > ?))
                    AND NOT EXISTS (SELECT 1 FROM coverage_edit_actions
                        WHERE next_shift_id = shift.id AND skipped_at IS NOT NULL)
            )
        ORDER BY starts_at, revision DESC LIMIT 1
    `);
  const pendingCancellation = database.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE cancellation_requested_at IS NOT NULL AND cancelled_at IS NULL
        ORDER BY cancellation_requested_at, starts_at, id
    `);
  const previousCoverage = database.prepare(`
        SELECT mode, timezone, date_range, repeat, starts_on, starts_at_time, ends_on, ends_at_time, starts_at
        FROM coverage_windows AS window
        WHERE staged_at IS NULL AND superseded_at IS NULL AND EXISTS (
            SELECT 1 FROM coverage_revision_shifts AS membership
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                AND shift.native_task_id IS NOT NULL
        )
        ORDER BY created_at DESC, rowid DESC LIMIT 1
    `);
  const pendingEdits = database.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE staged_at IS NOT NULL ORDER BY staged_at, id
    `);
  const overlap = prepareCoverageOverlap(database);
  const insertWindow = database.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest, date_range, repeat
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  const insertShift = database.prepare(`
        INSERT INTO coverage_shifts (window_id, window_revision, occurrence, starts_at, ends_at, launcher_name)
        VALUES (?, 1, ?, ?, ?, ?)
    `);
  const markAttempted = database.prepare(`
        UPDATE coverage_shifts SET attempted_at = ? WHERE id = ? AND attempted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancellation_requested_at IS NULL
                    AND window.staged_at IS NULL AND window.superseded_at IS NULL
                    AND NOT EXISTS (
                        SELECT 1 FROM coverage_windows AS draft
                        WHERE draft.id = window.id AND draft.staged_at IS NOT NULL
                    )
            )
    `);
  const markRejected = database.prepare(`
        UPDATE coverage_shifts SET attempted_at = NULL, rejected_at = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0 AND native_task_id IS NULL
    `);
  const saveAcknowledgment = database.prepare(`
        UPDATE coverage_shifts SET acknowledged = 1, acknowledged_task_id = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0
            AND (native_task_id IS NULL OR native_task_id = ?)
    `);
  const markConfirmed = database.prepare(`
        UPDATE coverage_shifts SET native_task_id = ?, next_run_at = ?, last_scheduled_for = ?
        WHERE id = ? AND starts_at = ? AND attempted_at IS NOT NULL AND native_task_id IS NULL
            AND (acknowledged = 0 OR acknowledged_task_id = ?)
    `);
  const readReceipt = database.prepare(
    "SELECT native_task_id, next_run_at, last_scheduled_for FROM coverage_shifts WHERE id = ?"
  );
  const bumpRevision = database.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  const readRevision = database.prepare("SELECT coverage_revision FROM app_state WHERE id = 1");
  function getCoverage(id) {
    const row = readWindow.get(id);
    if (!row) throw new TaskBoardError("Coverage window not found.", 404);
    const { request_fields: _request, date_range, repeat, ...window } = row;
    const shifts = readShifts.all(id, window.revision);
    return {
      ...window,
      date_range: Boolean(date_range),
      repeat: Boolean(repeat),
      shifts
    };
  }
  return {
    getCoverage,
    pendingCoverage(allowWrites) {
      const time = now();
      const pending = pendingWindow.get(time, Number(allowWrites), CHATS_DESTINATION, time);
      const previous = previousCoverage.get();
      return {
        window: pending ? getCoverage(pending.id) : null,
        previous: previous ? {
          ...previous,
          date_range: Boolean(previous.date_range),
          repeat: Boolean(previous.repeat)
        } : null,
        cancellations: pendingCancellation.all(),
        edits: pendingEdits.all()
      };
    },
    coverageDisplay() {
      const revision = readRevision.get()?.coverage_revision;
      const saved = displayWindow.get({ now: now() });
      if (!saved) return { revision, window: null };
      const { revision: windowRevision, repeat, ...window } = saved;
      const shifts = displayShifts.all(window.id, windowRevision).map(({ starts_at, ends_at, planned_ends_at, mode, timezone }) => ({
        starts_at,
        ends_at,
        ...planned_ends_at !== ends_at ? { planned_ends_at } : {},
        ...mode === window.mode ? {} : { mode },
        ...timezone === window.timezone ? {} : { timezone }
      }));
      return {
        revision,
        window: {
          ...window,
          repeat: Boolean(repeat),
          shifts
        }
      };
    },
    reserveCoverage(id, input, target) {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
        throw new TaskBoardError("A valid coverage reservation ID is required.");
      const requestFields = JSON.stringify([
        input.mode,
        input.timezone,
        input.ends_on,
        input.ends_at_time,
        input.starts_now ?? false,
        ...input.starts_now === true ? [] : [input.starts_on, input.starts_at_time],
        target.projectId,
        target.model,
        target.promptDigest
      ]);
      return write(() => {
        const priorWindow = readWindow.get(id);
        if (priorWindow) {
          const dateRange = input.date_range === true || priorWindow.starts_on !== priorWindow.ends_on;
          if (priorWindow.request_fields !== requestFields || Boolean(priorWindow.date_range) !== dateRange || Boolean(priorWindow.repeat) !== (input.repeat ?? false))
            throw new TaskBoardError(
              "This coverage reservation already has different settings.",
              409
            );
          return getCoverage(id);
        }
        const window = planCoverage(input, now());
        if (overlap(id, target.projectId, window))
          throw new TaskBoardError(
            "A coverage window is already reserved for this time.",
            409
          );
        insertWindow.run(
          id,
          requestFields,
          window.mode,
          window.timezone,
          window.starts_on,
          window.starts_at_time,
          window.ends_on,
          window.ends_at_time,
          window.starts_at,
          window.ends_at,
          target.projectId,
          target.model,
          target.promptDigest,
          Number(window.date_range),
          Number(window.repeat)
        );
        let occurrence = 0;
        for (const shift of coverageShifts(window)) {
          if (occurrence === MAX_DAILY_SHIFTS)
            throw new TaskBoardError(
              "Reserve at most 366 daily coverage shifts at a time."
            );
          occurrence++;
          insertShift.run(
            id,
            occurrence,
            shift.starts_at,
            shift.ends_at,
            coverageLauncherName(id, 1, occurrence)
          );
        }
        bumpRevision.run();
        return getCoverage(id);
      });
    },
    claimCoverageLauncher(shiftId) {
      return write(() => {
        const claimed = markAttempted.run(now(), shiftId).changes === 1;
        if (claimed) bumpRevision.run();
        return claimed;
      });
    },
    rejectCoverageLauncher(shiftId) {
      write(() => {
        if (markRejected.run(now(), shiftId).changes === 1) bumpRevision.run();
      });
    },
    noteCoverageAcknowledgment(shiftId, taskId) {
      write(() => {
        if (saveAcknowledgment.run(taskId, shiftId, taskId).changes !== 1)
          throw new TaskBoardError(
            "The native acknowledgment does not match the saved shift.",
            409
          );
        bumpRevision.run();
      });
    },
    confirmCoverageLauncher(shiftId, { taskId, nextRunAt, lastScheduledFor = null }) {
      const scheduledFor = nextRunAt ?? lastScheduledFor;
      if (!taskId || scheduledFor === null || !Number.isSafeInteger(scheduledFor))
        throw new TaskBoardError(
          "The native launcher has no confirmed scheduled time.",
          409
        );
      return write(() => {
        const confirmed = markConfirmed.run(
          taskId,
          nextRunAt,
          lastScheduledFor,
          shiftId,
          scheduledFor,
          taskId
        ).changes === 1;
        if (confirmed) {
          bumpRevision.run();
          return true;
        }
        const saved = readReceipt.get(shiftId);
        if (saved?.native_task_id === taskId && saved.next_run_at === nextRunAt && saved.last_scheduled_for === lastScheduledFor)
          return false;
        throw new TaskBoardError(
          "The native launcher does not match the saved shift.",
          409
        );
      });
    }
  };
}

// service/coverage-edit-store.ts
function prepareCoverageEdits(db, write, now, readCoverage) {
  const draft = db.prepare(`
        SELECT revision, request_fields, mode, timezone, date_range, repeat, starts_on, starts_at_time, ends_on, ends_at_time
        FROM coverage_windows WHERE id = ? AND staged_at IS NOT NULL
    `);
  const actions = db.prepare(`
        SELECT id, kind, previous_shift_id, next_shift_id, attempted_at, confirmed_at, skipped_at
        FROM coverage_edit_actions WHERE window_id = ? AND window_revision = ?
        ORDER BY (kind = 'disable') DESC, id
    `);
  const skipped = db.prepare(`
        SELECT 1 FROM coverage_edit_actions
        WHERE window_id = ? AND window_revision = ? AND skipped_at IS NOT NULL LIMIT 1
    `);
  const editShift = db.prepare("SELECT * FROM coverage_shifts WHERE id = ? AND window_id = ?");
  const overlap = prepareCoverageOverlap(db);
  const stageWindow = db.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest, staged_at, date_range, repeat
        ) VALUES (
            $id, $revision, $request_fields, $mode, $timezone, $starts_on, $starts_at_time,
            $ends_on, $ends_at_time, $starts_at, $ends_at, $project_id, $model, $prompt_digest, $staged_at, $date_range, $repeat
        )
    `);
  const stageShift = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, window_revision, occurrence, starts_at, ends_at, launcher_name,
            attempted_at, acknowledged, acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for
        ) VALUES (
            $id, $revision, $occurrence, $starts_at, $ends_at, $launcher_name,
            $attempted_at, $acknowledged, $acknowledged_task_id, $native_task_id, $next_run_at, $last_scheduled_for
        ) RETURNING id
    `);
  const stageAction = db.prepare(`
        INSERT INTO coverage_edit_actions (
            window_id, window_revision, kind, previous_shift_id, next_shift_id
        ) VALUES (?, ?, ?, ?, ?)
    `);
  const claimAction = db.prepare(`
        UPDATE coverage_edit_actions AS action SET attempted_at = ?
        WHERE id = ? AND window_id = ? AND window_revision = ?
            AND attempted_at IS NULL AND confirmed_at IS NULL
            AND EXISTS (SELECT 1 FROM coverage_windows AS window
                WHERE window.id = action.window_id AND window.revision = action.window_revision
                    AND window.staged_at IS NOT NULL)
            AND (previous_shift_id IS NULL OR EXISTS (
                SELECT 1 FROM coverage_shifts WHERE id = action.previous_shift_id AND starts_at > ?))
            AND (next_shift_id IS NULL OR EXISTS (
                SELECT 1 FROM coverage_shifts WHERE id = action.next_shift_id AND starts_at > ?))
            AND NOT EXISTS (
                SELECT 1 FROM coverage_edit_actions AS pending
                JOIN coverage_shifts AS original ON original.id = pending.previous_shift_id
                JOIN coverage_shifts AS proposed ON proposed.id = action.next_shift_id
                WHERE pending.window_id = action.window_id AND pending.window_revision = action.window_revision
                    AND pending.id <> action.id AND (pending.confirmed_at IS NULL OR pending.kept_original = 1)
                    AND original.starts_at < proposed.ends_at AND original.ends_at > proposed.starts_at
            )
        RETURNING next_shift_id
    `);
  const noteAttempt = db.prepare("UPDATE coverage_shifts SET attempted_at = ? WHERE id = ?");
  const rejectAttempt = db.prepare(`
        UPDATE coverage_shifts SET attempted_at = NULL, rejected_at = ?
        WHERE id = ? AND acknowledged = 0 AND native_task_id IS NULL
    `);
  const releaseArm = db.prepare(`
        UPDATE coverage_edit_actions SET attempted_at = NULL WHERE id = ? AND confirmed_at IS NULL
    `);
  const skipArm = db.prepare(`
        UPDATE coverage_edit_actions SET skipped_at = ?, confirmed_at = ? WHERE id = ?
    `);
  const keepOriginal = db.prepare(`
        UPDATE coverage_edit_actions SET skipped_at = ?, confirmed_at = ?, kept_original = ?, disable_result = ?
        WHERE id = ?
    `);
  const readAction = db.prepare(`
        SELECT action.kind, action.attempted_at, action.confirmed_at, action.next_shift_id, action.disable_result,
            previous.native_task_id AS previous_task, previous.starts_at AS previous_start, next.starts_at,
            next.native_task_id, next.acknowledged_task_id, next.acknowledged
        FROM coverage_edit_actions AS action
        JOIN coverage_windows AS window ON window.id = action.window_id AND window.revision = action.window_revision
        LEFT JOIN coverage_shifts AS previous ON previous.id = action.previous_shift_id
        LEFT JOIN coverage_shifts AS next ON next.id = action.next_shift_id
        WHERE action.id = ? AND action.window_id = ? AND action.window_revision = ?
            AND window.staged_at IS NOT NULL
    `);
  const saveReceipt = db.prepare(`
        UPDATE coverage_shifts SET native_task_id = ?, next_run_at = ?, last_scheduled_for = ? WHERE id = ?
    `);
  const confirmAction = db.prepare(`
        UPDATE coverage_edit_actions SET confirmed_at = max(?, coalesce(attempted_at, 0)) WHERE id = ?
    `);
  const confirmDisable = db.prepare(`
        UPDATE coverage_edit_actions
        SET confirmed_at = max(?, coalesce(attempted_at, 0)), disable_result = ? WHERE id = ?
    `);
  const recordRemoved = db.prepare(`
        UPDATE coverage_shifts AS shift
        SET disabled_at = CASE WHEN action.disable_result = 'disabled' THEN action.confirmed_at END,
            missed_at = CASE WHEN action.disable_result = 'missed' THEN max(shift.starts_at, action.confirmed_at) END
        FROM coverage_edit_actions AS action
        WHERE action.window_id = ? AND action.window_revision = ?
            AND action.previous_shift_id = shift.id AND action.disable_result IS NOT NULL
    `);
  const outstanding = db.prepare(`
        SELECT 1 FROM coverage_edit_actions WHERE window_id = ? AND window_revision = ? AND confirmed_at IS NULL LIMIT 1
    `);
  const retainedActive = db.prepare(`
        SELECT shift.id, shift.starts_at, shift.ends_at, shift.effective_ends_at, shift.attempted_at, shift.native_task_id
        FROM coverage_retained_shifts AS history JOIN coverage_shifts AS shift ON shift.id = history.shift_id
        WHERE history.window_id = ? AND history.window_revision = ? AND shift.effective_ends_at > ?
    `);
  const retainStarted = db.prepare(`
        INSERT INTO coverage_retained_shifts (window_id, window_revision, shift_id)
        SELECT membership.window_id, ?, shift.id
        FROM coverage_revision_shifts AS membership JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND shift.starts_at <= ? AND shift.attempted_at IS NOT NULL
            AND NOT EXISTS (
                SELECT 1 FROM coverage_edit_actions
                WHERE window_id = membership.window_id AND window_revision = ?
                    AND previous_shift_id = shift.id AND kept_original = 0
            )
    `);
  const dropStartedCopies = db.prepare(`
        DELETE FROM coverage_shifts AS copy WHERE window_id = ? AND window_revision = ?
            AND EXISTS (
                SELECT 1 FROM coverage_retained_shifts AS history
                JOIN coverage_shifts AS shift ON shift.id = history.shift_id
                WHERE history.window_id = copy.window_id AND history.window_revision = copy.window_revision
                    AND shift.native_task_id = copy.native_task_id AND shift.starts_at = copy.starts_at
            )
    `);
  const retainedOverlap = db.prepare(`
        SELECT 1 FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS original ON original.id = membership.shift_id
        JOIN coverage_revision_shifts AS other ON other.window_id = membership.window_id
            AND other.window_revision = membership.window_revision AND other.shift_id > membership.shift_id
        JOIN coverage_shifts AS proposed ON proposed.id = other.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND original.native_task_id IS NOT NULL AND proposed.native_task_id IS NOT NULL
            AND original.disabled_at IS NULL AND original.missed_at IS NULL
            AND proposed.disabled_at IS NULL AND proposed.missed_at IS NULL
            AND original.starts_at < proposed.effective_ends_at AND original.effective_ends_at > proposed.starts_at
        LIMIT 1
    `);
  const stageKeptOriginals = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, window_revision, occurrence, starts_at, ends_at, launcher_name, attempted_at,
            acknowledged, acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for,
            retained_mode, retained_timezone
        )
        SELECT action.window_id, action.window_revision,
            row_number() OVER (ORDER BY shift.starts_at, shift.id) + coalesce((
                SELECT max(occurrence) FROM coverage_shifts
                WHERE window_id = action.window_id AND window_revision = action.window_revision
            ), 0),
            shift.starts_at, shift.ends_at, shift.launcher_name, shift.attempted_at,
            shift.acknowledged, shift.acknowledged_task_id, shift.native_task_id,
            shift.next_run_at, shift.last_scheduled_for,
            coalesce(shift.retained_mode, source.mode), coalesce(shift.retained_timezone, source.timezone)
        FROM coverage_edit_actions AS action
        JOIN coverage_shifts AS shift ON shift.id = action.previous_shift_id
        JOIN coverage_windows AS source ON source.id = shift.window_id AND source.revision = shift.window_revision
        WHERE action.window_id = ? AND action.window_revision = ?
            AND action.kept_original = 1 AND shift.starts_at > ?
    `);
  const supersede = db.prepare(`
        UPDATE coverage_windows SET superseded_at = ? WHERE id = ? AND revision = ?
    `);
  const publish = db.prepare(`
        UPDATE coverage_windows SET staged_at = NULL WHERE id = ? AND revision = ? AND staged_at IS NOT NULL
    `);
  const latest = db.prepare(
    "SELECT max(revision) AS revision FROM coverage_windows WHERE id = ?"
  );
  const writtenAction = db.prepare(`
        SELECT 1 FROM coverage_edit_actions
        WHERE window_id = ? AND window_revision = ? AND (
            attempted_at IS NOT NULL OR (confirmed_at IS NOT NULL AND skipped_at IS NULL)
        ) LIMIT 1
    `);
  const discard = db.prepare(`
        UPDATE coverage_windows SET superseded_at = ?, staged_at = NULL
        WHERE id = ? AND revision = ? AND staged_at IS NOT NULL
    `);
  const bumpRevision = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  return {
    coverageEditHadSkipped(id, revision) {
      return Boolean(skipped.get(id, revision));
    },
    getCoverageEdit(id) {
      const row = draft.get(id);
      if (!row) return null;
      const { request_fields: _request, date_range, repeat, ...window } = row;
      return {
        id,
        ...window,
        date_range: Boolean(date_range),
        repeat: Boolean(repeat),
        actions: actions.all(id, row.revision)
      };
    },
    getCoverageEditShift(id, shiftId) {
      const row = editShift.get(shiftId, id);
      if (!row) throw new TaskBoardError("The edit shift was not found.", 404);
      return row;
    },
    claimCoverageEditAction(id, revision, actionId) {
      return write(() => {
        const stamp = now();
        const cutoff = stamp + LAUNCHER_LEAD_TIME_MS;
        const claimed = claimAction.get(stamp, actionId, id, revision, cutoff, cutoff);
        if (!claimed) return false;
        if (claimed.next_shift_id !== null) noteAttempt.run(stamp, claimed.next_shift_id);
        bumpRevision.run();
        return true;
      });
    },
    rejectCoverageEditArm(id, revision, actionId) {
      return write(() => {
        const action = readAction.get(actionId, id, revision);
        if (action?.kind !== "arm" || action.attempted_at === null || action.confirmed_at !== null || action.next_shift_id === null)
          return false;
        if (!rejectAttempt.run(now(), action.next_shift_id).changes) return false;
        releaseArm.run(actionId);
        bumpRevision.run();
        return true;
      });
    },
    skipExpiredCoverageEditArm(id, revision, actionId) {
      return write(() => {
        const action = readAction.get(actionId, id, revision);
        const stamp = now();
        if (action?.kind !== "arm" || action.attempted_at !== null || action.confirmed_at !== null || typeof action.starts_at !== "number" || action.starts_at > stamp)
          return false;
        skipArm.run(stamp, stamp, actionId);
        bumpRevision.run();
        return true;
      });
    },
    keepUnsentCoverageEditOriginal(id, revision, actionId, taskId, result) {
      return write(() => {
        const action = readAction.get(actionId, id, revision);
        const stamp = now();
        if (!action || action.previous_task !== taskId || action.attempted_at !== null || action.confirmed_at !== null)
          throw new TaskBoardError(
            "The original launcher does not match the unsent edit.",
            409
          );
        const elapsed = typeof action.previous_start === "number" && action.previous_start <= stamp || typeof action.starts_at === "number" && action.starts_at <= stamp;
        if (!elapsed) return false;
        keepOriginal.run(
          stamp,
          stamp,
          Number(result === "retained"),
          result === "retained" ? null : result,
          actionId
        );
        bumpRevision.run();
        return true;
      });
    },
    discardCoverageEdit(id, revision) {
      return write(() => {
        const pending = draft.get(id);
        if (!pending) return false;
        if (pending.revision !== revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest edit.",
            409
          );
        if (writtenAction.get(id, revision))
          throw new TaskBoardError(
            "This edit has native changes that still need confirmation.",
            409
          );
        discard.run(now(), id, revision);
        bumpRevision.run();
        return true;
      });
    },
    confirmCoverageEditLauncher(id, revision, actionId, { taskId, nextRunAt, lastScheduledFor = null }) {
      return write(() => {
        const saved = readAction.get(actionId, id, revision);
        if (!saved || saved.next_shift_id === null || saved.attempted_at === null || !taskId || nextRunAt !== null && lastScheduledFor !== null || (nextRunAt ?? lastScheduledFor) !== saved.starts_at || saved.kind === "move" && saved.previous_task !== taskId || saved.acknowledged === 1 && saved.acknowledged_task_id !== taskId || saved.native_task_id !== null && saved.native_task_id !== taskId)
          throw new TaskBoardError(
            "The native receipt does not match the pending edit.",
            409
          );
        if (saved.confirmed_at !== null) return false;
        saveReceipt.run(taskId, nextRunAt, lastScheduledFor, saved.next_shift_id);
        confirmAction.run(now(), actionId);
        bumpRevision.run();
        return true;
      });
    },
    confirmCoverageEditDisable(id, revision, actionId, taskId, result) {
      return write(() => {
        const saved = readAction.get(actionId, id, revision);
        if (saved?.kind !== "disable" || saved.previous_task !== taskId || saved.disable_result !== null && saved.disable_result !== result)
          throw new TaskBoardError(
            "The native disable does not match the pending edit.",
            409
          );
        if (saved.confirmed_at !== null) return false;
        confirmDisable.run(now(), result, actionId);
        bumpRevision.run();
        return true;
      });
    },
    reserveCoverageEdit(id, expectedRevision, input) {
      if (typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
        throw new TaskBoardError("A coverage revision is required.");
      if (input.starts_now === true)
        throw new TaskBoardError("Choose a scheduled start when editing coverage.");
      const requestFields = JSON.stringify([
        input.mode,
        input.timezone,
        input.starts_on,
        input.starts_at_time,
        input.ends_on,
        input.ends_at_time,
        input.starts_now ?? false,
        input.repeat ?? false
      ]);
      return write(() => {
        const saved = readCoverage(id);
        const time = now();
        if (saved.revision !== expectedRevision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest window.",
            409
          );
        const pending = draft.get(id);
        if (pending) {
          const dateRange = input.date_range === true || pending.starts_on !== pending.ends_on;
          if (pending.request_fields === requestFields && Boolean(pending.date_range) === dateRange)
            return pending.revision;
          throw new TaskBoardError(
            "Check the pending edit before changing these settings.",
            409
          );
        }
        const { project_id, model, prompt_digest } = saved;
        if (project_id !== CHATS_DESTINATION || saved.cancellation_requested_at !== null || saved.effective_ends_at <= time)
          throw new TaskBoardError("This coverage window is no longer editable.", 409);
        const preserveMonthlyAnchor = saved.repeat && input.starts_on === saved.starts_on;
        const { first_shift: _first, ...updated } = planCoverage(
          input,
          time,
          preserveMonthlyAnchor
        );
        const history = retainedActive.all(
          id,
          expectedRevision,
          time
        );
        const existing = [...saved.shifts, ...history];
        const requested = [];
        for (const shift of coverageShifts(updated)) {
          if (shift.starts_at <= time) {
            if (shift.ends_at > time && !existing.some(
              (prior) => prior.starts_at <= time && prior.ends_at >= shift.ends_at
            ))
              throw new TaskBoardError(
                "A shift that has already started cannot be added or extended. Choose a future start."
              );
            continue;
          }
          if (requested.length === MAX_DAILY_SHIFTS)
            throw new TaskBoardError(
              "Reserve at most 366 daily coverage shifts at a time."
            );
          requested.push(shift);
        }
        if (overlap(id, project_id, updated, time))
          throw new TaskBoardError(
            "A coverage window is already reserved for this time.",
            409
          );
        const plan = planFutureLaunchers(existing, requested, time);
        const revision = latest.get(id)?.revision + 1;
        stageWindow.run({
          ...updated,
          date_range: Number(updated.date_range),
          repeat: Number(updated.repeat),
          id,
          revision,
          request_fields: requestFields,
          project_id,
          model,
          prompt_digest,
          staged_at: time
        });
        for (const [index, { shift, prior, action }] of plan.shifts.entries()) {
          const occurrence = index + 1;
          const receipt2 = action === "keep" ? prior : void 0;
          const next = stageShift.get({
            ...shift,
            id,
            revision,
            occurrence,
            launcher_name: (action === "arm" ? void 0 : prior?.launcher_name) ?? coverageLauncherName(id, revision, occurrence),
            attempted_at: receipt2?.attempted_at ?? null,
            acknowledged: receipt2?.acknowledged ?? 0,
            acknowledged_task_id: receipt2?.acknowledged_task_id ?? null,
            native_task_id: receipt2?.native_task_id ?? null,
            next_run_at: receipt2?.next_run_at ?? null,
            last_scheduled_for: receipt2?.last_scheduled_for ?? null
          });
          if (action !== "keep")
            stageAction.run(
              id,
              revision,
              action,
              action === "move" ? prior.id : null,
              next?.id ?? null
            );
        }
        for (const shift of plan.disable)
          stageAction.run(id, revision, "disable", shift.id, null);
        bumpRevision.run();
        return revision;
      });
    },
    publishCoverageEdit(id, revision) {
      return write(() => {
        const saved = readCoverage(id);
        if (saved.revision === revision) return false;
        if (draft.get(id)?.revision !== revision || saved.revision >= revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest edit.",
            409
          );
        if (outstanding.get(id, revision))
          throw new TaskBoardError(
            "Some native edit actions are still unconfirmed.",
            409
          );
        const stamp = now();
        retainStarted.run(revision, id, saved.revision, stamp, revision);
        dropStartedCopies.run(id, revision);
        stageKeptOriginals.run(id, revision, stamp);
        if (retainedOverlap.get(id, revision))
          throw new TaskBoardError("The edit would overlap a retained shift.", 409);
        recordRemoved.run(id, revision);
        supersede.run(stamp, id, saved.revision);
        publish.run(id, revision);
        bumpRevision.run();
        return true;
      });
    }
  };
}

// service/coverage-fleet-store.ts
function fleetId(value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new TaskBoardError("A valid shift or worker ID is required.");
  return value;
}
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
function prepareCoverageFleet(db, write, now) {
  const stack = db.prepare(`
        SELECT cards_shift_id, fleet_revision, shift.starts_at,
            coalesce(shift.retained_timezone, original.timezone) AS timezone
        FROM app_state LEFT JOIN coverage_shifts AS shift ON shift.id = cards_shift_id
        LEFT JOIN coverage_windows AS original
            ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE app_state.id = 1
    `);
  const active = db.prepare(`
        SELECT shift.id FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
        WHERE shift.starts_at <= $now AND shift.effective_ends_at > $now
            AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
            AND window.staged_at IS NULL AND window.superseded_at IS NULL AND window.cancelled_at IS NULL
            AND (window.cancellation_requested_at IS NULL OR window.wind_down_cancel_shift_id = shift.id)
        ORDER BY shift.starts_at DESC LIMIT 1
    `);
  const shift = db.prepare(
    "SELECT lead_session_id, cards_reset_at FROM coverage_shifts WHERE id = ?"
  );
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
  const findWorker = db.prepare(
    "SELECT id, hidden_at FROM fleet_runs WHERE shift_id = ? AND worker_session_id = ?"
  );
  const insertWorker = db.prepare(
    "INSERT INTO fleet_runs (shift_id, worker_session_id, title) VALUES (?, ?, ?) RETURNING id"
  );
  const getWorker = db.prepare(`
        SELECT worker.*, shift.lead_session_id FROM fleet_runs AS worker
        JOIN coverage_shifts AS shift ON shift.id = worker.shift_id WHERE worker.id = ?
    `);
  const update = db.prepare(
    "UPDATE fleet_runs SET title = ?, summary = ?, status = ?, reported_at = ? WHERE id = ?"
  );
  const hide = db.prepare("UPDATE fleet_runs SET hidden_at = ? WHERE id = ?");
  const bump = db.prepare(
    "UPDATE app_state SET fleet_revision = fleet_revision + 1 WHERE id = 1 AND cards_shift_id = ?"
  );
  const currentAutomations = db.prepare(`
        SELECT automation.* FROM worker_automations AS automation
        JOIN fleet_runs AS worker ON worker.id = automation.worker_id
        WHERE worker.shift_id = ? AND worker.hidden_at IS NULL
        ORDER BY worker.id, automation.automation_id
    `);
  const findAutomation = db.prepare(
    "SELECT label FROM worker_automations WHERE worker_id = ? AND automation_id = ?"
  );
  const insertAutomation = db.prepare(
    "INSERT INTO worker_automations (worker_id, automation_id, label) VALUES (?, ?, ?)"
  );
  const updateAutomation = db.prepare(`
        UPDATE worker_automations SET outcome = $outcome, detail = $detail,
            last_run_at = max(coalesce(last_run_at, $stamp), $stamp),
            last_success_at = CASE WHEN $outcome = 'succeeded'
                THEN max(coalesce(last_run_at, $stamp), $stamp) ELSE last_success_at END
        WHERE worker_id = $worker AND automation_id = $key
    `);
  function activeShift(stamp) {
    return active.get({ now: stamp })?.id;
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
    if (worker.hidden_at !== null)
      throw new TaskBoardError("This worker card was removed.", 409);
    return worker;
  }
  return {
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
    resetFleetCards(caller, shiftId) {
      return write(() => {
        const stamp = now();
        const activeId = activeShift(stamp);
        if (shiftId === void 0 && activeId === void 0)
          throw new TaskBoardError(
            "Only the active shift can reset the worker cards.",
            409
          );
        const id = fleetId(shiftId === void 0 ? activeId : shiftId);
        const found = requireLead(id, caller);
        if (found.cards_reset_at !== null) return id;
        if (id !== activeId)
          throw new TaskBoardError(
            "Only the active shift can reset the worker cards.",
            409
          );
        markReset.run(stamp, id);
        selectStack.run(id);
        return id;
      });
    },
    registerFleetWorker(caller, session, name, shiftId) {
      if (typeof session !== "string" || !/^ses_[a-z0-9_-]{1,120}$/i.test(session))
        throw new TaskBoardError("A known worker chat is required.");
      const title = workerText(name, 1, 120);
      return write(() => {
        const displayed = stack.get()?.cards_shift_id;
        if (shiftId === void 0 && displayed === null)
          throw new TaskBoardError(
            "Display the active shift before registering a worker.",
            409
          );
        const id = fleetId(shiftId === void 0 ? displayed : shiftId);
        requireLead(id, caller);
        const existing = findWorker.get(id, session);
        if (existing) {
          if (existing.hidden_at !== null)
            throw new TaskBoardError("This worker card was removed.", 409);
          return existing.id;
        }
        if (id !== displayed || id !== activeShift(now()))
          throw new TaskBoardError(
            "Display the active shift before registering a worker.",
            409
          );
        const created = insertWorker.get(id, session, title)?.id;
        bump.run(id);
        return created;
      });
    },
    updateFleetWorker(caller, worker, changes) {
      const id = fleetId(worker);
      if (changes.title === void 0 && changes.summary === void 0 && changes.status === void 0)
        throw new TaskBoardError("Choose a worker card field to update.");
      return write(() => {
        const saved = readWorker(id);
        if (saved.worker_session_id !== caller && saved.lead_session_id !== caller)
          throw new TaskBoardError("This chat cannot update that worker card.", 403);
        const title = changes.title === void 0 ? saved.title : workerText(changes.title, 1, 120);
        const summary = changes.summary === void 0 ? saved.summary : workerText(changes.summary, 0, 600);
        const status = changes.status === void 0 ? saved.status : changes.status;
        if (status !== "running" && status !== "sleeping" && status !== "finished")
          throw new TaskBoardError("Choose running, sleeping, or finished.", 400);
        if (saved.hidden_at !== null || saved.status === "finished" && status !== "finished")
          throw new TaskBoardError("This worker card cannot reopen.", 409);
        if (status !== saved.status || title !== saved.title || summary !== saved.summary) {
          update.run(title, summary, status, now(), id);
          bump.run(saved.shift_id);
        }
        return id;
      });
    },
    removeFleetWorker(caller, worker) {
      const id = fleetId(worker);
      return write(() => {
        const saved = readWorker(id);
        requireLead(saved.shift_id, caller);
        if (saved.hidden_at === null) {
          hide.run(now(), id);
          bump.run(saved.shift_id);
        }
        return id;
      });
    },
    registerFleetAutomation(caller, worker, automation, label) {
      const id = fleetId(worker);
      const key = automationKey(automation);
      const title = workerText(label, 1, 120);
      return write(() => {
        const saved = requireAutomationOwner(id, caller);
        const prior = findAutomation.get(id, key);
        if (prior?.label === title) return key;
        if (prior || saved.status === "finished")
          throw new TaskBoardError("This automation cannot be registered.", 409);
        insertAutomation.run(id, key, title);
        bump.run(saved.shift_id);
        return key;
      });
    },
    reportFleetAutomation(caller, worker, automation, outcome, detail) {
      const id = fleetId(worker);
      const key = automationKey(automation);
      if (outcome !== "succeeded" && outcome !== "failed")
        throw new TaskBoardError("Choose a succeeded or failed automation outcome.");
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
    }
  };
}

// service/coverage-lead-store.ts
function prepareCoverageLeads(db, write, now) {
  const target = db.prepare(`
        SELECT shift.id AS shift_id, shift.lead_session_id, shift.lead_registered_at AS registered_at,
            shift.native_task_id, shift.starts_at, shift.launcher_name,
            original.project_id, original.model, original.prompt_digest,
            (shift.starts_at <= $now AND $now < shift.effective_ends_at AND shift.disabled_at IS NULL
                AND shift.missed_at IS NULL AND EXISTS (
                    SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_windows AS window
                        ON window.id = membership.window_id AND window.revision = membership.window_revision
                    WHERE membership.shift_id = shift.id AND window.superseded_at IS NULL
                        AND window.staged_at IS NULL AND window.cancellation_requested_at IS NULL
                )) AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE shift.id = $id
    `);
  const otherShift = db.prepare(
    "SELECT 1 FROM coverage_shifts WHERE lead_session_id = ? LIMIT 1"
  );
  const save = db.prepare(
    "UPDATE coverage_shifts SET lead_session_id = ?, lead_registered_at = ? WHERE id = ?"
  );
  const bump = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  function leadCandidate(shiftId, caller, stamp = now()) {
    if (typeof shiftId !== "number" || !Number.isSafeInteger(shiftId) || shiftId < 1)
      throw new TaskBoardError("A valid coverage shift ID is required.");
    const row = target.get({ now: stamp, id: shiftId });
    if (!row) throw new TaskBoardError("Coverage shift not found.", 404);
    if (row.lead_session_id !== null && row.lead_session_id !== caller)
      throw new TaskBoardError("This shift already has a registered Lead.", 409);
    if (row.lead_session_id === null && (!row.active || !row.native_task_id))
      throw new TaskBoardError(
        "Only an active shift with a confirmed launcher can register a Lead.",
        409
      );
    return row;
  }
  return {
    leadCandidate,
    registerCoverageLead(shiftId, taskId, sessionId) {
      return write(() => {
        const stamp = now();
        const current = leadCandidate(shiftId, sessionId, stamp);
        if (current.lead_session_id === sessionId) return current.registered_at;
        if (current.native_task_id !== taskId || otherShift.get(sessionId))
          throw new TaskBoardError(
            "This chat does not match the shift\u2019s verified Lead.",
            409
          );
        save.run(sessionId, stamp, shiftId);
        bump.run();
        return stamp;
      });
    }
  };
}

// service/coverage-wind-down-store.ts
function receipt({ shift_id, requested_at, delivery }) {
  return { shift_id, requested_at, delivery };
}
function prepareCoverageWindDown(db, write, now) {
  const read = db.prepare(`
        SELECT shift.id AS shift_id, window.revision, shift.lead_session_id AS session_id,
            original.project_id, shift.starts_at, shift.effective_ends_at AS ends_at,
            window.effective_ends_at AS window_ends_at,
            shift.wind_down_delivery AS delivery, shift.wind_down_requested_at AS requested_at,
            window.wind_down_cancel_shift_id AS cancelling_shift_id,
            EXISTS (SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL) AS has_edit,
            (window.cancelled_at IS NULL AND (window.cancellation_requested_at IS NULL
                OR window.wind_down_cancel_shift_id = shift.id)
                AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL
                AND shift.missed_at IS NULL) AS active
        FROM coverage_revision_shifts AS membership
        JOIN coverage_effective_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE window.id = $window AND shift.id = $shift AND window.superseded_at IS NULL AND window.staged_at IS NULL
    `);
  const reserve = db.prepare(`
        UPDATE coverage_shifts SET wind_down_requested_at = ?, wind_down_delivery = 'unconfirmed'
        WHERE id = ? AND wind_down_requested_at IS NULL
    `);
  const reserveCancellation = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?, wind_down_cancel_shift_id = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
  const settle = db.prepare(`
        UPDATE coverage_shifts SET wind_down_delivery = ?
        WHERE id = ? AND wind_down_requested_at = ? AND wind_down_delivery = 'unconfirmed'
    `);
  const control = db.prepare(`
        WITH candidates AS (
            SELECT shift.id AS shift_id, shift.starts_at, shift.wind_down_requested_at AS requested_at,
                shift.wind_down_delivery AS delivery, shift.lead_session_id IS NOT NULL AS has_lead,
                (window.cancelled_at IS NULL AND (window.cancellation_requested_at IS NULL
                    OR window.wind_down_cancel_shift_id = shift.id) AND shift.starts_at <= $now
                    AND $now < shift.effective_ends_at AND shift.native_task_id IS NOT NULL
                    AND shift.disabled_at IS NULL AND shift.missed_at IS NULL) AS active
            FROM coverage_revision_shifts AS membership
            JOIN coverage_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE window.id = $window AND window.superseded_at IS NULL AND window.staged_at IS NULL
        )
        SELECT * FROM candidates WHERE active OR requested_at IS NOT NULL
        ORDER BY active DESC, shift_id DESC LIMIT 1
    `);
  const bump = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  const hasActiveOrImminentShift = prepareBlockingCoverageShift(db);
  function target(window, shift) {
    if (!Number.isSafeInteger(shift) || shift < 1)
      throw new TaskBoardError("A valid coverage shift ID is required.");
    const row = read.get({ window, shift });
    if (!row) throw new TaskBoardError("Coverage shift not found.", 404);
    return row;
  }
  function activeAt(shift, stamp) {
    return shift.active && shift.starts_at <= stamp && stamp < shift.ends_at;
  }
  return {
    windDownControl(window, allowWindDown) {
      const saved = control.get({ window, now: now() });
      if (!saved) return null;
      const eligible = allowWindDown && Boolean(saved.active && saved.has_lead);
      return {
        ...receipt(saved),
        starts_at: saved.starts_at,
        active: Boolean(saved.active),
        can_request: eligible && saved.delivery === null,
        can_cancel: eligible
      };
    },
    readWindDown(window, shift) {
      return receipt(target(window, shift));
    },
    reserveWindDown(window, shift, revision, cancelWindow = false) {
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1)
        throw new TaskBoardError("A coverage revision is required.");
      return write(() => {
        const current = target(window, shift);
        const reserveCancel = cancelWindow && current.cancelling_shift_id !== shift;
        if (current.requested_at !== null && !reserveCancel)
          return { receipt: receipt(current), send: null };
        if (current.revision !== revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest window.",
            409
          );
        const stamp = now();
        if (reserveCancel && current.window_ends_at <= stamp)
          throw new TaskBoardError("This coverage window has already ended.", 409);
        const endedByRequest = reserveCancel && current.active && current.delivery === "accepted";
        if (endedByRequest && hasActiveOrImminentShift.get(
          window,
          revision,
          stamp + LAUNCHER_LEAD_TIME_MS,
          stamp
        ))
          throw new TaskBoardError(
            "Another shift is active or about to start. Check the latest window.",
            409
          );
        if (!endedByRequest && !activeAt(current, stamp))
          throw new TaskBoardError("Only an active confirmed shift can wind down.", 409);
        if (!current.session_id)
          throw new TaskBoardError("The current shift has no verified Lead.", 409);
        if (reserveCancel) {
          if (current.has_edit)
            throw new TaskBoardError(
              "Check the pending edit before cancelling coverage.",
              409
            );
          if (!endedByRequest && hasActiveOrImminentShift.get(
            window,
            revision,
            current.ends_at + LAUNCHER_LEAD_TIME_MS,
            current.ends_at
          ))
            throw new TaskBoardError(
              "The next shift starts too close to cutoff. End this shift before cancelling the window.",
              409
            );
          reserveCancellation.run(stamp, shift, window, current.revision);
          bump.run();
        }
        if (current.requested_at !== null) return { receipt: receipt(current), send: null };
        reserve.run(stamp, shift);
        bump.run();
        return {
          receipt: receipt(target(window, shift)),
          send: {
            sessionId: current.session_id,
            projectId: current.project_id,
            requestedAt: stamp
          }
        };
      });
    },
    assertWindDownActive(window, shift, requestedAt) {
      const current = target(window, shift);
      if (!activeAt(current, now()) || current.requested_at !== requestedAt || current.delivery !== "unconfirmed")
        throw new TaskBoardError("The shift is no longer eligible for wind-down.", 409);
    },
    finishWindDown(window, shift, requestedAt, delivery) {
      return write(() => {
        if (delivery !== "unconfirmed" && settle.run(delivery, shift, requestedAt).changes)
          bump.run();
        return receipt(target(window, shift));
      });
    }
  };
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
        tickets.id, tickets.title, place.on_call_bucket AS bucket, place.report_status, place.priority_rank,
        place.sort_rank, tickets.resolved_at IS NOT NULL AS resolved,
        coalesce(tickets.observed_at, tickets.created_at) AS activity_at,
        EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = tickets.id AND pending_token IS NOT NULL) AS approval_needed
    `;
  const read = database.prepare(`
        SELECT ${columns}, tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.creator, tickets.created_at, tickets.observed_at, tickets.trigger_id, tickets.finding_key,
            place.archived_at IS NOT NULL AS archived
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.ticket_id = ?
    `);
  const page = database.prepare(`
        SELECT ${columns}
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.on_call_bucket = ? AND place.archived_at IS NULL
            AND (place.sort_rank, place.ticket_id) > (?, ?)
        ORDER BY place.sort_rank, place.ticket_id LIMIT ?
    `);
  const nextRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ?
    `);
  const count = database.prepare(`
        SELECT count(*) AS total FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ? AND archived_at IS NULL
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
function calendarDate(value) {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith("0000")) {
    throw new TaskBoardError("Enter dates as YYYY-MM-DD.");
  }
  const date = /* @__PURE__ */ new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TaskBoardError("Choose a valid calendar date.");
  }
  return value;
}
function datesInTimezone(timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
}
function sprintFields(input) {
  const { name, timezone } = input;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 60 || name.includes("\0")) {
    throw new TaskBoardError("Enter a sprint name between 1 and 60 characters.");
  }
  const startsOn = calendarDate(input.starts_on);
  const endsOn = calendarDate(input.ends_on);
  if (endsOn < startsOn)
    throw new TaskBoardError("The sprint must end on or after its start date.");
  if (typeof timezone !== "string" || !timezone || timezone.length > 100 || /^[+-]/.test(timezone)) {
    throw new TaskBoardError("Choose a valid sprint timezone.");
  }
  try {
    const zone = datesInTimezone(timezone).resolvedOptions().timeZone;
    return { name: name.trim(), starts_on: startsOn, ends_on: endsOn, timezone: zone };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new TaskBoardError("Choose a valid sprint timezone.");
  }
}
function sprintRow(row) {
  return {
    id: row.id,
    name: row.name,
    starts_on: row.starts_on,
    ends_on: row.ends_on,
    timezone: row.timezone,
    row_version: row.row_version
  };
}
function activeSprints(sprints, now) {
  const dates = /* @__PURE__ */ new Map();
  const active = [];
  for (const sprint of sprints) {
    let today = dates.get(sprint.timezone);
    if (today === void 0) {
      const parts = Object.fromEntries(
        datesInTimezone(sprint.timezone).formatToParts(now).map(({ type, value }) => [type, value])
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
    "SELECT id, name, starts_on, ends_on, timezone, row_version FROM sprints ORDER BY starts_on DESC, id DESC"
  );
  const readOne = database.prepare(
    "SELECT id, name, starts_on, ends_on, timezone, row_version FROM sprints WHERE id = ?"
  );
  const readTicketSprints = database.prepare(`
        SELECT sprints.id, sprints.name, sprints.starts_on, sprints.ends_on, sprints.timezone, sprints.row_version
        FROM sprint_memberships AS membership JOIN sprints ON sprints.id = membership.sprint_id
        WHERE membership.ticket_id = ? AND membership.removed_at IS NULL
        ORDER BY sprints.starts_on DESC, sprints.id DESC
    `);
  const readMemberships = database.prepare(
    "SELECT ticket_id, sprint_id FROM sprint_memberships WHERE removed_at IS NULL"
  );
  const insert = database.prepare(`
        INSERT INTO sprints(name, starts_on, ends_on, timezone) VALUES (?, ?, ?, ?)
        RETURNING id, name, starts_on, ends_on, timezone, row_version
    `);
  const edit = database.prepare(`
        UPDATE sprints
        SET name = ?, starts_on = ?, ends_on = ?, timezone = ?, row_version = row_version + 1
        WHERE id = ?
        RETURNING id, name, starts_on, ends_on, timezone, row_version
    `);
  const assign = database.prepare(`
        INSERT INTO sprint_memberships(ticket_id, sprint_id) VALUES (?, ?)
        ON CONFLICT(ticket_id, sprint_id) DO UPDATE SET removed_at = NULL
        WHERE sprint_memberships.removed_at IS NOT NULL
    `);
  const remove = database.prepare(`
        UPDATE sprint_memberships SET removed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
        WHERE ticket_id = ? AND sprint_id = ? AND removed_at IS NULL
    `);
  function requireSprint(id) {
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
      throw new TaskBoardError("Choose a sprint from the Task board.");
    }
    const row = readOne.get(id);
    if (!row) throw new TaskBoardError("Sprint not found.", 404);
    return sprintRow(row);
  }
  return {
    all: () => readAll.all().map(sprintRow),
    require: requireSprint,
    forTicket: (id) => readTicketSprints.all(id).map(sprintRow),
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
      return sprintRow(row);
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
      return sprintRow(row);
    },
    assign(ticketId2, sprintId) {
      const sprint = requireSprint(sprintId);
      return assign.run(ticketId2, sprint.id).changes === 1;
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
        WHERE placement.board = 'task'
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
import { randomUUID as randomUUID2 } from "node:crypto";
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
      if (!/^ses_[a-z0-9_-]{1,120}$/i.test(author)) {
        throw new TaskBoardError("A known agent chat is required.", 403);
      }
      const body = commentBody(input.body_md);
      const id = input.comment_id;
      if (id === void 0) {
        return changedDraft(insertDraft.get(ticket, author, body, randomUUID2()));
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
      return changedDraft(replaceDraft.get(body, randomUUID2(), previous.id));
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
        WHERE link.from_ticket = ? OR link.to_ticket = ?
        ORDER BY peer.id, link.kind, link.from_ticket
    `);
  const findTicket = database.prepare("SELECT id FROM tickets WHERE id = ?");
  const countLinks = database.prepare(`
        SELECT count(*) AS total FROM ticket_links WHERE from_ticket = ? OR to_ticket = ?
    `);
  const insert = database.prepare(`
        INSERT INTO ticket_links(from_ticket, to_ticket, kind, actor) VALUES (?, ?, ?, 'human')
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
        if (countLinks.get(other, other)?.total > MAX_TICKET_LINKS) {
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

// service/ticket-sessions.ts
function prepareTicketSessions(database) {
  const read = database.prepare(`
        SELECT session_ref, availability, created_at FROM ticket_sessions
        WHERE ticket_id = ? ORDER BY created_at, session_ref
    `);
  const attach = database.prepare(`
        INSERT INTO ticket_sessions (ticket_id, session_ref, availability) VALUES (?, ?, 'available')
        ON CONFLICT (ticket_id, session_ref) DO UPDATE SET availability = 'available'
        WHERE availability <> 'available'
    `);
  return {
    forTicket: (id) => read.all(id).map(({ session_ref, availability, created_at }) => ({
      session_ref,
      availability,
      linked_at: created_at
    })),
    attach(id, ref) {
      if (typeof ref !== "string" || !/^ses_[a-z0-9_-]{1,120}$/i.test(ref)) {
        throw new TaskBoardError("Invalid chat reference.");
      }
      return attach.run(id, ref).changes > 0;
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
    forTicket: (ticketId2) => read.all(ticketId2).map(({ kind, url, title, context }) => ({
      kind,
      url,
      title,
      context
    })),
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
var MIGRATIONS = [
  "schema.sql",
  "ticket-details.sql",
  "sprints.sql",
  "tags.sql",
  "priority.sql",
  "ticket-sources.sql",
  "ticket-links.sql",
  "ticket-sessions.sql",
  "ticket-comments.sql",
  "on-call-reports.sql",
  "report-observation.sql",
  "coverage.sql",
  "coverage-cancellation.sql",
  "coverage-edit.sql",
  "coverage-lead.sql",
  "coverage-fleet.sql",
  "coverage-wind-down.sql",
  "coverage-form-defaults.sql",
  "coverage-repeat.sql"
];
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
function ticketTitle(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 200 || value.includes("\0")) {
    throw new TaskBoardError("Enter a title between 1 and 200 characters.");
  }
  return value.trim();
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
function requiredRow(row) {
  if (!row) throw new Error("SQLite query did not return the expected row.");
  return row;
}
function openTaskBoard(path, { now = () => /* @__PURE__ */ new Date() } = {}) {
  const database = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5e3 });
  try {
    database.exec("PRAGMA journal_mode = WAL");
    transact(database, "BEGIN IMMEDIATE", () => {
      const version = database.prepare("PRAGMA user_version").get()?.user_version;
      if (typeof version !== "number" || version < 0 || version > MIGRATIONS.length) {
        throw new Error("This database requires a newer version of the extension.");
      }
      for (let i = version; i < MIGRATIONS.length; i++) {
        database.exec(readFileSync3(new URL(MIGRATIONS[i], import.meta.url), "utf8"));
        database.exec(`PRAGMA user_version = ${i + 1}`);
      }
    });
  } catch (error) {
    database.close();
    throw error;
  }
  const sprints = prepareSprintStore(database);
  const tags = prepareTagStore(database);
  const sources = prepareTicketSources(database);
  const links = prepareTicketLinks(database);
  const sessions = prepareTicketSessions(database);
  const comments = prepareTicketComments(database);
  const reports = prepareOnCallReports(database);
  const writeCoverage = (operation) => transact(database, "BEGIN IMMEDIATE", operation);
  const nowMilliseconds = () => now().getTime();
  const coverage = prepareCoverageStore(database, writeCoverage, nowMilliseconds);
  const cancellation = prepareCoverageCancellation(database, writeCoverage, nowMilliseconds);
  const coverageEdits = prepareCoverageEdits(
    database,
    writeCoverage,
    nowMilliseconds,
    coverage.getCoverage
  );
  const coverageLeads = prepareCoverageLeads(database, writeCoverage, nowMilliseconds);
  const coverageFleet = prepareCoverageFleet(database, writeCoverage, nowMilliseconds);
  const coverageWindDown = prepareCoverageWindDown(database, writeCoverage, nowMilliseconds);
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
        (
            SELECT availability FROM ticket_sessions WHERE ticket_id = tickets.id
            ORDER BY CASE availability WHEN 'available' THEN 0 WHEN 'unavailable' THEN 1 ELSE 2 END
            LIMIT 1
        ) AS chat_availability,
        (
            SELECT 'CPK:' || from_ticket FROM ticket_links
            WHERE to_ticket = tickets.id AND kind = 'blocks' ORDER BY from_ticket LIMIT 1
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
        WHERE placement.board = 'task' AND placement.archived_at IS NULL
        ORDER BY placement.lane_id, placement.sort_rank, placement.ticket_id
    `);
  const readArchived = database.prepare(`
        SELECT ${cardColumns}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NOT NULL
        ORDER BY placement.archived_at DESC, placement.ticket_id DESC
    `);
  const readTicket2 = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, placement.lane_id, placement.sort_rank, placement.priority_rank,
            tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.resolved_at IS NOT NULL AS resolved,
            placement.archived_at IS NOT NULL AS archived, ${awaitingApproval}, ${publishedComments2}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.ticket_id = ?
    `);
  const readActivity = database.prepare(`
        SELECT id, kind, created_at, changed_fields FROM ticket_events
        WHERE ticket_id = ? ORDER BY id DESC LIMIT 50
    `);
  const findLane = database.prepare("SELECT id FROM task_board_lanes WHERE id = ?");
  const nextLaneRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'task' AND lane_id = ?
    `);
  const insertTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md)
        VALUES ('manual', 'human', ?, ?) RETURNING id, row_version
    `);
  const insertReportTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md, observed_at, trigger_id, finding_key)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id
    `);
  const insertPlacement = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank, priority_rank)
        VALUES (?, 'task', ?, ?, ?)
    `);
  const writeEvent = database.prepare(`
        INSERT INTO ticket_events (ticket_id, kind, actor, changed_fields) VALUES (?, ?, ?, ?)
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
  function insertEvent(id, kind, fields, actor = "human") {
    writeEvent.run(id, kind, actor, JSON.stringify(fields));
  }
  function replaceLinks(id, requested) {
    const affected = links.replace(id, requested);
    for (const other of affected) {
      bumpLinkedTicket.run(other);
      insertEvent(other, "edited", ["links"]);
    }
    return affected.size > 0;
  }
  const attachmentWrites = Object.entries({
    tags: tags.replace,
    sources: sources.replace,
    links: replaceLinks
  });
  function replaceAttachments(id, input) {
    const changed = [];
    for (const [field, replace] of attachmentWrites) {
      if (input[field] !== void 0 && replace(id, input[field])) changed.push(field);
    }
    return changed;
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
  function activity(id) {
    return readActivity.all(id).map((event) => ({
      id: event.id,
      kind: event.kind,
      created_at: event.created_at,
      changed_fields: JSON.parse(event.changed_fields)
    }));
  }
  function reportDetail(id, report = reports.require(id)) {
    return {
      ...reportCard(report),
      body_md: report.body_md,
      creator: report.creator,
      created_at: report.created_at,
      observation: report.observed_at === null ? null : {
        observed_at: report.observed_at,
        trigger_id: report.trigger_id,
        finding_key: report.finding_key
      },
      row_version: report.row_version,
      archived: report.archived === 1,
      sources: sources.forTicket(id),
      links: links.forTicket(id),
      sessions: sessions.forTicket(id),
      ...commentSnapshot(id, report),
      activity: activity(id)
    };
  }
  function detail(id, ticket = requireTask(id)) {
    return {
      ...taskCard(ticket, tags.forTicket(id)),
      body_md: ticket.body_md,
      row_version: ticket.row_version,
      archived: ticket.archived === 1,
      sprints: sprints.forTicket(id),
      sources: sources.forTicket(id),
      links: links.forTicket(id),
      sessions: sessions.forTicket(id),
      ...commentSnapshot(id, ticket),
      activity: activity(id)
    };
  }
  function lane(value) {
    if (typeof value !== "string" || !findLane.get(value)) {
      throw new TaskBoardError("Choose a Task board lane.");
    }
    return value;
  }
  function allLanes() {
    return readLanes.all().map(({ id, name }) => ({ id, name }));
  }
  return {
    ...coverage,
    ...cancellation,
    ...coverageEdits,
    ...coverageLeads,
    ...coverageFleet,
    ...coverageWindDown,
    fleetSnapshot: () => transact(database, "BEGIN", coverageFleet.fleetSnapshot),
    coverageDisplay: () => transact(database, "BEGIN", coverage.coverageDisplay),
    pendingCoverage: (allowWrites) => transact(database, "BEGIN", () => coverage.pendingCoverage(allowWrites)),
    onCallSnapshot(input = {}) {
      return transact(database, "BEGIN", () => reports.snapshot(input));
    },
    createReport(input, actor = "human") {
      const title = ticketTitle(input.title);
      const notes = ticketNotes(input.body_md === void 0 ? "" : input.body_md);
      const status = reportStatus(input.report_status);
      const priority = priorityRank(
        input.priority_rank === void 0 ? null : input.priority_rank
      );
      const observation = parseReportObservation(input.observation);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const { id } = requiredRow(
          insertReportTicket.get(
            actor === "human" ? "manual" : "agent",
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
        insertEvent(id, "created", [], actor);
        reports.bumpRevision();
        return reportDetail(id);
      });
    },
    getReport(key) {
      const id = ticketId(key);
      return transact(database, "BEGIN", () => reportDetail(id));
    },
    updateReport(key, changes, actor = "human") {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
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
        const values = {
          title,
          body_md: notes,
          bucket,
          report_status: status,
          priority_rank: priority,
          resolved: Number(resolved),
          archived: Number(archived)
        };
        const fields = Object.entries(values).filter(([name, value]) => prior[name] !== value).map(([name]) => name);
        if (changes.sources !== void 0 && sources.replace(id, changes.sources))
          fields.push("sources");
        if (fields.length === 0) return reportDetail(id, prior);
        updateContent.run(title, notes, Number(resolved), id);
        if (fields.some(
          (name) => ["bucket", "report_status", "priority_rank", "archived"].includes(name)
        )) {
          reports.updatePlacement(id, prior, bucket, status, priority, archived);
        }
        insertEvent(id, "edited", fields, actor);
        reports.bumpRevision();
        return reportDetail(id);
      });
    },
    snapshot({
      sprint_id,
      tag_id,
      priority_rank = null
    } = {}) {
      return transact(database, "BEGIN", () => {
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
          lanes: allLanes(),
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
    createTicket(input) {
      const { title, body_md = "", sprint_id, priority_rank = null } = input;
      const name = ticketTitle(title);
      const notes = ticketNotes(body_md);
      const priority = priorityRank(priority_rank);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const laneId = "backlog";
        const rank = requiredRow(nextLaneRank.get(laneId)).rank;
        const row = requiredRow(insertTicket.get(name, notes));
        const id = row.id;
        insertPlacement.run(id, laneId, rank, priority);
        if (sprint_id !== void 0 && sprint_id !== null) sprints.assign(id, sprint_id);
        replaceAttachments(id, {
          tags: input.tags,
          sources: input.sources
        });
        insertEvent(id, "created", []);
        bumpRevision.run();
        return { key: `CPK:${id}`, row_version: row.row_version };
      });
    },
    getTicket(key) {
      const id = ticketId(key);
      return transact(database, "BEGIN", () => detail(id));
    },
    getReportingTicket(key) {
      const id = ticketId(key);
      return transact(database, "BEGIN", () => {
        const task = readTicket2.get(id);
        return task ? detail(id, task) : reportDetail(id);
      });
    },
    attachAgentChat(key, ref) {
      const id = parseTicketId(key);
      if (id === null) throw new TaskBoardError("Enter a ticket key such as CPK:42.");
      return transact(database, "BEGIN IMMEDIATE", () => {
        const isTask = !!readTicket2.get(id);
        if (!isTask) reports.require(id);
        const attached = sessions.attach(id, ref);
        if (attached) {
          bumpDetail.run(id);
          if (isTask) bumpRevision.run();
          insertEvent(id, "edited", ["sessions"], ref);
        }
        return { key: `CPK:${id}`, attached };
      });
    },
    commentAction(key, input, board = "task") {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const prior = commentTicket(id, board);
        const changed = comments.humanAction(id, input);
        return commentSnapshot(id, changed ? noteCommentChange(id, prior, board) : prior);
      });
    },
    draftComment(key, author, input, board = "task") {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const prior = commentTicket(id, board);
        const result = comments.draft(id, author, input);
        if (result.changed) noteCommentChange(id, prior, board);
        return result.comment;
      });
    },
    updateTicket(key, changes) {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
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
        const values = {
          title,
          body_md: notes,
          lane_id: laneId,
          resolved: Number(resolved),
          archived: Number(archived),
          priority_rank: priority
        };
        const fields = Object.entries(values).filter(([name, value]) => previous[name] !== value).map(([name]) => name);
        if (changes.remove_sprint_id !== void 0 && changes.remove_sprint_id === changes.sprint_id) {
          throw new TaskBoardError(
            "A sprint cannot be added and removed in the same edit."
          );
        }
        const removed = changes.remove_sprint_id !== void 0 && sprints.clear(id, changes.remove_sprint_id);
        const assigned = changes.sprint_id !== void 0 && changes.sprint_id !== null && sprints.assign(id, changes.sprint_id);
        if (removed || assigned) fields.push("sprint_id");
        fields.push(...replaceAttachments(id, changes));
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
      if (typeof value !== "string" || !value.trim() || value.trim().length > 60 || value.includes("\0")) {
        throw new TaskBoardError("Enter a lane name between 1 and 60 characters.");
      }
      const name = value.trim();
      return transact(database, "BEGIN IMMEDIATE", () => {
        if (!findLane.get(id)) throw new TaskBoardError("Task board lane not found.", 404);
        if (updateLane.run(name, id, name).changes === 1) bumpRevision.run();
        return { id, name };
      });
    },
    createSprint(input) {
      return transact(database, "BEGIN IMMEDIATE", () => {
        const created = sprints.create(input);
        bumpRevision.run();
        return created;
      });
    },
    updateSprint(id, input) {
      return transact(database, "BEGIN IMMEDIATE", () => {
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
function reportingSession(request2) {
  const caller = request2.headers["x-reporting-session"];
  if (typeof caller !== "string" || !/^ses_[a-z0-9_-]{1,120}$/i.test(caller)) {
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
function managedCoverage(board, id, allowWrites, allowWindDown) {
  const window = board.getCoverage(id);
  return {
    ...coverageSnapshot(window, allowWrites),
    waiting_for_wind_down: board.cancellationAwaitingWindDown(id, window.revision),
    wind_down: board.windDownControl(id, allowWindDown)
  };
}
async function readTicket(request2) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request2.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      request2.resume();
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
  allowCoverageWrites = false,
  allowWindDown = false,
  verifyLead
} = {}) {
  if (!token) {
    throw new Error("A service bearer token is required.");
  }
  if (reportingToken === token) throw new Error("Reporting must use a separate bearer token.");
  const expected = Buffer.from(`Bearer ${token}`);
  const reporting = reportingToken ? Buffer.from(`Bearer ${reportingToken}`) : void 0;
  const instanceId = randomUUID3();
  return createServer({ requestTimeout: 15e3 }, async (request2, response) => {
    const provided = Buffer.from(request2.headers.authorization ?? "");
    const matches = (bearer) => provided.length === bearer.length && timingSafeEqual(provided, bearer);
    const agent = reporting !== void 0 && matches(reporting);
    if (!agent && !matches(expected)) {
      respond(response, 401, { error: "Unauthorized" });
      return;
    }
    try {
      const target = request2.url;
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
      const coverageShift = /^\/coverage\/([0-9a-f-]{36})\/shifts\/([1-9]\d*)$/.exec(path);
      const coverageCancel = /^\/coverage\/([0-9a-f-]{36})\/cancel$/.exec(path);
      const windDown = /^\/coverage\/([0-9a-f-]{36})\/shifts\/([1-9]\d*)\/wind-down$/.exec(
        path
      );
      const coverageEdit = /^\/coverage\/([0-9a-f-]{36})\/edit$/.exec(path);
      const coverageEditDiscard = /^\/coverage\/([0-9a-f-]{36})\/edit\/([1-9]\d*)\/discard$/.exec(path);
      const coverageEditFinalize = /^\/coverage\/([0-9a-f-]{36})\/edit\/([1-9]\d*)\/finalize$/.exec(path);
      const coverageEditAction = /^\/coverage\/([0-9a-f-]{36})\/edit\/([1-9]\d*)\/actions\/([1-9]\d*)$/.exec(path);
      const coverageDisable = /^\/coverage\/([0-9a-f-]{36})\/shifts\/([1-9]\d*)\/disable$/.exec(path);
      if (request2.method === "POST" && path === "/agent/coverage/register-lead") {
        const caller = reportingSession(request2);
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        const { shift_id } = await readTicket(request2);
        respond(response, 200, await registerLead(board, shift_id, caller, verifyLead));
      } else if (request2.method === "POST" && path === "/agent/coverage/render-prompts") {
        const caller = reportingSession(request2);
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("On-Call prompts are available in Desktop.", 503);
        const { shift_id } = await readTicket(request2);
        const shift = board.leadCandidate(shift_id, caller);
        if (shift.lead_session_id !== caller)
          throw new TaskBoardError("Only the registered Lead can render prompts.", 403);
        if (!shift.active)
          throw new TaskBoardError("Only the active shift can render prompts.", 409);
        const prepared = renderPrompts(directory);
        if (!prepared)
          throw new TaskBoardError("No On-Call prompt templates are configured.", 503);
        respond(response, 200, prepared);
      } else if (request2.method === "POST" && path === "/agent/attach-chat") {
        const caller = reportingSession(request2);
        const { cpk } = await readTicket(request2);
        respond(response, 200, board.attachAgentChat(cpk, caller));
      } else if (request2.method === "POST" && path.startsWith("/agent/fleet/")) {
        const caller = reportingSession(request2);
        const input = await readTicket(request2);
        respond(
          response,
          200,
          applyFleetAction(board, path.slice("/agent/fleet/".length), caller, input)
        );
      } else if (request2.method === "POST" && path === "/agent/reports") {
        const caller = reportingSession(request2);
        respond(
          response,
          201,
          publishedTicket(board.createReport(await readTicket(request2), caller))
        );
      } else if (request2.method === "GET" && agentTicket) {
        reportingSession(request2);
        respond(
          response,
          200,
          publishedTicket(board.getReportingTicket(decodeURIComponent(agentTicket[1])))
        );
      } else if (request2.method === "POST" && agentComments) {
        const caller = reportingSession(request2);
        const comment = board.draftComment(
          decodeURIComponent(agentComments[1]),
          caller,
          await readTicket(request2),
          "on_call"
        );
        respond(response, 200, {
          comment_id: comment.id,
          pending: comment.pending_token !== null
        });
      } else if (request2.method === "PATCH" && agentReport) {
        const caller = reportingSession(request2);
        const { expected_detail_revision, changes } = await readTicket(request2);
        const updated = board.updateReport(
          decodeURIComponent(agentReport[1]),
          { ...permittedReportChanges(changes), expected_detail_revision },
          caller
        );
        respond(response, 200, publishedTicket(updated));
      } else if (request2.method === "GET" && path === "/health") {
        respond(response, 200, { ok: true, instance_id: instanceId });
      } else if (request2.method === "GET" && path === "/on-call/workers") {
        respond(response, 200, board.fleetSnapshot());
      } else if (request2.method === "GET" && path === "/coverage/native") {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(response, 200, await desktopSchedulerStatus(directory, instanceId));
      } else if (request2.method === "POST" && path === "/coverage/preview") {
        respond(response, 200, planCoverage(await readTicket(request2), Date.now()));
      } else if (coverageEdit && request2.method === "GET") {
        respond(
          response,
          200,
          coverageEditSnapshot(board, coverageEdit[1], allowCoverageWrites)
        );
      } else if (coverageEdit && request2.method === "POST") {
        respond(
          response,
          200,
          reserveCoverageEdit(
            board,
            coverageEdit[1],
            await readTicket(request2),
            allowCoverageWrites
          )
        );
      } else if (coverageEditDiscard && request2.method === "POST") {
        board.discardCoverageEdit(coverageEditDiscard[1], Number(coverageEditDiscard[2]));
        respond(
          response,
          200,
          coverageEditSnapshot(board, coverageEditDiscard[1], allowCoverageWrites)
        );
      } else if (coverageEditFinalize && request2.method === "POST") {
        board.publishCoverageEdit(coverageEditFinalize[1], Number(coverageEditFinalize[2]));
        respond(
          response,
          200,
          coverageEditSnapshot(board, coverageEditFinalize[1], allowCoverageWrites)
        );
      } else if (coverageEditAction && request2.method === "POST") {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(
          response,
          200,
          await applyCoverageEditAction(
            board,
            directory,
            instanceId,
            coverageEditAction[1],
            Number(coverageEditAction[2]),
            Number(coverageEditAction[3]),
            allowCoverageWrites
          )
        );
      } else if (request2.method === "GET" && windDown) {
        respond(response, 200, board.readWindDown(windDown[1], Number(windDown[2])));
      } else if (request2.method === "POST" && windDown) {
        if (!allowWindDown || !directory || !isAbsolute2(directory))
          throw new TaskBoardError("Wind-down is unavailable in this preview.", 503);
        const { expected_revision } = await readTicket(request2);
        respond(
          response,
          200,
          await endCoverageShift(
            board,
            directory,
            instanceId,
            windDown[1],
            Number(windDown[2]),
            expected_revision
          )
        );
      } else if (request2.method === "POST" && coverageCancel) {
        const { expected_revision, active_shift_id } = await readTicket(request2);
        const id = coverageCancel[1];
        if (active_shift_id !== void 0) {
          if (typeof active_shift_id !== "number")
            throw new TaskBoardError("A valid coverage shift ID is required.");
          if (!allowCoverageWrites || !allowWindDown || !directory || !isAbsolute2(directory))
            throw new TaskBoardError(
              "Active cancellation is unavailable in this preview.",
              503
            );
          if (board.getCoverage(id).project_id !== CHATS_DESTINATION)
            throw new TaskBoardError("This coverage is not in Desktop Chats.", 409);
          await endCoverageShift(
            board,
            directory,
            instanceId,
            id,
            active_shift_id,
            expected_revision,
            true
          );
          const saved = board.getCoverage(id);
          if (!board.cancellationAwaitingWindDown(id, saved.revision))
            cancelCoverage(board, id, expected_revision, allowCoverageWrites);
        } else {
          cancelCoverage(board, id, expected_revision, allowCoverageWrites);
        }
        respond(
          response,
          200,
          managedCoverage(board, id, allowCoverageWrites, allowWindDown)
        );
      } else if (request2.method === "POST" && coverageDisable) {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(
          response,
          200,
          await disableCoverageShift(
            board,
            directory,
            instanceId,
            coverageDisable[1],
            Number(coverageDisable[2]),
            allowCoverageWrites
          )
        );
      } else if (request2.method === "POST" && (path === "/coverage" || coverageShift)) {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(
          response,
          200,
          coverageShift ? await armCoverageShift(
            board,
            directory,
            instanceId,
            coverageShift[1],
            Number(coverageShift[2]),
            allowCoverageWrites
          ) : await reserveCoverage(
            board,
            directory,
            await readTicket(request2),
            allowCoverageWrites
          )
        );
      } else if (request2.method === "GET" && path === "/coverage/current") {
        respond(response, 200, board.coverageDisplay());
      } else if (request2.method === "GET" && path === "/coverage/pending") {
        const { window, previous, cancellations, edits } = board.pendingCoverage(allowCoverageWrites);
        respond(response, 200, {
          window: window ? coverageSnapshot(window, allowCoverageWrites) : null,
          previous,
          cancellations,
          edits,
          can_schedule: allowCoverageWrites
        });
      } else if (request2.method === "GET" && coverage) {
        respond(
          response,
          200,
          managedCoverage(board, coverage[1], allowCoverageWrites, allowWindDown)
        );
      } else if (request2.method === "GET" && path === "/on-call-board") {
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
      } else if (request2.method === "POST" && path === "/on-call/reports") {
        respond(response, 201, board.createReport(await readTicket(request2)));
      } else if (request2.method === "POST" && reportComments) {
        respond(
          response,
          200,
          board.commentAction(
            decodeURIComponent(reportComments[1]),
            await readTicket(request2),
            "on_call"
          )
        );
      } else if (request2.method === "GET" && report) {
        respond(response, 200, board.getReport(decodeURIComponent(report[1])));
      } else if (request2.method === "PATCH" && report) {
        respond(
          response,
          200,
          board.updateReport(decodeURIComponent(report[1]), await readTicket(request2))
        );
      } else if (request2.method === "GET" && path === "/task-board") {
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
      } else if (request2.method === "POST" && path === "/tickets") {
        respond(response, 201, board.createTicket(await readTicket(request2)));
      } else if (request2.method === "POST" && comments) {
        respond(
          response,
          200,
          board.commentAction(decodeURIComponent(comments[1]), await readTicket(request2))
        );
      } else if (request2.method === "GET" && ticket) {
        respond(response, 200, board.getTicket(decodeURIComponent(ticket[1])));
      } else if (request2.method === "PATCH" && ticket) {
        respond(
          response,
          200,
          board.updateTicket(decodeURIComponent(ticket[1]), await readTicket(request2))
        );
      } else if (request2.method === "PATCH" && lane) {
        const { name } = await readTicket(request2);
        respond(response, 200, board.renameLane(decodeURIComponent(lane[1]), name));
      } else if (request2.method === "POST" && path === "/sprints") {
        respond(response, 201, board.createSprint(await readTicket(request2)));
      } else if (request2.method === "PATCH" && sprint) {
        respond(
          response,
          200,
          board.updateSprint(Number(sprint[1]), await readTicket(request2))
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
  const reportingToken = randomBytes(32).toString("hex");
  const file = reportingFile(directory);
  const server = createBoardServer(board, token, directory, reportingToken, {
    allowCoverageWrites: true,
    allowWindDown: true
  });
  server.once("close", () => board.close());
  server.listen(port, "127.0.0.1", () => {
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
  if (!process.versions.electron || !Number.isInteger(port) || port < 1 || port > 65535 || !directory || !isAbsolute2(directory) || !token) {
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
