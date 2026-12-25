import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { FakeServices, goodKey } from '../fake-models/fake-services';
import { enter, seed, test as base, type Office } from './office';

// The real window and the real encryption of Windows, but no internet: all services are fake.
const test = base.extend<{ fake: FakeServices; open: (language?: 'ru' | 'en') => Promise<Office> }>({
  // eslint-disable-next-line no-empty-pattern
  fake: async ({}, use) => {
    const fake = new FakeServices();
    await fake.start();
    await use(fake);
    await fake.stop();
  },
  open: async ({ launch, data, fake }, use) => {
    seed(data);
    await use(async (language = 'ru') => {
      writeFileSync(join(data, 'settings.json'), JSON.stringify({ language }));
      const office = await launch({ AGENT_OFFICE_TEST_SERVICES: JSON.stringify(fake.addresses) });
      await enter(office.page);
      return office;
    });
  },
});
const connect = async (page: Page, key = goodKey): Promise<void> => {
  await page.locator('#key').fill(key);
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
};

test('a beginner connects a model in three steps, and the key stays secret', async ({ open, data }) => {
  const { app, page } = await open();
  await page.getByRole('radio', { name: 'Anthropic' }).check();
  await connect(page, 'sk-wrong');
  await expect(page.getByRole('alert')).toContainText('Ключ не принят');
  await expect(page.getByLabel('Ключ Anthropic')).toBeFocused();

  await connect(page);
  await expect(page.getByRole('heading', { name: 'Anthropic' })).toBeFocused();
  await expect(page.getByText('Подключено', { exact: true })).toBeVisible();
  const levels = page.getByRole('listitem').filter({ hasText: 'Обычная' });
  await expect(levels).toContainText('Claude Sonnet 5.6');
  await expect(levels).toContainText(/чтение 2,00\s\$, ответ 10,00\s\$/);
  await expect(page.getByRole('listitem').filter({ hasText: 'Сильная' })).toContainText('цена неизвестна');

  expect(await page.content()).not.toContain(goodKey);
  expect(JSON.stringify(await page.evaluate(() => (globalThis as unknown as { office: { listConnections(): Promise<unknown> } }).office.listConnections()))).not.toContain(goodKey);
  await app.close();
  const files = readdirSync(data, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  expect(files.some((file) => file.endsWith('connections.json'))).toBe(true);
  for (const file of files) for (const encoding of ['utf8', 'utf16le'] as const) expect(readFileSync(file).includes(Buffer.from(goodKey, encoding)), file).toBe(false);

  // After a restart the key can still be decrypted and works.
  const again = await open();
  await again.page.getByRole('button', { name: 'Настройки' }).click();
  await again.page.getByRole('button', { name: 'Проверить снова' }).click();
  await expect(again.page.getByText('Подключено', { exact: true })).toBeVisible();
  await expect(again.page.getByRole('alert')).toHaveCount(0);
});

test('explains missing money and lets the person check again', async ({ open, fake }) => {
  fake.answers.set('/credits', [200, { data: { total_credits: 5, total_usage: 5 } }]);
  const { app, page } = await open();
  await page.getByRole('radio', { name: 'OpenRouter' }).check();
  await connect(page);
  await expect(page.getByRole('alert')).toContainText('Нет денег на счёте');

  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as unknown as { opened: string[] }).opened = opened;
    shell.openExternal = (address) => { opened.push(address); return Promise.resolve(); };
  });
  await page.getByRole('button', { name: 'Открыть страницу оплаты' }).click();
  expect(await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual(['https://openrouter.ai/settings/credits']);
  expect(await page.evaluate(() => (globalThis as unknown as { office: { openPage(page: string): Promise<void> } }).office.openPage('https://evil.example').then(() => 'opened', () => 'refused'))).toBe('refused');

  fake.answers.clear();
  await page.getByRole('button', { name: 'Проверить снова' }).click();
  await expect(page.getByText('Подключено', { exact: true })).toBeVisible();
  await page.getByText('Все модели: 7').click();
  await expect(page.getByText('бесплатно')).toBeVisible();
});

