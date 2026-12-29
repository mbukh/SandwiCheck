# TODO list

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

## Child unteather action

    with/without parent confirmation - depends on age?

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

    The 2-4 s floor hides lookup and password hashing time, not a slow mail send. If SMTP takes longer than the floor, signup,
    forgot-password and resend are slower for registered emails again. Fix: send mail after replying (queue it),
    keeping failures in the logs.

## Server errors hide the intended resend message

    errorHandler.ts replaces every 5xx message with "Internal Server Error", so resendConfirmation's
    "Failed to send confirmation email. Please try again later." never reaches the client.
    Fix: return it as a 503 with a code the client maps to that text, or allow-list known 5xx messages.

## A tethered child's first email is not flagged

    A parent giving a tethered child its first email takes the activation path: no emailOwnerUnverified flag, the
    confirm link needs no password, and a later reset keeps the parent link. A parent can therefore attach an
    address they don't own. After a flagged reset, the earlier holder's name, non-child roles and content also stay
    on the account, and until recovery an attacker-made account holds the victim's address.
    Decide whether activation should also prove inbox ownership.

## Load the gallery in parts

    A gallery page asks for up to 48 sandwiches at once (SANDWICHES_PER_PAGE_DEFAULT). Ask for fewer, and load more
    while scrolling.

## Remove the REST routes the site no longer calls

    Since 29 December 2026 the site loads and changes most things through tRPC. Pages that were open before may still
    call the old routes, so remove them after 12 January 2027, and move their HTTP tests to tRPC:
    - all of /sandwiches
    - /ingredients: both GET routes and DELETE
    - /users: all but PUT /users/:userId, which takes the profile picture
    - /auth: session, create-child, create-invite, login-child and switch-to-parent
    Keep /auth/google/callback: Google calls it.

## Uploads in a bucket behind a CDN

    The API server stores uploads on its own disk and serves them itself (server.ts, serveStatic on /uploads).
    Move them to a bucket behind a CDN: files no longer reach or leave through the API, the server keeps no state
    besides the database, and pictures load from nearby. Needs: a domain for the pictures, moving the existing files,
    checking type and size before accepting a file, and a backup.
