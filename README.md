# Hold, resume and retry from a step with Temporal

This sample is a small payment run written with the [Temporal TypeScript SDK](https://docs.temporal.io/develop/typescript). Everything runs on your laptop: a Temporal dev server, one Worker process and a few `npm run` commands.

It shows you how to:

- Hold **one** run at a step and resume it later, while other runs keep going. You can also hold every run that matches a query.
- Wait for **two events from two sources**, in any order, with a timeout.
- **Retry from a chosen step** after a failure, without rerunning the steps before it.
- Retry failed calls automatically, with no retry code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.svg">
  <img alt="Your laptop runs the Worker and the npm scripts. The Temporal dev server holds the Task Queue, each run's event history and the Temporal UI." src="docs/architecture-light.svg">
</picture>

## The payment run

One Workflow, `paymentRun` in [`src/workflows.ts`](src/workflows.ts), runs five steps:

1. **Validate** the payment.
2. **Reserve funds** with a ledger API that sometimes fails.
3. **Wait for rate and funding**: event A is an exchange rate from another bank; event B is a funding confirmation.
4. **Send payment** to the bank.
5. **Notify** the requester.

Each step except the wait is an [Activity](https://docs.temporal.io/activity-definition), a function that calls another system. Before each step, the run checks whether an operator has held it. The [Activities](src/activities.ts) simulate the ledger and the bank, so nothing leaves your machine.

## Before you begin

- [Node.js](https://nodejs.org/en/download) 20 or later.
- The Temporal CLI, which includes the local dev server and UI. On macOS or Linux with Homebrew, run `brew install temporal`. On Windows, or without Homebrew, download it from [Set up the Temporal CLI](https://docs.temporal.io/cli/setup-cli). Check it with `temporal --version`.

## Quick start

1. Get the code and install dependencies:

   ```bash
   git clone https://github.com/dustinruehle/temporal-hold-resume-sample.git
   cd temporal-hold-resume-sample
   npm install
   ```

   Open two more terminals in this folder. You use three in all.

2. In terminal 1, start the dev server. This also registers the three Search Attributes the sample uses (`PaymentStep`, `PaymentHeld` and `Bank`):

   ```bash
   npm run server
   ```

   The server keeps runs in memory, so stopping it clears them.

3. In terminal 2, start the Worker:

   ```bash
   npm run worker
   ```

4. In terminal 3, start a run, then send it both events:

   ```bash
   npm run start-run -- pay-1
   npm run event -- rate pay-1
   npm run event -- funding pay-1
   npm run status -- pay-1
   ```

5. Open the Temporal UI at http://localhost:8233 and select `pay-1` to see each step in its event history.

The npm scripts read `TEMPORAL_ADDRESS` (default `localhost:7233`). The `temporal` commands in scenarios 2 and 5 use the same default; if you changed the port, add `--address`.

`npm run status` with no ID lists recent runs with their step, held flag and bank.

## Use the Temporal UI

The Temporal UI at http://localhost:8233 shows every run. You can also hold, release, reset and pause runs from it instead of the terminal.

![The Workflows page lists every payment run with its status.](docs/screenshots/ui-1-workflows.png)

- **Workflows** lists every run with its status. To filter the list, select the code icon (`</>`) at the right of the filter bar, enter a query such as `PaymentHeld = true`, and select **Search**.
- Select a Workflow ID to open that run. Three tabs matter most here:
  - **Event History**: every step, event and retry, in order.
  - **Pending Activities**: a step that is waiting to retry, with its attempt count and last error.
  - **Queries**: choose `status` and select **Run Query** to see the run's current state.
- In an open run, **More Actions**, then **Send a Signal**, holds or releases it. **Reset** retries it from a step. On **Pending Activities**, **Pause** and **Unpause** stop and restart one step.

Each scenario below says what to look at in the UI.

## Scenario 1: automatic retries

```bash
npm run start-run -- pay-retry --fail-reserve 4
npm run event -- rate pay-retry
npm run event -- funding pay-retry
npm run status -- pay-retry
```

The ledger call fails four times, then succeeds on attempt 5, about 15 seconds later. Terminal 2 shows each failure. Run the status command again until `step` is `Done`.

**In the UI:** while it retries, open `pay-retry` and select **Pending Activities**. `reserveFunds` shows its attempt count, the time of the next retry and the last error. After it succeeds, **Event History** shows the final attempt number on the step's Activity Task Started event.

![Pending Activities shows reserveFunds on attempt 4, the next retry time and the last error.](docs/screenshots/ui-2-retry-pending.png)

**How it works:** every Activity has a [Retry Policy](https://docs.temporal.io/encyclopedia/retry-policies) (`src/workflows.ts`). Temporal retries with backoff; the Activity code only throws.

## Scenario 2: hold one run, then a matching set

Start three runs and hold only the second one:

```bash
npm run start-run -- pay-2a pay-2b pay-2c --bank "Bank B"
npm run hold -- pay-2b --reason "Waiting on compliance review"
npm run event -- rate pay-2a pay-2b pay-2c
npm run event -- funding pay-2a pay-2b pay-2c
npm run status
```

`pay-2a` and `pay-2c` finish. `pay-2b` reports `held: true` with your reason. In `npm run status -- pay-2b`, `step` is the last step it started and `heldBefore` is the step it waits to start.

**In the UI:** before you release `pay-2b`, filter Workflows with `PaymentHeld = true` to list held runs. Open `pay-2b`, select **Queries**, choose `status` and select **Run Query** to see the hold reason.

![The Workflows list filtered to PaymentHeld = true.](docs/screenshots/ui-3-filter-held.png)

![The status Query on pay-2b shows held true, the hold reason and the step it waits to start.](docs/screenshots/ui-4-query-status.png)

To continue it:

```bash
npm run release -- pay-2b
npm run status
```

You can also hold or release a run from the UI. Open the run, select **More Actions**, then **Send a Signal**. Choose `hold` and enter the reason in double quotes as **Data**, for example `"Waiting on compliance review"`. To release, choose `release` and leave **Data** empty. Select **Submit**.

<img alt="The Send a Signal dialog with the hold Signal and a reason as Data." src="docs/screenshots/ui-5-send-signal.png" width="400">

To hold every running payment for one bank at once, send the same `hold` Signal to all runs that match a [List Filter](https://docs.temporal.io/list-filter):

```bash
npm run start-run -- pay-3a pay-3b --bank "Bank C"
npm run start-run -- pay-3c --bank "Bank D"
temporal workflow signal --query 'Bank="Bank C" AND ExecutionStatus="Running"' \
  --name hold --input '"Bank C rate feed is down"' --yes
npm run status
```

The batch runs in the background, so give it a few seconds. Then only the Bank C runs are held. Release them and send all three runs their events:

```bash
temporal workflow signal --query 'Bank="Bank C" AND ExecutionStatus="Running"' --name release --yes
npm run event -- rate pay-3a pay-3b pay-3c
npm run event -- funding pay-3a pay-3b pay-3c
npm run status
```

**How it works:**

- `hold` and `release` are [Signals](https://docs.temporal.io/develop/typescript/workflows/message-passing). The Workflow keeps a `held` flag and checks it with `condition()` before each step.
- A step that is already running finishes first. To stop a step while it retries, see scenario 5.
- The `PaymentHeld` and `Bank` Search Attributes let you find and filter held runs in the UI and CLI.
- For the batch form, see [`temporal workflow signal`](https://docs.temporal.io/cli/command-reference/workflow#signal).

## Scenario 3: wait on event A and event B

Send the events in any order, even before the run reaches the wait step:

```bash
npm run start-run -- pay-4
npm run event -- funding pay-4
npm run event -- rate pay-4
npm run status -- pay-4
```

The run finishes. Each event is stored in the run's history when it arrives.

**In the UI:** open `pay-4`, select **Event History**, then **Filter**, and show only Signal events. You see both events in the order they arrived.

![Event History filtered to Signals shows fundingConfirmed, then rateReceived.](docs/screenshots/ui-6-history-signals.png)

Now let one event go missing:

```bash
npm run start-run -- pay-5 --timeout "30 seconds"
npm run event -- rate pay-5
```

Wait 30 seconds, then:

```bash
npm run status -- pay-5
npm run event -- funding pay-5
npm run release -- pay-5
npm run status -- pay-5
```

The status shows the run held with the reason `Timed out after 30 seconds waiting for funding`, instead of failing. It finishes after the event and the release.

If an event can arrive before its run exists, add `--start`. This uses [Signal-With-Start](https://docs.temporal.io/develop/typescript/workflows/message-passing#signal-with-start), which starts the run and delivers the event in one call:

```bash
npm run event -- funding pay-6 --start
npm run event -- rate pay-6
```

**How it works:** the Workflow calls `condition()` with a timeout and resumes when both events are set. The default timeout is 2 minutes; set it per run with `--timeout`.

## Scenario 4: retry from a chosen step

Simulate a bad deploy. First run `npm run status` and check that no payment is still `RUNNING`: the bug affects any payment that reaches Send payment. Then, in terminal 2, stop the Worker with Ctrl+C and start it with the bug turned on:

```bash
npm run worker -- --with-bug
```

Run a payment:

```bash
npm run start-run -- pay-7
npm run event -- rate pay-7
npm run event -- funding pay-7
npm run status
```

The run fails at **Send payment**: when `npm run status` shows `pay-7` as `FAILED`, see the error:

```bash
temporal workflow describe --workflow-id pay-7
```

Terminal 2 and the `describe` output show `Bank rejected the payment: amount 1356.1507025 has more than two decimal places`. The bank's rejection is a business error, so the Activity marks it non-retryable.

Deploy the fix: in terminal 2, stop the Worker with Ctrl+C and start it without the bug:

```bash
npm run worker
```

Then, in terminal 3, retry from the step that failed:

```bash
npm run reset -- pay-7 --to "Send payment"
npm run status -- pay-7
```

The run finishes. The old run stays in the list as `FAILED`. In the UI, the new run keeps Validate, Reserve funds and both events from history. Only Send payment and Notify run again.

**Reset from the UI instead:** open the failed `pay-7` run and select **Reset**. In its **Event History**, find the Activity Task Scheduled event for `sendPayment`, then choose the Workflow Task Completed event just before it. Add a reason and select **Confirm**. The result is the same as `npm run reset`.

<img alt="The Reset Workflow dialog with a Workflow Task Completed event chosen and a reason." src="docs/screenshots/ui-7-reset-dialog.png" width="400">

You can reset to any step. For example, `--to "Reserve funds"` runs the ledger call again. Signals that arrived after the reset point are applied again by default, so the run doesn't wait for events it already received.

A `hold` sent after the reset point also applies again, at the reset point. If the new run is held, release it, or reset with `temporal workflow reset --reapply-exclude Signal` and send the events again.

**How it works:**

- [Reset](https://docs.temporal.io/workflow-execution/event#reset) starts a new run from a point in the event history.
- [`src/reset-to-step.ts`](src/reset-to-step.ts) finds where the run began the chosen step and resets to that point. You can also reset from the UI, or with `temporal workflow reset`.
- Reserve funds and Send payment each send an idempotency key that is the same on every attempt and after a reset (the Workflow ID plus the step name), so the ledger and the bank can drop duplicates. Make every step you might reset to safe to run twice.
- The key depends on the Workflow ID, so each payment needs its own ID. The scripts start runs with `REJECT_DUPLICATE`, which refuses an ID that was used before.

## Scenario 5: pause one step

[Activity Pause](https://docs.temporal.io/activity-operations/pause) is in [Public Preview](https://docs.temporal.io/evaluate/product-release-stages#public-preview).

Start a run whose ledger call keeps failing:

```bash
npm run start-run -- pay-8 --fail-reserve 6
npm run event -- rate pay-8
npm run event -- funding pay-8
```

Wait a few seconds, until the Worker log shows the ledger call failing, then pause that step for this run only. Pause within about 30 seconds, before the call succeeds on its own:

```bash
temporal activity pause --workflow-id pay-8 --activity-id reserve-funds --reason "Ledger maintenance"
temporal workflow describe --workflow-id pay-8
temporal activity unpause --workflow-id pay-8 --activity-id reserve-funds
```

`pause` and `unpause` print nothing when they work. In the `describe` output, under Pending Activities, the step shows `State Paused` and its attempt count stops climbing. After unpause, the ledger call fails a few more times and succeeds on attempt 7. About 30 seconds later, check that the run finished:

```bash
npm run status -- pay-8
```

**In the UI:** to see the paused step, open `pay-8` and select **Pending Activities** before you run `unpause`. The step shows who paused it, the reason and an **Unpause** button. To pause from the UI instead, select **Pause** on a retrying step, enter a reason and select **Pause**.

![Pending Activities shows reserveFunds paused, with who paused it, the reason and an Unpause button.](docs/screenshots/ui-8-paused.png)

**How it works:** each step has a fixed Activity ID (`validate`, `reserve-funds`, `send-payment`, `notify`), so you can name it from the CLI or the UI. For more operator commands, see [Activity Operations](https://docs.temporal.io/activity-operations).

## Run the tests

```bash
npm test
```

[`test/payment-run.test.ts`](test/payment-run.test.ts) covers scenarios 1 to 4, except the batch hold and `--start`, against a local test server. It includes a check that Reset doesn't rerun earlier steps. The first run downloads a dev server binary. To learn more, see [Testing](https://docs.temporal.io/develop/typescript/best-practices/testing-suite).

## Project layout

| Path | What it holds |
|---|---|
| `src/workflows.ts` | The `paymentRun` Workflow: steps, hold, events, timeout |
| `src/activities.ts` | Simulated ledger and bank calls |
| `src/shared.ts` | Signal, Query and Search Attribute definitions, input types |
| `src/reset-to-step.ts` | Finds a step in the event history and resets to it |
| `src/worker.ts` | The Worker process |
| `src/scripts/` | The `npm run` commands |
| `test/` | Mocha tests |

## Going further

- **Point at another server:** set `TEMPORAL_ADDRESS` and `TEMPORAL_NAMESPACE`. To connect to Temporal Cloud, add TLS or an API key in `src/client.ts` and in the Worker connection.
- **Pause a whole run:** [Workflow Pause](https://docs.temporal.io/encyclopedia/workflow/workflow-pause) is in [Pre-release](https://docs.temporal.io/evaluate/product-release-stages#pre-release). This sample holds runs with Signals instead, so it doesn't need a Pre-release feature.
- **Use an AI coding agent:** [Temporal Skills](https://docs.temporal.io/with-ai) give Claude Code, Cursor or Codex Temporal expertise while you change this sample.

## License

MIT. See [LICENSE](LICENSE).
