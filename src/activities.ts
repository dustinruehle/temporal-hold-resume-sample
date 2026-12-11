// Activities are the steps that talk to other systems. Here they simulate a ledger and a bank.
import { ApplicationFailure, Context, log, sleep } from '@temporalio/activity';
import type { PaymentRunInput } from './shared';

// Scenario 4 turns this on (npm run worker -- --with-bug) to simulate a bad deploy.
let sendPaymentBug = false;
export function setSendPaymentBug(on: boolean): void {
  sendPaymentBug = on;
}

export async function validate(input: PaymentRunInput): Promise<void> {
  await sleep(500);
  if (!(input.amount > 0)) {
    throw ApplicationFailure.nonRetryable(`Amount must be positive, got ${input.amount}`, 'InvalidPayment');
  }
}

export async function reserveFunds(input: PaymentRunInput, idempotencyKey: string): Promise<string> {
  const { attempt } = Context.current().info;
  await sleep(500);
  if (attempt <= (input.failReserveAttempts ?? 0)) {
    // A retryable failure: Temporal retries it with the Retry Policy set in the Workflow.
    throw ApplicationFailure.retryable(`Ledger API unavailable (attempt ${attempt})`, 'LedgerUnavailable');
  }
  log.info('Funds reserved', { attempt, idempotencyKey });
  return `RSV-${input.paymentId}`;
}

export interface SendPaymentRequest {
  paymentId: string;
  amount: number;
  currency: string;
  rate: number;
  fundingReference: string;
  reservation: string;
  idempotencyKey: string;
}

export async function sendPayment(req: SendPaymentRequest): Promise<string> {
  await sleep(500);
  const raw = req.amount * req.rate;
  // The bug: forgetting to round to cents. The fixed code rounds.
  const converted = sendPaymentBug ? raw : Math.round(raw * 100) / 100;
  const cents = converted * 100;
  if (Math.abs(cents - Math.round(cents)) > 1e-6) {
    // A business failure: retrying won't help, so it is non-retryable and the run fails.
    throw ApplicationFailure.nonRetryable(
      `Bank rejected the payment: amount ${converted} has more than two decimal places`,
      'PaymentRejected',
    );
  }
  log.info('Payment sent', { converted, idempotencyKey: req.idempotencyKey });
  return `CONF-${req.paymentId}`;
}

export async function notify(paymentId: string, confirmation: string): Promise<void> {
  await sleep(300);
  log.info('Notification sent', { paymentId, confirmation });
}
