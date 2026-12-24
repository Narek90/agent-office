import { services, type Service } from '../../shared/connections';

/** Lets the window tests use fake services on this computer. An installed program never reads it. */
export function testServices(packaged: boolean, value: string | undefined): Partial<Record<Service, string>> {
  if (packaged || !value) return {};
  const given = JSON.parse(value) as Record<string, unknown>;
  return Object.fromEntries(services.flatMap((service) => {
    const address = given[service];
    return typeof address === 'string' && new URL(address).hostname === '127.0.0.1' ? [[service, address]] : [];
  }));
}
