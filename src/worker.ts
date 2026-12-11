import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities';
import { address, namespace } from './client';
import { TASK_QUEUE } from './shared';

async function run(): Promise<void> {
  if (process.argv.includes('--with-bug')) {
    activities.setSendPaymentBug(true);
    console.log('Send payment bug is ON (scenario 4). Restart without --with-bug to deploy the fix.');
  }
  const connection = await NativeConnection.connect({ address });
  const worker = await Worker.create({
    connection,
    namespace,
    taskQueue: TASK_QUEUE,
    workflowsPath: require.resolve('./workflows'),
    activities,
  });
  console.log(`Worker polling task queue "${TASK_QUEUE}" on ${address}, namespace ${namespace}`);
  await worker.run();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
