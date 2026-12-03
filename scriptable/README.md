# Pocket Pond Scriptable Widgets

Install the generated `Pocket Paws.js` in Scriptable. Keep its script name **Pocket Paws** when updating so existing widget configuration and Keychain credentials remain usable.

## Widgets

| Parameter | Required size | Content |
| --- | --- | --- |
| `todo-month` | Large | Current month's tasks and routines, colored by category |
| `todo-today` | Small only | Today's tasks and routines in 14 pt text; left-aligned list with a frog header, including checked items |
| `work-week` | Medium | Today centered between three previous and three following days; work times only |
| `budget-month` | Medium only | Fixed + expected expenses: monthly budget, used amount, remaining/over-budget amount |

The budget widget uses the existing account connection. Replace the installed script with the new generated file; add a **Medium** Scriptable widget, choose **Pocket Paws**, then set Parameter to `budget-month`. The older calendar widgets are unchanged.

`budget-month` shares the mobile dashboard's exact calculation module: active EE subcategory budgets, unclassified and historical spending counted once, and shared expenses reduced to your share. It uses the Edmonton month through today. Tapping the widget opens the ledger. All figures are CAD; no records are written. The update time is displayed, including an offline marker when showing a same-day cached snapshot.

`money-month`, `work`, `todo`, `work-month`, and `todo-week` have been removed. Old parameters show a migration hint without fetching data. Legacy `month` aliases `todo-month`. Unsupported sizes show a size-selection hint.

- All reference dates use `America/Edmonton`, including daylight-saving changes.
- Work week advances one date per day when refreshed. Saturday shows Wed/Thu/Fri/**Sat**/Sun/Mon/Tue. Green is Iron Peak; purple is Booster Juice. `a` and `p` mean AM and PM.
- Work week uses cream and pond-green styling, a frog mark and a highlighted center date. Its heading shows the reference date so stale views are identifiable.
- Work week reads the account's configured workplace names, colors and collection IDs. Accounts without a workplace profile retain the legacy Booster/Iron mapping. Replace the installed script to enable custom workplaces.
- Monthly Todo is Monday-first and includes recurring and moved occurrences. Unfinished items sort first; completed items are muted and struck through. Long titles shorten, and excess entries show `+N`.
- Monthly Todo centers weekdays, dates and task labels, with balanced 3 pt side insets. Task text remains 9 pt on one line; titles show as many complete grapheme characters as the available width permits, with no fixed character-count cap. Text rows reserve enough height for full glyphs. A small `+N` beside the date reports additional tasks without consuming a task row.
- Monthly labels use consistent bold text, darker category-tinted ink and readable completed-task colors. Thin gaps separate label backgrounds without shifting their positions; emoji sequences stay intact when text is clipped.
- Label padding is only 0.1 pt per side, independently of the balanced 3 pt widget margins. A 13 pt row fits the full 9 pt font frame. The visible character count depends on glyph widths and widget size, not a fixed Korean or Latin limit.
- Tapping work opens today's work sheet; tapping Todo opens today's planner. Individual calendar cells and checkmarks are display-only.

## Install and Update

For today's Todo list, update the existing Pocket Paws script, add a Small Scriptable widget and set Parameter to `todo-today`. The existing account connection is reused. A compact 오늘 할 일 header and frog mark sit above a left-aligned list (4–5 rows depending on device size), with no count footer. When the list overflows, a completed item is included if available; longer titles truncate instead of shrinking. The widget reads today's tasks and routine occurrences using Edmonton time, including moved occurrences. Tap to open today's planner. iOS controls refresh timing; yesterday's cached list is never displayed as today's.

1. Install Scriptable on the iPhone.
2. Import `Pocket Paws.js`, or replace the entire contents of the existing Pocket Paws script.
3. Run it and choose **Connect / switch account** if not already connected.
4. Sign in on the trusted website, confirm the account and allow the return to Scriptable.
5. Add a Large or Medium Scriptable widget, select Pocket Paws, and enter the corresponding parameter above.

The script is available in the repository, not on Firebase Hosting. Website deployment does **not** replace code already saved in Scriptable. Update the installed script manually to receive layout/code changes. Normal task and shift updates use the existing account connection.

## Refresh

Run the script and choose **Refresh monthly to do**, **Refresh work week**, or **고정 + 예상 지출 · Medium** to fetch fresh data and open a preview.

The budget widget queries only the current Edmonton month's transactions and requests a refresh after 30 minutes. Other widgets request a refresh after five minutes. All widgets request a refresh one second after the next Edmonton midnight if sooner. **iOS decides the actual Home Screen refresh time.** Neither exact midnight redraws nor instant task updates are guaranteed; an already displayed widget may remain stale until iOS runs it again.

Todo queries fetch tasks and routine check records only for the displayed Edmonton day or month, including occurrences moved into that period. Routine definitions and categories are fetched separately. A matching account, Edmonton day and layout-version cache may be used after network failures, with an Offline label. Previous-day data and permission-failure caches are never rendered as current data on a new execution.

## Security

- Pairing creates an ephemeral P-256 key in a local WebView. Pending private keys are stored in Keychain with a ten-minute callback validity limit.
- Only the public key and random state go to the login page. Confirmed UID/refresh-token credentials return encrypted using ECDH/SHA-256/AES-GCM; state and expiry are checked before local decryption.
- Credentials stay in Scriptable Keychain. There is no public data feed and no relaxed Firestore rule.
- The Firebase credential has normal account permissions, **not a restricted read-only scope**. This script only reads data. Never share connected credentials.
- Disconnect clears local credentials and caches; it does not remotely revoke copied tokens.
- UID and connection generation are checked before caching. Firestore reads are paginated and bounded, using existing access rules.

## Build and Verify

```sh
node scriptable/build.cjs
node --test tests/scriptable.test.cjs
```

Edit `runtime.js`, `calendar.js`, `core.js`, `frog.js`, or shared source modules, then rebuild the standalone script. Do not hand-edit the generated bundle.

Tests cover encrypted pairing, paging, recurrence, category colors, isolated caches, removed parameters, supported sizes, rendering bounds, rolling date ranges, Edmonton midnight and daylight-saving transitions. Browser canvas previews approximate appearance, but do not certify native Scriptable rendering. Real iPhone layout, live Google sign-in and background scheduling require device verification.

Official references: [ListWidget](https://docs.scriptable.app/listwidget/), [Keychain](https://docs.scriptable.app/keychain/), [WebView](https://docs.scriptable.app/webview/), [Firestore REST](https://firebase.google.com/docs/firestore/use-rest-api).
