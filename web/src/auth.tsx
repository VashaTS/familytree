import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, type Me } from './api'

interface Auth {
  me: Me | null
  can: (permission: string) => boolean
  devLogin: (email: string, name: string) => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const signedOut: Me = {
  authenticated: false, approved: false, name: null, email: null, permissions: [], googleEnabled: false, devSignIn: false,
}

const AuthContext = createContext<Auth | null>(null)

/** Where the Google sign-in starts; the server sends the browser back to `returnUrl` afterwards. */
export function googleSignInUrl(returnUrl: string) {
  return `/api/auth/google?returnUrl=${encodeURIComponent(returnUrl)}`
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/api/auth/me'))
    } catch {
      setMe(signedOut)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const devLogin = async (email: string, name: string) => {
    await api('/api/auth/dev-login', { method: 'POST', body: { email, name } })
    await refresh()
  }
  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' })
    setMe((m) => ({ ...signedOut, googleEnabled: m?.googleEnabled ?? false, devSignIn: m?.devSignIn ?? false }))
  }
  const can = (p: string) => !!me?.permissions.includes(p)

  return <AuthContext.Provider value={{ me, can, devLogin, logout, refresh }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
