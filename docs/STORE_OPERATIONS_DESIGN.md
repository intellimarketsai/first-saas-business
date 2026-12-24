# Store-Day Operations and Cash Drawer — Initial Domain Contract

**Status:** Manual opening/closing and cash reconciliation implemented; not production-certified.

## Store-local business date
- Each store has an IANA timezone (initial default: `Asia/Kolkata`).
- A store-day session is assigned the local calendar date derived from the store timezone, not the server timezone.
- Only one session may exist for a store and local business date.
- A store cannot open a second session for the same local date after closing.
- A weekly operating schedule can be configured for all seven weekdays using store-local HH:MM times.
- The schedule is informational/configurational only; automatic opening/closing and schedule enforcement are not implemented.

## Opening
- A manager/owner opens the store day with an opening cash float in integer paise.
- Opening is idempotent and creates a store-day session plus an `opening_float` cash drawer event when the float is non-zero.
- A store cannot have more than one open session at a time.
- POS checkout is rejected unless the store has an open session.

## Cash drawer ledger
Cash drawer events are append-only signed integer-paise deltas:
- `opening_float`: positive
- `cash_sale`: positive
- `cash_refund`: negative
- Future controlled event types: cash in, cash out, cash drop and payout

POS cash tender is recorded in the same transaction as the sale and inventory deduction. Cash refunds are recorded in the same transaction as the return and stock-restock movement. A cash refund is rejected if it would make the recorded drawer balance negative. Non-cash tender does not change drawer cash.

## Closing and reconciliation
- A manager/owner closes the open store-day session with a counted physical cash amount.
- Expected cash is the sum of all drawer events for that session.
- Variance is `counted_cash_paise - expected_cash_paise`; positive means overage and negative means shortage.
- Closing is idempotent. A closed session cannot be reopened or edited.
- Cash drawer events and session deletion are blocked at the database level.

## Transaction boundaries
- Opening session and opening-float event are one transaction.
- Sale header, lines, payments, stock deductions, inventory movements and cash-sale event are one transaction.
- Return header, return lines, refund allocations, optional stock-restock movement and cash-refund event are one transaction.
- Closing cash count, expected balance, variance and audit event are one transaction.

## Explicit exclusions
- No automatic opening/closing or schedule enforcement/reminders.
- No employee shift sessions, cashier-specific drawer assignment or till transfer.
- No manual cash-in, cash-out, cash-drop or payout API/UI yet.
- No manager approval workflow for drawer adjustments or high-value refunds.
- No cash denomination counting interface.
- No offline cash drawer synchronization or multi-counter reconciliation.

Do not treat the cash drawer ledger as a complete accounting cashbook until the excluded adjustment, approval, shift and reconciliation workflows are implemented.
