import { toast } from 'sonner';
import { userMessage } from './userMessage';

// One choke point for every toast.error / toast.warning in the app.
export function maskToasts(): void {
  for (const kind of ['error', 'warning'] as const) {
    const show = toast[kind];
    toast[kind] = (message, data) => {
      if (typeof message === 'string') console.warn(`[toast.${kind}]`, message);
      return show(
        typeof message === 'string' ? userMessage(message) : message,
        typeof data?.description === 'string'
          ? { ...data, description: userMessage(data.description) }
          : data,
      );
    };
  }
}
