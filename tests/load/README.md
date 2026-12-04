# M7 load benchmarks

Reference target (from the development plan): **10,000 concurrent idle realtime
connections + 200 widget messages/second on a 2 vCPU / 2 GB VPS.**

## Prerequisites

1. A running Subiza deployment (`BASE_URL`).
2. A workspace with a widget session token (`WIDGET_TOKEN`). Create one through the
   widget init flow or seed it via the API — the benchmark never mutates fixture data itself.
3. [k6](https://k6.io) installed locally or in CI.

## Running

```bash
k6 run tests/load/widget-soak.js \
  -e BASE_URL=https://your-instance.example.com \
  -e WIDGET_TOKEN=szw_... \
  -e WS_CONNECTIONS=10000 \
  -e MESSAGE_RATE=200 \
  -e SOAK_DURATION=15m
```

For a quick smoke pass (CI or low-powered machines), scale the parameters down:

```bash
k6 run tests/load/widget-soak.js -e WIDGET_TOKEN=... -e WS_CONNECTIONS=200 -e MESSAGE_RATE=20 -e SOAK_DURATION=1m
```

## Interpreting results

- `widget_message_latency` p95 must stay under 500 ms while both scenarios run concurrently.
- `realtime_ws_failures` counts dropped/failed socket connections — memory pressure on a
  2 GB box shows up here first. If failures climb, check `PUBSUB_DRIVER` (use `valkey` for
  multi-node) and ulimits for file descriptors.
- The command's non-zero exit on threshold violation is what the release workflow gates on.
