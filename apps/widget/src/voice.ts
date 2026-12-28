import { appendSheet } from './lib/sheet'
import type { VoiceRecorderController, VoiceRecordingResult, WidgetStrings } from './types'

const PREFERRED_MIMES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/webm'
]

const VOICE_CSS = `
@keyframes sbz-pulse{0%,100%{opacity:1}50%{opacity:.35}}
.sbz-audio{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:var(--sbz-radius-lg);background:var(--sbz-muted-wash);min-width:210px}
.sbz-msg-contact .sbz-audio{background:color-mix(in srgb,var(--sbz-brand-fg) 18%,transparent)}
.sbz-audio-sm{min-width:0;width:100%;padding:4px 6px}
.sbz-audio-play{width:26px;height:26px;border-radius:var(--sbz-radius-pill);border:none;background:var(--sbz-canvas);color:var(--sbz-text);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:11px}
.sbz-wave{flex:1;height:22px;display:flex;align-items:center;gap:2px;cursor:pointer}
.sbz-wave-bar{flex:1;min-width:2px;border-radius:2px;background:currentColor;opacity:.3;transition:opacity .12s}
.sbz-wave-on{opacity:.95}
.sbz-audio-time{font-size:11px;font-variant-numeric:tabular-nums;opacity:.85;flex-shrink:0}
.sbz-audio-rate{border:none;background:color-mix(in srgb,currentColor 14%,transparent);color:inherit;border-radius:4px;padding:2px 5px;font-size:10.5px;font-weight:600;cursor:pointer}
.sbz-rec-bar{display:flex;align-items:center;gap:6px;background:var(--sbz-surface);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-xl);padding:4px 6px}
.sbz-rec-meter{flex:1;display:flex;align-items:center;gap:8px;min-width:0;padding-inline:4px}
.sbz-rec-dot{width:8px;height:8px;border-radius:50%;background:var(--sbz-danger);animation:sbz-pulse 1s infinite;flex-shrink:0}
.sbz-rec-paused{animation:none;opacity:.45}
.sbz-rec-time{font-size:12px;font-variant-numeric:tabular-nums;font-weight:600}
.sbz-rec-bars{flex:1;height:22px;display:flex;align-items:center;gap:2px}
.sbz-rec-bars span{flex:1;min-width:2px;border-radius:2px;background:var(--sbz-brand-text);transition:height .08s}
.sbz-rec-preview{flex:1;min-width:0}
`

let activeAudioEl: HTMLAudioElement | null = null

