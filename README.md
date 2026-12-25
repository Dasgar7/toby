# Toby

Toby is a general AI agent for iOS, made for Dasgar (CEO of Genex). He has his own computer: he researches on the web, writes and edits documents, generates images, runs scripts in a workspace for each chat, and hands app and website builds to Lurk, then brings back the live app.

- App name: **Toby**
- Bundle id: `ai.toby.app`
- Version: `1.0.0` (build `1`)
- Stack: Expo SDK 58, React Native 0.88, TypeScript, native iOS glass, GitHub Actions unsigned IPA

## Look and feel

- Dark background with real iOS frosted glass bars and round glass buttons (Liquid Glass on iOS 26+, blur fallback on older iOS).
- Cute brown bear mascot: full-bleed 1024x1024 app icon in `assets/icon.png`, and a vector bear avatar in the app.
- Smooth streaming text, a live step trail, and no payment, subscription or pricing UI.

## What Toby does

| Feature | How it works |
| --- | --- |
| Brain | GNX Smith through the Zen server: `POST https://zen-auth-r6tc.onrender.com/api/chat`, SSE stream, same payload as Zen (`messages`, `threadId`, `mode`). No login screen in Toby for now; see Config. |
| Web research | GNX Search 1.0: `POST https://gnx-search.onrender.com/v1/search`. The trail shows the query and the sites read. |
| Image generation | GNX Image 1.0: `GET https://gnx-image.onrender.com/v1/image.jpg`. The trail shows the prompt and the picture inline. |
| Documents | The answer of a writing task is saved to the Library as a document. |
| Cloud computer | A workspace per chat keeps files and runs. Scripts run on a public code sandbox (Wandbox) in Python, JavaScript or Bash. |
| Lurk | Toby hands app, website and game builds to Lurk (`POST https://lurk-vibe.vercel.app/api/agent/build`), follows Lurk's steps and thinking in his own trail, and returns the app link with an in-app preview. |
| Long answers | Auto continue when the model hits the output limit, plus a Continue button for answers that look cut off. |
| Feedback | Copy, like, dislike, voice and share under each answer. Dislike opens a feedback box that you can skip. |
| Voice | iOS speech recognition (dictation into the composer) and speech synthesis (read answers out loud). |
| Voice call mode | Full-screen call screen: bear avatar, name, call timer, live speech bubbles, Start talking, mic, red end-call button, small settings button bottom left. Turn-taking: hear the user, answer out loud, listen again. |
| Bot profile sheet | Open it from the bear avatar or the three-dots menu: Edit, Library, Computer, Routines, and a Notifications toggle. |
| Chats | Saved on the device with a sidebar: new chat, rename, delete. Onboarding with the bear and starter prompt chips. |

## Config: tokens you must add

Toby has no login screen. Two services still need a signed-in user, so their tokens are placeholders in **one file**, `src/config.ts`:

```ts
zenSessionToken: '',   // PASTE TOKEN HERE: Zen session token for the chat endpoint
lurkSessionToken: '',  // PASTE TOKEN HERE: Genex / Lurk session token for the Lurk build API
```

- The Zen chat endpoint answers `401 Sign in first.` without a valid Bearer token.
- Lurk's agent routes answer `401 Sign in to build and save projects.` without a Genex session Bearer token.

Until a token is added, Toby shows a clear message in the chat and a Retry button. He never crashes. Web research, image generation and the code sandbox work with no token.

## Project layout

```
App.tsx                 Main app: header, chat list, composer, sidebar, overlays
index.ts                Expo entry
src/config.ts           Service URLs and the token placeholders
src/agent.ts            Agent step reducer + intent planner (pure, unit tested)
src/runner.ts           Agent loop: runs tools, updates the trail, streams the answer
src/api.ts              Zen chat client, SSE parser, payload builder
src/lurk.ts             Lurk build client (SSE job stream with reconnect)
src/tools.ts            GNX Search, GNX Image, code sandbox clients
src/StepTrail.tsx       Live thinking line, plan paragraphs, tool steps, image and app cards
src/MessageActions.tsx  Copy, like, dislike, voice, share, Retry, Continue, feedback box
src/CallScreen.tsx      Voice call mode
src/ProfileSheet.tsx    Edit, Library, Computer, Routines, Notifications
src/PreviewSheet.tsx    In-app WebView preview of an app Lurk built
src/Onboarding.tsx      First launch screen with the bear and starter prompts
src/storage.ts          Local chats, profile, routines, demo chat
src/speech.ts           expo-speech-recognition helpers
src/voice.ts            expo-speech helpers
src/notify.ts           Local notifications
src/NativeGlass.tsx     iOS glass components (same approach as Zen)
src/Markdown.tsx        Markdown and code blocks (same as Zen)
tests/                  Unit tests: agent reducer and planner, API client, Lurk client, tools
```

## Run it

```bash
npm install
npm start          # Expo dev server
npm run ios        # build and run on the iOS Simulator (needs macOS)
npm run typecheck  # TypeScript
npm test           # unit tests (node:test through tsx)
```

## Build the unsigned IPA

`.github/workflows/ios.yml` runs on `workflow_dispatch` (and on push to `main`):

1. `checks`: TypeScript and unit tests on Ubuntu.
2. `ios`: Expo prebuild, CocoaPods, `xcodebuild` for device with `CODE_SIGNING_ALLOWED=NO` on a macOS runner, then the IPA is packaged as `Toby-unsigned-1.0.0.ipa`.
3. `simulator` (dispatch only): builds for the iOS Simulator, launches the app, opens deep links and saves screenshots as the `Toby-Simulator-Screenshots` artifact.
4. `release`: publishes `Toby-unsigned-1.0.0.ipa` to the GitHub release `toby-v1.0.0`.

Direct link: https://github.com/Dasgar7/toby/releases/download/toby-v1.0.0/Toby-unsigned-1.0.0.ipa

The IPA is unsigned. To install it on a device, sign it with your Apple certificate and provisioning profile (for example with a signing service or Xcode).

## Deep links

Used for demos and the simulator screenshot job:

- `toby://onboarding` shows the onboarding screen.
- `toby://home` shows the chat list home.
- `toby://demo` and `toby://demo?scroll=bottom` open the sample "Meet Toby" chat.
- `toby://call` and `toby://call?demo=1` open voice call mode.
- `toby://profile` opens the bot profile sheet.
- `toby://sidebar` opens the chat sidebar.

## Notes and limits

- Routines run while Toby is open. If a routine time passes while Toby is closed, it runs the next time you open the app. Turn on Notifications to get a local alert when a job or routine finishes.
- Workspace files are stored on the device, one workspace per chat. Scripts run on a public cloud sandbox, so do not put secrets in them.
- Toby runs on GNX Smith, made by Genex.
