import pino from 'pino'

export function createLogger(level = 'info') {
  return pino({
    level,
    base: { service: 'subiza-server' },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        '*.password',
        '*.secret',
        '*.apiKey',
        '*.token'
      ],
      censor: '[REDACTED]'
    }
  })
}

export type AppLogger = ReturnType<typeof createLogger>
