import { useEffect, useState } from 'react';
import { dollars, spentWords } from '../shared/money';
import { isEnded, type OfficeView, type TaskView } from '../shared/office';
import { sum, type Spent } from '../shared/spending';
import type { TeamWork } from '../shared/team-work';
import { fill, type Texts } from '../shared/texts';
import { Icon, type IconName } from './Icon';
import { Avatar, BackLink, Heading, ProblemLine, reasonWords, StateMark, Sure, taskLine, timeOf, type ScreenProps } from './parts';
import { QuestionCard } from './QuestionCard';
import { useAction } from './useOffice';

const icons: Record<TeamWork['state'], IconName> = { working: 'working', paused: 'waiting', stopped: 'stopped', done: 'done' };
function TeamState({ team, texts }: { team: TeamWork; texts: Texts }) {
  const state = team.state === 'paused' ? 'waiting' : team.state;
  return <span className={`state state-${state}`}><Icon name={icons[team.state]} />{texts.teamWork.states[team.state]}</span>;
}

const tasksOf = ({ id }: TeamWork, office: OfficeView): TaskView[] => office.tasks.filter(({ teamId }) => teamId === id);
const costOf = (team: TeamWork, office: OfficeView): Spent => sum(tasksOf(team, office).flatMap(({ spent }) => spent));

const recent = 3;
/** On the main screen: those that go on or wait, and a few that have ended. */
export function TeamWorks({ office, texts, language, go }: ScreenProps) {
  const t = texts.teamWork;
  const [all, setAll] = useState(false);
  const open = office.teams.filter(({ state }) => state === 'working' || state === 'paused');
  const ended = office.teams.filter((team) => !open.includes(team));
  if (office.teams.length === 0) return null;
  return (
    <section className="card">
      <h2>{t.works}</h2>
      <ul className="rows">
        {[...open, ...all ? ended : ended.slice(0, recent)].map((team) => {
          const steps = team.steps.filter(({ skipped }) => !skipped);
          const done = steps.filter(({ taskId }) => office.tasks.some(({ id, state }) => id === taskId && state === 'done')).length;
          return (
            <li key={team.id}>
              <span>
                <button type="button" className="link" onClick={() => { go({ name: 'team', teamId: team.id }); }}>{team.title}</button>
                <small>{fill(t.progress, { done: String(done), all: String(steps.length) })}, {timeOf(team.endedAt ?? team.createdAt, language)}</small>
              </span>
              <TeamState team={team} texts={texts} />
            </li>
          );
        })}
      </ul>
      {!all && ended.length > recent && <button type="button" className="link" onClick={() => { setAll(true); }}>{fill(t.allWorks, { count: String(office.teams.length) })}</button>}
    </section>
  );
}

export function TeamScreen({ office, texts, language, go, from, teamId }: ScreenProps & { teamId: string }) {
  const t = texts.teamWork;
  const { busy, problem, run } = useAction();
  const [report, setReport] = useState('');
  const team = office.teams.find(({ id }) => id === teamId);
  const last = team?.state === 'done' ? team.steps.findLast(({ kind, taskId, skipped }) => (kind === 'check' || kind === 'final') && taskId !== null && !skipped)?.taskId ?? null : null;
  useEffect(() => {
    let current = true;
    if (last !== null) {
      window.office.getTask(last).then((details) => {
        const said = details?.entries.findLast(({ kind }) => kind === 'worker');
        if (current && said?.kind === 'worker') setReport(said.text);
      }, () => undefined);
    }
    return () => { current = false; };
  }, [last]);

  if (!team) return <><BackLink texts={texts} go={go} from={from} /><Heading title={t.unknown} /></>;
  const tasks = tasksOf(team, office);
  const spent = costOf(team, office);
  const failed = tasks.find((task) => task.reason !== null && team.steps.some(({ taskId, skipped }) => taskId === task.id && !skipped));
  const reason = failed?.reason ? reasonWords(failed.reason, texts) : null;
  const resume = (skip: boolean): void => { run(() => window.office.resumeTeam({ id: teamId, skip })); };

  return (
    <>
      <BackLink texts={texts} go={go} from={from} />
      <Heading title={team.title}>
        {(team.state === 'working' || team.state === 'paused') && <button type="button" className="button" aria-disabled={busy} onClick={() => { run(() => window.office.stopTeam(teamId)); }}>{t.stop}</button>}
      </Heading>
      <div className="facts">
        <TeamState team={team} texts={texts} />
        <span>{office.projects.find(({ id }) => id === team.projectId)?.name}</span>
        <span>{fill(texts.task.started, { time: timeOf(team.createdAt, language) })}</span>
        {team.endedAt && <span>{fill(texts.task.ended, { time: timeOf(team.endedAt, language) })}</span>}
      </div>
      <ProblemLine problem={problem} texts={texts} />
      {(team.state === 'paused' || team.state === 'stopped') && (
        <section className="card" role="status">
          {team.state === 'paused' && <h2>{t.pausedTitle}</h2>}
          {team.problem ? <p>{texts.officeProblems[team.problem]}</p> : reason && failed && <p><b>{failed.title}: {reason.title}</b><br />{reason.text}</p>}
          <p className="hint">{t.pausedText}</p>
          <div className="actions">
            <button type="button" className="main-button" aria-disabled={busy} onClick={() => { resume(false); }}>{t.goOn}</button>
            <Sure asButton label={t.skip} question={t.skipSure} yes={t.skipYes} texts={texts} onYes={() => { resume(true); }} />
          </div>
        </section>
      )}
      {tasks.flatMap((task) => task.questions.map((question) => <QuestionCard key={question.id} {...{ task, question, office, texts, go }} />))}
      <div className="with-side">
        <div className="fields">
          {report !== '' && <section className="card"><h2>{t.result}</h2><div className="said"><p>{report}</p></div></section>}
          <section className="card">
            <h2>{t.stepsTitle}</h2>
            <ol className="rows team-steps">
              {team.steps.map((step, index) => {
                const worker = office.workers.find(({ id }) => id === step.workerId);
                const task = tasks.find(({ id }) => id === step.taskId);
                return (
                  <li key={index}>
                    {worker && <Avatar worker={worker} workers={office.workers} />}
                    <span>
                      {task ? <button type="button" className="link" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{step.title}</button> : <b>{step.title}</b>}
                      <small>{worker?.name}{task && !isEnded(task) && taskLine(task, office, texts) && `. ${taskLine(task, office, texts)}`}</small>
                    </span>
                    {step.skipped ? <span className="state">{t.skipped}</span> : task ? <StateMark state={task.state} texts={texts} /> : <span className="state">{t.notYet}</span>}
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
        <div className="fields">
          <section className="task-money" aria-label={t.money}>
            <h2>{t.money}</h2>
            <p className="money">{spentWords(spent, texts, language)}</p>
            <p className="hint">{team.limit === null ? t.noLimit : fill(t.ofLimit, { limit: dollars(team.limit, language), used: dollars(Math.max(0, spent.cost - team.usedBefore), language) })}</p>
          </section>
          <section>
            <h2>{t.goal}</h2>
            <p className="goal" tabIndex={0}>{team.text}</p>
          </section>
        </div>
      </div>
    </>
  );
}
