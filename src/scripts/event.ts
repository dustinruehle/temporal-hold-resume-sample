// npm run event -- rate pay-1 [pay-2 ...] [--value 1.08427]
// npm run event -- funding pay-1 [pay-2 ...] [--ref FND-1001]
// Add --start to start the run if it doesn't exist yet (Signal-With-Start).
import { WorkflowIdReusePolicy } from '@temporalio/client';
import { getClient } from '../client';
import { BANK, PAYMENT_HELD, TASK_QUEUE, fundingConfirmedSignal, rateReceivedSignal } from '../shared';
import { paymentRun } from '../workflows';
import { args, main } from './args';

main(async () => {
  const { values, positionals } = args({
    value: { type: 'string', default: '1.08427' },
    ref: { type: 'string', default: 'FND-1001' },
    start: { type: 'boolean', default: false },
    bank: { type: 'string', default: 'Bank A' },
  });
  const [kind, ...ids] = positionals;
  if (!ids.length || (kind !== 'rate' && kind !== 'funding')) {
    throw new Error('Usage: npm run event -- <rate|funding> <workflow-id> [more ids] [--value N] [--ref REF] [--start]');
  }
  const client = await getClient();
  const sendRate = kind === 'rate';
  const signalArgs = sendRate ? { rate: Number(values.value), source: 'rate feed' } : { reference: String(values.ref) };

  for (const id of ids) {
  if (values.start) {
    const bank = String(values.bank);
    await client.workflow.signalWithStart(paymentRun, {
      workflowId: id,
      taskQueue: TASK_QUEUE,
      workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
      args: [{ paymentId: id, bank, amount: 1250.75, currency: 'USD' }],
      typedSearchAttributes: [
        { key: BANK, value: bank },
        { key: PAYMENT_HELD, value: false },
      ],
      ...(sendRate
        ? { signal: rateReceivedSignal, signalArgs: [signalArgs as { rate: number }] }
        : { signal: fundingConfirmedSignal, signalArgs: [signalArgs as { reference: string }] }),
    });
    console.log(`Sent ${kind} to ${id} (started it if it wasn't running).`);
    continue;
  }

  const handle = client.workflow.getHandle(id);
  if (sendRate) {
    await handle.signal(rateReceivedSignal, signalArgs as { rate: number });
  } else {
    await handle.signal(fundingConfirmedSignal, signalArgs as { reference: string });
  }
  console.log(`Sent ${kind} to ${id}.`);
  }
});
