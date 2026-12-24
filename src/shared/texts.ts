import type { Problem, Service } from './connections';

/** Every text the user can see lives here, so that adding a language means adding one object. */
const ru = {
  appName: 'Офис агентов',
  start: { status: 'Открываем офис', skip: 'Пропустить заставку' },
  home: {
    trayHint: 'Если закрыть окно, программа останется рядом с часами. Чтобы выйти совсем, нажмите там на значок правой кнопкой и выберите «Выйти».',
    version: 'Версия',
  },
  connect: {
    title: 'Подключите модель',
    lead: 'Модель читает задание, пишет тексты и код. Она работает в интернете или прямо на вашем компьютере.',
    addTitle: 'Новое подключение',
    replaceTitle: 'Новый ключ: {name}',
    replaceLead: 'Старый ключ будет работать, пока сервис не примет новый.',
    where: '1. Где взять модель',
    services: {
      anthropic: { name: 'Anthropic', text: 'Модели Claude. Нужны ключ и деньги на счёте' },
      openrouter: { name: 'OpenRouter', text: 'Много разных моделей с одним ключом' },
      ollama: { name: 'Ollama на этом компьютере', text: 'Без ключа и оплаты. Нужен мощный компьютер' },
      other: { name: 'Другой сервис', text: 'Если у вас есть его адрес и ключ' },
    },
    key: '2. Ключ {name}',
    newKey: 'Новый ключ',
    otherData: '2. Адрес и ключ сервиса',
    otherKey: 'Ключ',
    keyHint: 'Ключ работает как пароль. Он хранится зашифрованным на этом компьютере, работники его не видят.',
    whereKey: 'Где взять ключ',
    address: 'Адрес сервиса',
    addressHint: 'Адрес для программ, обычно заканчивается на /v1. Подходят сервисы с форматом OpenAI.',
    name: 'Название',
    optional: 'необязательно',
    model: 'Название модели',
    modelHint: 'Точно как в личном кабинете или документации сервиса.',
    ollama: '2. Подготовьте Ollama',
    ollamaHint: 'Установите и запустите Ollama, скачайте модель с поддержкой инструментов. В настройках Ollama поставьте размер контекста (Context length) не меньше 64 000 токенов: с меньшим работник забывает задание.',
    ollamaPage: 'Скачать Ollama',
    check: '3. Проверка',
    costs: 'Модель получит одно слово. Это стоит меньше цента.',
    free: 'Проверка бесплатная.',
    limit: 'Предела расходов в программе пока нет. Поставьте его в личном кабинете сервиса.',
    submit: 'Проверить и сохранить',
    find: 'Найти Ollama',
    busy: 'Проверяем…',
    cancel: 'Отмена',
  },
  connections: {
    title: 'Подключения',
    lead: 'Сервисы, где работают модели. Ключи зашифрованы, программа их не показывает. Нанимать работников пока нельзя: эта часть ещё в работе.',
    add: 'Добавить подключение',
    ready: 'Подключено',
    checked: 'Проверено {time}',
    again: 'Проверить снова',
    replaceKey: 'Заменить ключ',
    remove: 'Удалить',
    removeSure: 'Удалить подключение и его ключ?',
    removeYes: 'Да, удалить',
    removeNo: 'Нет',
    ollamaContext: 'Проверьте в настройках Ollama размер контекста (Context length): нужно не меньше 64 000 токенов.',
    smallContext: 'Контекст модели сейчас {count} токенов, этого мало. Увеличьте Context length в настройках Ollama до 64 000 или больше.',
  },
  models: {
    suggested: 'Подсказки',
    levels: {
      economy: { name: 'Экономная', text: 'Короткие тексты и мелкие правки' },
      regular: { name: 'Обычная', text: 'Подходит для большинства задач' },
      strong: { name: 'Сильная', text: 'Сложные задачи, стоит дороже' },
    },
    all: 'Все модели: {count}',
    search: 'Найти модель',
    none: 'Ничего не найдено',
    prices: 'Цена за миллион токенов. Токен — это кусочек слова.',
    price: 'чтение {input}, ответ {output}',
    longer: 'для длинных задач до {input} и {output}',
    freeLocal: 'бесплатно',
    unknown: 'цена неизвестна',
  },
  problems: {
    'key-empty': { title: 'Вставьте ключ', text: 'Без ключа сервис не ответит.' },
    'key-format': { title: 'Это не похоже на ключ', text: 'В ключе только латинские буквы, цифры и знаки, без пробелов. Скопируйте его ещё раз целиком.' },
    'key-refused': { title: 'Ключ не принят', text: 'Скопируйте ключ ещё раз целиком. Если не поможет, создайте новый в личном кабинете сервиса.' },
    'key-forbidden': { title: 'Ключу не хватает прав', text: 'Сервис узнал ключ, но не разрешил доступ. Создайте в личном кабинете новый ключ без ограничений.' },
    'no-money': { title: 'Нет денег на счёте', text: 'Счёт пуст или достигнут предел расходов. Пополните счёт или увеличьте предел в личном кабинете, затем проверьте снова.' },
    'no-internet': { title: 'Нет связи с сервисом', text: 'Похоже, нет интернета. Проверьте его и попробуйте снова. Если он работает, проверьте адрес сервиса.' },
    'ollama-off': { title: 'Ollama не найдена', text: 'Установите и запустите Ollama, затем повторите поиск.' },
    'ollama-empty': { title: 'Нет подходящих моделей', text: 'Ollama работает, но в ней нет модели, которая умеет пользоваться инструментами. Скачайте такую в Ollama и повторите поиск.' },
    'address-format': { title: 'Проверьте адрес', text: 'Он выглядит примерно так: https://api.example.com/v1' },
    'address-insecure': { title: 'Адрес не защищён', text: 'Адрес должен начинаться с https, иначе ключ могут перехватить.' },
    'address-wrong': { title: 'По этому адресу нет моделей', text: 'Проверьте адрес в документации сервиса. Нужен адрес для программ, а не для браузера.' },
    certificate: { title: 'Соединение не защищено', text: 'Сертификат сервиса не прошёл проверку. Проверьте дату на компьютере. Иногда мешает антивирус или рабочая сеть.' },
    'model-needed': { title: 'Назовите модель', text: 'Сервис не даёт список моделей. Впишите название модели сами.' },
    'model-wrong': { title: 'Такой модели нет', text: 'Сервис не знает модель с таким названием. Проверьте его в документации сервиса.' },
    'no-models': { title: 'Нет доступных моделей', text: 'Сервис ответил, но моделей для этого ключа нет. Проверьте права ключа в личном кабинете.' },
    busy: { title: 'Слишком много запросов', text: 'Подождите минуту и попробуйте снова.' },
    'service-down': { title: 'Сервис не отвечает', text: 'Ключ тут ни при чём. Подождите несколько минут и попробуйте снова.' },
    'no-encryption': { title: 'Ключ нельзя сохранить безопасно', text: 'Windows не дала зашифровать ключ, поэтому он не сохранён. Перезапустите компьютер и попробуйте снова.' },
    'key-unreadable': { title: 'Ключ не читается', text: 'Так бывает после переноса на другой компьютер. Вставьте ключ заново.' },
    'not-saved': { title: 'Не получилось сохранить', text: 'Проверьте, есть ли место на диске, и попробуйте снова.' },
    unexpected: { title: 'Непонятный ответ', text: 'Сервис ответил не так, как ожидалось. Попробуйте снова через несколько минут.' },
  },
  pages: {
    key: 'Открыть страницу ключей', money: 'Открыть страницу оплаты', download: 'Скачать Ollama', models: 'Посмотреть модели',
    failed: 'Не получилось открыть браузер.',
  },
  language: 'Язык',
  saveFailed: 'Не получилось сохранить язык. После перезапуска он может вернуться к прежнему.',
  tray: { open: 'Открыть офис', quit: 'Выйти' },
};

