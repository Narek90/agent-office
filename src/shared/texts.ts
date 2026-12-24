/** Every text the user can see lives here, so that adding a language means adding one object. */
const ru = {
  appName: 'Офис агентов',
  start: { status: 'Открываем офис', skip: 'Пропустить заставку' },
  home: {
    title: 'Офис открыт',
    text: 'Пока здесь пусто. Скоро вы сможете нанимать работников и давать им задачи.',
    trayHint: 'Если закрыть окно, программа останется рядом с часами. Чтобы выйти совсем, нажмите там на значок правой кнопкой и выберите «Выйти».',
    version: 'Версия',
  },
  language: 'Язык',
  saveFailed: 'Не получилось сохранить язык. После перезапуска он может вернуться к прежнему.',
  tray: { open: 'Открыть офис', quit: 'Выйти' },
};

export type Texts = typeof ru;

const en: Texts = {
  appName: 'Agent Office',
  start: { status: 'Opening the office', skip: 'Skip intro' },
  home: {
    title: 'The office is open',
    text: 'It is empty for now. Soon you will be able to hire workers and give them tasks.',
    trayHint: 'If you close the window, the app stays next to the clock. To quit completely, right-click its icon there and choose “Quit”.',
    version: 'Version',
  },
  language: 'Language',
  saveFailed: 'The language could not be saved. It may change back after a restart.',
  tray: { open: 'Open the office', quit: 'Quit' },
};

export const texts = { ru, en };
export type Language = keyof typeof texts;

/** Each language is named in its own language. */
export const languageNames: Record<Language, string> = { ru: 'Русский', en: 'English' };
export const languages: readonly Language[] = ['ru', 'en'];

export function isLanguage(value: unknown): value is Language {
  return value === 'ru' || value === 'en';
}

/** Picks the interface language for a system locale such as "ru-RU" or "en-US". */
export function languageForLocale(locale: string): Language {
  return locale.toLowerCase().split(/[-_]/)[0] === 'ru' ? 'ru' : 'en';
}
