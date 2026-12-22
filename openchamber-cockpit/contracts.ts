export interface TaskLane {
    id: string;
    name: string;
}

export interface TaskCard {
    key: string;
    title: string;
    lane_id: string;
}

export interface TaskBoardSnapshot {
    revision: number;
    lanes: TaskLane[];
    tickets: TaskCard[];
    archived: TaskCard[];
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
    resolved: boolean;
    archived: boolean;
    activity: TicketActivity[];
}

export interface CreatedTicket {
    key: string;
    row_version: number;
}
