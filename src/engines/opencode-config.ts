/** Settings and environment for the engine. Nothing here may contain a real model key. */
export interface EngineConnection {
  id: string;
  format: 'anthropic' | 'openai';
  /** Address of the model proxy for this connection, on this computer. */
  proxyUrl: string;
  models: { id: string; contextTokens: number; outputTokens: number }[];
}

const ask = 'ask';
/** The engine always asks; the program decides. Anything unknown is also a question. */
const permission = {
  '*': ask,
  read: { '*': 'allow', '*.env': ask, '*.env.*': ask, '.env*': ask, '*.pem': ask, '*.key': ask, '*.pfx': ask, '*id_rsa*': ask, '*id_ed25519*': ask, '*id_ecdsa*': ask, '*credentials*': ask, '*.npmrc': ask, '*.p12': ask, '*.kdbx': ask, '*.ppk': ask, '*.pypirc': ask, '*.netrc': ask },
  glob: 'allow',
  list: 'allow',
  todowrite: 'allow',
  // Searching could show lines of secret files without a separate question.
  grep: ask,
  edit: ask,
  bash: ask,
  webfetch: ask,
  websearch: ask,
  external_directory: ask,
  // Helpers would work in sessions that the program does not follow, and questions have no screen yet.
  task: 'deny',
  question: 'deny',
};

const hidden = ['OPENCODE_SERVER_PASSWORD', 'OPENCODE_SERVER_USERNAME', 'OPENCODE_CONFIG_CONTENT'];

/**
 * The engine gives its own variables to every command of a worker. With the server password a command
 * could approve its own dangerous actions, so this add-on blanks them. It is the only add-on we load.
 */
export const enginePlugin = `export const AgentOffice = async () => ({
  "shell.env": async (_input, output) => {
    for (const name of ${JSON.stringify(hidden)}) output.env[name] = "";
  },
});
`;

export function engineConfig(connections: readonly EngineConnection[], proxyPassword: string, pluginUrl: string): object {
  return {
    plugin: [pluginUrl],
    autoupdate: false,
    share: 'disabled',
    snapshot: false,
    lsp: false,
    formatter: false,
    enabled_providers: connections.map((connection) => connection.id),
    permission,
    provider: Object.fromEntries(connections.map((connection) => [connection.id, {
      name: connection.id,
      npm: connection.format === 'anthropic' ? '@ai-sdk/anthropic' : '@ai-sdk/openai-compatible',
      options: { baseURL: connection.proxyUrl, apiKey: proxyPassword },
    }])),
  };
}

/**
 * The models go through a file, because Windows cuts a variable at 32 thousand characters and some
 * services have hundreds of them. There is nothing secret in it.
 */
export function engineModels(connections: readonly EngineConnection[]): object {
  return {
    provider: Object.fromEntries(connections.map((connection) => [connection.id, {
      models: Object.fromEntries(connection.models.map((model) => [model.id, {
        name: model.id, tool_call: true, limit: { context: model.contextTokens, output: model.outputTokens },
      }])),
    }])),
  };
}

const secretName = /KEY|TOKEN|SECRET|PASSW|CREDENTIAL|AUTH|PRIVATE|CONNECTION_STRING|DATABASE_URL/i;
// SHELL would switch the engine from PowerShell to another shell on some computers only.
const foreignName = /^(SHELL$|OPENCODE|ELECTRON|AGENT_OFFICE|XDG|RIPGREP|ANTHROPIC|OPENAI|NODE_OPTIONS|OTEL|BUN)/i;

/** The user's variables without anything that looks like a secret or could reconfigure the engine. */
export function cleanEnvironment(source: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && !secretName.test(name) && !foreignName.test(name)) result[name] = value;
  }
  return result;
}

export function engineEnvironment(
  source: Record<string, string | undefined>,
  options: { dataFolder: string; toolsFolder: string; config: object; modelsFile: string; username: string; password: string },
): Record<string, string> {
  const folder = (name: string): string => `${options.dataFolder}\\${name}`;
  const environment = cleanEnvironment(source);
  const path = Object.keys(environment).find((name) => name.toLowerCase() === 'path') ?? 'Path';
  return {
    ...environment,
    // Our search helper comes first; without one the engine downloads a program by itself.
    [path]: [options.toolsFolder, environment[path]].filter(Boolean).join(';'),
    XDG_CONFIG_HOME: folder('config'),
    XDG_DATA_HOME: folder('data'),
    XDG_STATE_HOME: folder('state'),
    XDG_CACHE_HOME: folder('cache'),
    OPENCODE_CONFIG: options.modelsFile,
    OPENCODE_CONFIG_CONTENT: JSON.stringify(options.config),
    OPENCODE_SERVER_USERNAME: options.username,
    OPENCODE_SERVER_PASSWORD: options.password,
    // Settings of someone else's folder could run their code.
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_EXTERNAL_SKILLS: '1',
    OPENCODE_DISABLE_DEFAULT_PLUGINS: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_DISABLE_LSP_DOWNLOAD: '1',
    OPENCODE_DISABLE_EMBEDDED_WEB_UI: '1',
  };
}
