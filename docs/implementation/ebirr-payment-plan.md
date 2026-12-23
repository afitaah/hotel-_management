# eBirr payment integration plan

**Status** Future work. HotelHub currently records cash, bank and mobile payments manually. No eBirr requests, credentials, callbacks or live collections are enabled.

## Manual workflow today

Staff count cash or verify a deposit in the hotel bank account or mobile wallet, enter an optional receipt number and confirm receipt. A blank reference gets a unique internal reference. Guest accounts accept partial payments. Checkout collects the exact remaining balance and closes the stay in one transaction. Existing historical transactions keep their original payment methods.

## Before development

- Obtain the merchant agreement, current provider documentation, sandbox access and settlement reports. Confirm available payment flows, supported currencies, amount precision, notification verification, status lookup, retries, fees, refunds and settlement timing with the provider.
- Decide which hotels and merchant accounts may collect payments. Keep credentials on the server and restrict configuration to authorized administrators.
- Agree with finance on how to reconcile pending payments, partial settlements, late confirmations, reversals and discrepancies.

## Proposed guest and cashier flow

1. Keep Cash as the default. When a hotel is approved for eBirr, add a separate live eBirr button alongside the manual methods. Hide unavailable methods.
2. Show the hotel, guest account, amount and currency before requesting payment. Collect only the information required by the approved provider flow. Never request the guest's PIN or one-time code in HotelHub.
3. Show Pending until the backend verifies the result. A screenshot, staff-entered reference or browser redirect alone cannot mark a payment as collected.
4. On confirmed success, update the guest account exactly once. Show the verified reference and outstanding balance. Allow checkout only after settlement.
5. For timeouts or uncertain status, provide a status check before retrying or accepting cash. Send late or duplicate collections to a reconciliation queue for staff review.

## Implementation and release checks

- Store payment attempts separately from posted folio entries. Link each attempt to the tenant, property, folio, amount, currency, merchant and unique request ID. Keep the verified provider transaction ID distinct from optional cashier notes.
- Validate the notification or lookup result using the provider's documented method. Match merchant, amount, currency and request. Under a transaction, recheck the open balance and prevent duplicate ledger entries. Flag closed accounts and overpayments for reconciliation.
- Audit changes without storing secrets. Reconcile the ledger with provider settlement reports daily. Require refund permissions and preserve original entries.
- Test successful payments, rejection, cancellation, interrupted connections, duplicate notifications, concurrent cash collection, incorrect amounts and recovery after restart in the sandbox.
- Pilot at one approved hotel after finance sign-off. Allow disabling new attempts while existing attempts continue to reconcile. Keep all other hotels on manual payments until approved.
