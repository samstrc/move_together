import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'

// Extra setup when the app runs as the iOS app (Capacitor) instead of in a
// browser. Does nothing on the website.
export function setUpNativeApp() {
  if (!Capacitor.isNativePlatform()) return
  // Lets CSS tweak things for the app only (see "html.native" in App.css).
  document.documentElement.classList.add('native')
  // Dark status bar text over the app's light background.
  StatusBar.setStyle({ style: Style.Light }).catch(() => {})
}
