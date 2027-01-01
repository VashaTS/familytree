/** Messages between this page and the Android app that shows it. The app adds `FamulaApp` for our own address only. */
interface Bridge {
  postMessage(message: string): void
  onmessage: ((event: { data: string }) => void) | null
}
const bridge = (window as { FamulaApp?: Bridge }).FamulaApp

export const inAndroidApp = !!bridge

/** Google refuses to sign people in inside an app's web view, so the phone's own account chooser does it. */
export function signInOnPhone(clientId: string): Promise<{ idToken?: string; cancelled?: boolean }> {
  return new Promise((resolve) => {
    bridge!.onmessage = (e) => resolve(JSON.parse(e.data))
    bridge!.postMessage(JSON.stringify({ type: 'google-sign-in', clientId }))
  })
}

export function printPage() {
  if (bridge) bridge.postMessage(JSON.stringify({ type: 'print' }))
  else window.print()
}
