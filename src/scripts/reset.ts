// npm run reset -- pay-7 --to "Send payment"
import { getClient } from '../client';
import { resetToStep } from '../reset-to-step';
import { STEPS, Step } from '../shared';
import { args, main } from './args';

main(async () => {
  const { values, positionals } = args({ to: { type: 'string' } });
  const target = values.to as Step | undefined;
  if (!positionals[0] || !target || !STEPS.includes(target)) {
    throw new Error(`Usage: npm run reset -- <workflow-id> --to "<step>"\nSteps: ${STEPS.join(', ')}`);
  }
  const client = await getClient();
  const newRunId = await resetToStep(client, positionals[0], target);
  console.log(`Reset ${positionals[0]} to "${target}". New run: ${newRunId}`);
});
