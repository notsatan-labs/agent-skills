export interface TaskLane {
    id: string;
    name: string;
}

export interface Tag {
    id: number;
    name: string;
}

export const PRIORITY_LABELS = { 1: 'Low', 2: 'Medium', 3: 'High' } as const;
export type PriorityRank = keyof typeof PRIORITY_LABELS;

export const SOURCE_LABELS = {
    jira: 'Jira',
    pr: 'Pull request',
    confluence: 'Confluence',
} as const;
export const MAX_TICKET_SOURCES = 12;

export interface TicketSource {
    kind: keyof typeof SOURCE_LABELS;
    url: string;
    title: string | null;
    context: string | null;
}

export const RELATION_LABELS = {
    related: 'Related to',
    blocks: 'Blocks',
    blocked_by: 'Blocked by',
    parent: 'Parent',
    subtask: 'Subtask',
} as const;
export const MAX_TICKET_LINKS = 12;

export interface TicketLinkInput {
    kind: keyof typeof RELATION_LABELS;
    key: string;
}

export interface TicketLink extends TicketLinkInput {
    title: string;
}

export interface TicketSession {
    session_ref: string;
    availability: 'available' | 'unavailable' | 'deleted';
    linked_at: number;
}

export interface TicketComment {
    id: number;
    author: string;
    body_md: string | null;
    pending_body_md: string | null;
    pending_token: string | null;
    approved_by: string | null;
    created_at: number;
    updated_at: number | null;
}

export interface TicketComments {
    detail_revision: number;
    comments: TicketComment[];
}

export interface TaskCard {
    key: string;
    title: string;
    lane_id: string;
    resolved: boolean;
    tags: Tag[];
    priority_rank: PriorityRank | null;
    approval_needed: boolean;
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

export interface BoardCard extends TaskCard {
    sprint_ids: number[];
    origin: string;
    comment_count: number;
    chat_availability: TicketSession['availability'] | null;
    blocked_by: string | null;
}

export interface TaskBoardSnapshot {
    revision: number;
    lanes: TaskLane[];
    tickets: BoardCard[];
    archived: BoardCard[];
    tags: Tag[];
    selected_tag_id: number | null;
    selected_priority_rank: PriorityRank | null;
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

export interface TaskTicket extends TaskCard, TicketComments {
    body_md: string;
    row_version: number;
    archived: boolean;
    sprints: Sprint[];
    sources: TicketSource[];
    links: TicketLink[];
    sessions: TicketSession[];
    activity: TicketActivity[];
}

export interface CreatedTicket {
    key: string;
    row_version: number;
}

export type ReportBucket = 'backlog' | 'attention';
export type ReportStatus = 'fyi' | 'action_required';

export interface OnCallCard {
    key: string;
    title: string;
    bucket: ReportBucket;
    report_status: ReportStatus;
    priority_rank: PriorityRank | null;
    resolved: boolean;
    approval_needed: boolean;
    activity_at: number;
}

export interface OnCallSnapshot {
    revision: number;
    bucket: ReportBucket;
    tickets: OnCallCard[];
    total: number;
    next_cursor: string | null;
}

export type CoverageMode = 'business_hours' | 'continuous';

export interface CoverageDraft {
    mode: CoverageMode;
    timezone: string;
    date_range?: boolean;
    repeat?: boolean;
    starts_on: string;
    ends_on: string;
    starts_at_time: string;
    ends_at_time: string;
    starts_now: boolean;
}

export type PreviousCoverage = Omit<CoverageDraft, 'starts_now'> & { starts_at: number };

export interface CoverageReservation extends Omit<CoverageDraft, 'starts_now'> {
    id: string;
    revision: number;
    starts_at: number;
    ends_at: number;
    effective_ends_at?: number;
    can_schedule: boolean;
    cancellation_requested_at: number | null;
    cancelled_at: number | null;
    waiting_for_wind_down?: boolean;
    wind_down?: WindDownControl | null;
    shifts: {
        occurrence: number;
        starts_at: number;
        ends_at: number;
        effective_ends_at?: number;
        attempted_at: number | null;
        native_task_id: string | null;
        disabled_at: number | null;
        missed_at: number | null;
    }[];
}

export interface WindDownReceipt {
    shift_id: number;
    requested_at: number | null;
    delivery: 'accepted' | 'failed' | 'unconfirmed' | null;
}

export interface WindDownControl extends WindDownReceipt {
    starts_at: number;
    can_request: boolean;
    can_cancel: boolean;
    active: boolean;
}

export interface CoverageSetup {
    window: CoverageReservation | null;
    previous: PreviousCoverage | null;
    cancellations: CoverageWindowSummary[];
    edits: CoverageWindowSummary[];
    can_schedule: boolean;
}

export interface CoverageEditState {
    window: CoverageReservation;
    edit:
        | (Omit<CoverageDraft, 'starts_now'> & {
              revision: number;
              actions: {
                  id: number;
                  attempted_at: number | null;
                  confirmed_at: number | null;
                  skipped_at: number | null;
              }[];
          })
        | null;
    skipped?: true;
}

export interface CoverageWindowSummary {
    id: string;
    mode: CoverageMode;
    timezone: string;
    starts_at: number;
    ends_at: number;
}

export interface CoverageDisplayWindow extends CoverageWindowSummary {
    repeat?: boolean;
    shifts: {
        starts_at: number;
        ends_at: number;
        planned_ends_at?: number;
        mode?: CoverageMode;
        timezone?: string;
    }[];
}

export interface CoverageDisplay {
    revision: number;
    window: CoverageDisplayWindow | null;
}

export interface WorkerAutomation {
    automation_id: string;
    label: string;
    outcome: 'succeeded' | 'failed' | null;
    detail: string | null;
    last_run_at: number | null;
    last_success_at: number | null;
}

export interface WorkerCard {
    id: number;
    worker_session_id: string;
    title: string;
    summary: string;
    status: 'running' | 'sleeping' | 'finished';
    reported_at: number | null;
    automations: WorkerAutomation[];
}

export interface FleetSnapshot {
    shift_id: number | null;
    revision: number;
    off_shift: boolean;
    starts_at: number | null;
    timezone: string | null;
    workers: WorkerCard[];
}

export interface OnCallReport extends OnCallCard, TicketComments {
    body_md: string;
    creator: string;
    created_at: number;
    observation: ReportObservation | null;
    row_version: number;
    archived: boolean;
    sources: TicketSource[];
    links: TicketLink[];
    sessions: TicketSession[];
    activity: TicketActivity[];
}

export interface ReportObservation {
    observed_at: number;
    trigger_id: string | null;
    finding_key: string | null;
}
