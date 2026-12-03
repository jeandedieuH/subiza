import { describe, expect, it } from 'bun:test'
import { createSubizaMobileClient, registerExpoPushDevice } from '../index'

describe('React Native SDK client', () => {
  it('registers Expo push tokens with bearer widget authentication', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const client = createSubizaMobileClient({
      apiUrl: 'https://api.example/',
      fetcher: (async (url: string | URL, init?: RequestInit) => {
        calls.push({ url: String(url), init: init ?? {} })
        return new Response(JSON.stringify({ registered: true }), { status: 200 })
      }) as unknown as typeof fetch
    })
    await client.registerPushDevice({
      widgetToken: 'token',
      platform: 'ios',
      pushToken: 'ExponentPushToken[abc]'
    })
    expect(calls[0]?.url).toBe('https://api.example/api/v1/widget/mobile/devices')
    const requestInit = calls[0]?.init
    const headers = (requestInit?.headers ?? {}) as Record<string, string>
    expect(headers.authorization).toBe('Bearer token')
    expect(JSON.parse(String(requestInit?.body)).pushToken).toBe('ExponentPushToken[abc]')
  })

  it('evaluates proactive triggers and submits CSAT', async () => {
    const client = createSubizaMobileClient({
      apiUrl: 'https://api.example',
      fetcher: (async () =>
        new Response(JSON.stringify({ trigger: null, rating: { id: 'csr_1', score: 5 } }), {
          status: 200
        })) as unknown as typeof fetch
    })
    await expect(
      client.evaluateProactiveTriggers({ widgetToken: 'token', events: ['screen_view'] })
    ).resolves.toMatchObject({ trigger: null })
    await expect(client.submitCsat({ token: 'token', score: 5 })).resolves.toMatchObject({
      rating: { score: 5 }
    })
  })
})

it('registerExpoPushDevice requests permission and registers the Expo token', async () => {
  const registered: string[] = []
  const result = await registerExpoPushDevice({
    client: {
      registerPushDevice(input: { pushToken: string }) {
        registered.push(input.pushToken)
        return Promise.resolve({ registered: true })
      }
    } as never,
    notifications: {
      getPermissionsAsync: () => Promise.resolve({ granted: false }),
      requestPermissionsAsync: () => Promise.resolve({ granted: true }),
      getExpoPushTokenAsync: () => Promise.resolve({ data: 'ExponentPushToken[test]' })
    },
    widgetToken: 'widget-token',
    platform: 'ios'
  })
  expect(result).toEqual({ registered: true, pushToken: 'ExponentPushToken[test]' })
  expect(registered).toEqual(['ExponentPushToken[test]'])
})

it('registerExpoPushDevice stops without registering when permission is denied', async () => {
  const result = await registerExpoPushDevice({
    client: {
      registerPushDevice() {
        throw new Error('must not be called')
      }
    } as never,
    notifications: {
      getPermissionsAsync: () => Promise.resolve({ granted: false }),
      requestPermissionsAsync: () => Promise.resolve({ granted: false }),
      getExpoPushTokenAsync: () => Promise.resolve({ data: 'unused' })
    },
    widgetToken: 'widget-token',
    platform: 'android'
  })
  expect(result).toEqual({ registered: false, reason: 'permission-denied' })
})
