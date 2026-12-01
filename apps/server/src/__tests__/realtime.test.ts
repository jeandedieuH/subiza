import { describe, expect, test } from 'bun:test'
import { createInMemoryPubSub } from '../libs/pubsub'
import { RealtimeHub, type RealtimeSocket } from '../libs/realtime-hub'

function createMockSocket(id: string, bufferedAmount = 0) {
  const sent: string[] = []
  let closed = false
  const socket: RealtimeSocket = {
    id,
    send: (data: string) => {
      sent.push(data)
    },
    close: () => {
      closed = true
    },
    getBufferedAmount: () => bufferedAmount
  }
  return {
    socket,
    sent,
    isClosed: () => closed
  }
}

describe('@subiza/server RealtimeHub', () => {
  test('delivers public events to both workspace agents and target widget, while keeping internal notes private', async () => {
    const pubsub = createInMemoryPubSub()
    const hub = new RealtimeHub(pubsub)

    const agent = createMockSocket('agent-1')
    const widget = createMockSocket('widget-1')

    hub.registerAgent({
      socket: agent.socket,
      workspaceId: 'ws-1',
      userId: 'usr-1',
      userName: 'Alice'
    })
    hub.registerWidget({
      socket: widget.socket,
      workspaceId: 'ws-1',
      contactId: 'cnt_001',
      contactName: 'Visitor'
    })

    await hub.publishTimelineEvent({
      workspaceId: 'ws-1',
      event: {
        id: 'evt_1',
        workspaceId: 'ws_1',
        conversationId: 'conv_1',
        seqNum: 1,
        actorType: 'agent',
        actorId: 'usr_1',
        actorName: 'Alice',
        eventType: 'internal_note',
        visibility: 'internal',
        bodyMarkdown: 'Internal debugging note',
        attachments: [],
        channelMeta: { contactId: 'cnt_001' },
        createdAt: new Date().toISOString()
      }
    })

    expect(agent.sent).toHaveLength(1)
    expect(widget.sent).toHaveLength(0)

    await hub.publishTimelineEvent({
      workspaceId: 'ws-1',
      event: {
        id: 'evt_2',
        workspaceId: 'ws_1',
        conversationId: 'conv_1',
        seqNum: 2,
        actorType: 'agent',
        actorId: 'usr_1',
        actorName: 'Alice',
        eventType: 'message',
        visibility: 'public',
        bodyMarkdown: 'Hello from support',
        attachments: [],
        channelMeta: { contactId: 'cnt_001' },
        createdAt: new Date().toISOString()
      }
    })

    expect(agent.sent).toHaveLength(2)
    expect(widget.sent).toHaveLength(1)
    expect(JSON.parse(widget.sent[0] ?? '{}').message.bodyMarkdown).toBe('Hello from support')

    hub.close()
  })

  test('tracks viewing/typing presence and drops ephemeral frames under soft backpressure', () => {
    const pubsub = createInMemoryPubSub()
    const hub = new RealtimeHub(pubsub)

    const healthyAgent = createMockSocket('agent-ok', 0)
    const congestedAgent = createMockSocket('agent-slow', 200 * 1024)

    hub.registerAgent({
      socket: healthyAgent.socket,
      workspaceId: 'ws-1',
      userId: 'usr-1',
      userName: 'Alice'
    })
    hub.registerAgent({
      socket: congestedAgent.socket,
      workspaceId: 'ws-1',
      userId: 'usr-2',
      userName: 'Bob'
    })

    hub.setAgentViewing({ socketId: 'agent-ok', conversationId: 'conv_1' })
    expect(hub.getActiveViewers('conv_1')).toHaveLength(1)
    expect(healthyAgent.sent).toHaveLength(1)
    expect(congestedAgent.sent).toHaveLength(0)

    hub.setTyping({
      workspaceId: 'ws-1',
      conversationId: 'conv_1',
      userId: 'usr-1',
      name: 'Alice',
      actorType: 'agent',
      isTyping: true
    })
    expect(hub.getActiveTypers('conv_1')).toHaveLength(1)

    hub.close()
  })
})
