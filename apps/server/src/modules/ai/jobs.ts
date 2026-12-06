export const AI_PROCESS_TURN_JOB = 'ai.turn.process'
export const AI_INACTIVITY_SWEEP_JOB = 'ai.inactivity.sweep'
export const AI_TRANSCRIBE_ATTACHMENT_JOB = 'ai.transcribe.attachment'
export const AI_EXTRACT_MEMORIES_JOB = 'ai.extract.memories'
export const AI_MINE_FAQ_GAPS_JOB = 'ai.mine.faq_gaps'
export const AI_EVALUATE_MONITORS_JOB = 'ai.evaluate.monitors'

export const aiJobNames = {
  processTurn: AI_PROCESS_TURN_JOB,
  inactivitySweep: AI_INACTIVITY_SWEEP_JOB,
  transcribeAttachment: AI_TRANSCRIBE_ATTACHMENT_JOB,
  extractMemories: AI_EXTRACT_MEMORIES_JOB,
  mineFaqGaps: AI_MINE_FAQ_GAPS_JOB,
  evaluateMonitors: AI_EVALUATE_MONITORS_JOB
} as const
