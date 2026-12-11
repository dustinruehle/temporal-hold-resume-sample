// Names and types shared by the Workflow, the Worker and the scripts.
import { Duration, defineSearchAttributeKey, SearchAttributeType } from '@temporalio/common';
import { defineQuery, defineSignal } from '@temporalio/workflow';

export const TASK_QUEUE = 'payment-runs';

// The five steps of a payment run, in order.
export const STEPS = [
  'Validate',
  'Reserve funds',
  'Wait for rate and funding',
  'Send payment',
  'Notify',
] as const;
export type Step = (typeof STEPS)[number];

// Custom Search Attributes. Register them on the server first (npm run server does this).
export const PAYMENT_STEP = defineSearchAttributeKey('PaymentStep', SearchAttributeType.KEYWORD);
export const PAYMENT_HELD = defineSearchAttributeKey('PaymentHeld', SearchAttributeType.BOOL);
export const BANK = defineSearchAttributeKey('Bank', SearchAttributeType.KEYWORD);

export interface PaymentRunInput {
  paymentId: string;
  bank: string;
  amount: number;
  currency: string;
  // Scenario 1: how many times the ledger call fails before it succeeds.
  failReserveAttempts?: number;
  // Scenario 3: how long to wait for both events before holding the run.
  eventTimeout?: Duration;
}

export interface RateEvent {
  rate: number;
  source?: string;
}

export interface FundingEvent {
  reference: string;
}

export interface PaymentRunStatus {
  paymentId: string;
  step: Step | 'Done';
  held: boolean;
  holdReason?: string;
  // When held, the step the run will start once it is released.
  heldBefore?: Step;
  rate?: number;
  fundingReference?: string;
}

export interface PaymentRunResult {
  paymentId: string;
  confirmation: string;
  rate: number;
  fundingReference: string;
}

export const holdSignal = defineSignal<[string?]>('hold');
export const releaseSignal = defineSignal('release');
export const rateReceivedSignal = defineSignal<[RateEvent]>('rateReceived');
export const fundingConfirmedSignal = defineSignal<[FundingEvent]>('fundingConfirmed');
export const statusQuery = defineQuery<PaymentRunStatus>('status');
