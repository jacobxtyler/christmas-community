# Plan: "My pledged items" page

Status: done. Merged in #17 (`feat/my-pledged-items`).

## Goal

A signed-in user can open one page listing every item they have pledged
for, across everyone's wishlists, and mark each one as purchased.

## How pledging works now

- Pledges live on the item in the recipient's user doc:
  `usersDb[<recipient>].wishlist[i].pledgedBy = <pledger>`
  (`src/structures/Wishlist.js`, `pledge` / `unpledge`).
- There are two ways to pledge:
  1. Click "Pledge" on someone's list (`POST /wishlist/:user/pledge/:itemId`).
  2. Add an item to someone else's list without "suggest". That sets
     `pledgedBy = addedBy` (`Wishlist.add`).
- The owner never sees pledge state on their own list.
  `itemsVisibleToUser` hides items other people added, and the views only
  strike through pledged items when `addedBy != viewer`.
- Guests pledge as `_CCUNKNOWN`.
- When an admin renames a user, their `pledgedBy` / `addedBy` values are
  rewritten. When an admin deletes a user, that user's pledges are unpledged
  (`src/routes/adminSettings/index.js`).

## Design

### Data

Add one optional field to each wishlist item: `purchased: true | undefined`.

- It means something only when `pledgedBy` is set. `unpledge()` clears it.
- Storing it on the item, next to `pledgedBy`, means admin rename and delete
  need no changes, and stale flags can't build up anywhere else.
- No migration. A missing field means "not purchased".
- Privacy: the recipient must never see this flag. Today the owner never
  sees `pledgedBy` either, so following the same render rules keeps the
  surprise. The raw DB is reachable only on the optional admin
  `DB_EXPOSE_PORT`, which already exposes `pledgedBy`.

Alternative considered: store purchases in the pledger's own doc. That
avoids writing to the recipient's doc, but it needs cleanup on unpledge,
item delete, and rename. Not worth it.

### Model (`src/structures/Wishlist.js`, small edit)

- `setPurchased(id, user, purchased)`: throws unless
  `item.pledgedBy === user`; sets or clears `item.purchased`; then saves.
- `unpledge(id)`: also clears `item.purchased`.

### Route (new file `src/routes/pledges/index.js`)

Mount it at `/pledges` in `src/routes/index.js` (one line).

- `GET /pledges` with `verifyAuth()`. Guests (`_CCUNKNOWN`) are redirected
  to login, because guest pledges are shared and anonymous.
  - Load `db.allDocs({ include_docs: true })`.
  - For each other user, collect items where `pledgedBy === req.user._id`.
  - Group the items by recipient and sort recipients alphabetically.
  - Pass totals to the view (pledged count, purchased count, and price sum
    if prices are parseable; see open questions).
- `POST /pledges/:user/:itemId/purchased` with body `purchased=on|off`.
  Calls `wishlist.setPurchased`, sets a flash message, and redirects back.
  - Keep it a plain form POST so it works without JS, like pledge and
    unpledge. A small optional JS enhancement can auto-submit when the
    checkbox changes.
- Unpledge from this page reuses the existing
  `POST /wishlist/:user/unpledge/:itemId`. The redirect target needs to come
  back here. Option: add an optional, validated `returnTo=/pledges`. Or keep
  it simple and only link to the item's list.

### View (new file `src/views/pledges.pug`)

- One section per recipient, with a heading linking to `/wishlist/<user>`.
- Each item row shows the image, the name or link, the note, a "Purchased"
  checkbox, and an "Unpledge" button.
- Purchased items are styled muted or struck through. An optional filter
  hides purchased items.
- Summary at the top: "X of Y purchased" with a progress bar, reusing the
  `progress.is-info` look from `wishlists.pug`.
- Empty state: "You haven't pledged for anything yet."
- Must render correctly in the new dark mode.

### Navigation (`src/views/includes/navbar.pug`, one line)

Add `+navBarLink(.../pledges, lang('NAVBAR_PLEDGES'))` to the user dropdown,
under "My Wishlist". Hide it for guests.

### Optional: on the recipient's list

On another person's list, an item you pledged could show a "Purchased"
checkbox next to "Unpledge". This is nice but not needed for v1.

### Strings (`src/languages/en-us.ts`)

New keys: `NAVBAR_PLEDGES`, `PLEDGES_TITLE`, `PLEDGES_EMPTY`,
`PLEDGES_FOR_USER(user)`, `PLEDGES_PURCHASED`, `PLEDGES_SUMMARY(done, total)`,
`PLEDGES_PURCHASED_GUARD`, `PLEDGES_PURCHASED_SUCCESS`.
Other languages fall back to English through `Language.ts`.

## Edge cases

- The recipient deletes a pledged item. It stays on the page as "Removed
  from list" until dismissed (see Decisions).
- Wishlist cache: `WishlistManager` caches `Wishlist` objects. Call
  `wishlist.fetch()` before mutating, as the existing routes do.
- Concurrent edits: `Wishlist.save()` already refetches and reports a
  conflict. The flash message covers this.
- Single-list mode (`SINGLE_LIST`): the page still works, and all items
  belong to the admin's list.
- Don't show the pledger their own list (the owner can't pledge on it
  anyway).
- An admin renaming or deleting a user needs no new code.

## Tests (new `test/pledges.test.js`, follows `profile-picture.test.js`)

1. The page lists only items pledged by the viewer, grouped by recipient.
2. Marking an item purchased persists, and unmarking clears it.
3. Marking someone else's pledge, or an unpledged item, is rejected.
4. Unpledging clears `purchased`.
5. The recipient's own wishlist page never shows purchased state.
6. A guest or logged-out user is redirected.

## Upstream-diff footprint

New: `src/routes/pledges/index.js`, `src/views/pledges.pug`,
`test/pledges.test.js`, maybe `src/static/js/pledges.js`.
Small edits: `src/routes/index.js` (mount), `navbar.pug` (link),
`Wishlist.js` (`setPurchased`, plus clearing in `unpledge`), `en-us.ts`
(strings).

## Decisions (2026-12-08)

1. Removed items: when someone other than the pledger removes a pledged
   item, a tombstone is appended to the pledger's own user doc
   (`removedPledges: [{ owner, id, name, url, image, note, purchased,
removedAt }]`). The pledges page shows it under the recipient as
   "Removed from list" with a Dismiss button. Admin rename rewrites
   `owner`; admin "clear wishlists" drops all tombstones.
2. No prices on the pledges page.
3. The purchased checkbox appears only on `/pledges`.
4. Unpledging asks for confirmation only when the item is marked purchased,
   on both `/pledges` and the wishlist page (`data-confirm` and
   `js/confirm.js`).
5. Upstream contribution: not decided. Only `en-us` strings for now.

Unpledging from `/pledges` uses its own route
(`POST /pledges/:user/:itemId/unpledge`), so it redirects back to the
pledges page without changing the upstream wishlist route.

## Steps

1. `Wishlist.setPurchased` and `unpledge` clearing, plus unit-level tests.
2. The `/pledges` route and view, plus the navbar link and strings.
3. The purchased toggle POST, plus the optional JS auto-submit.
4. Route tests. Run `npm run verify` and report its real output.
5. Screenshots in light and dark mode, then open a PR.