export type Texts = typeof ru;
// Every service and every problem must have its words.
ru.connect.services satisfies Record<Service, unknown>;
ru.problems satisfies Record<Problem, unknown>;

const en: Texts = {
  appName: 'Agent Office',
  start: { status: 'Opening the office', skip: 'Skip intro' },
  home: {
    trayHint: 'If you close the window, the app stays next to the clock. To quit completely, right-click its icon there and choose “Quit”.',
    version: 'Version',
  },
  connect: {
    title: 'Connect a model',
    lead: 'A model reads the task and writes texts and code. It works on the internet or right on your computer.',
    addTitle: 'New connection',
    replaceTitle: 'New key: {name}',
    replaceLead: 'The old key keeps working until the service accepts the new one.',
    where: '1. Where to get a model',
    services: {
      anthropic: { name: 'Anthropic', text: 'Claude models. You need a key and money on the account' },
      openrouter: { name: 'OpenRouter', text: 'Many different models with one key' },
      ollama: { name: 'Ollama on this computer', text: 'No key and no payment. Needs a powerful computer' },
      other: { name: 'Another service', text: 'If you have its address and key' },
    },
    key: '2. {name} key',
    newKey: 'New key',
    otherData: '2. Address and key of the service',
    otherKey: 'Key',
    keyHint: 'A key works like a password. It is stored encrypted on this computer, and workers never see it.',
    whereKey: 'Where to get a key',
    address: 'Service address',
    addressHint: 'The address for programs, it usually ends with /v1. Services with the OpenAI format will work.',
    name: 'Name',
    optional: 'optional',
    model: 'Model name',
    modelHint: 'Exactly as in the account or documentation of the service.',
    ollama: '2. Prepare Ollama',
    ollamaHint: 'Install and start Ollama, then download a model that supports tools. In the Ollama settings, set Context length to at least 64,000 tokens: with less, a worker forgets the task.',
    ollamaPage: 'Download Ollama',
    check: '3. Check',
    costs: 'The model will get one word. It costs less than a cent.',
    free: 'The check is free.',
    limit: 'The app has no spending limit yet. Set one in your account on the service website.',
    submit: 'Check and save',
    find: 'Find Ollama',
    busy: 'Checking…',
    cancel: 'Cancel',
  },
  connections: {
    title: 'Connections',
    lead: 'Services where the models work. Keys are encrypted, and the app never shows them. You cannot hire workers yet: this part is still being built.',
    add: 'Add a connection',
    ready: 'Connected',
    checked: 'Checked {time}',
    again: 'Check again',
    replaceKey: 'Replace the key',
    remove: 'Remove',
    removeSure: 'Remove the connection and its key?',
    removeYes: 'Yes, remove',
    removeNo: 'No',
    ollamaContext: 'Check Context length in the Ollama settings: it must be at least 64,000 tokens.',
    smallContext: 'The model context is now {count} tokens, which is too small. Raise Context length in the Ollama settings to 64,000 or more.',
  },
  models: {
    suggested: 'Suggestions',
    levels: {
      economy: { name: 'Economy', text: 'Short texts and small edits' },
      regular: { name: 'Regular', text: 'Good for most tasks' },
      strong: { name: 'Strong', text: 'Difficult tasks, costs more' },
    },
    all: 'All models: {count}',
    search: 'Find a model',
    none: 'Nothing found',
    prices: 'Price for a million tokens. A token is a piece of a word.',
    price: 'reading {input}, answer {output}',
    longer: 'for long tasks up to {input} and {output}',
    freeLocal: 'free',
    unknown: 'price unknown',
  },
  problems: {
    'key-empty': { title: 'Paste the key', text: 'The service will not answer without a key.' },
    'key-format': { title: 'This does not look like a key', text: 'A key has only Latin letters, digits and signs, without spaces. Copy the whole key again.' },
    'key-refused': { title: 'The key was not accepted', text: 'Copy the whole key again. If that does not help, create a new one in your account on the service website.' },
    'key-forbidden': { title: 'The key has too few rights', text: 'The service knows the key but refused access. Create a new key without restrictions in your account.' },
    'no-money': { title: 'No money on the account', text: 'The account is empty or its spending limit is reached. Add money or raise the limit in your account, then check again.' },
    'no-internet': { title: 'No connection to the service', text: 'It looks like there is no internet. Check it and try again. If it works, check the address of the service.' },
    'ollama-off': { title: 'Ollama was not found', text: 'Install and start Ollama, then search again.' },
    'ollama-empty': { title: 'No suitable models', text: 'Ollama works, but it has no model that can use tools. Download one in Ollama and search again.' },
    'address-format': { title: 'Check the address', text: 'It looks like this: https://api.example.com/v1' },
    'address-insecure': { title: 'The address is not protected', text: 'The address must start with https, otherwise somebody could steal the key.' },
    'address-wrong': { title: 'There are no models at this address', text: 'Check the address in the documentation of the service. You need the address for programs, not for the browser.' },
    certificate: { title: 'The connection is not protected', text: 'The certificate of the service did not pass the check. Check the date on the computer. Sometimes an antivirus or a work network gets in the way.' },
    'model-needed': { title: 'Name the model', text: 'The service does not give a list of models. Type the model name yourself.' },
    'model-wrong': { title: 'There is no such model', text: 'The service does not know a model with this name. Check it in the documentation of the service.' },
    'no-models': { title: 'No models available', text: 'The service answered, but it has no models for this key. Check the rights of the key in your account.' },
    busy: { title: 'Too many requests', text: 'Wait a minute and try again.' },
    'service-down': { title: 'The service does not answer', text: 'The key is not the reason. Wait a few minutes and try again.' },
    'no-encryption': { title: 'The key cannot be stored safely', text: 'Windows did not encrypt the key, so it was not saved. Restart the computer and try again.' },
    'key-unreadable': { title: 'The key cannot be read', text: 'This happens after moving to another computer. Paste the key again.' },
    'not-saved': { title: 'Could not save', text: 'Check that there is free space on the disk and try again.' },
    unexpected: { title: 'Unexpected answer', text: 'The service did not answer as expected. Try again in a few minutes.' },
  },
  pages: {
    key: 'Open the keys page', money: 'Open the payment page', download: 'Download Ollama', models: 'See the models',
    failed: 'The browser could not be opened.',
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

/** Puts values into a text such as "Checked {time}". */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}
