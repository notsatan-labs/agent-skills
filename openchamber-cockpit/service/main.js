// service/main.ts
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { isAbsolute, join } from "node:path";

// service/task-board.ts
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
var TaskBoardInputError = class extends Error {
};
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
function requiredRow(row) {
  if (!row) throw new Error("Cockpit SQLite query did not return the expected row.");
  return row;
}
function openTaskBoard(path) {
  const database = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5e3 });
  try {
    database.exec("PRAGMA journal_mode = WAL");
    transact(database, "BEGIN IMMEDIATE", () => {
      const version = database.prepare("PRAGMA user_version").get()?.user_version;
      if (version === 0) {
        database.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
        database.exec("PRAGMA user_version = 1");
      } else if (version !== 1) {
        throw new Error("This Cockpit database requires a newer version of the extension.");
      }
    });
  } catch (error) {
    database.close();
    throw error;
  }
  const readRevision = database.prepare(
    "SELECT task_board_revision AS revision FROM app_state WHERE id = 1"
  );
  const readLanes = database.prepare("SELECT id, name FROM task_board_lanes ORDER BY position");
  const readTickets = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, placement.lane_id
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NULL
        ORDER BY placement.lane_id, placement.sort_rank, placement.ticket_id
    `);
  const findLane = database.prepare("SELECT id FROM task_board_lanes WHERE id = ?");
  const insertTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md)
        VALUES ('manual', 'human', ?, ?) RETURNING id, row_version
    `);
  const insertPlacement = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank) VALUES (?, 'task', ?, ?)
    `);
  const insertCreatedEvent = database.prepare(`
        INSERT INTO ticket_events (ticket_id, kind, actor) VALUES (?, 'created', 'human')
    `);
  const bumpRevision = database.prepare(
    "UPDATE app_state SET task_board_revision = task_board_revision + 1 WHERE id = 1"
  );
  return {
    snapshot() {
      return transact(database, "BEGIN", () => ({
        revision: requiredRow(readRevision.get()).revision,
        lanes: readLanes.all().map(({ id, name }) => ({
          id,
          name
        })),
        tickets: readTickets.all().map(({ key, title, lane_id }) => ({
          key,
          title,
          lane_id
        }))
      }));
    },
    createTicket({ title, body_md = "", lane_id }) {
      if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
        throw new TaskBoardInputError("Enter a title between 1 and 200 characters.");
      }
      if (typeof body_md !== "string" || body_md.length > 8e3) {
        throw new TaskBoardInputError("Notes must contain at most 8,000 characters.");
      }
      if (typeof lane_id !== "string") {
        throw new TaskBoardInputError("Choose a Task board lane.");
      }
      return transact(database, "BEGIN IMMEDIATE", () => {
        if (!findLane.get(lane_id)) {
          throw new TaskBoardInputError("Choose a Task board lane.");
        }
        const row = requiredRow(insertTicket.get(title.trim(), body_md));
        const id = row.id;
        insertPlacement.run(id, lane_id, id);
        insertCreatedEvent.run(id);
        bumpRevision.run();
        return { key: `CPK:${id}`, row_version: row.row_version };
      });
    },
    close() {
      database.close();
    }
  };
}

// service/main.ts
var MAX_BODY_BYTES = 64e3;
function respond(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}
async function readTicket(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      request.resume();
      throw new TaskBoardInputError("The ticket request is too large.");
    }
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TaskBoardInputError("The ticket request is not valid JSON.");
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new TaskBoardInputError("The ticket request must be a JSON object.");
  }
  return data;
}
function createCockpitServer(board, token) {
  if (!token) {
    throw new Error("Cockpit requires a service bearer token.");
  }
  const expected = Buffer.from(`Bearer ${token}`);
  return createServer({ requestTimeout: 15e3 }, async (request, response) => {
    const provided = Buffer.from(request.headers.authorization ?? "");
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      respond(response, 401, { error: "Unauthorized" });
      return;
    }
    try {
      if (request.method === "GET" && request.url === "/health") {
        respond(response, 200, { ok: true });
      } else if (request.method === "GET" && request.url === "/task-board") {
        respond(response, 200, board.snapshot());
      } else if (request.method === "POST" && request.url === "/tickets") {
        respond(response, 201, board.createTicket(await readTicket(request)));
      } else {
        respond(response, 404, { error: "Not found" });
      }
    } catch (error) {
      if (error instanceof TaskBoardInputError) {
        respond(response, 400, { error: error.message });
      } else {
        console.error("Cockpit service request failed:", error);
        respond(response, 500, { error: "Cockpit could not complete the request." });
      }
    }
  });
}
if (import.meta.main) {
  const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
  const directory = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  if (!process.versions.electron || !Number.isInteger(port) || port < 1 || port > 65535 || !directory || !isAbsolute(directory) || !token) {
    throw new Error("Launch Cockpit through OpenChamber Desktop.");
  }
  process.umask(63);
  const board = openTaskBoard(join(directory, "cockpit.sqlite"));
  const server = createCockpitServer(board, token);
  server.once("close", () => board.close());
  server.listen(port, "127.0.0.1");
  process.once("SIGTERM", () => server.close());
}
export {
  createCockpitServer
};
