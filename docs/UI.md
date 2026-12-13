# UI checklist

<!-- Exercise 4 hands this in. Tick an item only when you have checked it, and replace
     the "how I checked" line with what you actually did. An unticked box is not a
     failure: it is a gap you then write into READINESS.md. A ticked box you cannot
     demonstrate at the defence is worse than an unticked one. -->

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: Reviewed the shared spacing and type tokens in `web/src/style.css`.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: The catalogue browser test changes the viewport to each width and asserts that the document does not overflow.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: Delayed the catalogue API in Chromium and measured the first card against the skeleton. At 380, 768 and 1280 pixels it moved 0 px. The sum of observed layout shifts without recent input was 0.00000, 0.00293 and 0.00193 respectively in the local run.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: Playwright holds a catalogue request and checks the loading status before releasing it.
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: Applied a filter with no matching groups and cancelled the only scheduled meeting in a separate scenario.
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: Aborted a catalogue request, retried it successfully, and checked a wrong password and a full group.
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: Browser tests assert success feedback for registration, membership, scheduling, transfer and logout.

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: Playwright uses Tab, Shift+Tab and Enter to sign in, open a group, join and sign out.
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: Playwright checks the computed outline after tabbing to the group link.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: Calculated WCAG contrast ratios from CSS colors with JavaScript. Muted text on the page background is 6.18:1 and white text against the brightest hero gradient stop is 6.43:1.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: Reviewed the native labels and used accessible names to drive authentication, filtering and edit forms in Chromium.
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: The catalogue browser test asserts the document title and `lang="bg"`.
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: Chromium asserted at least 44 × 44 CSS pixels for rendered links, buttons, inputs and selects. Checked catalogue and recommendations at all three widths and the login, registration, account, personal groups, group detail, group creation/editing and meeting views at 380 px.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: Playwright pauses the real recommendation HTTP request and captures the loading status before releasing it.
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: AC-13 times out a simulated model and checks the failure flag and the usable local response. The UI displays the flag as a local fallback message. The browser test checks the local result without provider access.
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: The service tests distinguish model order and local order, and the UI presents a separate label for each source.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: This stage uses a single light theme as requested, with shared color tokens and measured text contrast.

## Evidence

<!-- Screenshots of at least the four states of one screen, and of the model feature
     thinking and failing. A link to them is enough; they do not have to be in the repo. -->

Playwright captured the local production build against the isolated PostgreSQL test database. The catalogue error capture intentionally interrupts the request in Chromium. The recommendation captures use a simulated model timeout on the server.

![Catalogue loading with reserved cards](screenshots/catalogue-loading.png)

- [Empty catalogue](screenshots/catalogue-empty.png)
- [Catalogue error and retry](screenshots/catalogue-error.png)
- [Catalogue with a matching group](screenshots/catalogue-success.png)
- [Recommendations waiting for the model](screenshots/recommendations-loading.png)
- [Recommendations falling back after the simulated model timeout](screenshots/recommendations-local.png)

Run `npm run test:web` to regenerate the captures under `test-results/web/`.
