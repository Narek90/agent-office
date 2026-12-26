import type { Price } from '../../shared/connections';
import { dayOf, onDay, plus, sum, type DaySpent, type Spent } from '../../shared/spending';
import type { MeasuredUsage } from '../../proxy/usage-meter';
import type { Store } from '../store';
import { costOf } from './cost';

/** What every task has used, day by day. The cost is fixed at the moment of the request: later prices do not change it. */
export class Spending {
  private readonly tasks = new Map<string, DaySpent[]>();

  constructor(private readonly store: Store) {
    for (const { taskId, ...part } of store.usage()) this.tasks.set(taskId, [...this.of(taskId), part]);
  }

  of(taskId: string): DaySpent[] {
    return this.tasks.get(taskId) ?? [];
  }

  today(): Spent {
    const day = dayOf(new Date());
    return sum([...this.tasks.values()].map((parts) => onDay(parts, day)));
  }

  add(taskId: string, model: { connectionId: string; modelId: string; price: Price | null }, { tokens, charged, estimated }: MeasuredUsage): void {
    const at = new Date();
    const cost = charged ?? costOf(tokens, model.price);
    const part: DaySpent = { ...tokens, day: dayOf(at), cost: cost ?? 0, unpriced: cost === null, estimated };
    const old = this.of(taskId);
    const same = old.find(({ day }) => day === part.day);
    this.tasks.set(taskId, same ? old.map((item) => (item === same ? { ...plus(same, part), day: part.day } : item)) : [...old, part]);
    try {
      this.store.addUsage({ taskId, at: at.toISOString(), connectionId: model.connectionId, modelId: model.modelId, ...part });
    } catch (error) {
      // The limits still count it until the program is closed.
      console.error('Used tokens were not saved:', error);
    }
  }
}
