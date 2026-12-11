// npm run status            lists recent payment runs
// npm run status -- pay-1   shows one run's live state (a Query)
import { getClient } from '../client';
import { BANK, PAYMENT_HELD, PAYMENT_STEP, statusQuery } from '../shared';
import { args, main } from './args';

main(async () => {
  const { positionals } = args();
  const client = await getClient();
  if (positionals[0]) {
    const status = await client.workflow.getHandle(positionals[0]).query(statusQuery);
    console.log(JSON.stringify(status, null, 2));
    return;
  }
  const rows = [];
  for await (const wf of client.workflow.list({ query: 'WorkflowType = "paymentRun"' })) {
    rows.push({
      id: wf.workflowId,
      status: wf.status.name,
      step: wf.typedSearchAttributes.get(PAYMENT_STEP) ?? '',
      held: wf.typedSearchAttributes.get(PAYMENT_HELD) ?? false,
      bank: wf.typedSearchAttributes.get(BANK) ?? '',
    });
    if (rows.length >= 20) break;
  }
  console.table(rows);
});
