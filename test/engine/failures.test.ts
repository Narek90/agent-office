import { afterEach, describe, expect, it } from 'vitest';
import { filesContaining, realKey, TestOffice } from './office';

let office: TestOffice;
afterEach(async () => { await office.close(); });

describe('failures and secrets', () => {
  it('reports a refused key without showing it', async () => {
    office = await TestOffice.open();
    const { engine, model, project } = office;
    model.play({ status: 401, message: `invalid x-api-key: ${realKey}` });
    await engine.start();
    await engine.send(await engine.createSession(project, 'Ошибка'), office.message('Привет'));
    const error = await office.waitFor('error');
    expect(error).toMatchObject({ kind: 'model', statusCode: 401 });
    expect(error.message).toContain('***');
    await engine.stop();
    expect(filesContaining(office.root, realKey)).toEqual([]);
  });

  it('stopping a task ends the request to the model', async () => {
    office = await TestOffice.open();
    const { engine, model, project } = office;
    model.play({ hang: true });
    await engine.start();
    const session = await engine.createSession(project, 'Стоп');
    await engine.send(session, office.message('Думай долго'));
    await expect.poll(() => model.requests.length, { timeout: 10_000 }).toBe(1);
    await engine.abort(session);
    await office.waitFor('status', (event) => event.status === 'idle');
    await expect.poll(() => model.closedEarly, { timeout: 5_000 }).toBe(1);
  });

  it('commands of the worker cannot read the passwords of the engine', async () => {
    office = await TestOffice.open();
    const { engine, model, project } = office;
    model.play({ tool: 'bash', input: { command: 'env', description: 'variables' } }, { text: 'Готово' });
    await engine.start();
    await engine.send(await engine.createSession(project, 'Переменные'), office.message('Покажи'));
    await engine.answerPermission((await office.waitFor('permission')).id, 'once');
    await office.waitFor('status', (event) => event.status === 'idle');
    const seen = JSON.stringify(model.requests[1]?.body);
    expect(seen).toMatch(/SYSTEMROOT=/i);
    expect(seen).not.toContain(realKey);
    expect(seen).not.toContain(office.proxy.password);
    expect(seen).toMatch(/OPENCODE_SERVER_PASSWORD=\\n/);
    expect(seen).toMatch(/OPENCODE_CONFIG_CONTENT=\\n/);
  });
});
