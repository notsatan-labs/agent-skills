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

// agent/reporting-client.ts
import { request } from "node:http";
var MAX_RESPONSE = 1024 * 1024;
var UNAVAILABLE = "The reporting service is unavailable. Open the chat in the Desktop instance running the extension.";
async function reportRequest(endpoint, context, method, path, input) {
  let reply;
  try {
    const { port, token } = readReportingAddress(endpoint);
    const body = input === void 0 ? void 0 : JSON.stringify(input);
    const signal = AbortSignal.any([context.signal, AbortSignal.timeout(5e3)]);
    reply = await new Promise((resolve, reject) => {
      const call = request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          agent: false,
          headers: {
            authorization: `Bearer ${token}`,
            "x-reporting-session": context.sessionID,
            ...body === void 0 ? {} : {
              "content-type": "application/json",
              "content-length": Buffer.byteLength(body)
            }
          },
          signal
        },
        (response) => {
          const chunks = [];
          let size = 0;
          response.on("error", reject);
          response.on("data", (part) => {
            size += part.length;
            if (size > MAX_RESPONSE)
              response.destroy(new Error("Large reporting response."));
            else chunks.push(part);
          });
          response.once("end", () => {
            try {
              resolve({
                status: response.statusCode ?? 0,
                data: JSON.parse(Buffer.concat(chunks).toString("utf8"))
              });
            } catch (error) {
              reject(error);
            }
          });
        }
      );
      call.once("error", reject);
      call.end(body);
    });
  } catch {
    context.signal.throwIfAborted();
    throw new Error(UNAVAILABLE);
  }
  const { data, status } = reply;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(UNAVAILABLE);
  if (status === 200 || status === 201) return data;
  if ([400, 403, 404, 409].includes(status) && "error" in data && typeof data.error === "string") {
    throw new Error(data.error);
  }
  throw new Error(UNAVAILABLE);
}

// agent/fleet-tools.ts
var ID = { type: "integer", minimum: 1 };
var TITLE = { type: "string", minLength: 1, maxLength: 120 };
var AUTOMATION = { type: "string", pattern: "^[a-zA-Z0-9_.:-]{1,80}$" };
function fleetTools(endpoint) {
  function tool(name, description, action, properties, required) {
    return {
      name,
      description,
      input: { type: "object", properties, required, additionalProperties: false },
      options: { codemode: false },
      async execute(input, context) {
        const result = await reportRequest(
          endpoint,
          context,
          "POST",
          `/agent/fleet/${action}`,
          input
        );
        return { content: JSON.stringify(result) };
      }
    };
  }
  return [
    tool(
      "cpk_reset_cards",
      "Show the active shift\u2019s worker cards. Retries preserve its cards.",
      "reset",
      { shift_id: ID },
      []
    ),
    tool(
      "cpk_register_worker",
      "Give an existing worker chat a card in your shift.",
      "register-worker",
      {
        worker_session_id: { type: "string", pattern: "^ses_[a-zA-Z0-9_-]{1,120}$" },
        title: TITLE,
        shift_id: ID
      },
      ["worker_session_id", "title"]
    ),
    tool(
      "cpk_update_card",
      "Update a worker card\u2019s title, latest summary, or status.",
      "update-worker",
      {
        worker_id: ID,
        title: TITLE,
        summary: { type: "string", maxLength: 600 },
        status: { type: "string", enum: ["running", "sleeping", "finished"] }
      },
      ["worker_id"]
    ),
    tool(
      "cpk_remove_worker_card",
      "Hide this worker card without stopping its chat.",
      "remove-worker",
      { worker_id: ID },
      ["worker_id"]
    ),
    tool(
      "cpk_register_automation",
      "Add a named automation to your worker card.",
      "register-automation",
      { worker_id: ID, automation_id: AUTOMATION, label: TITLE },
      ["worker_id", "automation_id", "label"]
    ),
    tool(
      "cpk_report_automation_run",
      "Report the latest result of a registered automation.",
      "report-automation",
      {
        worker_id: ID,
        automation_id: AUTOMATION,
        status: { type: "string", enum: ["succeeded", "failed"] },
        detail: { type: "string", maxLength: 400 }
      },
      ["worker_id", "automation_id", "status"]
    )
  ];
}

