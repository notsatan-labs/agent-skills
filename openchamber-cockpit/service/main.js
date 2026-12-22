// service/main.ts
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { isAbsolute, join } from "node:path";

// service/task-board.ts
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
var MIGRATIONS = ["schema.sql", "ticket-details.sql"];
var TaskBoardError = class extends Error {
  status;
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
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
function ticketId(key) {
  const match = /^CPK[:-]([1-9]\d*)$/i.exec(key.trim());
  const id = Number(match?.[1]);
  if (!Number.isSafeInteger(id)) {
    throw new TaskBoardError("Enter a ticket key such as CPK:42.");
  }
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
function taskCard({ key, title, lane_id }) {
  return { key, title, lane_id };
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
      if (typeof version !== "number" || version < 0 || version > MIGRATIONS.length) {
        throw new Error("This Cockpit database requires a newer version of the extension.");
      }
      for (let i = version; i < MIGRATIONS.length; i++) {
        database.exec(readFileSync(new URL(MIGRATIONS[i], import.meta.url), "utf8"));
        database.exec(`PRAGMA user_version = ${i + 1}`);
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
  const readArchived = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, placement.lane_id
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NOT NULL
        ORDER BY placement.archived_at DESC, placement.ticket_id DESC
    `);
  const readTicket2 = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, placement.lane_id, placement.sort_rank,
            tickets.body_md, tickets.row_version, tickets.resolved_at IS NOT NULL AS resolved,
            placement.archived_at IS NOT NULL AS archived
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
  const insertPlacement = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank) VALUES (?, 'task', ?, ?)
    `);
  const insertEvent = database.prepare(`
        INSERT INTO ticket_events (ticket_id, kind, actor, changed_fields) VALUES (?, ?, 'human', ?)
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
        SET lane_id = ?, sort_rank = ?,
            archived_at = CASE WHEN ? THEN coalesce(archived_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END
        WHERE ticket_id = ?
    `);
  const updateLane = database.prepare(
    "UPDATE task_board_lanes SET name = ? WHERE id = ? AND name <> ?"
  );
  function requireTask(id) {
    const ticket = readTicket2.get(id);
    if (!ticket) throw new TaskBoardError("Task ticket not found.", 404);
    return ticket;
  }
  function detail(id, ticket) {
    return {
      ...taskCard(ticket),
      body_md: ticket.body_md,
      row_version: ticket.row_version,
      resolved: ticket.resolved === 1,
      archived: ticket.archived === 1,
      activity: readActivity.all(id).map((event) => ({
        id: event.id,
        kind: event.kind,
        created_at: event.created_at,
        changed_fields: JSON.parse(event.changed_fields)
      }))
    };
  }
  function lane(value) {
    if (typeof value !== "string" || !findLane.get(value)) {
      throw new TaskBoardError("Choose a Task board lane.");
    }
    return value;
  }
  return {
    snapshot() {
      return transact(database, "BEGIN", () => ({
        revision: requiredRow(readRevision.get()).revision,
        lanes: readLanes.all().map(({ id, name }) => ({
          id,
          name
        })),
        tickets: readTickets.all().map(taskCard),
        archived: readArchived.all().map(taskCard)
      }));
    },
    createTicket({ title, body_md = "", lane_id }) {
      const name = ticketTitle(title);
      const notes = ticketNotes(body_md);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const laneId = lane(lane_id);
        const rank = requiredRow(nextLaneRank.get(laneId)).rank;
        const row = requiredRow(insertTicket.get(name, notes));
        const id = row.id;
        insertPlacement.run(id, laneId, rank);
        insertEvent.run(id, "created", "[]");
        bumpRevision.run();
        return { key: `CPK:${id}`, row_version: row.row_version };
      });
    },
    getTicket(key) {
      const id = ticketId(key);
      return transact(database, "BEGIN", () => detail(id, requireTask(id)));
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
        if (typeof resolved !== "boolean" || typeof archived !== "boolean") {
          throw new TaskBoardError("Ticket status and archive flags must be boolean.");
        }
        const values = {
          title,
          body_md: notes,
          lane_id: laneId,
          resolved: Number(resolved),
          archived: Number(archived)
        };
        const fields = Object.entries(values).filter(([name, value]) => previous[name] !== value).map(([name]) => name);
        if (fields.length === 0) return detail(id, previous);
        const rank = laneId === previous.lane_id ? previous.sort_rank : requiredRow(nextLaneRank.get(laneId)).rank;
        updateContent.run(title, notes, Number(resolved), id);
        if (fields.includes("lane_id") || fields.includes("archived")) {
          updatePlacement.run(laneId, rank, Number(archived), id);
        }
        insertEvent.run(id, "edited", JSON.stringify(fields));
        bumpRevision.run();
        return detail(id, requireTask(id));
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
      const target = request.url;
      if (!target?.startsWith("/") || target.startsWith("//")) {
        throw new TaskBoardError("The request path is invalid.");
      }
      const path = new URL(target, "http://127.0.0.1").pathname;
      const ticket = /^\/tickets\/([^/]+)$/.exec(path);
      const lane = /^\/lanes\/([^/]+)$/.exec(path);
      if (request.method === "GET" && path === "/health") {
        respond(response, 200, { ok: true });
      } else if (request.method === "GET" && path === "/task-board") {
        respond(response, 200, board.snapshot());
      } else if (request.method === "POST" && path === "/tickets") {
        respond(response, 201, board.createTicket(await readTicket(request)));
      } else if (request.method === "GET" && ticket) {
        respond(response, 200, board.getTicket(decodeURIComponent(ticket[1])));
      } else if (request.method === "PATCH" && ticket) {
        respond(
          response,
          200,
          board.updateTicket(decodeURIComponent(ticket[1]), await readTicket(request))
        );
      } else if (request.method === "PATCH" && lane) {
        const { name } = await readTicket(request);
        respond(response, 200, board.renameLane(decodeURIComponent(lane[1]), name));
      } else {
        respond(response, 404, { error: "Not found" });
      }
    } catch (error) {
      if (error instanceof TaskBoardError) {
        respond(response, error.status, { error: error.message });
      } else if (error instanceof URIError) {
        respond(response, 400, { error: "The request path is invalid." });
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
