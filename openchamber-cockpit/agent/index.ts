import { basename, dirname, isAbsolute, join } from 'node:path';
import { reportingFile } from '../service/reporting-address.ts';
import { type ReportingTool, reportTools } from './tools.ts';

function managedReportingFile(config: string | undefined) {
    if (!config || !isAbsolute(config) || basename(config) !== 'opencode.managed.json') return;
    // Desktop injects this path after applying user environment overrides. Adopted
    // workers keep the old instance directory under the same profile.
    const instance = dirname(config);
    const instances = dirname(instance);
    const run = dirname(instances);
    if (basename(run) !== 'run' || basename(instances) !== 'instances') return;
    if (!/^\d+(?:-[a-f0-9-]{36})?$/.test(basename(instance))) return;
    return reportingFile(join(dirname(run), 'guest-data', 'cockpit'));
}

type PluginContext = {
    tool: {
        transform: (
            edit: (tools: { add: (tool: ReportingTool) => void }) => void,
        ) => Promise<unknown>;
    };
};

export default {
    id: 'cpk-reporting',
    async setup(ctx: PluginContext) {
        const file = managedReportingFile(process.env.OPENCODE_CONFIG);
        if (!file) return;
        await ctx.tool.transform((tools) => {
            for (const tool of reportTools(file)) tools.add(tool);
        });
    },
};