test('finds Ollama after it is started and mentions the context', async ({ open, fake }) => {
  fake.answers.set('/api/tags', [500, {}]);
  const { page } = await open('en');
  await page.getByRole('radio', { name: 'Ollama' }).check();
  await expect(page.locator('#key')).toHaveCount(0);
  await page.getByRole('button', { name: 'Find Ollama' }).click();
  await expect(page.getByRole('alert')).toContainText('Ollama was not found');
  fake.answers.clear();
  fake.answers.set('/api/ps', [200, { models: [{ context_length: 4096 }] }]);
  await page.getByRole('button', { name: 'Find Ollama' }).click();
  await expect(page.getByText('The model context is now 4,096 tokens')).toBeVisible();
});

test('connects another service without a list of models, using only the keyboard', async ({ open, fake }) => {
  fake.answers.set('/models', [404, {}]);
  const { page } = await open();
  await page.getByRole('radio', { name: 'Другой сервис' }).check();
  await page.getByLabel('Адрес сервиса').fill('http://api.example.com/v1');
  await page.getByLabel('Ключ (необязательно)').fill(goodKey);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Адрес не защищён');
  await expect(page.getByLabel('Адрес сервиса')).toBeFocused();
  await page.getByLabel('Адрес сервиса').fill(`${fake.root}/other/v1`);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Назовите модель');
  await expect(page.getByLabel('Название модели')).toBeFocused();

  // Changing the language must not lose what is typed.
  await page.getByRole('radio', { name: 'English' }).check();
  await expect(page.getByLabel('Service address')).toHaveValue(`${fake.root}/other/v1`);
  await page.getByLabel('Model name').fill('mayak-1');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await page.getByText('All models: 1').click();
  await expect(page.getByText('price unknown')).toBeVisible();
});

test('replaces a key only with a right one, and removes a connection after a question', async ({ open, fake, data }) => {
  const { page } = await open();
  await connect(page);
  await page.getByRole('button', { name: 'Заменить ключ' }).click();
  await page.getByLabel('Новый ключ', { exact: true }).fill('sk-wrong');
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
  await expect(page.getByRole('alert')).toContainText('Ключ не принят');
  fake.key = 'sk-second-key';
  await page.getByLabel('Новый ключ', { exact: true }).fill('sk-second-key');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Подключено', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Удалить' }).click();
  await expect(page.getByRole('button', { name: 'Нет' })).toBeFocused();
  await page.getByRole('button', { name: 'Да, удалить' }).click();
  await expect(page.getByRole('heading', { name: 'Подключите модель' })).toBeVisible();
  expect(JSON.parse(readFileSync(join(data, 'connections.json'), 'utf8'))).toMatchObject({ connections: [] });
});

test('fits the smallest window and survives a second click while checking', async ({ open, fake }, info) => {
  const { app, page } = await open();
  const shot = async (name: string): Promise<void> => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: info.outputPath(`${name}-${scheme}.png`), fullPage: true, animations: 'disabled' });
    }
    const overflow = await page.evaluate(() => {
      const { documentElement: root } = (globalThis as unknown as { document: { documentElement: { scrollWidth: number; clientWidth: number } } }).document;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow, name).toBe(0);
  };
  await shot('form');
  fake.delay = 300;
  await page.getByLabel('Ключ Anthropic').fill(goodKey);
  const button = page.getByRole('button', { name: 'Проверить и сохранить' });
  await button.dblclick();
  await expect(page.getByText('Подключено', { exact: true })).toBeVisible();
  expect(fake.calls.filter(({ path }) => path.endsWith('/models'))).toHaveLength(1);
  fake.delay = 0;
  await page.getByText('Все модели: 5').click();
  await shot('card');
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(400, 300); });
  await shot('card-small');
  await page.getByRole('button', { name: 'Добавить подключение' }).click();
  await page.getByRole('radio', { name: 'Другой сервис' }).check();
  await page.getByRole('button', { name: 'Проверить и сохранить' }).click();
  await expect(page.getByRole('alert')).toContainText('Проверьте адрес');
  await shot('other-small');
});
