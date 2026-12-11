// npm run hold -- pay-2 [--reason "Waiting on compliance review"]
import { getClient } from '../client';
import { holdSignal } from '../shared';
import { args, main } from './args';

main(async () => {
  const { values, positionals } = args({ reason: { type: 'string', default: 'Held by an operator' } });
  if (!positionals[0]) throw new Error('Usage: npm run hold -- <workflow-id> [--reason "..."]');
  const client = await getClient();
  await client.workflow.getHandle(positionals[0]).signal(holdSignal, String(values.reason));
  console.log(`Hold sent to ${positionals[0]}. It stops before its next step.`);
});
