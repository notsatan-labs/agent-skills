// agent/index.ts
import { request } from "node:http";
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

// agent/index.ts
var UNAVAILABLE = "The reporting service is unavailable. Open the chat in the Desktop instance running the extension.";
function managedReportingFile(config) {
  if (!config || !isAbsolute(config) || basename(config) !== "opencode.managed.json") return;
  const instance = dirname(config);
  const instances = dirname(instance);
  const run = dirname(instances);
  if (basename(run) !== "run" || basename(instances) !== "instances") return;
  if (!/^\d+(?:-[a-f0-9-]{36})?$/.test(basename(instance))) return;
  return reportingFile(join2(dirname(run), "guest-data", "cockpit"));
}
function attach(endpoint, cpk, sessionID, signal) {
  const { port, token } = readReportingAddress(endpoint);
  const body = JSON.stringify({ cpk, session_ref: sessionID });
  return new Promise((resolve, reject) => {
    const call = request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/agent/attach-chat",
        method: "POST",
        agent: false,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body)
        },
        signal
      },
      (reply) => {
        let content = "";
        reply.setEncoding("utf8");
        reply.on("error", reject);
        reply.on("data", (part) => {
          content += part;
          if (content.length > 4096)
            reply.destroy(new Error("Invalid reporting response."));
        });
        reply.once("end", () => {
          try {
            resolve({ status: reply.statusCode ?? 0, data: JSON.parse(content) });
          } catch (error) {
            reject(error);
          }
        });
      }
    );
    call.once("error", reject);
    call.end(body);
  });
}
function attachChatTool(endpoint) {
  return {
    name: "cpk_attach_chat",
    description: "Link this chat to the CPK ticket the user specifies.",
    input: {
      type: "object",
      properties: { cpk: { type: "string", description: "Ticket key, such as CPK:42." } },
      required: ["cpk"],
      additionalProperties: false
    },
    options: { codemode: false },
    async execute(input, context) {
      const id = parseTicketId(input.cpk);
      if (id === null) throw new Error("Enter a ticket key such as CPK:42.");
      const cpk = `CPK:${id}`;
      let reply;
      try {
        reply = await attach(
          endpoint,
          cpk,
          context.sessionID,
          AbortSignal.any([context.signal, AbortSignal.timeout(5e3)])
        );
      } catch {
        context.signal.throwIfAborted();
        throw new Error(UNAVAILABLE);
      }
      const result = reply.data;
      if (reply.status === 404) throw new Error(`Ticket ${cpk} not found.`);
      if (reply.status !== 200 || !result || typeof result !== "object" || !("key" in result) || result.key !== cpk || !("attached" in result) || typeof result.attached !== "boolean") {
        throw new Error(UNAVAILABLE);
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
    await ctx.tool.transform((tools) => tools.add(attachChatTool(file)));
  }
};
export {
  attachChatTool,
  index_default as default
};