// agent/report-tools.ts
var TICKET_KEY_INPUT = { type: "string", description: "Ticket key, such as CPK:42." };
function requireCpk(value) {
  const id = parseTicketId(value);
  if (id === null) throw new Error("Enter a ticket key such as CPK:42.");
  return `CPK:${id}`;
}
var TITLE2 = { type: "string", minLength: 1, maxLength: 200 };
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
function reportTools(endpoint) {
  return [
    ...fleetTools(endpoint),
    {
      name: "cpk_register_lead",
      description: "Register this scheduled chat as the Lead for its coverage shift.",
      input: {
        type: "object",
        properties: { shift_id: { type: "integer", minimum: 1 } },
        required: ["shift_id"],
        additionalProperties: false
      },
      options: { codemode: false },
      async execute(input, context) {
        const lead = await reportRequest(
          endpoint,
          context,
          "POST",
          "/agent/coverage/register-lead",
          { shift_id: input.shift_id }
        );
        return { content: JSON.stringify(lead) };
      }
    },
    {
      name: "cpk_render_prompts",
      description: "Rebuild the local prompt files and return their directory for your active shift.",
      input: {
        type: "object",
        properties: { shift_id: { type: "integer", minimum: 1 } },
        required: ["shift_id"],
        additionalProperties: false
      },
      options: { codemode: false },
      async execute({ shift_id }, context) {
        const prepared = await reportRequest(
          endpoint,
          context,
          "POST",
          "/agent/coverage/render-prompts",
          { shift_id }
        );
        return { content: JSON.stringify(prepared) };
      }
    },
    {
      name: "cpk_create_ticket",
      description: "Create an On-Call report in Reports Backlog and return its CPK.",
      input: {
        type: "object",
        properties: {
          title: TITLE2,
          body_md: NOTES,
          report_status: STATUS,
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
        required: ["title", "body_md", "report_status"],
        additionalProperties: false
      },
      options: { codemode: false },
      async execute(input, context) {
        const ticket = await reportRequest(
          endpoint,
          context,
          "POST",
          "/agent/reports",
          input
        );
        return { content: JSON.stringify(ticket) };
      }
    },
    {
      name: "cpk_get_ticket",
      description: "Read a known CPK ticket, its revision, and its published evidence.",
      input: {
        type: "object",
        properties: { cpk: TICKET_KEY_INPUT },
        required: ["cpk"],
        additionalProperties: false
      },
      options: { codemode: false },
      async execute({ cpk }, context) {
        const key = requireCpk(cpk);
        const ticket = await reportRequest(
          endpoint,
          context,
          "GET",
          `/agent/tickets/${key}`
        );
        return { content: JSON.stringify(ticket) };
      }
    },
    {
      name: "cpk_update_ticket",
      description: "Update an On-Call report using its current detail revision. Move buckets only when requested.",
      input: {
        type: "object",
        properties: {
          cpk: TICKET_KEY_INPUT,
          expected_detail_revision: { type: "integer", minimum: 1 },
          changes: {
            type: "object",
            properties: {
              title: TITLE2,
              body_md: NOTES,
              report_status: STATUS,
              sources: SOURCES,
              bucket: { type: "string", enum: ["backlog", "attention"] },
              priority_rank: { type: ["integer", "null"], enum: [null, 1, 2, 3] }
            },
            additionalProperties: false
          }
        },
        required: ["cpk", "expected_detail_revision", "changes"],
        additionalProperties: false
      },
      options: { codemode: false },
      async execute({ cpk, expected_detail_revision, changes }, context) {
        const key = requireCpk(cpk);
        const ticket = await reportRequest(
          endpoint,
          context,
          "PATCH",
          `/agent/reports/${key}`,
          {
            expected_detail_revision,
            changes
          }
        );
        return { content: JSON.stringify(ticket) };
      }
    },
    {
      name: "cpk_draft_ticket_comment",
      description: "Draft a comment or an edit to your own comment on an On-Call report for human approval.",
      input: {
        type: "object",
        properties: {
          cpk: TICKET_KEY_INPUT,
          body_md: { ...NOTES, minLength: 1 },
          comment_id: { type: "integer", minimum: 1 }
        },
        required: ["cpk", "body_md"],
        additionalProperties: false
      },
      options: { codemode: false },
      async execute({ cpk, body_md, comment_id }, context) {
        const key = requireCpk(cpk);
        const draft = await reportRequest(
          endpoint,
          context,
          "POST",
          `/agent/reports/${key}/comments`,
          {
            body_md,
            comment_id
          }
        );
        return { content: JSON.stringify(draft) };
      }
    }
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
function attachChatTool(endpoint) {
  return {
    name: "cpk_attach_chat",
    description: "Link this chat to the CPK ticket the user specifies.",
    input: {
      type: "object",
      properties: { cpk: TICKET_KEY_INPUT },
      required: ["cpk"],
      additionalProperties: false
    },
    options: { codemode: false },
    async execute(input, context) {
      const cpk = requireCpk(input.cpk);
      const result = await reportRequest(endpoint, context, "POST", "/agent/attach-chat", {
        cpk
      });
      if (result.key !== cpk || typeof result.attached !== "boolean") {
        throw new Error("The reporting service did not confirm the chat attachment.");
      }
      return {
        content: result.attached ? `Linked this chat to ${cpk}.` : `This chat is already linked to ${cpk}.`
      };
    }
  };
}
var index_default = {
  id: "cpk-reporting",
  async setup(ctx) {
    const file = managedReportingFile(process.env.OPENCODE_CONFIG);
    if (!file) return;
    await ctx.tool.transform((tools) => {
      tools.add(attachChatTool(file));
      for (const tool of reportTools(file)) tools.add(tool);
    });
  }
};
export {
  attachChatTool,
  index_default as default
};
