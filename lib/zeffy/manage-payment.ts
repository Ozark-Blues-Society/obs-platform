// Where members manage a membership they paid for on Zeffy (backlog M-6, decision 0007: card
// updates and cancelling auto-renew are Zeffy's). Zeffy has no page for this per organization: each
// payer signs in to their own Zeffy account with the email address they paid with, and updates their
// card or cancels the renewal there.
//
// My Account's "Manage payment or auto-renew" link opens this address. Until the Society's Zeffy
// account confirms the right one (Q-20261130-064715-22751), it's Zeffy's help article for payers,
// which explains both ways in: the "Manage recurring donation" button in Zeffy's confirmation email,
// and signing in at zeffy.com/login.

/** My Account's "Manage payment or auto-renew" link. */
export const ZEFFY_MANAGE_PAYMENT_URL =
  "https://support.zeffy.com/how-can-i-edit-or-cancel-my-recurring-payment-donation-or-membership-2seoj";
