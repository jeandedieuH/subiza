import { createPgClient, type DbClients, type PgClient, sql } from '@subiza/db'
import type { ConversationSummaryDto, TimelineEventDto } from '@subiza/shared'
import type { AppLogger } from './logger'

const CHANNEL_NAME = 'subiza_realtime'

export type RealtimePubSubEnvelope =
  | {
      kind: 'timeline.event.created'
      workspaceId: string
      event: TimelineEventDto
    }
  | {
      kind: 'conversation.updated'
      workspaceId: string
      conversation: ConversationSummaryDto
    }

export type PubSubListener = (envelope: RealtimePubSubEnvelope) => void

export interface RealtimePubSub {
  publish(envelope: RealtimePubSubEnvelope): Promise<void>
  subscribe(listener: PubSubListener): () => void
  start(): Promise<void>
  close(): Promise<void>
}

export function createInMemoryPubSub(): RealtimePubSub {
  const listeners = new Set<PubSubListener>()

  return {
    async publish(envelope) {
      for (const listener of listeners) {
        listener(envelope)
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async start() {},
    async close() {
      listeners.clear()
    }
  }
}

/**
 * Postgres LISTEN/NOTIFY pub/sub bridge for single-node and multi-worker deployments
 * sharing PostgreSQL. Falls back to in-memory delivery if the listener connection is unavailable.
 */
export function createPostgresPubSub({
  connectionString,
  dbClients,
  logger
}: {
  connectionString: string
  dbClients: DbClients
  logger: AppLogger
}): RealtimePubSub {
  const listeners = new Set<PubSubListener>()
  let client: PgClient | null = null
  let isListening = false
  let isClosed = false

  function dispatchLocal(envelope: RealtimePubSubEnvelope): void {
    for (const listener of listeners) {
      try {
        listener(envelope)
      } catch (err) {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Realtime pub/sub listener threw an error'
        )
      }
    }
  }

  return {
    async start() {
      if (isClosed || isListening) return
      try {
        const pgClient = createPgClient(connectionString)
        pgClient.on('notification', (msg) => {
          if (msg.channel !== CHANNEL_NAME || !msg.payload) return
          try {
            const parsed = JSON.parse(msg.payload) as RealtimePubSubEnvelope
            dispatchLocal(parsed)
          } catch (err) {
            logger.warn(
              { err: err instanceof Error ? err.message : String(err) },
              'Ignoring malformed NOTIFY payload'
            )
          }
        })
        pgClient.on('error', (err) => {
          logger.warn({ err: err.message }, 'Postgres LISTEN client error; falling back locally')
          isListening = false
        })

        await pgClient.connect()
        await pgClient.query(`LISTEN ${CHANNEL_NAME}`)
        client = pgClient
        isListening = true
      } catch (err) {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Could not start Postgres LISTEN client; using local pub/sub delivery'
        )
        isListening = false
      }
    },

    async publish(envelope) {
      const payload = JSON.stringify(envelope)
      if (!isListening || !dbClients.appPool) {
        dispatchLocal(envelope)
        return
      }

      try {
        // pg_notify payload limit is 8000 bytes; dispatch locally if oversized.
        if (Buffer.byteLength(payload, 'utf8') > 7500) {
          dispatchLocal(envelope)
          return
        }
        await dbClients.appDb.execute(sql`SELECT pg_notify(${CHANNEL_NAME}, ${payload})`)
      } catch {
        dispatchLocal(envelope)
      }
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async close() {
      isClosed = true
      isListening = false
      listeners.clear()
      if (client) {
        try {
          await client.end()
        } catch {
          // Ignore close errors during shutdown
        }
        client = null
      }
    }
  }
}