function fmtSec(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${rem < 10 ? '0' : ''}${rem}`
}

function buildBars(seed: string, peaks?: number[]): number[] {
  if (peaks && peaks.length >= 8) {
    const out: number[] = []
    for (let i = 0; i < 20; i += 1) {
      const idx = Math.min(peaks.length - 1, Math.floor((i / 20) * peaks.length))
      out.push(Math.max(0.18, Math.min(1, peaks[idx] ?? 0.4)))
    }
    return out
  }
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const bars: number[] = []
  for (let i = 0; i < 20; i += 1) {
    hash = Math.imul(hash ^ (i + 1), 16777619)
    bars.push(0.22 + ((hash >>> 0) % 75) / 100)
  }
  return bars
}

function pickSupportedMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return ''
  }
  for (const mime of PREFERRED_MIMES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime
  }
  return ''
}

function extensionForMime(mime: string): string {
  const base = mime.split(';')[0]?.trim().toLowerCase() ?? ''
  if (base.includes('ogg')) return 'ogg'
  if (base.includes('mp4') || base.includes('m4a')) return 'm4a'
  if (base.includes('wav')) return 'wav'
  return 'webm'
}

export function isVoiceRecordingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  )
}

export interface CreateVoiceRecorderOptions {
  maxDurationMs?: number
  onLevel: (bars: number[]) => void
  onTick: (elapsedMs: number) => void
  onAutoStop: (result: VoiceRecordingResult) => void
  onError: (msg: string) => void
}

export async function createVoiceRecorder(
  options: CreateVoiceRecorderOptions
): Promise<VoiceRecorderController> {
  if (!isVoiceRecordingSupported()) {
    throw new Error('Voice recording is not supported in this browser')
  }

  const maxDurationMs = options.maxDurationMs ?? 120_000
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true }
  })

  const mimeType = pickSupportedMime()
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
  const resolvedMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0] ?? 'audio/webm'

  const chunks: BlobPart[] = []
  const peaks: number[] = []
  let paused = false
  let stopped = false
  let cancelled = false
  let elapsedMs = 0
  let lastTickAt = Date.now()
  let rafId = 0
  let tickTimer: number | null = null
  let audioCtx: AudioContext | null = null

  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (Ctor) {
      audioCtx = new Ctor()
      const source = audioCtx.createMediaStreamSource(stream)
      const analyser = audioCtx.createAnalyser()
      analyser.fftSize = 64
      analyser.smoothingTimeConstant = 0.72
      source.connect(analyser)
      const data = new Uint8Array(analyser.frequencyBinCount)

      let lastDraw = 0
      const pump = (ts: number) => {
        if (stopped || cancelled) return
        if (!paused && ts - lastDraw > 55) {
          lastDraw = ts
          analyser.getByteFrequencyData(data)
          const bars: number[] = []
          let sum = 0
          for (let i = 0; i < 16; i += 1) {
            const val = (data[i] ?? 0) / 255
            const level = Math.max(0.12, Math.min(1, val * 1.25))
            bars.push(level)
            sum += level
          }
          peaks.push(sum / 16)
          options.onLevel(bars)
        }
        rafId = requestAnimationFrame(pump)
      }
      rafId = requestAnimationFrame(pump)
    }
  } catch {
    // Metering is optional
  }

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId)
    if (tickTimer !== null) window.clearInterval(tickTimer)
    tickTimer = null
    for (const track of stream.getTracks()) track.stop()
    if (audioCtx) void audioCtx.close().catch(() => undefined)
  }

  const stopPromise = new Promise<VoiceRecordingResult>((resolve, reject) => {
    recorder.addEventListener('dataavailable', (evt) => {
      if (evt.data && evt.data.size > 0) chunks.push(evt.data)
    })

    recorder.addEventListener('error', () => {
      cleanup()
      const msg = 'Recording failed'
      options.onError(msg)
      reject(new Error(msg))
    })

    recorder.addEventListener('stop', () => {
      cleanup()
      if (cancelled) {
        reject(new Error('Recording cancelled'))
        return
      }
      const blob = new Blob(chunks, { type: resolvedMime })
      const ext = extensionForMime(resolvedMime)
      const filename = `voice-note-${Date.now()}.${ext}`
      const file = new File([blob], filename, { type: resolvedMime })
      const objectUrl = URL.createObjectURL(blob)
      resolve({
        blob,
        file,
        mimeType: resolvedMime,
        durationMs: Math.max(elapsedMs, 500),
        objectUrl,
        peaks: peaks.length > 0 ? peaks : [0.35, 0.55, 0.45, 0.7, 0.5]
      })
    })
  })

  tickTimer = window.setInterval(() => {
    if (paused || stopped || cancelled) return
    const now = Date.now()
    elapsedMs += now - lastTickAt
    lastTickAt = now
    options.onTick(elapsedMs)
    if (elapsedMs >= maxDurationMs) {
      stopped = true
      if (recorder.state !== 'inactive') recorder.stop()
      void stopPromise.then(options.onAutoStop).catch(() => undefined)
    }
  }, 200)

  recorder.start(250)

  return {
    pause: () => {
      if (paused || stopped || cancelled || recorder.state !== 'recording') return
      elapsedMs += Date.now() - lastTickAt
      paused = true
      recorder.pause()
    },
    resume: () => {
      if (!paused || stopped || cancelled || recorder.state !== 'paused') return
      paused = false
      lastTickAt = Date.now()
      recorder.resume()
    },
    stop: () => {
      if (!stopped && !cancelled) {
        if (!paused) elapsedMs += Date.now() - lastTickAt
        stopped = true
        if (recorder.state !== 'inactive') recorder.stop()
      }
      return stopPromise
    },
    cancel: () => {
      if (cancelled || stopped) return
      cancelled = true
      if (recorder.state !== 'inactive') recorder.stop()
      cleanup()
    }
  }
}

export function mountAudioPlayer(
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  opts: {
    src: string
    seed: string
    durationHint?: number
    peaks?: number[]
    compact?: boolean
    strings?: Partial<WidgetStrings>
  }
): () => void {
  const s = opts.strings ?? {}
  appendSheet(shadowRoot, VOICE_CSS, 'voice')
  const wrap = document.createElement('div')
  wrap.className = opts.compact ? 'sbz-audio sbz-audio-sm' : 'sbz-audio'

  const audio = document.createElement('audio')
  audio.src = opts.src
  audio.preload = 'metadata'

  const playBtn = document.createElement('button')
  playBtn.type = 'button'
  playBtn.className = 'sbz-audio-play'
  playBtn.setAttribute('aria-label', s.playVoice ?? 'Play voice note')
  playBtn.textContent = '▶'

  const wave = document.createElement('div')
  wave.className = 'sbz-wave'
  wave.setAttribute('role', 'slider')
  wave.setAttribute('aria-label', s.voiceProgress ?? 'Voice progress')
  const barHeights = buildBars(opts.seed, opts.peaks)
  const barEls = barHeights.map((h) => {
    const span = document.createElement('span')
    span.className = 'sbz-wave-bar'
    span.style.height = `${Math.round(h * 100)}%`
    wave.appendChild(span)
    return span
  })

  const timeEl = document.createElement('span')
  timeEl.className = 'sbz-audio-time'
  let duration = opts.durationHint ?? 0
  timeEl.textContent = fmtSec(duration)

  const rateBtn = document.createElement('button')
  rateBtn.type = 'button'
  rateBtn.className = 'sbz-audio-rate'
  let rate = 1
  rateBtn.textContent = '1×'

  const syncUi = () => {
    const cur = audio.currentTime || 0
    const progress = duration > 0 ? Math.min(1, cur / duration) : 0
    for (let idx = 0; idx < barEls.length; idx += 1) {
      barEls[idx]?.classList.toggle('sbz-wave-on', idx / barEls.length <= progress && progress > 0)
    }
    timeEl.textContent = !audio.paused || cur > 0 ? fmtSec(cur) : fmtSec(duration)
  }

  playBtn.addEventListener('click', () => {
    if (audio.paused) {
      if (activeAudioEl && activeAudioEl !== audio) activeAudioEl.pause()
      activeAudioEl = audio
      audio.playbackRate = rate
      void audio.play().catch(() => {
        playBtn.textContent = '▶'
      })
    } else {
      audio.pause()
    }
  })

  rateBtn.addEventListener('click', () => {
    rate = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1
    audio.playbackRate = rate
    rateBtn.textContent = `${rate}×`
  })

  wave.addEventListener('click', (evt) => {
    if (!duration) return
    const rect = wave.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width))
    audio.currentTime = ratio * duration
    syncUi()
  })

  audio.addEventListener('play', () => {
    playBtn.textContent = '⏸'
    playBtn.setAttribute('aria-label', s.pauseVoice ?? 'Pause voice note')
  })
  audio.addEventListener('pause', () => {
    playBtn.textContent = '▶'
    playBtn.setAttribute('aria-label', s.playVoice ?? 'Play voice note')
  })
  audio.addEventListener('ended', () => {
    playBtn.textContent = '▶'
    audio.currentTime = 0
    syncUi()
  })
  audio.addEventListener('timeupdate', syncUi)
  audio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      duration = audio.duration
      syncUi()
    }
  })

  wrap.append(audio, playBtn, wave, timeEl, rateBtn)
  container.replaceChildren(wrap)

  return () => {
    audio.pause()
    if (activeAudioEl === audio) activeAudioEl = null
  }
}

export function mountVoiceRecorderBar(
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  opts: {
    strings: WidgetStrings
    onSendFile: (file: File) => Promise<void>
    onCancel: () => void
    onError: (msg: string) => void
  }
): () => void {
  appendSheet(shadowRoot, VOICE_CSS, 'voice')
  let controller: VoiceRecorderController | null = null
  let recorded: VoiceRecordingResult | null = null
  let cleanupPreview: (() => void) | null = null
  let disposed = false
  let paused = false

  const bar = document.createElement('div')
  bar.className = 'sbz-rec-bar'

  const discardBtn = document.createElement('button')
  discardBtn.type = 'button'
  discardBtn.className = 'sbz-icon-btn'
  discardBtn.title = opts.strings.discard ?? 'Discard'
  discardBtn.setAttribute('aria-label', opts.strings.discard ?? 'Discard')
  discardBtn.textContent = '✕'

  const meter = document.createElement('div')
  meter.className = 'sbz-rec-meter'
  const dot = document.createElement('span')
  dot.className = 'sbz-rec-dot'
  const timeEl = document.createElement('span')
  timeEl.className = 'sbz-rec-time'
  timeEl.textContent = '0:00'
  const barsWrap = document.createElement('div')
  barsWrap.className = 'sbz-rec-bars'
  const barSpans = Array.from({ length: 16 }, () => {
    const s = document.createElement('span')
    s.style.height = '20%'
    barsWrap.appendChild(s)
    return s
  })
  meter.append(dot, timeEl, barsWrap)

  const pauseBtn = document.createElement('button')
  pauseBtn.type = 'button'
  pauseBtn.className = 'sbz-icon-btn'
  pauseBtn.setAttribute('aria-label', opts.strings.pause ?? 'Pause')
  pauseBtn.textContent = '⏸'

  const stopBtn = document.createElement('button')
  stopBtn.type = 'button'
  stopBtn.className = 'sbz-btn'
  stopBtn.textContent = opts.strings.stop ?? 'Stop'

  bar.append(discardBtn, meter, pauseBtn, stopBtn)
  container.replaceChildren(bar)

  const cleanup = () => {
    disposed = true
    controller?.cancel()
    controller = null
    cleanupPreview?.()
    cleanupPreview = null
    if (recorded) {
      URL.revokeObjectURL(recorded.objectUrl)
      recorded = null
    }
  }

  const showReview = (res: VoiceRecordingResult) => {
    if (disposed) {
      URL.revokeObjectURL(res.objectUrl)
      return
    }
    recorded = res
    controller = null
    const previewWrap = document.createElement('div')
    previewWrap.className = 'sbz-rec-preview'
    cleanupPreview = mountAudioPlayer(previewWrap, shadowRoot, {
      src: res.objectUrl,
      seed: res.file.name,
      durationHint: res.durationMs / 1000,
      peaks: res.peaks,
      compact: true,
      strings: opts.strings
    })
    const sendBtn = document.createElement('button')
    sendBtn.type = 'button'
    sendBtn.className = 'sbz-btn'
    sendBtn.textContent = opts.strings.send
    sendBtn.addEventListener('click', () => {
      if (!recorded) return
      sendBtn.disabled = true
      sendBtn.textContent = '...'
      const file = recorded.file
      void opts.onSendFile(file).finally(() => cleanup())
    })
    bar.replaceChildren(discardBtn, previewWrap, sendBtn)
  }

  discardBtn.addEventListener('click', () => {
    cleanup()
    opts.onCancel()
  })

  pauseBtn.addEventListener('click', () => {
    if (!controller) return
    if (paused) {
      controller.resume()
      paused = false
      pauseBtn.textContent = '⏸'
      pauseBtn.setAttribute('aria-label', opts.strings.pause ?? 'Pause')
      dot.classList.remove('sbz-rec-paused')
    } else {
      controller.pause()
      paused = true
      pauseBtn.textContent = '▶'
      pauseBtn.setAttribute('aria-label', opts.strings.resume ?? 'Resume')
      dot.classList.add('sbz-rec-paused')
    }
  })

  stopBtn.addEventListener('click', () => {
    if (!controller) return
    stopBtn.disabled = true
    void controller
      .stop()
      .then(showReview)
      .catch(() => {
        cleanup()
        opts.onCancel()
      })
  })

  void createVoiceRecorder({
    onLevel: (levels) => {
      barSpans.forEach((s, idx) => {
        s.style.height = `${Math.round((levels[idx] ?? 0.2) * 100)}%`
      })
    },
    onTick: (ms) => {
      timeEl.textContent = fmtSec(ms / 1000)
    },
    onAutoStop: showReview,
    onError: (msg) => {
      cleanup()
      opts.onError(msg)
      opts.onCancel()
    }
  })
    .then((ctrl) => {
      if (disposed) ctrl.cancel()
      else controller = ctrl
    })
    .catch(() => {
      cleanup()
      opts.onError(opts.strings.micError ?? 'Microphone permission denied or unavailable')
      opts.onCancel()
    })

  return cleanup
}
