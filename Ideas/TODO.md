# TODO list

TRPC

## Which actions allowed for parent on behalf of the child?

    - [ ? ] create sandwich
    - [ ? ] add sandwich to favorites
    - [ ? ] add sandwich to week menu
    - [ ? ] add sandwich to cart
    - [ ? ] add sandwich to shopping list
    - [ ? ] add sandwich to recipe book
    - [ ? ] vote for a sandwich
    - [ ? ] remove a sandwich from favorites
    - [ ? ] remove a sandwich from week menu
    - [ ? ] remove a sandwich from cart
    - [ ? ] remove a sandwich from shopping list
    - [ ? ] remove a sandwich from recipe book
    - [ ? ] remove a sandwich from recipe book

## Sandwich creation

    save sandwich doesn't work

## Child unteather action

    with/without parent confirmation - depends on age?

## A copied child token works as a plain login

    The "Login as Child" token is a plain `{ id }` JWT, the same as a normal login token. Sent alone as the `token`
    cookie or a single Bearer token, protect treats it as the child's own login and skips the parent link check.
    A parent who copies it from devtools keeps child access after an unlink, until JWT_EXPIRES_IN (30d default).
    Fix: mint child tokens with a claim (e.g. the parent id) and reject that claim outside the two-token path.

## A stale childToken cookie returns 401 on every request

    protect picks childToken whenever both cookies exist. If the child token fails for any reason other than a
    parent unlink (child deleted, child changed its password, token expired), the cookie stays: /login does not
    clear it and /logout sits behind protect. The browser gets 401 until the cookie expires or is cleared by hand.
    Fix: clear childToken in login, and/or whenever the child half of a two-token request fails in protect.

## Adding email to a child

    warning that this can't be undone

## Gallery delay

In a gallery i want each card to show up with the exactly the same manner but with slight delay.

## Unlink children on a flagged password reset

    resetPassword drops only the parent links of an account still flagged `emailOwnerUnverified`
    (its email was set by signup or an email change, and the address owner never confirmed with the password).
    Child links stay, so whoever linked those children before the address owner recovered the account
    can still see the owner's profile through the children's sessions (populated `parents`).
    Decide: also unlink children? Tethered children have no login of their own, so unlinking orphans them -
    they need to move to another parent or be deleted.

## resendConfirmation has no response-time floor

    signup and forgot-password await one jittered 2-4 s floor on every branch. resendConfirmation still delays only
    some branches (authController.ts, the `delay(2000 + ...)` calls), so its timing can tell an unconfirmed account
    from an unknown email. Fix: reuse startResponseFloor() there.

## The timing floor leaks when SMTP is slow

    The 2-4 s floor hides lookup and bcrypt time, not a slow mail send. If SMTP takes longer than the floor, signup,
    forgot-password and resend are slower for registered emails again. Fix: send mail after replying (queue it),
    keeping failures in the logs.

## Server errors hide the intended resend message

    errorHandler.ts replaces every 5xx message with "Internal Server Error", so resendConfirmation's
    "Failed to send confirmation email. Please try again later." never reaches the client.
    Fix: return it as a 503 with a code the client maps to that text, or allow-list known 5xx messages.

## A non-string email in updateUser returns 500

    usersController.ts updateUser calls `email?.trim()`; a JSON number or object for `email` throws a TypeError and
    becomes a 500 instead of a 400. Fix: reject a non-string email before normalizing it.

## A tethered child's first email is not flagged

    A parent giving a tethered child its first email takes the activation path: no emailOwnerUnverified flag, the
    confirm link needs no password, and a later reset keeps the parent link. A parent can therefore attach an
    address they don't own. After a flagged reset, the earlier holder's name, non-child roles and content also stay
    on the account, and until recovery an attacker-made account holds the victim's address.
    Decide whether activation should also prove inbox ownership.

## Load data with TanStack Query

    Every screen fetches on its own (use-gallery.ts, SandwichModal.tsx, IngredientsGlobalContext.tsx), so opening
    Latest, then Best, then Latest again loads the same list twice, and Back cannot return to its place in the list.
    Add TanStack Query: one query key per list, sandwich, user and the ingredients, with a sensible stale time for each.
    Invalidate after saving, voting, changing a diet or the family, and clear everything on login, logout and
    switching to a child. Load through the TanStack Router loaders, so the router and the cache work together.

## Lighter and faster sandwiches

    Gallery pictures are PNG files of 170-272 KB each, sent with `cache-control: max-age=0`: 39 of them weigh 7.7 MB.
    - save WebP or AVIF in two or three sizes, and let the browser pick with srcset
    - cache them for long: the name of a picture says what is in it
    - ask for fewer sandwiches at a time than 48, and load more while scrolling

## Uploads in a bucket behind a CDN

    The API server stores uploads on its own disk and serves them itself (server.ts, express.static on /uploads).
    Move them to a bucket behind a CDN: files no longer reach or leave through the API, the server keeps no state
    besides the database, and pictures load from nearby. Needs: a domain for the pictures, moving the existing files,
    checking type and size before accepting a file, and a backup.
