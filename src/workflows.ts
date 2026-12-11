import {
  condition,
  log,
  proxyActivities,
  setHandler,
  upsertSearchAttributes,
  workflowInfo,
} from '@temporalio/workflow';
import type { RetryPolicy } from '@temporalio/common';
import type * as activities from './activities';
import {
  FundingEvent,
  PAYMENT_HELD,
  PAYMENT_STEP,
  PaymentRunInput,
  PaymentRunResult,
  PaymentRunStatus,
  RateEvent,
  Step,
  fundingConfirmedSignal,
  holdSignal,
  rateReceivedSignal,
  releaseSignal,
  statusQuery,
} from './shared';

// Each step gets a fixed Activity ID, so you can pause or unpause it from the CLI by name.
// Every Activity retries on failure with this Retry Policy. You write no retry code.
const retry: RetryPolicy = { initialInterval: '1 second', backoffCoefficient: 2, maximumInterval: '10 seconds' };
const step = (activityId: string) =>
  proxyActivities<typeof activities>({ startToCloseTimeout: '30 seconds', retry, activityId });

const { validate } = step('validate');
const { reserveFunds } = step('reserve-funds');
const { sendPayment } = step('send-payment');
const { notify } = step('notify');

export async function paymentRun(input: PaymentRunInput): Promise<PaymentRunResult> {
  const { workflowId } = workflowInfo();
  let current: Step | 'Done' = 'Validate';
  let held = false;
  let holdReason: string | undefined;
  let heldBefore: Step | undefined;
  let rate: RateEvent | undefined;
  let funding: FundingEvent | undefined;

  const setHeld = (value: boolean, reason?: string) => {
    held = value;
    holdReason = value ? reason : undefined;
    if (!value) heldBefore = undefined;
    upsertSearchAttributes([{ key: PAYMENT_HELD, value }]);
  };

  // Hold and release apply to this run only. Other runs keep going.
  setHandler(holdSignal, (reason?: string) => setHeld(true, reason || 'Held by an operator'));
  setHandler(releaseSignal, () => setHeld(false));

  // Events are stored when they arrive, even before the run reaches the step that needs them.
  setHandler(rateReceivedSignal, (event: RateEvent) => {
    rate = event;
  });
  setHandler(fundingConfirmedSignal, (event: FundingEvent) => {
    funding = event;
  });

  setHandler(statusQuery, (): PaymentRunStatus => ({
    paymentId: input.paymentId,
    step: current,
    held,
    holdReason,
    heldBefore: held ? heldBefore : undefined,
    rate: rate?.rate,
    fundingReference: funding?.reference,
  }));

  // Called before every step: if the run is held, it waits here until it is released.
  // A step that is already running finishes first.
  async function begin(next: Step): Promise<void> {
    if (held) {
      heldBefore = next;
      log.info('Run is held before the next step', { next, holdReason });
      await condition(() => !held);
    }
    current = next;
    upsertSearchAttributes([{ key: PAYMENT_STEP, value: next }]);
  }

  await begin('Validate');
  await validate(input);

  await begin('Reserve funds');
  // Each step that calls another system sends a key that is the same on every attempt and after a Reset.
  const reservation = await reserveFunds(input, `${workflowId}-reserve-funds`);

  // Wait for event A (rate) and event B (funding), in any order.
  // If they don't both arrive in time, hold the run for an operator instead of failing it.
  await begin('Wait for rate and funding');
  const timeout = input.eventTimeout ?? '2 minutes';
  while (!(rate && funding)) {
    const arrived = await condition(() => !!rate && !!funding, timeout);
    if (!arrived) {
      // Keep an operator's hold reason if the run is already held.
      if (!held) {
        const missing = [!rate && 'rate', !funding && 'funding'].filter(Boolean).join(' and ');
        setHeld(true, `Timed out after ${timeout} waiting for ${missing}`);
      }
      await condition(() => !held);
    }
  }

  await begin('Send payment');
  const confirmation = await sendPayment({
    paymentId: input.paymentId,
    amount: input.amount,
    currency: input.currency,
    rate: rate.rate,
    fundingReference: funding.reference,
    reservation,
    idempotencyKey: `${workflowId}-send-payment`,
  });

  await begin('Notify');
  await notify(input.paymentId, confirmation);

  current = 'Done';
  held = false;
  upsertSearchAttributes([
    { key: PAYMENT_STEP, value: 'Done' },
    { key: PAYMENT_HELD, value: false },
  ]);
  return { paymentId: input.paymentId, confirmation, rate: rate.rate, fundingReference: funding.reference };
}
