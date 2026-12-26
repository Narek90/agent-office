import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type ElectronApplication, type Page, type TestInfo } from '@playwright/test';
import type { FakeStep } from '../fake-models/fake-model';
import { FakeServices, goodKey } from '../fake-models/fake-services';
import { enter, seed, test as base, type Office } from './office';

// The real window, the real engine and a fake model: no internet, keys or money.
const test = base.extend<{ fake: FakeServices; work: string; open: (language?: 'ru' | 'en') => Promise<Office> }>({
  // eslint-disable-next-line no-empty-pattern
  fake: async ({}, use) => {
    const fake = new FakeServices();
    await fake.start();
    await use(fake);
    await fake.stop();
  },
  // eslint-disable-next-line no-empty-pattern
  work: async ({}, use) => {
    const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'Папки работы ')));
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
  open: async ({ launch, data, fake }, use) => {
    await use(async (language = 'ru') => {
      writeFileSync(join(data, 'settings.json'), JSON.stringify({ language }));
      const office = await launch({ AGENT_OFFICE_TEST_SERVICES: JSON.stringify(fake.addresses) });
      await enter(office.page);
      return office;
    });
  },
});
// The first start of the engine in a new data folder is slow, on GitHub even more.
test.setTimeout(150_000);

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name });
const connect = async (page: Page): Promise<void> => {
  await page.getByLabel('Ключ Anthropic').fill(goodKey);
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
  await expect(page.getByText('Подключено', { exact: true })).toBeVisible();
  await nav(page, 'Офис').click();
  await page.getByRole('button', { name: 'Нанять работника' }).click();
};
/** The next folder window of Windows answers with this folder. */
const chooseFolder = (app: ElectronApplication, folder: string): Promise<void> =>
  app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: path === '', filePaths: path === '' ? [] : [path] }); }, folder);
const newFolder = (work: string, name: string): string => {
  const path = join(work, name);
  mkdirSync(path);
  return path;
};

