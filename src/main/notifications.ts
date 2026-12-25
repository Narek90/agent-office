import { Notification } from 'electron';

export interface OfficeNotifications {
  show(taskId: string, title: string, body: string): void;
  /** The person has come to the window and sees everything there. */
  clear(): void;
}

/** Messages of Windows. There is one for each task, and a newer one takes the place of the older. */
export function createNotifications(open: (taskId: string) => void): OfficeNotifications {
  // Kept here also so that a click still works later, from the list of messages in Windows.
  const shown = new Map<string, Notification>();
  const close = (taskId: string): void => {
    shown.get(taskId)?.close();
    shown.delete(taskId);
  };
  return {
    show: (taskId, title, body) => {
      if (!Notification.isSupported()) return;
      close(taskId);
      const message = new Notification({ title, body });
      message.on('click', () => { open(taskId); });
      message.on('failed', (_event, error) => { console.error('Windows did not show a message:', error); });
      shown.set(taskId, message);
      message.show();
    },
    clear: () => { for (const taskId of [...shown.keys()]) close(taskId); },
  };
}
