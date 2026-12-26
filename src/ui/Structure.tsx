import type { Worker } from '../shared/office';
import type { StaffPlace } from '../shared/structure';
import type { Texts } from '../shared/texts';
import { Avatar, jobOf } from './parts';

interface StructureProps {
  places: readonly StaffPlace[];
  workers: readonly Worker[];
  /** The name of the one who is not hired yet. */
  fresh?: string;
  texts: Texts;
}

/** The company as a tree: everybody is under the one who oversees them. */
export function Structure({ places, workers, fresh = '', texts }: StructureProps) {
  const t = texts.structure;
  const level = (managerId: string | null) => {
    const here = places.filter((place) => place.managerId === managerId);
    return here.length > 0 && (
      <ul className={managerId === null ? 'structure' : undefined}>
        {here.map(({ workerId, rank }) => {
          const worker = workers.find(({ id }) => id === workerId);
          return (
            <li key={workerId}>
              <p><Avatar worker={worker ?? { id: workerId, name: fresh || '?' }} workers={workers} />
                <span><b>{worker?.name ?? fresh}</b><small>{t.ranks[rank]}, {worker ? jobOf(worker, texts) : t.fresh}</small></span></p>
              {level(workerId)}
            </li>
          );
        })}
      </ul>
    );
  };
  return level(null);
}
