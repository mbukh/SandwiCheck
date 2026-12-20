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
