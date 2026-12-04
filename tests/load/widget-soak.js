// M7 benchmark: widget message throughput + concurrent idle WebSocket connections.
//
// Targets from the development plan: 10,000 concurrent idle realtime connections and
// 200 messages/second sustained on a 2 vCPU / 2 GB VPS.
//
// Usage:
//   k6 run tests/load/widget-soak.js \
//     -e BASE_URL=http://localhost:3000 \
//     -e BOOTSTRAP_TOKEN=... -e WORKSPACE_KEY=...
//
// The bootstrap phase (setup.js) is intentionally manual: seed a workspace + widget
// token first, then export them as env vars. This keeps the benchmark hermetic —
// it never creates fixture data inside the system under measurement.
import { check, sleep } from 'k6'
import http from 'k6/http'
import { Counter, Trend } from 'k6/metrics'
import ws from 'k6/ws'

const messageLatency = new Trend('widget_message_latency', true)
const messageFailures = new Counter('widget_message_failures')
const wsFailures = new Counter('realtime_ws_failures')

export const options = {
  scenarios: {
    // Scenario 1: idle realtime connections — memory/socket overhead only.
    idle_websockets: {
      executor: 'constant-vus',
      exec: 'holdWebSocket',
      vus: Number(__ENV.WS_CONNECTIONS || 10000),
      duration: __ENV.SOAK_DURATION || '5m',
      gracefulStop: '10s'
    },
    // Scenario 2: authenticated widget traffic at a fixed message rate.
    widget_messages: {
      executor: 'constant-arrival-rate',
      exec: 'sendWidgetMessage',
      rate: Number(__ENV.MESSAGE_RATE || 200),
      timeUnit: '1s',
      duration: __ENV.SOAK_DURATION || '5m',
      preAllocatedVUs: Number(__ENV.MESSAGE_VUS || 100),
      maxVUs: Number(__ENV.MESSAGE_VUS || 100) * 4,
      startTime: '10s'
    }
  },
  thresholds: {
    widget_message_latency: ['p(95)<500'],
    widget_message_failures: ['count<50'],
    realtime_ws_failures: ['count<100']
  }
}

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '')
const WS_URL = BASE_URL.replace(/^http/, 'ws')

function widgetHeaders() {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${__ENV.WIDGET_TOKEN || ''}`
  }
}

export function sendWidgetMessage() {
  const response = http.post(
    `${BASE_URL}/api/v1/widget/messages`,
    JSON.stringify({ bodyMarkdown: `k6 benchmark message ${Date.now()}` }),
    { headers: widgetHeaders(), tags: { name: 'widget-message' } }
  )
  messageLatency.add(response.timings.duration)
  const ok = check(response, { 'message accepted': (r) => r.status === 200 || r.status === 201 })
  if (!ok) messageFailures.add(1)
  sleep(0.1)
}

export function holdWebSocket() {
  const url = `${WS_URL}/ws/realtime?token=${encodeURIComponent(__ENV.WIDGET_TOKEN || '')}`
  const response = ws.connect(url, {}, (socket) => {
    socket.on('open', () => {
      // Idle by design: the soak measures connection overhead, not chat volume.
      socket.setInterval(() => undefined, 30_000)
    })
    socket.on('error', () => wsFailures.add(1))
  })
  if (!response || (response.status !== 101 && response.status !== 0)) {
    wsFailures.add(1)
    sleep(5)
  }
}
