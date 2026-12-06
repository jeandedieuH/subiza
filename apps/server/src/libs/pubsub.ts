import { createPgClient, type DbClients, type PgClient, sql } from '@subiza/db'
import type {
  AgentNotificationDto,
  ConversationSummaryDto,
  MessageDeliveryStatus,
  PresenceUserDto,
  TimelineEventDto
} from '@subiza/shared'
import { createClient } from 'redis'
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
  | {
      kind: 'sync.required'
      workspaceId: string
      reason: string
    }
  | {
      kind: 'presence.viewing'
      workspaceId: string
      conversationId: string
      viewers: PresenceUserDto[]
    }
  | {
      kind: 'presence.typing'
      workspaceId: string
      conversationId: string
      contactId?: string | undefined
      typers: PresenceUserDto[]
      notifyWidget: boolean
    }
  | {
      kind: 'ai.token.delta'
      workspaceId: string
      conversationId: string
      turnId: string
      delta: string
      done?: boolean | undefined
    }
  | {
      kind: 'tool.approval.requested'
      workspaceId: string
      conversationId: string
      approvalId: string
      toolName: string
      serverName?: string | undefined
    }
  | {
      kind: 'notification.created'
      workspaceId: string
      userId: string
      notification: AgentNotificationDto
    }
  | {
      kind: 'message.delivery'
      workspaceId: string
      conversationId: string
      eventId: string
      deliveryStatus: MessageDeliveryStatus
      deliveredAt?: string | null | undefined
      readAt?: string | null | undefined
    }
  | {
      kind: 'message.read'
      workspaceId: string
      conversationId: string
      seqNum: number
      readerType: 'agent' | 'contact'
      readAt: string
      contactId?: string | undefined
    }
  | {
      kind: 'help_center.invalidated'
      workspaceId: string
      updatedAt: string
    }
  | {
      kind: 'platform.ai.config.updated'
      updatedAt: string
    }
  | {
      kind: 'platform.settings.updated'
      key: string
      updatedAt: string
    }

export type PubSubListener = (envelope: RealtimePubSubEnvelope) => void

export interface RealtimePubSub {
  readonly driver: 'memory' | 'postgres' | 'valkey'
  publish(envelope: RealtimePubSubEnvelope): Promise<void>
  subscribe(listener: PubSubListener): () => void
  start(): Promise<void>
  close(): Promise<void>
  ping?: () => Promise<boolean>
}

export function createInMemoryPubSub(): RealtimePubSub {
  const listeners = new Set<PubSubListener>()

  return {
    driver: 'memory',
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
 * Valkey/Redis pub/sub bridge for multi-node scale-out. The protocol is Redis-compatible,
 * so the maintained redis client works against Valkey without pulling in a native binding.
 */
export function createValkeyPubSub({
  url,
  logger
}: {
  url: string
  logger: AppLogger
}): RealtimePubSub {
  const listeners = new Set<PubSubListener>()
  const publisher = createClient({ url })
  const subscriber = publisher.duplicate()
  let isConnected = false
  let isClosed = false
  let subscribed = false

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

  publisher.on('error', (err) => logger.warn({ err: err.message }, 'Valkey publisher error'))
  subscriber.on('error', (err) => {
    isConnected = false
    logger.warn({ err: err.message }, 'Valkey subscriber error')
  })
  subscriber.on('ready', () => {
    if (!isClosed && subscribed) {
      isConnected = true
    }
  })

  return {
    driver: 'valkey',
    async start() {
      if (isClosed || isConnected) return
      try {
        await publisher.connect()
        await subscriber.connect()
        await subscriber.subscribe(CHANNEL_NAME, (payload) => {
          try {
            dispatchLocal(JSON.parse(payload) as RealtimePubSubEnvelope)
          } catch (err) {
            logger.warn(
              { err: err instanceof Error ? err.message : String(err) },
              'Ignoring malformed Valkey pub/sub payload'
            )
          }
        })
        subscribed = true
        isConnected = true
      } catch (err) {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Could not connect Valkey pub/sub; using local-only delivery'
        )
        isConnected = false
      }
    },

    async publish(envelope) {
      if (!isConnected) {
        dispatchLocal(envelope)
        return
      }
      try {
        await publisher.publish(CHANNEL_NAME, JSON.stringify(envelope))
      } catch (err) {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Valkey publish failed; delivering locally'
        )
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
      isConnected = false
      subscribed = false
      listeners.clear()
      for (const client of [subscriber, publisher]) {
        try {
          if (client.isOpen) await client.quit()
        } catch {
          client.destroy()
        }
      }
    },

    async ping() {
      if (isClosed || !isConnected || !publisher.isOpen) return false
      try {
        return (await publisher.ping()) === 'PONG'
      } catch {
        return false
      }
    }
  }
}

/**
 * Postgres LISTEN/NOTIFY pub/sub bridge for single-node and multi-worker deployments
 * sharing PostgreSQL. Automatically reconnects on transient connection loss.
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
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectAttempts = 0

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

  function scheduleReconnect(): void {
    if (isClosed || reconnectTimer) return
    const delayMs = Math.min(30_000, 1_000 * 2 ** Math.min(reconnectAttempts, 5))
    reconnectAttempts += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      void connectAndListen()
    }, delayMs)
  }

  async function connectAndListen(): Promise<void> {
    if (isClosed || isListening) return
    const previous = client
    client = null
    if (previous) {
      await previous.end().catch(() => undefined)
    }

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
        logger.warn({ err: err.message }, 'Postgres LISTEN client error; scheduling reconnect')
        isListening = false
        scheduleReconnect()
      })
      pgClient.on('end', () => {
        if (isClosed) return
        logger.warn('Postgres LISTEN client ended; scheduling reconnect')
        isListening = false
        scheduleReconnect()
      })

      await pgClient.connect()
      await pgClient.query(`LISTEN ${CHANNEL_NAME}`)
      client = pgClient
      isListening = true
      reconnectAttempts = 0
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Could not start Postgres LISTEN client; scheduling reconnect'
      )
      isListening = false
      scheduleReconnect()
    }
  }

  return {
    driver: 'postgres',
    async start() {
      await connectAndListen()
    },

    async publish(envelope) {
      const payload = JSON.stringify(envelope)
      if (!isListening || !dbClients.appPool) {
        dispatchLocal(envelope)
        return
      }

      try {
        // pg_notify payload limit is 8000 bytes; dispatch locally AND notify other nodes
        // via a compact sync.required envelope when an event payload exceeds 7500 bytes.
        if (Buffer.byteLength(payload, 'utf8') > 7500) {
          dispatchLocal(envelope)
          if ('workspaceId' in envelope && typeof envelope.workspaceId === 'string') {
            const syncPayload = JSON.stringify({
              kind: 'sync.required',
              workspaceId: envelope.workspaceId,
              reason: 'Oversized realtime payload'
            } satisfies RealtimePubSubEnvelope)
            await dbClients.appDb.execute(sql`SELECT pg_notify(${CHANNEL_NAME}, ${syncPayload})`)
          }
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
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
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
