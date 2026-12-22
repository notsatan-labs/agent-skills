export interface TaskLane {
    id: string;
    name: string;
}

export interface TaskCard {
    key: string;
    title: string;
    lane_id: string;
    resolved: boolean;
}

export interface Sprint {
    id: number;
    name: string;
    starts_on: string;
    ends_on: string;
    timezone: string;
    row_version: number;
}

export type SprintDraft = Omit<Sprint, 'id' | 'row_version'>;

export interface ActiveSprint {
    id: number;
    day: number;
    length: number;
}

export interface SprintCard extends TaskCard {
    sprint_ids: number[];
}

export interface TaskBoardSnapshot {
    revision: number;
    lanes: TaskLane[];
    tickets: SprintCard[];
    archived: SprintCard[];
    sprints: Sprint[];
    active_sprint_id: number | null;
    active_sprints: ActiveSprint[];
    selected_sprint_id: number | null;
    open_in_sprint: number;
    open_outside_sprint: number;
}

export interface TicketActivity {
    id: number;
    kind: 'created' | 'edited';
    created_at: number;
    changed_fields: string[];
}

export interface TaskTicket extends TaskCard {
    body_md: string;
    row_version: number;
    archived: boolean;
    sprints: Sprint[];
    activity: TicketActivity[];
}

export interface CreatedTicket {
    key: string;
    row_version: number;
}
