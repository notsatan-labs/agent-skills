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
}

export interface CreatedTicket {
    key: string;
    row_version: number;
}
