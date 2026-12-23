import { type ReportingTool, reportRequest } from './reporting-client.ts';

const ID = { type: 'integer', minimum: 1 };
const TITLE = { type: 'string', minLength: 1, maxLength: 120 };
const AUTOMATION = { type: 'string', pattern: '^[a-zA-Z0-9_.:-]{1,80}$' };

export function fleetTools(endpoint: string): ReportingTool[] {
    function tool(
        name: string,
        description: string,
        action: string,
        properties: ReportingTool['input']['properties'],
        required: string[],
    ): ReportingTool {
        return {
            name,
            description,
            input: { type: 'object', properties, required, additionalProperties: false },
            options: { codemode: false },
            async execute(input, context) {
                const result = await reportRequest(
                    endpoint,
                    context,
                    'POST',
                    `/agent/fleet/${action}`,
                    input,
                );
                return { content: JSON.stringify(result) };
            },
        };
    }

    return [
        tool(
            'cpk_reset_cards',
            'Show the active shift’s worker cards. Retries preserve its cards.',
            'reset',
            { shift_id: ID },
            [],
        ),
        tool(
            'cpk_register_worker',
            'Give an existing worker chat a card in your shift.',
            'register-worker',
            {
                worker_session_id: { type: 'string', pattern: '^ses_[a-zA-Z0-9_-]{1,120}$' },
                title: TITLE,
                shift_id: ID,
            },
            ['worker_session_id', 'title'],
        ),
        tool(
            'cpk_update_card',
            'Update a worker card’s title, latest summary, or status.',
            'update-worker',
            {
                worker_id: ID,
                title: TITLE,
                summary: { type: 'string', maxLength: 600 },
                status: { type: 'string', enum: ['running', 'sleeping', 'finished'] },
            },
            ['worker_id'],
        ),
        tool(
            'cpk_remove_worker_card',
            'Hide this worker card without stopping its chat.',
            'remove-worker',
            { worker_id: ID },
            ['worker_id'],
        ),
        tool(
            'cpk_register_automation',
            'Add a named automation to your worker card.',
            'register-automation',
            { worker_id: ID, automation_id: AUTOMATION, label: TITLE },
            ['worker_id', 'automation_id', 'label'],
        ),
        tool(
            'cpk_report_automation_run',
            'Report the latest result of a registered automation.',
            'report-automation',
            {
                worker_id: ID,
                automation_id: AUTOMATION,
                status: { type: 'string', enum: ['succeeded', 'failed'] },
                detail: { type: 'string', maxLength: 400 },
            },
            ['worker_id', 'automation_id', 'status'],
        ),
    ];
}
