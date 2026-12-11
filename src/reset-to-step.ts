// Retry from a chosen step: find where the run started that step, then Reset to that point.
// Everything before the step is kept from history; the step and the ones after it run again.
import { randomUUID } from 'node:crypto';
import Long from 'long';
import { Client } from '@temporalio/client';
import { defaultPayloadConverter } from '@temporalio/common';
import type { temporal } from '@temporalio/proto';
import { STEPS, Step } from './shared';

export async function resetToStep(client: Client, workflowId: string, target: Step): Promise<string> {
  const handle = client.workflow.getHandle(workflowId);
  const { runId } = await handle.describe();
  const history = await client.workflow.getHandle(workflowId, runId).fetchHistory();

  // Each step begins with an UpsertWorkflowSearchAttributes event that sets PaymentStep.
  // That event records the Workflow Task that produced it; we reset to that task.
  let resetEventId: number | undefined;
  for (const event of history.events ?? []) {
    const fields = event.upsertWorkflowSearchAttributesEventAttributes?.searchAttributes?.indexedFields;
    const payload = fields?.PaymentStep;
    if (!payload) continue;
    const value = defaultPayloadConverter.fromPayload<string | string[]>(payload);
    const stepName = Array.isArray(value) ? value[0] : value;
    if (stepName === target) {
      resetEventId = Number(event.upsertWorkflowSearchAttributesEventAttributes?.workflowTaskCompletedEventId);
    }
  }
  if (!resetEventId) {
    throw new Error(`Run ${workflowId} never reached "${target}". Steps: ${STEPS.join(', ')}`);
  }

  const response: temporal.api.workflowservice.v1.IResetWorkflowExecutionResponse =
    await client.workflowService.resetWorkflowExecution({
    namespace: client.options.namespace,
    workflowExecution: { workflowId, runId },
    reason: `Retry from step: ${target}`,
    workflowTaskFinishEventId: Long.fromNumber(resetEventId),
    requestId: randomUUID(),
  });
  return response.runId ?? '';
}
