import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/**
 * Cost guardrails. Target: the whole project under 10 USD/mo.
 *
 * Usage alerts are the primary guard: they need only roles/monitoring.admin
 * (which the deploy SA has), react within a day, and name the resource that
 * moved. The budget is a backstop for spend no usage alert covers, gated by
 * `budgetEnabled` because it needs a one-time bootstrap the deploy SA cannot
 * do for itself (see BUDGET BOOTSTRAP).
 *
 * Measured baselines (2026-09-26 .. 2026-10-02), from Cloud Monitoring:
 * - Cloud Run billable instance time: ~24 instance-hours/day while ingest
 *   writes queued 20-30s per MERGE (one 2 vCPU/4 GiB instance pinned 24/7,
 *   ~150 USD/mo). ~1 instance-hour/day after batching shipped.
 * - BigQuery on-demand bytes billed: 31-84 GiB/day before batching, ~15 after.
 *   Billing is by bytes scanned, not slot time.
 */

const MONTHLY_BUDGET_USD = 10;

/** The unbatched-MERGE regime sat at 24 h/day. ~2 h/day (2 vCPU/4 GiB) is ~7 USD/mo past the free tier. */
const CLOUD_RUN_INSTANCE_SECONDS_PER_DAY = 2 * 3600;

/** The 1 TiB/mo on-demand free tier is ~34 GiB/day; above that BigQuery bills. */
const BIGQUERY_BILLED_BYTES_PER_DAY = 34 * 2 ** 30;

/** Max alignment for threshold alerts is ~25 h minus metric ingestion delay. */
const ONE_DAY = "86400s";

const BILLING_DATASET_ID = "billing";
const BILLING_DATASET_LOCATION = "us-central1";
const BUDGET_DISPLAY_NAME = `PokeDojo monthly budget (${MONTHLY_BUDGET_USD} USD)`;

export interface BillingInfra {
    readonly billingExportDatasetId: string;
    readonly budgetName: string | undefined;
}

