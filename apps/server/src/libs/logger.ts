import pino from 'pino'

export function createLogger(level = 'info') {
  return pino({
    level,
    base: { service: 'subiza-server' },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-api-key"]',
        'password',
        '*.password',
        '*.*.password',
        'token',
        '*.token',
        '*.*.token',
        'secret',
        '*.secret',
        '*.*.secret',
        'apiKey',
        '*.apiKey',
        '*.*.apiKey',
        'rawKey',
        '*.rawKey',
        'signingSecret',
        '*.signingSecret',
        'inviteUrl',
        '*.inviteUrl',
        'url'
      ],
      censor: '[REDACTED]'
    }
  })
}

export type AppLogger = ReturnType<typeof createLogger>
