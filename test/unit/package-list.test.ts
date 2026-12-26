import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

interface Package { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }

// Some versions of npm leave such packages out and do not mind. Newer ones, as on GitHub, then refuse to install anything.
it('the list of packages has everything that the packages in it need', () => {
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, Package> };
  const isListed = (from: string, name: string): boolean => {
    for (let place = from; ; place = place.slice(0, Math.max(0, place.lastIndexOf('/node_modules/')))) {
      if (`${place ? `${place}/` : ''}node_modules/${name}` in packages) return true;
      if (place === '') return false;
    }
  };
  const missing = Object.entries(packages).flatMap(([from, { dependencies, optionalDependencies }]) =>
    Object.keys({ ...dependencies, ...optionalDependencies }).filter((name) => !isListed(from, name)).map((name) => `${from} needs ${name}`));
  expect(missing).toEqual([]);
});
