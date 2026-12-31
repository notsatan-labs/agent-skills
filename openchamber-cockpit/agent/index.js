// agent/index.ts
import { basename, dirname, isAbsolute, join as join2 } from "node:path";

// service/reporting-address.ts
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { join } from "node:path";
var MAX_ADDRESS_BYTES = 256;
function reportingFile(directory) {
  return join(directory, "reporting.json");
}
function readReportingAddress(file) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_ADDRESS_BYTES || process.getuid && (stat.uid !== process.getuid() || (stat.mode & 63) !== 0)) {
      throw new Error("Invalid reporting file.");
    }
    const data = JSON.parse(readFileSync(fd, "utf8"));
    if (!data || typeof data !== "object") throw new Error("Invalid reporting address.");
    const { port, token, pid } = data;
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || typeof pid !== "number" || !Number.isInteger(pid) || pid < 1) {
      throw new Error("Invalid reporting address.");
    }
    process.kill(pid, 0);
    return { port, token };
  } finally {
    closeSync(fd);
  }
}

// ticket-key.ts
function parseTicketId(value) {
  if (typeof value !== "string") return null;
  const match = /^CPK[:-]([1-9]\d*)$/i.exec(value.trim());
  const id = Number(match?.[1]);
  return Number.isSafeInteger(id) ? id : null;
}

