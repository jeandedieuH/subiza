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

    expect(widget.sent).toHaveLength(1)
    expect(JSON.parse(widget.sent[0] ?? '{}')).toEqual({
      type: 'presence.support',
      online: true,
      onlineAgents: 1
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
    expect(widget.sent).toHaveLength(1)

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
    expect(widget.sent).toHaveLength(2)
    expect(JSON.parse(widget.sent[1] ?? '{}').message.bodyMarkdown).toBe('Hello from support')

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

  test('broadcasts support online/offline transitions across multi-tab agent sockets', () => {
    const pubsub = createInMemoryPubSub()
    const hub = new RealtimeHub(pubsub)

    const widget = createMockSocket('widget-1')
    hub.registerWidget({
      socket: widget.socket,
      workspaceId: 'ws-1',
      contactId: 'cnt_001',
      contactName: 'Visitor'
    })

    // Initially offline
    expect(JSON.parse(widget.sent[0] ?? '{}')).toEqual({
      type: 'presence.support',
      online: false,
      onlineAgents: 0
    })

    const agentTab1 = createMockSocket('agent-tab-1')
    const agentTab2 = createMockSocket('agent-tab-2')

    hub.registerAgent({
      socket: agentTab1.socket,
      workspaceId: 'ws-1',
      userId: 'usr-1',
      userName: 'Alice'
    })
    expect(widget.sent).toHaveLength(2)
    expect(JSON.parse(widget.sent[1] ?? '{}')).toEqual({
      type: 'presence.support',
      online: true,
      onlineAgents: 1
    })

    // Second tab for same agent does not emit duplicate transition
    hub.registerAgent({
      socket: agentTab2.socket,
      workspaceId: 'ws-1',
      userId: 'usr-1',
      userName: 'Alice'
    })
    expect(widget.sent).toHaveLength(2)

    // Closing first tab keeps support online
    hub.unregisterAgent('agent-tab-1')
    expect(hub.isSupportOnline('ws-1')).toBe(true)
    expect(widget.sent).toHaveLength(2)

    // Closing last tab broadcasts offline
    hub.unregisterAgent('agent-tab-2')
    expect(hub.isSupportOnline('ws-1')).toBe(false)
    expect(widget.sent).toHaveLength(3)
    expect(JSON.parse(widget.sent[2] ?? '{}')).toEqual({
      type: 'presence.support',
      online: false,
      onlineAgents: 0
    })

    hub.close()
  })

  test('forwards agent typing to contact widget, blocks contact typing echo, and clears on unregister/reply/expiry', async () => {
    const pubsub = createInMemoryPubSub()
    const hub = new RealtimeHub(pubsub)

    const agent1 = createMockSocket('agent-1')
    const otherWorkspaceAgent = createMockSocket('agent-ws2')
    const widget = createMockSocket('widget-1')

    hub.registerAgent({
      socket: agent1.socket,
      workspaceId: 'ws-1',
      userId: 'usr_1',
      userName: 'Alice'
    })
    hub.registerAgent({
      socket: otherWorkspaceAgent.socket,
      workspaceId: 'ws-2',
      userId: 'usr_2',
      userName: 'Bob'
    })
    hub.registerWidget({
      socket: widget.socket,
      workspaceId: 'ws-1',
      contactId: 'cnt_001',
      contactName: 'Visitor'
    })

    // Contact typing notifies agents, never echoes back to widget
    hub.setTyping({
      workspaceId: 'ws-1',
      conversationId: 'conv_1',
      userId: 'cnt_001',
      name: 'Visitor',
      actorType: 'contact',
      isTyping: true,
      contactId: 'cnt_001'
    })
    expect(widget.sent).toHaveLength(1) // only initial presence.support
    expect(agent1.sent).toHaveLength(1)

    // Agent typing forwards only agent typers to the contact widget
    hub.setTyping({
      workspaceId: 'ws-1',
      conversationId: 'conv_1',
      userId: 'usr_1',
      name: 'Alice',
      actorType: 'agent',
      isTyping: true,
      contactId: 'cnt_001'
    })
    expect(widget.sent).toHaveLength(2)
    expect(JSON.parse(widget.sent[1] ?? '{}')).toEqual({
      type: 'presence.typing',
      conversationId: 'conv_1',
      typers: [expect.objectContaining({ userId: 'usr_1', actorType: 'agent' })]
    })

    // Public agent reply clears leftover typing state
    await hub.publishTimelineEvent({
      workspaceId: 'ws-1',
      event: {
        id: 'evt_reply',
        workspaceId: 'ws_1',
        conversationId: 'conv_1',
        seqNum: 10,
        actorType: 'agent',
        actorId: 'usr_1',
        actorName: 'Alice',
        eventType: 'message',
        visibility: 'public',
        bodyMarkdown: 'On it!',
        attachments: [],
        channelMeta: { contactId: 'cnt_001' },
        createdAt: new Date().toISOString()
      }
    })
    expect(hub.getActiveTypers('conv_1').some((t) => t.actorType === 'agent')).toBe(false)
    expect(JSON.parse(widget.sent.at(-1) ?? '{}')).toEqual({
      type: 'presence.typing',
      conversationId: 'conv_1',
      typers: []
    })

    // Agent disconnect clears active typing state
    hub.setTyping({
      workspaceId: 'ws-1',
      conversationId: 'conv_1',
      userId: 'usr_1',
      name: 'Alice',
      actorType: 'agent',
      isTyping: true,
      contactId: 'cnt_001'
    })
    const beforeUnregister = widget.sent.length
    hub.unregisterAgent('agent-1')
    expect(widget.sent.length).toBeGreaterThan(beforeUnregister)
    expect(JSON.parse(widget.sent[beforeUnregister] ?? '{}')).toEqual({
      type: 'presence.typing',
      conversationId: 'conv_1',
      typers: []
    })
    expect(JSON.parse(widget.sent.at(-1) ?? '{}')).toEqual({
      type: 'presence.support',
      online: false,
      onlineAgents: 0
    })

    // Re-register agent and test expiry pruning without leaking to ws-2
    hub.registerAgent({
      socket: agent1.socket,
      workspaceId: 'ws-1',
      userId: 'usr_1',
      userName: 'Alice'
    })
    hub.setTyping({
      workspaceId: 'ws-1',
      conversationId: 'conv_1',
      userId: 'usr_1',
      name: 'Alice',
      actorType: 'agent',
      isTyping: true,
      contactId: 'cnt_001'
    })

    const realNow = Date.now
    try {
      const future = realNow() + 7_000
      Date.now = () => future
      ;(hub as unknown as { pruneExpiredPresence: () => void }).pruneExpiredPresence()
    } finally {
      Date.now = realNow
    }

    expect(JSON.parse(widget.sent.at(-1) ?? '{}')).toEqual({
      type: 'presence.typing',
      conversationId: 'conv_1',
      typers: []
    })
    expect(otherWorkspaceAgent.sent).toHaveLength(0)

    hub.close()
  })
})
