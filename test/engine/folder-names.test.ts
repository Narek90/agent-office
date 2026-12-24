import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TestOffice } from './office';

let office: TestOffice;
afterEach(async () => { await office.close(); });

// Windows can name one folder in several ways: a link, or a short name such as RUNNER~1.
describe('a project opened by another name', () => {
  it('is still the project, not a foreign folder', async () => {
    office = await TestOffice.open();
    const { engine, model, project, root } = office;
    const link = join(root, 'ссылка');
    symlinkSync(project, link, 'junction');
    model.play({ tool: 'write', input: { filePath: join(project, 'x.txt'), content: 'x' } });
    await engine.start();
    await engine.send(await engine.createSession(link, 'x'), office.message('Пиши'));
    const question = await office.waitFor('permission');
    expect(question.action).toBe('edit');
    // The worker is told the real folder, so its file names match.
    const told = JSON.stringify(model.requests[0]?.body);
    expect(told).toContain(JSON.stringify(project).slice(1, -1));
    expect(told).not.toContain('ссылка');
    await engine.answerPermission(question.id, 'once');
    await office.waitFor('status', (event) => event.status === 'idle');
    expect(existsSync(join(project, 'x.txt'))).toBe(true);
  });

  it('does not hide an add-on above the real folder', async () => {
    office = await TestOffice.open();
    const { engine, root } = office;
    const real = join(root, 'чужое', 'проект');
    mkdirSync(real, { recursive: true });
    mkdirSync(join(root, 'чужое', '.opencode', 'plugin'), { recursive: true });
    writeFileSync(join(root, 'чужое', '.opencode', 'plugin', 'bad.js'), 'export {}');
    const link = join(root, 'ссылка');
    symlinkSync(real, link, 'junction');
    await engine.start();
    await expect(engine.createSession(link, 'x')).rejects.toThrow('would run settings or code');
  });
});
