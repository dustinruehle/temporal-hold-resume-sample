// npm run start-run -- pay-1 [pay-2 ...] [--bank "Bank A"] [--amount 1250.75] [--fail-reserve 4] [--timeout "2 minutes"]
import { WorkflowExecutionAlreadyStartedError, WorkflowIdReusePolicy } from '@temporalio/client';
import type { Duration } from '@temporalio/common';
import { getClient } from '../client';
import { BANK, PAYMENT_HELD, PaymentRunInput, TASK_QUEUE } from '../shared';
import { paymentRun } from '../workflows';
import { args, main } from './args';

main(async () => {
  const { values, positionals } = args({
    bank: { type: 'string', default: 'Bank A' },
    amount: { type: 'string', default: '1250.75' },
    currency: { type: 'string', default: 'USD' },
    'fail-reserve': { type: 'string', default: '0' },
    timeout: { type: 'string', default: '2 minutes' },
  });
  const ids = positionals.length ? positionals : ['pay-1'];
  const client = await getClient();
  for (const id of ids) {
    const input: PaymentRunInput = {
      paymentId: id,
      bank: String(values.bank),
      amount: Number(values.amount),
      currency: String(values.currency),
      failReserveAttempts: Number(values['fail-reserve']),
      eventTimeout: String(values.timeout) as Duration,
    };
    try {
      await client.workflow.start(paymentRun, {
        workflowId: id,
        taskQueue: TASK_QUEUE,
        args: [input],
        // One ID per payment: the ID is part of each step's idempotency key, so never reuse it.
        workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
        typedSearchAttributes: [
          { key: BANK, value: input.bank },
          { key: PAYMENT_HELD, value: false },
        ],
      });
      console.log(`Started ${id} (${input.bank}, ${input.amount} ${input.currency})`);
    } catch (err) {
      if (err instanceof WorkflowExecutionAlreadyStartedError) {
        console.log(`${id} already exists. Each payment needs its own ID, so pick another one.`);
      } else {
        throw err;
      }
    }
  }
});
