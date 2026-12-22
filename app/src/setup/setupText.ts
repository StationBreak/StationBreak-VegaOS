// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The words of the setup steps: the Fire app's `feature/onboarding/src/main/res/values/strings.xml` (welcome_*, step_marker,
// server_*, cleartext_*, signin_*, quick_connect_*), as written there
// (`remote_app_tip` as `app/src/amazon` overrides it). Fire's `%1$s` for the product name is "Jellyfin".

export const PRODUCT_NAME = "Jellyfin";

/** How many steps the first-run flow has: Server, Sign in, Libraries (Fire `STEP_COUNT`). */
export const STEP_COUNT = 3;

export const stepMarker = (step: number) => `Step ${step} of ${STEP_COUNT}`;

export const WELCOME_TEXT = {
  title: "Welcome to StationBreak",
  tagline: "Your library, on the air.",
  body: `You’ll need your ${PRODUCT_NAME} server’s address and an account on it. Not sure? Ask whoever runs your server.`,
  getStarted: "Get started",
} as const;

/** Under the help line of Server and Sign in (Fire `remote_app_tip`, the `amazon` build's wording: this is a Fire TV). */
export const REMOTE_APP_TIP =
  "Tip: you can type with your phone, using the keyboard in the Fire TV app.";

export const SERVER_TEXT = {
  headline: `Connect to your ${PRODUCT_NAME} server`,
  help: `Use the address you open ${PRODUCT_NAME} with in a web browser.`,
  addressLabel: "Server address",
  addressHint: "For example, 192.168.1.20:8096 or media.example.com",
  test: "Test",
  testing: "Testing…",
  cancel: "Cancel",
  continue: "Continue",
  retry: "Retry",
  editAddress: "Edit address",
  found: (name: string) => `Found ${name}`,
  foundVersion: (version: string) => `${PRODUCT_NAME} version ${version}`,
  notEncrypted: "Not encrypted (http)",
  blank: {
    message: "Type your server’s address, then choose Test.",
    details: "Address is empty",
  },
} as const;

export const CLEARTEXT_TEXT = {
  title: "Connect without encryption?",
  bodyPublic:
    "This address uses http, so nothing sent to it is encrypted. Anyone on the network between this TV and the server could read your password.",
  bodyFallback:
    "StationBreak couldn’t connect securely, so it tried http. If you continue, anyone on the network between this TV and the server could read your password.",
  cancel: "Cancel",
  confirm: "Connect anyway",
} as const;

export const SIGNIN_TEXT = {
  headline: (server: string) => `Sign in to ${server}`,
  help: "Sign in with the account you watch with. Your channels are built from what this account can see.",
  username: "Username",
  password: "Password",
  usernameHint: "Your username",
  passwordHint: "Your password",
  show: "Show",
  hide: "Hide",
  showDescription: "Show password",
  hideDescription: "Hide password",
  signIn: "Sign in",
  signingIn: "Signing in…",
  signedIn: "Signed in.",
  quickConnect: "Quick Connect",
  blankUsername: {
    message: "Type your username, then choose Sign in.",
    details: "Username is empty",
  },
} as const;

export const QUICK_CONNECT_TEXT = {
  headline: "Sign in with Quick Connect",
  instructions:
    "On another device signed in to this server, open Quick Connect in its settings and enter this code.",
  gettingCode: "Getting a code…",
  waiting: "Waiting for approval…",
  cancel: "Cancel",
  expired:
    "The code ran out of time before it was approved. Choose Quick Connect to get a new one.",
  expiredDetails: "Quick Connect code expired",
  denied:
    "The sign-in was declined on the other device. Choose Quick Connect to get a new code.",
  deniedDetails: "Quick Connect declined",
} as const;

export const LAUNCH_TEXT = {
  checking: "Checking your server…",
  unavailable: "Can’t connect to your server",
  changeServer: "Change server",
} as const;
