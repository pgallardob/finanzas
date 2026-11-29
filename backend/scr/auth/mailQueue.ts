import { AsyncResource } from 'node:async_hooks';
import { HttpError } from '../http/errors.js';

// The public response never waits on account-dependent SMTP work. Each job
// keeps its own request/database context; raw links are not persisted or logged.
export class AuthMailQueue {
  private jobs: Array<() => Promise<void>> = [];
  private running = 0;
  private waiters: Array<() => void> = [];
  assertCapacity() {
    if (this.jobs.length + this.running >= 32) throw new HttpError(429, 'Demasiadas solicitudes de correo; intente más tarde');
  }
  enqueue(work: () => Promise<void>) {
    this.assertCapacity();
    this.jobs.push(AsyncResource.bind(work));
    queueMicrotask(() => this.pump());
  }
  private pump() {
    while (this.running < 2 && this.jobs.length) {
      const job = this.jobs.shift()!;
      this.running++;
      void Promise.resolve().then(job).catch((error: any) => {
        console.warn('Authentication email delivery failed', { code: typeof error?.code === 'string' ? error.code : 'MAIL_FAILURE' });
      }).finally(() => {
        this.running--;
        this.pump();
        if (!this.running && !this.jobs.length) this.waiters.splice(0).forEach(resolve => resolve());
      });
    }
  }
  drain(): Promise<void> {
    return !this.running && !this.jobs.length ? Promise.resolve() : new Promise(resolve => this.waiters.push(resolve));
  }
}
