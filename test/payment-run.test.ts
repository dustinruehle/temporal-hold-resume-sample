import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { WorkflowFailedError, WorkflowHandle } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Runtime, DefaultLogger, Worker } from '@temporalio/worker';
import * as activities from '../src/activities';
import { resetToStep } from '../src/reset-to-step';
import {
  BANK,
  PAYMENT_HELD,
  PAYMENT_STEP,
  PaymentRunInput,
  PaymentRunStatus,
  fundingConfirmedSignal,
  holdSignal,
  rateReceivedSignal,
  releaseSignal,
  statusQuery,
} from '../src/shared';
import { paymentRun } from '../src/workflows';

// Counts how many times each Activity runs, so tests can prove what Reset did and didn't rerun.
const calls: Record<string, number> = {};
const counted = Object.fromEntries(
  Object.entries(activities)
    .filter(([name]) => name !== 'setSendPaymentBug')
    .map(([name, fn]) => [
      name,
      async (...a: unknown[]) => {
        calls[name] = (calls[name] ?? 0) + 1;
        return (fn as (...x: unknown[]) => unknown)(...a);
      },
    ]),
);

describe('paymentRun', function () {
  let env: TestWorkflowEnvironment;
  let worker: Worker;
  let running: Promise<void>;
  const taskQueue = `test-${randomUUID()}`;

  before(async function () {
    this.timeout(180_000); // the first run downloads a dev server
    Runtime.install({ logger: new DefaultLogger('ERROR') });
    env = await TestWorkflowEnvironment.createLocal({
      server: { searchAttributes: [PAYMENT_STEP, PAYMENT_HELD, BANK] },
    });
    worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue,
      workflowsPath: require.resolve('../src/workflows'),
      activities: counted,
    });
    running = worker.run();
  });

  after(async () => {
    worker?.shutdown();
    await running;
    await env?.teardown();
  });

  beforeEach(() => {
    for (const k of Object.keys(calls)) delete calls[k];
    activities.setSendPaymentBug(false);
  });

  function start(id: string, extra: Partial<PaymentRunInput> = {}): Promise<WorkflowHandle<typeof paymentRun>> {
    return env.client.workflow.start(paymentRun, {
      workflowId: id,
      taskQueue,
      args: [{ paymentId: id, bank: 'Test Bank', amount: 1250.75, currency: 'USD', ...extra }],
    });
  }

  async function waitFor(
    handle: WorkflowHandle<typeof paymentRun>,
    check: (s: PaymentRunStatus) => boolean,
    seconds = 30,
  ): Promise<PaymentRunStatus> {
    for (let i = 0; i < seconds * 4; i++) {
      const s = await handle.query(statusQuery);
      if (check(s)) return s;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`Timed out waiting on ${handle.workflowId}`);
  }

  async function sendEvents(handle: WorkflowHandle<typeof paymentRun>): Promise<void> {
    await handle.signal(rateReceivedSignal, { rate: 1.08427 });
    await handle.signal(fundingConfirmedSignal, { reference: 'FND-1' });
  }

  it('completes when both events arrive, in any order, even before the run reaches the wait', async () => {
    const h = await start(`events-${randomUUID()}`);
    await h.signal(fundingConfirmedSignal, { reference: 'FND-1' }); // B first, right after start
    await h.signal(rateReceivedSignal, { rate: 1.08427 });
    const result = await h.result();
    assert.equal(result.fundingReference, 'FND-1');
    assert.equal(result.confirmation, `CONF-${result.paymentId}`);
  });

  it('retries a failing step with no retry code', async function () {
    this.timeout(30_000);
    const h = await start(`retry-${randomUUID()}`, { failReserveAttempts: 2 });
    await sendEvents(h);
    await h.result();
    assert.equal(calls.reserveFunds, 3);
  });

  it('holds one run while the others finish', async () => {
    const [a, b, c] = await Promise.all(['a', 'b', 'c'].map((x) => start(`hold-${x}-${randomUUID()}`)));
    await b.signal(holdSignal, 'Compliance review');
    await Promise.all([a, b, c].map(sendEvents));
    await Promise.all([a.result(), c.result()]);
    const held = await waitFor(b, (s) => s.held && s.heldBefore !== undefined);
    assert.equal(held.holdReason, 'Compliance review');
    assert.notEqual(held.step, 'Done');
    await b.signal(releaseSignal);
    await b.result();
  });

  it('holds the run when the events time out, then finishes after release', async () => {
    const h = await start(`timeout-${randomUUID()}`, { eventTimeout: '2 seconds' });
    await h.signal(rateReceivedSignal, { rate: 1.08427 });
    const s = await waitFor(h, (x) => x.held);
    assert.match(s.holdReason ?? '', /waiting for funding/);
    await h.signal(fundingConfirmedSignal, { reference: 'FND-1' });
    await h.signal(releaseSignal);
    await h.result();
  });

  it('keeps an operator hold reason when the event timeout fires', async () => {
    const h = await start(`hold-timeout-${randomUUID()}`, { eventTimeout: '2 seconds' });
    await h.signal(holdSignal, 'Compliance review');
    await new Promise((r) => setTimeout(r, 4000));
    const s = await h.query(statusQuery);
    assert.equal(s.held, true);
    assert.equal(s.holdReason, 'Compliance review');
    await sendEvents(h);
    await h.signal(releaseSignal);
    await h.result();
    const after = await h.query(statusQuery);
    assert.equal(after.held, false);
    assert.equal(after.heldBefore, undefined);
  });

  it('retries from a chosen step with Reset, without rerunning earlier steps', async () => {
    activities.setSendPaymentBug(true);
    const id = `reset-${randomUUID()}`;
    const h = await start(id);
    await sendEvents(h);
    await assert.rejects(h.result(), WorkflowFailedError);

    activities.setSendPaymentBug(false); // "deploy the fix"
    await resetToStep(env.client, id, 'Send payment');
    const result = await env.client.workflow.getHandle(id).result();

    assert.equal(result.confirmation, `CONF-${id}`);
    assert.equal(calls.validate, 1);
    assert.equal(calls.reserveFunds, 1);
    assert.equal(calls.sendPayment, 2);
  });
});
