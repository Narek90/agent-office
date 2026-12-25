import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type ElectronApplication, type Page, type TestInfo } from '@playwright/test';
import type { FakeStep } from '../fake-models/fake-model';
import { FakeServices, goodKey } from '../fake-models/fake-services';
import { enter, test as base, type Office } from './office';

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

const connect = async (page: Page): Promise<void> => {
  await page.getByLabel('2. Ключ').fill(goodKey);
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
  await page.getByRole('button', { name: 'Нанять работника' }).click();
};
/** The next folder window of Windows answers with this folder. */
const chooseFolder = (app: ElectronApplication, folder: string): Promise<void> =>
  app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: path === '', filePaths: path === '' ? [] : [path] }); }, folder);
const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name });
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

test('from hiring to firing: a task in two folders, questions, a report and a second message', async ({ open, fake, work }) => {
  const [site, blog] = [newFolder(work, 'Сайт пекарни'), newFolder(work, 'Статьи')];
  writeFileSync(join(site, 'привет.txt'), 'старый текст');
  fake.model.choose = ({ body }): FakeStep => {
    const talk = JSON.stringify(body['messages']);
    if (talk.includes('Короче')) return { text: 'Сделал короче.' };
    if (talk.includes('tool_result')) return { text: talk.includes('Не трогай') ? 'Не стал менять.' : 'Готово! <b>Проверьте</b> файл.' };
    return { tool: 'write', input: { filePath: join(JSON.stringify(body).includes('Статьи') ? blog : site, 'привет.txt'), content: 'новый текст' } };
  };
  const { app, page } = await open();
  await connect(page);

  await expect(page.getByLabel('Имя')).toHaveValue('Вера');
  await page.getByRole('radio', { name: 'Писатель' }).check();
  await expect(page.getByLabel('Инструкция')).toHaveValue(/Ты писатель/);
  await expect(page.getByRole('radio', { name: 'Править файлы самому' })).toBeChecked();
  await page.getByRole('radio', { name: 'Спрашивать обо всём' }).check();
  await page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вера' })).toBeVisible();

  await page.getByRole('listitem', { name: 'Вера' }).getByRole('button', { name: 'Дать задачу' }).click();
  await page.getByRole('button', { name: 'Поставить задачу' }).click();
  await expect(page.getByRole('alert')).toContainText('Напишите, что нужно сделать');
  await page.getByLabel('Что сделать').fill('Обнови приветствие');
  for (const folder of [site, blog]) {
    await chooseFolder(app, folder);
    await page.getByRole('button', { name: 'Добавить папку' }).click();
    await expect(page.getByRole('checkbox')).toHaveCount(folder === site ? 1 : 2);
  }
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

  await ended.filter({ hasText: 'Сайт пекарни' }).getByRole('button').click();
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
  const folder = newFolder(work, 'Работа');
  fake.model.play({ tool: 'write', input: { filePath: join(folder, 'x.txt'), content: 'x' } }, { text: 'Закончил после перерыва.' });
  const first = await open();
  await connect(first.page);
  await first.page.getByRole('radio', { name: 'Спрашивать обо всём' }).check();
  await first.page.getByRole('button', { name: 'Нанять', exact: true }).click();
  await chooseFolder(first.app, folder);
  await nav(first.page, 'Проекты').click();
  await first.page.getByRole('button', { name: 'Добавить папку' }).click();
  await first.page.getByRole('button', { name: 'Дать задачу' }).click();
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
  await page.getByRole('button', { name: 'Долгая работа' }).click();
  await expect(page.getByText('Закончил после перерыва.')).toBeVisible({ timeout: 60_000 });
});

test('edits without questions, a dangerous command in its own window, and undoing', async ({ open, fake, work }, info) => {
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
  await page.getByRole('button', { name: 'Дать задачу' }).click();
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

  await page.getByRole('article').filter({ hasText: 'Обнови сайт' }).getByRole('button').click();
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

test('all screens fit in both sizes and themes', async ({ open, fake, work }, info) => {
  const folder = newFolder(work, 'Очень длинное название проекта для проверки ширины карточки');
  fake.model.choose = ({ body }) => (JSON.stringify(body['messages']).includes('Команда') ? { tool: 'bash', input: { command: 'npm install && npm run build', description: 'Build' } }
    : { status: 401, message: 'invalid x-api-key' });
  const { app, page } = await open();
  const shot = photographer(app, page, info);
  await connect(page);
  await shot('hire');
  await page.getByRole('radio', { name: 'Другая модель' }).check();
  await page.getByLabel('Выберите модель').selectOption({ label: 'Claude Opus 9 (цена неизвестна)' });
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
    await page.getByRole('listitem', { name: text === 'Просмотр' ? 'Глеб' : 'Вера' }).getByRole('button', { name: 'Дать задачу' }).click();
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
  await nav(page, 'Настройки').click();
  await page.getByLabel('Сколько задач идёт одновременно').selectOption('5');
  await shot('settings');
  await page.getByRole('radio', { name: 'English' }).check();
  await nav(page, 'Office').click();
  await shot('office-en');
});
