export type SyncLogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface SyncLoggerPort {
  log(level: SyncLogLevel, message: string, context?: Record<string, unknown>): void
}

export const noopLogger: SyncLoggerPort = {
  log: () => {},
}

export function createConsoleLogger(prefix = '[sync]'): SyncLoggerPort {
  return {
    log: (level, message, context) => {
      const line = context ? `${prefix} ${message} ${JSON.stringify(context)}` : `${prefix} ${message}`
      if (level === 'error') console.error(line)
      else if (level === 'warn') console.warn(line)
      else console.log(line)
    },
  }
}
