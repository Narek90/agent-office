import type { ConnectionView } from '../shared/connections';
import type { OfficeView } from '../shared/office';
import { fill, type Texts } from '../shared/texts';
import { clean, type Hidden } from './report';

export interface ReportFacts {
  version: string;
  engine: string;
  system: string;
  memory: number;
  at: string;
  connections: ConnectionView[];
  office: OfficeView;
  journal: string;
  hidden: Hidden[];
}

const shownTasks = 20;

/** Numbers and errors only: no names of workers, no texts of tasks, no folders and no keys. */
export function makeReport(facts: ReportFacts, texts: Texts): string {
  const t = texts.report;
  const { office, connections } = facts;
  const hidden: Hidden[] = [
    ...facts.hidden,
    ...office.projects.map(({ path }) => ({ text: path, as: t.folder })),
    ...connections.flatMap(({ service, address }) => service === 'other' && address !== null ? [{ text: address, as: t.address }] : []),
  ];
  const failed = office.tasks.filter(({ state, reason }) => state === 'error' || (state === 'stopped' && reason !== 'by-you'))
    .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? '')).slice(0, shownTasks);
  const counts = Object.entries(Object.groupBy(office.tasks, ({ state }) => state)).map(([state, tasks]) => `${state} ${String(tasks.length)}`);
  const lines = [
    `${texts.appName} ${facts.version}`,
    `${t.at}: ${facts.at}`,
    `${t.system}: ${facts.system}, ${fill(t.memory, { count: String(Math.round(facts.memory / 1024 ** 3)) })}`,
    `${t.engine}: OpenCode ${facts.engine}`,
    '',
    `${t.connections}:`,
    ...list(connections.map(({ service, models, problem }) => `${service}, ${fill(t.models, { count: String(models.length) })}, ${problem ?? 'ok'}`), t.none),
    `${t.office}: ${fill(t.counts, { workers: String(office.workers.length), projects: String(office.projects.length), tasks: counts.join(', ') || '0' })}`,
    `${t.limits}: ${String(office.limit)}, ${String(office.spendingLimits.dayMoney)} $, ${String(office.spendingLimits.taskTokens)}`,
    '',
    `${t.failedTasks}:`,
    ...list(failed.map(({ endedAt, state, reason, detail }) => [endedAt, state, reason, clean(detail, hidden).replace(/\s+/g, ' ').slice(0, 300)].filter(Boolean).join(' ')), t.none),
    '',
    `${t.journal}:`,
    clean(facts.journal, hidden) || t.none,
  ];
  return `${lines.join('\n')}\n`;
}

const list = (lines: string[], none: string): string[] => lines.length === 0 ? [`- ${none}`] : lines.map((line) => `- ${line}`);
