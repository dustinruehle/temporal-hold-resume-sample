// npm run release -- pay-2
import { getClient } from '../client';
import { releaseSignal } from '../shared';
import { args, main } from './args';

main(async () => {
  const { positionals } = args();
  if (!positionals[0]) throw new Error('Usage: npm run release -- <workflow-id>');
  const client = await getClient();
  await client.workflow.getHandle(positionals[0]).signal(releaseSignal);
  console.log(`Release sent to ${positionals[0]}.`);
});
