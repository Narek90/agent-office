import type { OfficeBridge } from '../shared/api';

declare global {
  interface Window {
    office: OfficeBridge;
  }
}
