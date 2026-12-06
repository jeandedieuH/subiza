let audioCtx: AudioContext | null = null

/**
 * Plays a short, unobtrusive two-tone chime using Web Audio API (no static audio asset required).
 */
export function playNotificationChime() {
  if (typeof window === 'undefined') return
  const AudioContextImpl =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextImpl) return

  try {
    audioCtx ??= new AudioContextImpl()
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume()
    }
    const now = audioCtx.currentTime
    const notes = [587.33, 880] // D5 -> A5
    notes.forEach((freq, idx) => {
      if (!audioCtx) return
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + idx * 0.09)
      gain.gain.setValueAtTime(0.0001, now + idx * 0.09)
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.09 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.22)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
      osc.start(now + idx * 0.09)
      osc.stop(now + idx * 0.09 + 0.24)
    })
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}