// agent/tools.ts
var MAX_RESPONSE = 1024 * 1024;
var UNAVAILABLE = "The reporting service is unavailable. Open the chat in the Desktop instance running the extension.";
var ID = { type: "integer", minimum: 1 };
var WORKER_TITLE = { type: "string", minLength: 1, maxLength: 120 };
var AUTOMATION = { type: "string", pattern: "^[a-zA-Z0-9_.:-]{1,80}$" };
var TICKET_KEY = { type: "string", description: "Ticket key, such as CPK:42." };
var TITLE = { type: "string", minLength: 1, maxLength: 200 };
var NOTES = { type: "string", maxLength: 8e3 };
var STATUS = { type: "string", enum: ["fyi", "action_required"] };
var SOURCES = {
  type: "array",
  maxItems: 12,
  items: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["jira", "pr", "confluence"] },
      url: { type: "string" },
      title: { type: ["string", "null"] },
      context: { type: ["string", "null"] }
    },
    required: ["kind", "url"],
    additionalProperties: false
  }
};
function requireCpk(value) {
  const id = parseTicketId(value);
  if (id === null) throw new Error("Enter a ticket key such as CPK:42.");
  return `CPK:${id}`;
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
      if (size > MAX_RESPONSE) {
        await reader.cancel();
        throw new Error("Large reporting response.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
async function reportRequest(endpoint, context, method, path, input) {
  let status;
  let data;
  try {
    const { port, token } = readReportingAddress(endpoint);
    const body = input === void 0 ? void 0 : JSON.stringify(input);
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      redirect: "error",
      headers: {
        authorization: `Bearer ${token}`,
        connection: "close",
        "x-reporting-session": context.sessionID,
        ...body === void 0 ? {} : { "content-type": "application/json" }
      },
      body,
      signal: AbortSignal.any([context.signal, AbortSignal.timeout(15e3)])
    });
    status = response.status;
    data = await readBoundedJson(response);
  } catch {
    context.signal.throwIfAborted();
    throw new Error(UNAVAILABLE);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(UNAVAILABLE);
  if (status === 200 || status === 201) return data;
  if ([400, 403, 404, 409, 503].includes(status) && "error" in data && typeof data.error === "string") {
    throw new Error(data.error);
  }
  throw new Error(UNAVAILABLE);
}
function reportTools(endpoint) {
  function tool(name, description, properties, required, execute) {
    return {
      name,
      description,
      input: { type: "object", properties, required, additionalProperties: false },
      options: { codemode: false },
      execute
    };
  }
  const post = (name, description, path, properties, required, body) => tool(name, description, properties, required, async (input, context) => ({
    content: JSON.stringify(
      await reportRequest(endpoint, context, "POST", path, body ? body(input) : input)
    )
  }));
  return [
    tool(
      "cpk_attach_chat",
      "Link this chat to the CPK ticket the user specifies.",
      { cpk: TICKET_KEY },
      ["cpk"],
      async (input, context) => {
        const cpk = requireCpk(input.cpk);
        const result = await reportRequest(
          endpoint,
          context,
          "POST",
          "/agent/attach-chat",
          {
            cpk
          }
        );
        if (result.key !== cpk || typeof result.attached !== "boolean") {
          throw new Error("The reporting service did not confirm the chat attachment.");
        }
        return {
          content: result.attached ? `Linked this chat to ${cpk}.` : `This chat is already linked to ${cpk}.`
        };
      }
    ),
    post(
      "cpk_reset_cards",
      "Show the active shift\u2019s worker cards. Retries preserve its cards.",
      "/agent/fleet/reset",
      { shift_id: ID },
      []
    ),
    post(
      "cpk_register_worker",
      "Give an existing worker chat a card in your shift.",
      "/agent/fleet/register-worker",
      {
        worker_session_id: { type: "string", pattern: "^ses_[a-zA-Z0-9_-]{1,120}$" },
        title: WORKER_TITLE,
        shift_id: ID,
        schedule_id: {
          type: "string",
          minLength: 1,
          maxLength: 120,
          description: "Optional recurring schedule task ID targeting this worker."
        }
      },
      ["worker_session_id", "title"]
    ),
    post(
      "cpk_update_card",
      "Update a worker card\u2019s title, latest summary, status, or stored schedule_id.",
      "/agent/fleet/update-worker",
      {
        worker_id: ID,
        title: WORKER_TITLE,
        summary: { type: "string", maxLength: 600 },
        status: { type: "string", enum: ["running", "sleeping", "finished"] },
        schedule_id: {
          type: ["string", "null"],
          minLength: 1,
          maxLength: 120,
          description: "Store, update, or clear (null) the worker\u2019s schedule task ID."
        }
      },
      ["worker_id"]
    ),
    tool(
      "cpk_get_workers",
      "Read worker cards, status, last update time, automations, and stored schedule IDs for your shift.",
      { shift_id: ID },
      [],
      async ({ shift_id }, context) => ({
        content: JSON.stringify(
          await reportRequest(
            endpoint,
            context,
            "GET",
            shift_id === void 0 ? "/agent/fleet/workers" : `/agent/fleet/workers?shift_id=${encodeURIComponent(String(shift_id))}`
          )
        )
      })
    ),
    post(
      "cpk_remove_worker_card",
      "Remove this worker card, delete its schedules, and immediately force-stop its chat.",
      "/agent/fleet/remove-worker",
      { worker_id: ID },
      ["worker_id"]
    ),
    post(
      "cpk_register_automation",
      "Add a named automation to your worker card.",
      "/agent/fleet/register-automation",
      { worker_id: ID, automation_id: AUTOMATION, label: WORKER_TITLE },
      ["worker_id", "automation_id", "label"]
    ),
    post(
      "cpk_report_automation_run",
      "Report the latest result of a registered automation.",
      "/agent/fleet/report-automation",
      {
        worker_id: ID,
        automation_id: AUTOMATION,
        status: { type: "string", enum: ["ok", "updated", "failed"] },
        detail: { type: "string", maxLength: 400 }
      },
      ["worker_id", "automation_id", "status"]
    ),
    post(
      "cpk_register_lead",
      "Register this chat as the Lead for the active coverage shift.",
      "/agent/coverage/register-lead",
      { shift_id: ID },
      [],
      ({ shift_id }) => shift_id === void 0 ? {} : { shift_id }
    ),
    post(
      "cpk_complete_wind_down",
      "Report that this Lead finished winding down its shift and workers.",
      "/agent/coverage/complete-wind-down",
      {},
      [],
      () => ({})
    ),
    post(
      "cpk_render_prompts",
      "Rebuild the local prompt files and return their directory for your active shift.",
      "/agent/coverage/render-prompts",
      { shift_id: ID },
      [],
      ({ shift_id }) => shift_id === void 0 ? {} : { shift_id }
    ),
    post(
      "cpk_create_ticket",
      'Create a ticket in Cockpit. Identify whether you are a regular agent ("agent") or spawned for On-Call ("on_call").',
      "/agent/tickets",
      {
        origin: {
          type: "string",
          enum: ["agent", "on_call"],
          description: 'Required: "agent" for normal Task Board tickets, "on_call" for On-Call reports.'
        },
        title: TITLE,
        body_md: NOTES,
        report_status: {
          ...STATUS,
          description: 'Required when origin is "on_call".'
        },
        priority_rank: { type: ["integer", "null"], enum: [null, 1, 2, 3] },
        sources: SOURCES,
        observation: {
          type: "object",
          properties: {
            observed_at: {
              type: "integer",
              description: "UTC milliseconds since the Unix epoch."
            },
            trigger_id: { type: "string" },
            finding_key: { type: "string" }
          },
          required: ["observed_at"],
          additionalProperties: false
        }
      },
      ["origin", "title", "body_md"]
    ),
    tool(
      "cpk_get_ticket",
      "Read a known CPK ticket, its revision, and its published evidence.",
      { cpk: TICKET_KEY },
      ["cpk"],
      async ({ cpk }, context) => ({
        content: JSON.stringify(
          await reportRequest(
            endpoint,
            context,
            "GET",
            `/agent/tickets/${requireCpk(cpk)}`
          )
        )
      })
    ),
    tool(
      "cpk_update_ticket",
      "Update an On-Call report using its current detail revision. Move buckets only when requested.",
      {
        cpk: TICKET_KEY,
        expected_detail_revision: ID,
        changes: {
          type: "object",
          properties: {
            title: TITLE,
            body_md: NOTES,
            report_status: STATUS,
            sources: SOURCES,
            bucket: { type: "string", enum: ["backlog", "attention"] },
            priority_rank: { type: ["integer", "null"], enum: [null, 1, 2, 3] }
          },
          additionalProperties: false
        }
      },
      ["cpk", "expected_detail_revision", "changes"],
      async ({ cpk, expected_detail_revision, changes }, context) => ({
        content: JSON.stringify(
          await reportRequest(
            endpoint,
            context,
            "PATCH",
            `/agent/reports/${requireCpk(cpk)}`,
            { expected_detail_revision, changes }
          )
        )
      })
    ),
    tool(
      "cpk_draft_ticket_comment",
      "Draft a comment or an edit to your own comment on a ticket for human approval.",
      { cpk: TICKET_KEY, body_md: { ...NOTES, minLength: 1 }, comment_id: ID },
      ["cpk", "body_md"],
      async ({ cpk, body_md, comment_id }, context) => ({
        content: JSON.stringify(
          await reportRequest(
            endpoint,
            context,
            "POST",
            `/agent/reports/${requireCpk(cpk)}/comments`,
            { body_md, comment_id }
          )
        )
      })
    )
  ];
}

// agent/index.ts
function managedReportingFile(config) {
  if (!config || !isAbsolute(config) || basename(config) !== "opencode.managed.json") return;
  const instance = dirname(config);
  const instances = dirname(instance);
  const run = dirname(instances);
  if (basename(run) !== "run" || basename(instances) !== "instances") return;
  if (!/^\d+(?:-[a-f0-9-]{36})?$/.test(basename(instance))) return;
  return reportingFile(join2(dirname(run), "guest-data", "cockpit"));
}
var index_default = {
  id: "cpk-reporting",
  async setup(ctx) {
    const file = managedReportingFile(process.env.OPENCODE_CONFIG);
    if (!file) return;
    await ctx.tool.transform((tools) => {
      for (const tool of reportTools(file)) tools.add(tool);
    });
  }
};
export {
  index_default as default
};