/** Pictures of a screen in both sizes and themes. Nothing may stick out. */
const photographer = (app: ElectronApplication, page: Page, info: TestInfo) => async (name: string): Promise<void> => {
  for (const [size, width] of [['wide', 1280], ['small', 820]] as const) {
    await app.evaluate(({ BrowserWindow }, w) => { BrowserWindow.getAllWindows()[0]?.setSize(w, 800); }, width);
    for (const scheme of size === 'wide' ? ['light', 'dark'] as const : ['light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: info.outputPath(`${name}-${size}-${scheme}.png`), fullPage: true, animations: 'disabled' });
    }
    const overflow = await page.evaluate(() => {
      const { documentElement: root } = (globalThis as unknown as { document: { documentElement: { scrollWidth: number; clientWidth: number } } }).document;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow, `${name} ${size}`).toBe(0);
  }
};

test('from the first start to firing: three steps, a task in two folders, questions, a report and a second message', async ({ open, fake, work }, info) => {
  const [site, blog] = [newFolder(work, 'Сайт пекарни'), newFolder(work, 'Статьи')];
  writeFileSync(join(site, 'привет.txt'), 'старый текст');
  fake.model.choose = ({ body }): FakeStep => {
    const talk = JSON.stringify(body['messages']);
    if (talk.includes('Короче')) return { text: 'Сделал короче.' };
    if (talk.includes('tool_result')) return { text: talk.includes('Не трогай') ? 'Не стал менять.' : 'Готово! <b>Проверьте</b> файл.' };
    return { tool: 'write', input: { filePath: join(JSON.stringify(body).includes('Статьи') ? blog : site, 'привет.txt'), content: 'новый текст' } };
  };
  let { app, page } = await open();
  let shot = photographer(app, page, info);
  await shot('first-model');
  await page.getByLabel('Ключ Anthropic').fill(goodKey);
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
  await expect(page.getByRole('heading', { name: 'Выберите папку' })).toBeFocused();
  await shot('first-folder');

  // The person closes the program in the middle and comes back to the same step.
  await app.close();
  ({ app, page } = await open());
  shot = photographer(app, page, info);
  await expect(page.getByRole('heading', { name: 'Выберите папку' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить' })).toHaveCount(0);
  await chooseFolder(app, join(work, '..'));
  await page.getByRole('button', { name: 'Выбрать папку' }).click();
  await expect(page.getByRole('alert')).toContainText('Это служебная папка');
  await chooseFolder(app, blog);
  await page.getByRole('button', { name: 'Выбрать папку' }).click();
  await expect(page.getByText('Папка подходит')).toBeVisible();
  // Another folder comes instead of the first one.
  await chooseFolder(app, site);
  await page.getByRole('button', { name: 'Выбрать другую' }).click();
  await expect(page.getByRole('heading', { name: 'Сайт пекарни' })).toBeVisible();
  await expect(page.getByText('Статьи')).toHaveCount(0);
  await shot('first-folder-chosen');
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await expect(page.getByRole('heading', { name: 'Наймите первого работника' })).toBeFocused();
  await expect(page.getByLabel('Имя')).toHaveValue('Вера');
  await page.getByRole('radio', { name: 'Писатель' }).check();
  await expect(page.getByText('Править файлы самому.')).toBeVisible();
  await shot('first-worker');
  await page.getByRole('button', { name: 'Нанять и открыть офис' }).click();
  await expect(page.getByRole('heading', { name: 'Дайте первую задачу' })).toBeVisible();
  await shot('office-empty');
  await nav(page, 'История').click();
  await expect(page.getByRole('heading', { name: 'Здесь появятся ваши задачи' })).toBeVisible();
  await shot('history-empty');

  await nav(page, 'Офис').click();
  await page.getByRole('button', { name: 'Изменить' }).click();
  await expect(page.getByLabel('Инструкция')).toHaveValue(/Ты писатель/);
  await page.getByRole('radio', { name: 'Спрашивать обо всём' }).check();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByRole('heading', { name: 'Вера' })).toBeVisible();

  await page.getByRole('listitem', { name: 'Вера' }).getByRole('button', { name: 'Дать задачу', exact: true }).click();
  await page.getByRole('button', { name: 'Поставить задачу' }).click();
  await expect(page.getByRole('alert')).toContainText('Напишите, что нужно сделать');
  await page.getByLabel('Что сделать').fill('Обнови приветствие');
  // The only folder is chosen already.
  await expect(page.getByRole('checkbox', { name: 'Сайт пекарни' })).toBeChecked();
  await chooseFolder(app, blog);
  await page.getByRole('button', { name: 'Добавить папку' }).click();
  await expect(page.getByRole('checkbox', { name: 'Статьи' })).toBeChecked();
  await chooseFolder(app, join(work, '..'));
  await page.getByRole('button', { name: 'Добавить папку' }).click();
  await expect(page.getByText('Это служебная папка')).toBeVisible();
  await expect(page.getByLabel('Что сделать')).toHaveValue('Обнови приветствие');
  await expect(page.getByRole('heading', { name: 'Будет задач: 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Поставить задачу' }).click();

  const card = (project: string) => page.getByRole('article', { name: 'Изменить файлы?' }).filter({ hasText: project });
  await expect(card('Сайт пекарни')).toContainText('привет.txt', { timeout: 60_000 });
  await expect(card('Статьи')).toBeVisible({ timeout: 60_000 });
  await expect(nav(page, 'Офис')).toContainText('2');
  await card('Сайт пекарни').getByText('Посмотреть изменения').click();
  await expect(card('Сайт пекарни').locator('.removed')).toContainText('старый текст');
  expect(readFileSync(join(site, 'привет.txt'), 'utf8')).toBe('старый текст');

  // Half-typed words stay while the other question is answered.
  await card('Статьи').getByLabel('Если нет, что сделать вместо этого?').fill('Не трогай этот файл');
  await card('Сайт пекарни').getByRole('button', { name: 'Да, один раз' }).click();
  await expect(card('Сайт пекарни')).toHaveCount(0);
  await expect(card('Статьи').getByLabel('Если нет, что сделать вместо этого?')).toHaveValue('Не трогай этот файл');
  await card('Статьи').getByRole('button', { name: 'Нет' }).click();

  const ended = page.getByRole('article').filter({ hasText: 'Обнови приветствие' });
  await expect(ended).toHaveCount(2);
  await expect.poll(() => readFileSync(join(site, 'привет.txt'), 'utf8')).toBe('новый текст');
  expect(existsSync(join(blog, 'привет.txt'))).toBe(false);

  // By its name: until the task has ended, there is also a button that stops it.
  await ended.filter({ hasText: 'Сайт пекарни' }).getByRole('button', { name: 'Обнови приветствие', exact: true }).click();
  await expect(page.getByText('Готово! <b>Проверьте</b> файл.')).toBeVisible();
  await expect(page.getByText('Вы разрешили: правка, привет.txt')).toBeVisible();
  await page.getByLabel('Продолжить разговор').fill('Короче');
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByText('Сделал короче.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel('Продолжить разговор')).toHaveValue('');

  await nav(page, 'Проекты').click();
  await expect(page.getByRole('article', { name: 'Статьи' })).toContainText('Последняя задача');
  await page.getByRole('article', { name: 'Статьи' }).getByRole('button', { name: 'Убрать' }).click();
  await page.getByRole('button', { name: 'Да, убрать' }).click();
  await expect(page.getByRole('article', { name: 'Статьи' })).toHaveCount(0);
  expect(existsSync(blog)).toBe(true);

  await nav(page, 'Офис').click();
  const vera = page.getByRole('listitem', { name: 'Вера' });
  await vera.getByRole('button', { name: 'Уволить' }).click();
  await vera.getByRole('button', { name: 'Да, уволить' }).click();
  await expect(vera).toHaveCount(0);
  await page.getByText('Уволенные: 1').click();
  await page.getByRole('button', { name: 'Вернуть' }).click();
  await expect(page.getByRole('listitem', { name: 'Вера' })).toBeVisible();
});

test('closing the program in the middle loses nothing, and leaves no engine behind', async ({ open, fake, work, data }) => {
  seed(data);
  const folder = newFolder(work, 'Работа');
  fake.model.play({ tool: 'write', input: { filePath: join(folder, 'x.txt'), content: 'x' } }, { text: 'Закончил после перерыва.' });
  const first = await open();
  await connect(first.page);
  await first.page.getByRole('radio', { name: 'Спрашивать обо всём' }).check();
  await first.page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await chooseFolder(first.app, folder);
  await nav(first.page, 'Проекты').click();
  await first.page.getByRole('button', { name: 'Добавить папку' }).click();
  await first.page.getByRole('button', { name: 'Дать задачу', exact: true }).click();
  await first.page.getByLabel('Что сделать').fill('Долгая работа');
  await first.page.getByRole('button', { name: 'Поставить задачу' }).click();
  await expect(first.page.getByRole('article', { name: 'Изменить файлы?' })).toBeVisible({ timeout: 60_000 });
  const { pid } = JSON.parse(readFileSync(join(data, 'engine', 'engine.pid'), 'utf8')) as { pid: number };
  await first.app.close();
  expect(() => process.kill(pid, 0)).toThrow();

  const { page } = await open();
  await expect(page.getByRole('heading', { name: 'Прерванные задачи: 1' })).toBeVisible();
  expect(fake.model.requests).toHaveLength(1);
  await page.getByRole('button', { name: 'Продолжить все' }).click();
  await page.getByRole('article').getByRole('button', { name: 'Долгая работа', exact: true }).click();
  await expect(page.getByText('Закончил после перерыва.')).toBeVisible({ timeout: 60_000 });
});

test('messages of Windows come only when nobody looks, and a click opens the task', async ({ open, fake, work, data }) => {
  seed(data);
  const folder = newFolder(work, 'Сайт');
  fake.model.choose = ({ body }): FakeStep => {
    const talk = JSON.stringify(body['messages']);
    if (talk.includes('Сломайся')) return { status: 401, message: 'invalid x-api-key' };
    return talk.includes('tool_result') ? { text: 'Готово.' } : { tool: 'bash', input: { command: 'git status', description: 'Смотрю' } };
  };
  const { app, page } = await open();
  await connect(page);
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await chooseFolder(app, folder);
  const shown = () => app.evaluate(() => (globalThis as unknown as { shown: { title: string; body: string }[] }).shown.map(({ title, body }) => [title, body]));
  /** The window is on the screen, but the person is busy in another program. */
  const lookAway = () => app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.hide();
    BrowserWindow.getAllWindows()[0]?.showInactive();
  });
  const hide = () => app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.hide(); });
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible());
  const give = async (text: string): Promise<void> => {
    await nav(page, 'Офис').click();
    await page.getByRole('button', { name: 'Дать задачу', exact: true }).first().click();
    await page.getByLabel('Что сделать').fill(text);
    if (text === 'Проверь') await page.getByRole('button', { name: 'Добавить папку' }).click();
    await expect(page.getByRole('checkbox')).toBeChecked();
    await lookAway();
    await page.getByRole('button', { name: 'Поставить задачу' }).click();
  };
  await give('Проверь');
  await hide();
  await expect.poll(shown, { timeout: 60_000 }).toEqual([['Вера: нужен ваш ответ', 'Проверь']]);
  await app.evaluate(() => { (globalThis as unknown as { shown: { emit(event: string): void }[] }).shown[0]?.emit('click'); });
  await expect.poll(visible).toBe(true);
  await expect(page.getByRole('heading', { name: 'Проверь', exact: true })).toBeVisible();
  await lookAway();
  // The keyboard does not get lost when the question goes away.
  await page.getByRole('button', { name: 'Да, один раз' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(shown, { timeout: 20_000 }).toEqual([['Вера: задача готова', 'Проверь']]);
  await expect(page.getByRole('heading', { name: 'Проверь', exact: true })).toBeFocused();

  await give('Сломайся');
  await expect.poll(shown, { timeout: 20_000 }).toContainEqual(['Вера: работа остановилась из-за ошибки', 'Сломайся']);
  await nav(page, 'Настройки').click();
  await page.getByRole('checkbox', { name: 'Случилась ошибка' }).uncheck();
  await give('Сломайся ещё раз');
  await nav(page, 'История').click();
  await expect(page.getByRole('row').filter({ hasText: 'Сломайся ещё раз' })).toContainText('Ошибка', { timeout: 20_000 });
  expect((await shown()).filter(([, body]) => body === 'Сломайся ещё раз')).toEqual([]);
});

test('news on the screen do not touch typed words, the place of the cursor and the scroll', async ({ open, fake, work, data }) => {
  seed(data);
  const folder = newFolder(work, 'Сайт');
  fake.model.choose = (): FakeStep => ({ text: 'Очень длинный ответ, который приходит по кусочкам. '.repeat(45), delay: 60 });
  const { app, page } = await open();
  await connect(page);
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await chooseFolder(app, folder);
  await page.getByRole('button', { name: 'Дать задачу', exact: true }).first().click();
  await page.getByRole('button', { name: 'Добавить папку' }).click();
  await expect(page.getByRole('checkbox')).toBeChecked();
  await page.getByLabel('Что сделать').fill('Долгая');
  await page.getByRole('button', { name: 'Поставить задачу' }).click();
  await expect(page.locator('.task-card').getByText('Думает')).toBeVisible({ timeout: 60_000 });
  // The team shows what each one is busy with.
  await expect(page.getByRole('listitem', { name: 'Вера' })).toContainText('Долгая');

  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(820, 600); });
  await page.getByRole('button', { name: 'Дать задачу', exact: true }).first().click();
  const field = page.getByLabel('Что сделать');
  await field.pressSequentially('Недописанная задача');
  for (let step = 0; step < 5; step++) await page.keyboard.press('ArrowLeft');
  const place = () => page.evaluate("[document.activeElement.id, document.activeElement.selectionStart, Math.round(scrollY)]");
  await page.evaluate('scrollTo(0, 150)');
  const before = await place();
  expect(before).toEqual(['task-text', 14, 150]);
  // The first task ends in the meantime, and the form shows that the folder is free.
  await expect(page.getByText('Занята: Вера')).toBeVisible();
  await expect(page.getByText('Свободна')).toBeVisible({ timeout: 60_000 });
  expect(await place()).toEqual(before);
  await expect(field).toHaveValue('Недописанная задача');
  await nav(page, 'Проекты').click();
  await page.getByRole('button', { name: 'Дать задачу', exact: true }).click();
  await expect(field).toHaveValue('Недописанная задача');
});

test('edits without questions, a dangerous command in its own window, and undoing', async ({ open, fake, work, data }, info) => {
  seed(data);
  const folder = newFolder(work, 'Сайт');
  for (const name of ['главная.txt', 'цены.txt', 'старое.txt']) writeFileSync(join(folder, name), 'было');
  const write = (name: string, content: string): FakeStep => ({ tool: 'write', input: { filePath: join(folder, name), content } });
  const danger: FakeStep = { tool: 'bash', input: { command: 'Remove-Item -Recurse старое.txt; git push --force', description: 'Убираю лишнее и отправляю сайт' } };
  fake.model.play(write('главная.txt', 'стало'), write('цены.txt', 'стало'), write('новая.txt', 'x'), { tool: 'bash', input: { command: 'git status', description: 'Смотрю, что изменилось' } }, danger, { text: 'Файл не удалял.' });
  const { app, page } = await open();
  const shot = photographer(app, page, info);
  await connect(page);
  await page.getByRole('radio', { name: 'Делать всё самому' }).check();
  await expect(page.getByText('может ошибиться')).toBeVisible();
  await shot('hire-all');
  await page.getByRole('radio', { name: 'Править файлы самому' }).check();
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await chooseFolder(app, folder);
  await nav(page, 'Проекты').click();
  await page.getByRole('button', { name: 'Добавить папку' }).click();
  await page.getByRole('button', { name: 'Дать задачу', exact: true }).click();
  await page.getByLabel('Что сделать').fill('Обнови сайт');
  await page.getByRole('button', { name: 'Поставить задачу' }).click();

  // The first question is about the command: the edits needed none.
  const card = page.getByRole('article', { name: 'Выполнить команду?' });
  await expect(card).toContainText('git status', { timeout: 60_000 });
  expect(readFileSync(join(folder, 'главная.txt'), 'utf8')).toBe('стало');
  await expect(card).toContainText('Похожие: команда «git status».');
  await expect(card).toContainText('Смотрю, что изменилось');
  await shot('question-similar');
  await card.getByRole('button', { name: 'Да, и похожие в этой задаче' }).click();

  await expect(card).toContainText('Опасная команда', { timeout: 20_000 });
  await expect(card.getByRole('button')).not.toHaveText([/похожие/]);
  await shot('question-danger');
  await card.getByRole('button', { name: 'Посмотреть и ответить' }).click();
  const window = page.getByRole('dialog', { name: 'Опасная команда' });
  await expect(window).toContainText('git push --force');
  await expect(window).toContainText('Может удалить файлы');
  await expect(window).toContainText('Может отправить файлы в интернет');
  await expect(window.getByRole('button', { name: 'Нет', exact: true })).toBeFocused();
  await expect(window.getByRole('button', { name: /похожие/ })).toHaveCount(0);
  await shot('danger');
  // Closing is not an answer.
  await page.keyboard.press('Escape');
  await expect(window).toHaveCount(0);
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Посмотреть и ответить' }).click();
  await window.getByRole('button', { name: 'Нет', exact: true }).click();
  await expect(card).toHaveCount(0);

  await page.getByRole('article').filter({ hasText: 'Обнови сайт' }).getByRole('button', { name: 'Обнови сайт', exact: true }).click();
  await expect(page.getByText('Файл не удалял.')).toBeVisible({ timeout: 20_000 });
  expect(readFileSync(join(folder, 'старое.txt'), 'utf8')).toBe('было');
  writeFileSync(join(folder, 'цены.txt'), 'мои цены');
  // The person comes back from another program.
  await page.evaluate('dispatchEvent(new Event("focus"))');
  const files = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Изменённые файлы' }) });
  await expect(files.getByRole('listitem')).toHaveCount(3);
  await expect(files.getByRole('listitem').filter({ hasText: 'цены.txt' })).toContainText('изменил кто-то ещё');
  await expect(files).toContainText('Действия команд отменить нельзя.');
  await shot('changed-files');
  await files.getByRole('button', { name: 'Отменить правки' }).click();
  await files.getByRole('button', { name: 'Да, отменить' }).click();
  await expect(files.getByRole('alert')).toContainText('Не тронуто файлов: 1');
  await expect(page.getByText('Правки отменены: главная.txt, новая.txt')).toBeVisible();
  expect([readFileSync(join(folder, 'главная.txt'), 'utf8'), readFileSync(join(folder, 'цены.txt'), 'utf8'), existsSync(join(folder, 'новая.txt'))]).toEqual(['было', 'мои цены', false]);
  await shot('undone');
  await files.getByRole('button', { name: 'Всё равно вернуть' }).click();
  await files.getByRole('button', { name: 'Да, вернуть' }).click();
  await expect(files).toHaveCount(0);
  expect([readFileSync(join(folder, 'цены.txt'), 'utf8'), readFileSync(join(folder, 'цены (до отмены).txt'), 'utf8')]).toEqual(['было', 'мои цены']);
});

test('the HR agent studies a position and fills in the form, and the person hires', async ({ open, fake, data }, info) => {
  seed(data);
  const proposal = {
    position: 'Бухгалтер', summary: 'Сводит счета и готовит отчёты в таблицах.', limits: 'Не подписывает документы и не сдаёт отчётность.',
    compared: [{ name: 'Главный бухгалтер', text: 'Проверяет каждую сумму дважды.' }, { name: 'Аудитор', text: 'Ищет расхождения.' }],
    stack: [{ name: 'CSV', text: 'Открывается в Excel.' }, { name: '<b>PowerShell</b>', text: 'Быстро считает итоги.' }],
    instruction: 'Ты бухгалтер. Сверяй итоги.', mode: 'edit', level: 'economy',
    rank: 'specialist', manager: 1, why: 'Он отвечает за отчёты и заметит ошибку в суммах.', company: [{ worker: 1, rank: 'director', manager: null }],
  };
  const { app, page } = await open();
  await connect(page);
  await page.getByLabel('Имя').fill('Глеб');
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await page.getByRole('button', { name: 'Нанять работника' }).click();
  const hr = page.getByRole('region', { name: 'Агент по кадрам' });
  await hr.getByRole('button', { name: 'Подобрать' }).click();
  await expect(hr.getByRole('alert')).toHaveText('Напишите, кто вам нужен.');
  expect(fake.model.requests).toHaveLength(0);

  // Cancelled, then refused by the service, then answered.
  await hr.getByLabel('Кто вам нужен?').fill('бухгалтер');
  fake.model.play({ hang: true });
  await hr.getByLabel('Кто вам нужен?').press('Enter');
  await expect(hr.getByRole('status')).toContainText('Изучает профессию');
  await expect.poll(() => fake.model.requests.length).toBe(1);
  await hr.getByRole('button', { name: 'Отменить' }).click();
  await expect(hr.getByRole('status')).toHaveText('');
  await expect(hr.getByRole('alert')).toBeHidden();
  await expect.poll(() => fake.model.closedEarly).toBe(1);
  fake.model.play({ status: 401, message: 'invalid x-api-key' }, { text: `Вот:\n${JSON.stringify(proposal)}` });
  await hr.getByRole('button', { name: 'Подобрать' }).click();
  await expect(hr.getByRole('alert')).toContainText('Ключ не принят');
  await hr.getByRole('button', { name: 'Подобрать' }).click();
  await expect(hr.getByText('Готово: Бухгалтер.')).toBeVisible();
  const request = fake.model.requests.at(-1);
  expect(request?.headers['x-api-key']).toBe(goodKey);
  expect(request?.body['model']).toBe('claude-opus-9');
  expect(JSON.stringify(request?.body)).toContain('Write all texts in Russian');

  // Words of a model stay words.
  await expect(hr.getByText('<b>PowerShell</b>')).toBeVisible();
  await expect(page.getByLabel('Должность')).toHaveValue('Бухгалтер');
  await expect(page.getByLabel('Инструкция')).toHaveValue('Ты бухгалтер. Сверяй итоги.');
  await expect(page.getByRole('radio', { name: 'Править файлы самому' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Экономная' })).toBeChecked();
  // The agent has studied the company: the person sees who will be where, and may change it.
  await expect(hr.getByText('Руководить будет Глеб. Он отвечает за отчёты и заметит ошибку в суммах.')).toBeVisible();
  await expect(page.getByLabel('Кто руководит работником').locator('option:checked')).toHaveText('Глеб, Программист');
  const tree = page.locator('.structure').first();
  await expect(tree).toContainText('Директор, Программист');
  await page.getByLabel('Изменить места остальных').uncheck();
  await expect(tree).not.toContainText('Директор');
  await page.getByLabel('Изменить места остальных').check();
  await hr.getByText('Кого агент сравнил').click();
  await photographer(app, page, info)('hr');
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await expect(page.getByRole('listitem', { name: 'Вера' })).toContainText('Бухгалтер');
  await expect(page.getByRole('listitem', { name: 'Вера' })).toContainText('Руководит: Глеб');
  await page.getByText('Структура компании').click();
  await expect(page.locator('.structure')).toContainText('Директор, Программист');
  await photographer(app, page, info)('structure');
  // The one above the others is offered as the leader of the team.
  await page.getByRole('button', { name: 'Дать задачу команде' }).click();
  await expect(page.getByLabel('Кто руководит').locator('option:checked')).toHaveText('Глеб, Программист');
});

test('a team gets one task: a plan that the person changes, the parts one after another, a failure and the check of the leader', async ({ open, fake, work, data }, info) => {
  seed(data);
  const folder = newFolder(work, 'Игра');
  writeFileSync(join(folder, 'идея.md'), 'Змейка');
  const plan = { parts: [
    { worker: 1, title: 'Правила', text: 'Опиши правила в rules.md', together: false }, { worker: 1, title: 'Лишнее', text: 'Это не нужно', together: false },
    { worker: 1, title: 'Код', text: 'Напиши игру по правилам', together: false },
  ] };
  let broken = true;
  fake.model.choose = ({ body }): FakeStep => {
    const talk = JSON.stringify(body['messages']);
    if (JSON.stringify(body['system']).includes('You lead a team')) return { text: JSON.stringify(plan) };
    if (talk.includes('Твоя часть: Правила')) return talk.includes('tool_result') ? { text: 'Правила лежат в rules.md.' } : { tool: 'write', input: { filePath: join(folder, 'rules.md'), content: 'Не врезаться.' } };
    if (talk.includes('Твоя часть: Код')) return broken ? { status: 401, message: 'invalid x-api-key' } : { text: 'Игра готова.' };
    return { text: 'Проверено: <b>игра</b> работает по правилам.' };
  };
  const { app, page } = await open();
  const shot = photographer(app, page, info);
  await connect(page);
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  // One worker is not a team.
  await expect(page.getByRole('button', { name: 'Дать задачу команде' })).toBeHidden();
  await page.getByRole('button', { name: 'Нанять работника' }).click();
  await page.getByRole('radio', { name: 'Своя роль' }).check();
  await page.getByLabel('Должность').fill('Тимлид');
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await page.getByRole('button', { name: 'Дать задачу команде' }).click();

  await expect(page.getByLabel('Кто руководит')).toHaveValue(/.+/);
  await expect(page.getByLabel('Кто руководит').locator('option:checked')).toHaveText('Глеб, Тимлид');
  await page.getByRole('button', { name: 'Составить план' }).click();
  await expect(page.getByRole('alert')).toHaveText('Выберите хотя бы одну папку.');
  await chooseFolder(app, folder);
  await page.getByRole('button', { name: 'Добавить папку' }).click();
  await expect(page.getByRole('radio', { name: 'Игра' })).toBeChecked();
  await expect(page.getByRole('alert')).toBeHidden();
  await page.getByLabel('Что должна сделать команда').fill('Сделайте игру «Змейка»');
  await shot('team-task');
  await page.getByRole('button', { name: 'Составить план' }).click();
  const parts = page.getByRole('listitem', { name: /^Часть/ });
  await expect(parts).toHaveCount(3);
  expect(JSON.stringify(fake.model.requests[0]?.body)).toContain('идея.md');

  // Nothing has started, and the plan is still here after a look at another screen.
  await page.getByRole('button', { name: 'Убрать часть 2' }).click();
  await nav(page, 'Офис').click();
  await expect(page.getByText('Дайте первую задачу')).toBeVisible();
  await page.getByRole('button', { name: 'Дать задачу команде' }).click();
  await expect(parts).toHaveCount(2);
  await expect(parts.nth(1).getByLabel('Название')).toHaveValue('Код');
  await shot('team-plan');
  await page.getByLabel('Лимит на всю задачу').fill('много');
  await page.getByRole('button', { name: 'Начать' }).click();
  await expect(page.getByRole('alert')).toContainText('Напишите сумму');
  expect(existsSync(join(folder, 'rules.md'))).toBe(false);
  await page.getByLabel('Лимит на всю задачу').fill('2,50');
  await page.getByRole('button', { name: 'Начать' }).click();

  await expect(page.getByText('Команда остановилась и ждёт вас')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Код: Ключ не принят')).toBeVisible();
  expect(readFileSync(join(folder, 'rules.md'), 'utf8')).toBe('Не врезаться.');
  await expect(page.getByText('Лимит: 2,50')).toBeVisible();
  await shot('team-paused');
  broken = false;
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await expect(page.getByText('Проверено: <b>игра</b> работает по правилам.')).toBeVisible({ timeout: 60_000 });
  const code = fake.model.requests.map(({ body }) => JSON.stringify(body['messages'])).find((talk) => talk.includes('Твоя часть: Код'));
  expect(code).toContain('Правила лежат в rules.md.');
  expect(code).not.toContain('Это не нужно');
  await shot('team-done');
  await nav(page, 'Офис').click();
  await expect(page.getByText('Готово 3 из 3')).toBeVisible();
  await shot('team-office');
  await page.getByRole('button', { name: 'Код', exact: true }).click();
  await page.getByRole('button', { name: 'Посмотреть всю работу' }).click();
  await expect(page.getByRole('heading', { name: 'Сделайте игру «Змейка»' })).toBeVisible();
  await nav(page, 'История').click();
  await page.locator('summary').click();
  await page.getByRole('button', { name: 'По работникам' }).click();
  await expect(page.getByText('Планы для команды')).toBeVisible();
});

test('all screens fit in both sizes and themes', async ({ open, fake, work, data }, info) => {
  seed(data);
  const folder = newFolder(work, 'Очень длинное название проекта для проверки ширины карточки');
  fake.model.choose = ({ body }) => (JSON.stringify(body['messages']).includes('Команда') ? { tool: 'bash', input: { command: 'npm install && npm run build', description: 'Build' } }
    : { status: 401, message: 'invalid x-api-key' });
  const { app, page } = await open();
  const shot = photographer(app, page, info);
  await connect(page);
  await shot('hire');
  await page.getByRole('radio', { name: 'Другая модель' }).check();
  await page.getByLabel('Выберите модель').selectOption({ label: 'Сильная: Claude Opus 9 (цена неизвестна)' });
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await page.getByRole('button', { name: 'Нанять работника' }).click();
  await expect(page.getByLabel('Имя')).toHaveValue('Глеб');
  await page.getByRole('radio', { name: 'Проверяющий' }).check();
  await expect(page.getByRole('radio', { name: 'Только смотреть' })).toBeChecked();
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await nav(page, 'Проекты').click();
  await shot('projects-empty');
  await chooseFolder(app, folder);
  await page.getByRole('button', { name: 'Добавить папку' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);

  for (const text of ['Команда: собери сайт', 'Вторая задача в той же папке', 'Просмотр']) {
    await nav(page, 'Офис').click();
    await page.getByRole('listitem', { name: text === 'Просмотр' ? 'Глеб' : 'Вера' }).getByRole('button', { name: 'Дать задачу', exact: true }).click();
    await page.getByLabel('Что сделать').fill(text);
    if (text === 'Просмотр') await shot('give');
    await page.getByRole('button', { name: 'Поставить задачу' }).click();
  }
  await expect(page.getByRole('article', { name: 'Выполнить команду?' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Ждёт папку. Сейчас её занимает задача «Команда: собери сайт», Вера.')).toBeVisible();
  await expect(page.getByText('Ключ не принят')).toBeVisible({ timeout: 20_000 });
  await shot('office');
  await nav(page, 'Проекты').click();
  await shot('projects');
  await nav(page, 'Офис').click();
  await page.getByRole('button', { name: 'Просмотр' }).click();
  await expect(page.getByText('Сервис ответил: invalid x-api-key')).toBeVisible();
  await shot('task-error');
  await nav(page, 'Офис').click();
  await page.getByRole('button', { name: 'Команда: собери сайт' }).first().click();
  await expect(page.getByRole('article', { name: 'Выполнить команду?' })).toBeVisible();
  await shot('task-question');
  await page.getByRole('button', { name: 'Остановить' }).click();
  await expect(page.getByText('Вы остановили задачу')).toBeVisible();
  await nav(page, 'История').click();
  const rows = page.getByRole('row').filter({ has: page.getByRole('button') });
  await expect(rows).toHaveCount(3);
  await shot('history');
  await page.getByLabel('Найти задачу').fill('КОМАНДА');
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Ошибка' }).click();
  await expect(page.getByRole('heading', { name: 'Ничего не найдено' })).toBeVisible();
  await shot('history-none');
  await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
  await page.getByLabel('Работник').selectOption({ label: 'Глеб' });
  await page.getByLabel('Период').selectOption({ label: 'Сегодня' });
  await expect(page.getByText('Найдено задач: 1')).toBeVisible();
  // The filters stay after a look at the task.
  await rows.getByRole('button', { name: 'Просмотр' }).click();
  await page.getByRole('main').getByRole('button', { name: 'История' }).click();
  await expect(page.getByText('Найдено задач: 1')).toBeVisible();
  await nav(page, 'Настройки').click();
  await page.getByLabel('Задач одновременно').selectOption('5');
  await shot('settings');
  await page.getByRole('radio', { name: 'English' }).check();
  await nav(page, 'Office').click();
  await shot('office-en');
});

test('money: a warning, a stop at the limit, raising it, and where it was spent', async ({ open, fake, work, data }, info) => {
  seed(data);
  const folder = newFolder(work, 'Сайт');
  // The regular model costs 2 $ and 10 $: each answer here is 0,42 $.
  fake.model.usage = { input: 60_000, output: 30_000, cacheRead: 0, cacheWrite: 0 };
  fake.model.choose = ({ body }): FakeStep => {
    const talk = JSON.stringify(body['messages']);
    return talk.includes('Ходи по кругу') && !talk.includes('Хватит') ? { tool: 'glob', input: { pattern: '*.txt' } } : { text: 'Готово.' };
  };
  const { app, page } = await open();
  const shot = photographer(app, page, info);
  const today = page.getByRole('region', { name: 'Сегодня' });
  await connect(page);
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await expect(today).toContainText('0,00');
  await expect(today).toContainText('Осталось 3,00');

  // As on a small screen, for example on GitHub: Windows makes no window wider than the screen.
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1024, 720); });
  await expect(today.getByRole('button')).toBeHidden();
  // The page gets the width of a large screen, whatever the real one is.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.enableDeviceEmulation({
      screenPosition: 'desktop', screenSize: { width: 1280, height: 800 }, viewSize: { width: 1280, height: 800 }, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, scale: 1,
    });
  });
  await today.getByRole('button', { name: 'Изменить лимит' }).click();
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.webContents.disableDeviceEmulation(); });
  const money = page.getByLabel('Лимит на день');
  await expect(money).toHaveValue('3,00');
  await money.fill('три рубля');
  await money.press('Enter');
  await expect(page.getByText('Напишите сумму')).toBeVisible();
  await money.fill('1');
  await money.press('Enter');
  await expect(money).toHaveValue('1,00');
  await expect(today).toContainText('из 1,00');
  await expect(page.getByRole('button', { name: 'Открыть страницу лимитов Anthropic' })).toBeVisible();

  const give = async (text: string): Promise<void> => {
    await nav(page, 'Офис').click();
    await page.getByRole('button', { name: 'Дать задачу', exact: true }).first().click();
    await page.getByLabel('Что сделать').fill(text);
    await page.getByRole('button', { name: 'Поставить задачу' }).click();
  };
  await chooseFolder(app, folder);
  await nav(page, 'Проекты').click();
  await page.getByRole('button', { name: 'Добавить папку' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await give('Первая');
  await expect(page.locator('.task-card')).toContainText('0,42', { timeout: 60_000 });
  await expect(today).toContainText('Осталось 0,58');
  await give('Вторая');
  await expect(page.getByText('Потрачено больше 80% лимита на день')).toBeVisible({ timeout: 20_000 });
  await shot('money-near');
  const shown = () => app.evaluate(() => (globalThis as unknown as { shown: { title: string }[] }).shown.map(({ title }) => title));
  // The person is busy in another program.
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.hide(); BrowserWindow.getAllWindows()[0]?.showInactive(); });
  await give('Ходи по кругу');
  await expect(page.getByText('Лимит на день исчерпан').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.task-card').filter({ hasText: 'Ходи по кругу' })).toContainText('Остановлена');
  await expect.poll(shown).toContain('Лимит на день исчерпан');
  // 0,84 before it, and only one more answer.
  await expect(today).toContainText('1,26');
  await shot('money-reached');
  await give('Ещё одна');
  await expect(page.getByRole('alert')).toContainText('Лимит на день исчерпан');

  await nav(page, 'Настройки').click();
  await money.fill('');
  await money.press('Tab');
  await expect(today).toContainText('Лимита на день нет');
  await page.getByLabel('Предел на одну задачу').fill('100 000');
  await page.getByLabel('Предел на одну задачу').press('Enter');
  await expect(page.getByLabel('Предел на одну задачу')).toHaveValue(/^100\s000$/);
  await shot('money-settings');
  await nav(page, 'Офис').click();
  await page.locator('.task-card').getByRole('button', { name: 'Ходи по кругу' }).click();
  await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
  // Two more answers of 90 thousand tokens: the second goes over the limit, the third is not asked for.
  await expect(page.getByText('Задача достигла предела токенов')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('region', { name: 'Расход' })).toContainText('180% предела');
  await page.getByText('Токенов: 270').click();
  await shot('money-task');
  await page.getByLabel('Продолжить разговор').fill('Хватит');
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByText('Готово.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('region', { name: 'Расход' })).toContainText('Предел близко');

  await nav(page, 'Проекты').click();
  await expect(page.getByRole('article')).toContainText('Расход: 2,52');
  await nav(page, 'История').click();
  await page.getByText('Расход за это время: 2,52').click();
  await page.getByRole('button', { name: 'По работникам' }).click();
  await expect(page.getByRole('row', { name: /^Вера/ }).first()).toContainText('2,52');
  await shot('money-history');
});
