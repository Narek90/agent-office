import type { WorkerWords } from '../core/office';
import { fill, type Texts } from '../shared/texts';

export function workerWords({ worker: t, roles, teamWork }: Pick<Texts, 'worker' | 'roles' | 'teamWork'>): WorkerWords {
  return {
    instruction: ({ name, instruction, mode }) => `${fill(t.system, { name, instruction }).trim()}\n${t[mode]}`,
    goOn: t.goOn,
    retell: (earlier) => fill(t.retell, { text: earlier.join('\n\n') }),
    refused: t.refused, refusedLook: t.refusedLook, refusedPrivate: t.refusedPrivate, refusedNoCopy: t.refusedNoCopy,
    undone: (files) => fill(t.undone, { files: files.join(', ') }), besideMark: t.besideMark, hrLanguage: t.hrLanguage,
    job: ({ role, position }) => position || roles[role].name,
    teamStep: ({ kind, goal, plan, title, text, reports, members }) => [
      fill(t.team[kind], { goal, plan, title, text, members }),
      reports.length > 0 ? `${t.team.reports}\n\n${reports.map((report) => `${report.name}, ${report.title}:\n${report.text}`).join('\n\n')}` : '',
    ].filter(Boolean).join('\n\n'),
    stepTitle: (kind) => teamWork.kinds[kind],
  };
}
