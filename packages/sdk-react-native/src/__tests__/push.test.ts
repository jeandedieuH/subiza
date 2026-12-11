import { describe, expect, it } from 'bun:test'
import type { SubizaSession } from '@subiza/core/client'
import { registerExpoPushDevice } from '../push'

function createMockSession(registerPush: (input: Record<string, unknown>) => void) {
  return {
    devices: {
      registerPush(input: Record<string, unknown>) {
        registerPush(input)
        return Promise.resolve({ registered: true })
      }
    }
  } as unknown as SubizaSession
}

describe('registerExpoPushDevice', () => {
  it('requests permission and registers the Expo token through the session', async () => {
    const registered: Array<Record<string, unknown>> = []
    const result = await registerExpoPushDevice({
      session: createMockSession((input) => registered.push(input)),
      notifications: {
        getPermissionsAsync: () => Promise.resolve({ granted: false }),
        requestPermissionsAsync: () => Promise.resolve({ granted: true }),
        getExpoPushTokenAsync: () => Promise.resolve({ data: 'ExponentPushToken[test]' })
      },
      platform: 'ios',
      appVersion: '1.2.3',
      locale: 'en'
    })
    expect(result).toEqual({ registered: true, pushToken: 'ExponentPushToken[test]' })
    expect(registered).toHaveLength(1)
    expect(registered[0]?.pushToken).toBe('ExponentPushToken[test]')
    expect(registered[0]?.platform).toBe('ios')
    expect(registered[0]?.appVersion).toBe('1.2.3')
  })

  it('skips the permission request when already granted', async () => {
    let permissionRequests = 0
    const result = await registerExpoPushDevice({
      session: createMockSession(() => undefined),
      notifications: {
        getPermissionsAsync: () => Promise.resolve({ granted: true }),
        requestPermissionsAsync: () => {
          permissionRequests += 1
          return Promise.resolve({ granted: true })
        },
        getExpoPushTokenAsync: () => Promise.resolve({ data: 'ExponentPushToken[x]' })
      },
      platform: 'android'
    })
    expect(result.registered).toBe(true)
    expect(permissionRequests).toBe(0)
  })

  it('stops without registering when permission is denied', async () => {
    const result = await registerExpoPushDevice({
      session: createMockSession(() => {
        throw new Error('must not be called')
      }),
      notifications: {
        getPermissionsAsync: () => Promise.resolve({ granted: false }),
        requestPermissionsAsync: () => Promise.resolve({ granted: false }),
        getExpoPushTokenAsync: () => Promise.resolve({ data: 'unused' })
      },
      platform: 'android'
    })
    expect(result).toEqual({ registered: false, reason: 'permission-denied' })
  })

  it('passes the projectId through to the Expo token call', async () => {
    let receivedProjectId: string | undefined
    await registerExpoPushDevice({
      session: createMockSession(() => undefined),
      notifications: {
        getPermissionsAsync: () => Promise.resolve({ granted: true }),
        requestPermissionsAsync: () => Promise.resolve({ granted: true }),
        getExpoPushTokenAsync: (input) => {
          receivedProjectId = input?.projectId
          return Promise.resolve({ data: 'ExponentPushToken[y]' })
        }
      },
      platform: 'ios',
      projectId: 'expo-project-1'
    })
    expect(receivedProjectId).toBe('expo-project-1')
  })
})

describe('package surface', () => {
  it('re-exports the core session factory and types', async () => {
    const index = await import('../index')
    expect(typeof index.createSubizaSession).toBe('function')
    expect(typeof index.createMemoryStorage).toBe('function')
    expect(typeof index.registerExpoPushDevice).toBe('function')
    expect(typeof index.useSubizaPushRegistration).toBe('function')
    expect(typeof index.SubizaApiError).toBe('function')
    expect(typeof index.SubizaNetworkError).toBe('function')
  })
})
