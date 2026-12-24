import type { OfficeApi } from '../shared/api';

declare global {
  interface Window {
    office: OfficeApi;
  }
}