export function createBillingInfra(config: {
    readonly billingAccountId: string;
    readonly budgetEnabled: boolean;
    readonly notificationChannel: pulumi.Input<string>;
    readonly project: string;
}): BillingInfra {
    const { billingAccountId, budgetEnabled, notificationChannel, project } = config;

    new gcp.monitoring.AlertPolicy("cost-cloud-run-instance-time", {
        displayName: "Cost: Cloud Run billable instance time > 2 h/day",
        combiner: "OR",
        conditions: [{
            displayName: "Billable instance time per service, rolling 24h",
            conditionThreshold: {
                filter: 'metric.type = "run.googleapis.com/container/billable_instance_time" AND resource.type = "cloud_run_revision"',
                comparison: "COMPARISON_GT",
                thresholdValue: CLOUD_RUN_INSTANCE_SECONDS_PER_DAY,
                duration: "0s",
                aggregations: [{
                    alignmentPeriod: ONE_DAY,
                    perSeriesAligner: "ALIGN_SUM",
                    crossSeriesReducer: "REDUCE_SUM",
                    groupByFields: ["resource.label.service_name"],
                }],
            },
        }],
        notificationChannels: [notificationChannel],
        alertStrategy: { autoClose: "86400s" },
        documentation: {
            mimeType: "text/markdown",
            content: [
                "A Cloud Run service was billed for more than 2 instance-hours in the last 24h.",
                "",
                "The ingest service is request-billed (`cpuIdle: true`), so instance time grows when requests",
                "sit open — historically waiting on queued BigQuery MERGE jobs. Check MERGE queue time:",
                "```sql",
                "SELECT TIMESTAMP_TRUNC(creation_time, HOUR) h, COUNT(*) jobs,",
                "  AVG(TIMESTAMP_DIFF(start_time, creation_time, MILLISECOND)) queue_ms",
                "FROM `region-us`.INFORMATION_SCHEMA.JOBS",
                "WHERE statement_type = 'MERGE' AND creation_time > TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)",
                "GROUP BY h ORDER BY h",
                "```",
                "See docs/adr/0010-bigquery-upsert-write-path.md.",
            ].join("\n"),
        },
    });

    new gcp.monitoring.AlertPolicy("cost-bigquery-bytes-billed", {
        displayName: "Cost: BigQuery bytes billed > 34 GiB/day",
        combiner: "OR",
        conditions: [{
            displayName: "On-demand bytes billed, rolling 24h",
            conditionThreshold: {
                filter: 'metric.type = "bigquery.googleapis.com/query/statement_scanned_bytes_billed" AND resource.type = "bigquery_project"',
                comparison: "COMPARISON_GT",
                thresholdValue: BIGQUERY_BILLED_BYTES_PER_DAY,
                duration: "0s",
                aggregations: [{
                    alignmentPeriod: ONE_DAY,
                    perSeriesAligner: "ALIGN_SUM",
                    crossSeriesReducer: "REDUCE_SUM",
                }],
            },
        }],
        notificationChannels: [notificationChannel],
        alertStrategy: { autoClose: "86400s" },
        documentation: {
            mimeType: "text/markdown",
            content: [
                "BigQuery billed more than the free-tier daily rate (1 TiB/mo ≈ 34 GiB/day).",
                "",
                "Every DML statement bills at least 10 MB per referenced table, so many small MERGEs add up.",
                "```sql",
                "SELECT user_email, statement_type, COUNT(*) jobs,",
                "  ROUND(SUM(total_bytes_billed) / POW(1024, 3), 1) gib",
                "FROM `region-us`.INFORMATION_SCHEMA.JOBS",
                "WHERE creation_time > TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)",
                "GROUP BY 1, 2 ORDER BY gib DESC",
                "```",
            ].join("\n"),
        },
    });

    // The export *configuration* is console-only (Billing -> Billing export).
    // It writes via a Google-managed SA that is granted on this dataset
    // automatically, so no service account or IAM is provisioned here.
    // Created by the console export setup before this stack ran, so adopt it
    // rather than create it. It holds the export tables: never delete contents.
    new gcp.bigquery.Dataset("billing-export", {
        datasetId: BILLING_DATASET_ID,
        location: BILLING_DATASET_LOCATION,
        deleteContentsOnDestroy: false,
    }, { import: `projects/${project}/datasets/${BILLING_DATASET_ID}`, protect: true });

    // BUDGET BOOTSTRAP (once, by a billing admin), then set
    // `pokedojo-infra:budgetEnabled: true`:
    //   gcloud services enable billingbudgets.googleapis.com --project <project>
    //   gcloud billing accounts add-iam-policy-binding <account> \
    //     --member=serviceAccount:github-deploy@<project>.iam.gserviceaccount.com \
    //     --role=roles/billing.costsManager
    // Without it `pulumi up` in CI fails with 403 on the budget.
    if (!budgetEnabled) {
        return { billingExportDatasetId: BILLING_DATASET_ID, budgetName: undefined };
    }

    const projectNumber = gcp.organizations.getProjectOutput({ projectId: project }).number;

    new gcp.billing.Budget("pokedojo-monthly-budget", {
        billingAccount: billingAccountId,
        displayName: BUDGET_DISPLAY_NAME,
        amount: { specifiedAmount: { units: String(MONTHLY_BUDGET_USD), currencyCode: "USD" } },
        // The API normalises to the project number; an ID would diff every run.
        budgetFilter: { projects: [pulumi.interpolate`projects/${projectNumber}`] },
        thresholdRules: [
            { thresholdPercent: 0.5, spendBasis: "CURRENT_SPEND" },
            { thresholdPercent: 0.9, spendBasis: "CURRENT_SPEND" },
            // Fires early in the month if the run rate projects past the cap.
            { thresholdPercent: 1.0, spendBasis: "FORECASTED_SPEND" },
        ],
        allUpdatesRule: {
            monitoringNotificationChannels: [notificationChannel],
        },
    });

    return { billingExportDatasetId: BILLING_DATASET_ID, budgetName: BUDGET_DISPLAY_NAME };
}
