import { PgBoss } from 'pg-boss'
import type { AppLogger } from './logger'

export interface JobQueue {
  start(): Promise<void>
  stop(): Promise<void>
  send(
    name: string,
    data: unknown,
    options?: { singletonKey?: string; startAfter?: number }
  ): Promise<void>
  work(name: string, handler: (data: never) => Promise<void>): Promise<void>
}

export function createMemoryJobQueue(): JobQueue & {
  sent: Array<{ name: string; data: unknown }>
} {
  const sent: Array<{ name: string; data: unknown }> = []
  return {
    sent,
    async start() {},
    async stop() {},
    async send(name, data) {
      sent.push({ name, data })
    },
    async work() {}
  }
}

export class PgBossJobQueue implements JobQueue {
  private readonly boss: PgBoss
  private started = false

  constructor({
    connectionString,
    logger
  }: {
    connectionString: string
    logger: AppLogger
  }) {
    this.boss = new PgBoss({ connectionString, schema: 'pgboss' })
    this.boss.on('error', (error: Error) => logger.error({ err: error.message }, 'pg-boss error'))
  }

  async start(): Promise<void> {
    if (this.started) return
    await this.boss.start()
    this.started = true
  }

  async stop(): Promise<void> {
    if (!this.started) return
    await this.boss.stop()
    this.started = false
  }

  async send(
    name: string,
    data: unknown,
    options: { singletonKey?: string; startAfter?: number } = {}
  ): Promise<void> {
    await this.boss.send(name, data as object, {
      retryLimit: 4,
      retryDelay: 15,
      retryBackoff: true,
      expireInSeconds: 1200,
      ...(options.singletonKey ? { singletonKey: options.singletonKey } : {}),
      ...(options.startAfter ? { startAfter: options.startAfter } : {})
    })
  }

  async work(name: string, handler: (data: never) => Promise<void>): Promise<void> {
    await this.boss.createQueue(name, {
      retryLimit: 4,
      retryDelay: 15,
      retryBackoff: true,
      expireInSeconds: 1200
    })
    await this.boss.work(name, async (jobs: Array<{ data: unknown }>) => {
      for (const job of jobs) await handler(job.data as never)
    })
  }
}
