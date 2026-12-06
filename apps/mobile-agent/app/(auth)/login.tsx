import * as AuthSession from 'expo-auth-session'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { KeyboardAwareScrollView, KeyboardToolbar } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Badge } from '../../src/components/ui/badge'
import { Button } from '../../src/components/ui/button'
import { AppIcon } from '../../src/components/ui/icon'
import {
  fetchAuthSession,
  fetchInstanceInfo,
  fetchWorkspaces,
  signInWithEmail,
  verifyTwoFactorCode
} from '../../src/lib/api-client'
import { cn } from '../../src/lib/cn'
import { DEFAULT_CLOUD_URL, normalizeServerUrl } from '../../src/lib/server-url'
import { useThemeColors } from '../../src/lib/theme'
import { useSessionStore } from '../../src/stores/session-store'

WebBrowser.maybeCompleteAuthSession()

export default function LoginScreen() {
  const insets = useSafeAreaInsets()
  const colors = useThemeColors()

  const storedServerUrl = useSessionStore((s) => s.serverUrl)
  const storedInstance = useSessionStore((s) => s.instanceInfo)
  const setServerConfig = useSessionStore((s) => s.setServerConfig)
  const setAuthSession = useSessionStore((s) => s.setAuthSession)
  const setWorkspaces = useSessionStore((s) => s.setWorkspaces)

  const [serverMode, setServerMode] = useState<'cloud' | 'self_hosted'>(
    storedServerUrl === DEFAULT_CLOUD_URL ? 'cloud' : 'self_hosted'
  )
  const [serverInput, setServerInput] = useState(
    storedServerUrl === DEFAULT_CLOUD_URL ? '' : storedServerUrl
  )
  const [connectedUrl, setConnectedUrl] = useState(storedServerUrl)
  const [instance, setInstance] = useState(storedInstance)
  const [isCheckingServer, setIsCheckingServer] = useState(false)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [twoFactorState, setTwoFactorState] = useState<{
    pendingCookies: string | null
    pendingToken: string | null
    mode: 'totp' | 'backup'
    code: string
  } | null>(null)

  const verifyServerConnection = async (targetRaw: string) => {
    setErrorMessage(null)
    setIsCheckingServer(true)
    try {
      const { serverUrl, instance: info } = await fetchInstanceInfo(targetRaw)
      setConnectedUrl(serverUrl)
      setInstance(info)
      await setServerConfig(serverUrl, info)
      return { serverUrl, info }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to reach Subiza instance /api/v1/instance'
      )
      return null
    } finally {
      setIsCheckingServer(false)
    }
  }

  const finalizeLogin = async (
    token: string,
    user: NonNullable<ReturnType<typeof useSessionStore.getState>['user']>
  ) => {
    await setAuthSession(token, user)
    const { workspaces } = await fetchWorkspaces()
    await setWorkspaces(workspaces)
  }

  const handleSignIn = async () => {
    setErrorMessage(null)
    if (!email.trim() || !password) {
      setErrorMessage('Enter both your work email and password.')
      return
    }
    setIsSubmitting(true)
    try {
      const target = serverMode === 'cloud' ? DEFAULT_CLOUD_URL : serverInput || DEFAULT_CLOUD_URL
      const verified = await verifyServerConnection(target)
      if (!verified) return

      const res = await signInWithEmail(verified.serverUrl, { email, password })
      if (res.requiresTwoFactor) {
        setTwoFactorState({
          pendingCookies: res.pendingCookies,
          pendingToken: res.token,
          mode: 'totp',
          code: ''
        })
        return
      }
      if (res.token && res.user) {
        await finalizeLogin(res.token, res.user)
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Sign-in failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleVerifyTwoFactor = async () => {
    if (!twoFactorState?.code.trim()) {
      setErrorMessage('Enter your 6-digit authenticator code or backup code.')
      return
    }
    setErrorMessage(null)
    setIsSubmitting(true)
    try {
      const verified = await verifyTwoFactorCode(connectedUrl, {
        code: twoFactorState.code,
        mode: twoFactorState.mode,
        pendingCookies: twoFactorState.pendingCookies,
        pendingToken: twoFactorState.pendingToken
      })
      await finalizeLogin(verified.token, verified.user)
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Invalid verification code')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleOAuthSignIn = async (provider: 'google' | 'github') => {
    setErrorMessage(null)
    setIsSubmitting(true)
    try {
      const target = normalizeServerUrl(
        serverMode === 'cloud' ? DEFAULT_CLOUD_URL : serverInput || DEFAULT_CLOUD_URL
      )
      await verifyServerConnection(target)
      const redirectUrl = AuthSession.makeRedirectUri({ scheme: 'subiza-agent', path: 'auth' })
      const authUrl = `${target}/api/auth/sign-in/social?provider=${provider}&callbackURL=${encodeURIComponent(redirectUrl)}`
      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl)
      if (result.type === 'success' && result.url) {
        const parsed = new URL(result.url)
        const token = parsed.searchParams.get('token')
        if (token) {
          const session = await fetchAuthSession(target, token)
          await finalizeLogin(token, session.user)
          return
        }
      }
      if (result.type !== 'cancel') {
        setErrorMessage(
          'OAuth completed without a mobile Bearer token. Use email/password or check server OAuth redirect configuration.'
        )
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'OAuth sign-in failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  const enabledProviders = instance?.socialProviders ?? ['google', 'github']

  return (
    <View className="flex-1 bg-background">
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 28,
          paddingBottom: Math.max(insets.bottom, 24) + 24,
          paddingHorizontal: 20,
          justifyContent: 'center',
          gap: 20
        }}
      >
        <View className="gap-2">
          <View className="flex-row items-center gap-2.5">
            <View
              className="h-10 w-10 items-center justify-center rounded-xl bg-primary"
              style={{ borderCurve: 'continuous' }}
            >
              <AppIcon
                sf="bolt.horizontal.fill"
                android="chatbubble-ellipses"
                size={20}
                color={colors.primaryForeground}
              />
            </View>
            <View>
              <Text className="text-2xl font-bold tracking-tight text-foreground">
                Subiza Agent
              </Text>
              <Text className="text-xs text-muted-foreground">
                Omnichannel customer operations on the go
              </Text>
            </View>
          </View>
        </View>

        <View
          className="rounded-2xl bg-card border border-border p-4 gap-3.5"
          style={{ borderCurve: 'continuous' }}
        >
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
              Server Connection
            </Text>
            {instance ? (
              <Badge
                label={instance.mode === 'cloud' ? 'Subiza Cloud' : 'Self-Hosted'}
                tone="success"
              />
            ) : null}
          </View>

          <View className="flex-row rounded-xl bg-muted p-1 border border-border">
            <Pressable
              onPress={() => {
                setServerMode('cloud')
                void verifyServerConnection(DEFAULT_CLOUD_URL)
              }}
              className={cn(
                'flex-1 items-center rounded-lg py-2',
                serverMode === 'cloud' ? 'bg-card' : 'bg-transparent'
              )}
            >
              <Text
                className={cn(
                  'text-xs font-semibold',
                  serverMode === 'cloud' ? 'text-foreground' : 'text-muted-foreground'
                )}
              >
                Subiza Cloud
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setServerMode('self_hosted')}
              className={cn(
                'flex-1 items-center rounded-lg py-2',
                serverMode === 'self_hosted' ? 'bg-card' : 'bg-transparent'
              )}
            >
              <Text
                className={cn(
                  'text-xs font-semibold',
                  serverMode === 'self_hosted' ? 'text-foreground' : 'text-muted-foreground'
                )}
              >
                Self-Hosted URL
              </Text>
            </Pressable>
          </View>

          {serverMode === 'self_hosted' ? (
            <View className="flex-row items-center gap-2">
              <TextInput
                value={serverInput}
                onChangeText={setServerInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                placeholder="https://support.yourcompany.com"
                placeholderTextColor={colors.subtleForeground}
                className="flex-1 rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm text-foreground"
              />
              <Button
                title="Verify"
                variant="secondary"
                size="sm"
                loading={isCheckingServer}
                onPress={() => void verifyServerConnection(serverInput)}
              />
            </View>
          ) : (
            <Text className="text-xs text-muted-foreground">
              Connected to <Text className="font-mono text-foreground">{DEFAULT_CLOUD_URL}</Text>
            </Text>
          )}
        </View>

        <View
          className="rounded-2xl bg-card border border-border p-4 gap-4"
          style={{ borderCurve: 'continuous' }}
        >
          {twoFactorState ? (
            <>
              <View className="gap-1">
                <Text className="text-lg font-bold text-foreground">Two-Factor Verification</Text>
                <Text className="text-sm text-muted-foreground">
                  {twoFactorState.mode === 'totp'
                    ? 'Enter the 6-digit code from your authenticator app.'
                    : 'Enter one of your 10-character backup codes.'}
                </Text>
              </View>

              <TextInput
                value={twoFactorState.code}
                onChangeText={(code) =>
                  setTwoFactorState((prev) => (prev ? { ...prev, code } : prev))
                }
                keyboardType={twoFactorState.mode === 'totp' ? 'number-pad' : 'default'}
                autoCapitalize="none"
                autoFocus
                placeholder={twoFactorState.mode === 'totp' ? '123456' : 'Backup code'}
                placeholderTextColor={colors.subtleForeground}
                className="rounded-xl border border-input bg-background px-4 py-3 text-base font-mono text-foreground"
              />

              {errorMessage ? (
                <Text selectable className="text-xs text-destructive">
                  {errorMessage}
                </Text>
              ) : null}

              <Button
                title="Verify & Sign In"
                loading={isSubmitting}
                onPress={() => void handleVerifyTwoFactor()}
              />

              <View className="flex-row items-center justify-between">
                <Pressable
                  onPress={() =>
                    setTwoFactorState((prev) =>
                      prev
                        ? { ...prev, mode: prev.mode === 'totp' ? 'backup' : 'totp', code: '' }
                        : prev
                    )
                  }
                >
                  <Text className="text-xs font-semibold text-primary-text">
                    {twoFactorState.mode === 'totp' ? 'Use backup code' : 'Use authenticator code'}
                  </Text>
                </Pressable>
                <Pressable onPress={() => setTwoFactorState(null)}>
                  <Text className="text-xs font-medium text-muted-foreground">Back to login</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View className="gap-1.5">
                <Text className="text-xs font-medium text-muted-foreground">Work Email</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  placeholder="agent@company.com"
                  placeholderTextColor={colors.subtleForeground}
                  className="rounded-xl border border-input bg-background px-3.5 py-3 text-sm text-foreground"
                />
              </View>

              <View className="gap-1.5">
                <Text className="text-xs font-medium text-muted-foreground">Password</Text>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  textContentType="password"
                  placeholder="Enter password"
                  placeholderTextColor={colors.subtleForeground}
                  className="rounded-xl border border-input bg-background px-3.5 py-3 text-sm text-foreground"
                />
              </View>

              {errorMessage ? (
                <Text selectable className="text-xs text-destructive leading-4">
                  {errorMessage}
                </Text>
              ) : null}

              <Button title="Sign In" loading={isSubmitting} onPress={() => void handleSignIn()} />

              {enabledProviders.length > 0 ? (
                <View className="gap-2 pt-1">
                  <View className="flex-row items-center gap-2">
                    <View className="flex-1 h-px bg-border" />
                    <Text className="text-[11px] font-medium text-subtle-foreground">
                      OR CONTINUE WITH
                    </Text>
                    <View className="flex-1 h-px bg-border" />
                  </View>
                  <View className="flex-row gap-2">
                    {enabledProviders.map((provider) => (
                      <Button
                        key={provider}
                        title={provider === 'google' ? 'Google' : 'GitHub'}
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        disabled={isSubmitting}
                        onPress={() => void handleOAuthSignIn(provider)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </View>
      </KeyboardAwareScrollView>
      <KeyboardToolbar />
    </View>
  )
}
