import { Client, Connection } from '@temporalio/client';

// Connects to a local dev server by default. Set TEMPORAL_ADDRESS and TEMPORAL_NAMESPACE to change it.
export const address = process.env.TEMPORAL_ADDRESS ?? 'localhost:7233';
export const namespace = process.env.TEMPORAL_NAMESPACE ?? 'default';

export async function getClient(): Promise<Client> {
  const connection = await Connection.connect({ address });
  return new Client({ connection, namespace });
}
