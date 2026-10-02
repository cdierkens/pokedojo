import * as gcp from "@pulumi/gcp";

/**
 * Cost visibility.
 *
 * This module exists because ingest work was optimised for many commits without
 * anyone being able to check whether the bill actually came down. The project
 * had no budget and no usable billing export, so "did this help?" had no query
 * that could answer it. Treat a missing number here as the problem to fix, not
 * as good news.
 *
 * Two pieces:
 * - A budget with alert thresholds, so a regression is visible before the
 *   invoice rather than after. See KNOWN GAP below for the one console step
 *   needed to make the alert actually reach anyone.
 * - The service account and dataset that the Cloud Billing export writes into.
 *   NOTE: the export *configuration* is not a Pulumi resource — it is enabled
 *   once in the Cloud Console (Billing -> Export) or via the Billing API. This
 *   module provisions the destination and the permissions it needs.
 */

/**
 * Monthly ceiling. Steady-state for this project is ~$10/mo, so this is set
 * where a regression is unambiguously worth waking someone for, not at a round
 * number that would never fire.
 *
 * The reference point is the ~$335/mo ingest incident: the cost was 94% DML
 * job overhead, and nothing caught it. A $20 cap fails loudly long before a
 * return to that regime.
 */
const MONTHLY_BUDGET_USD = 20;

/**
 * Fraction-of-budget alert thresholds. At $20 these fire at $12, $16 and $20.
 *
 * The $12 tier deliberately sits just above the ~$10 baseline: it is the early
 * warning that catches drift while it is still cheap to diagnose, rather than
 * discovering it on the invoice. Raise it if normal spend proves noisier than
 * the signal is worth.
 */
const ALERT_THRESHOLDS = [0.6, 0.8, 1.0];

/** Must match the datasetId below, and the region set in the billing export config. */
const BILLING_DATASET_ID = "billing";
const BILLING_DATASET_LOCATION = "us-central1";

export interface BillingInfra {
    readonly billingExportDatasetId: string;
    readonly budgetName: string;
}

export function createBillingInfra(config: {
    readonly billingAccountId: string;
    readonly project: string;
}): BillingInfra {
    const { billingAccountId, project } = config;

    // --- Budget with alerts -------------------------------------------------

    // KNOWN GAP: the budget is created without a notification channel. The
    // @pulumi/gcp Budget resource does not expose `pubsubNotifications` or a
    // monitoring channel, so it cannot be wired to the alert email the way
    // infra/ingest-monitoring.ts does. Until someone attaches a channel in the
    // Cloud Console (Billing -> Budgets -> pokejo-monthly-budget -> Edit ->
    // Notifications), crossing a threshold records the alert but emails nobody.
    // That single console step is required for this to be more than a number
    // somebody has to remember to go and look at.
    new gcp.billing.Budget("pokedojo-monthly-budget", {
        billingAccount: billingAccountId,
        displayName: "PokeDojo monthly budget ($20 cap)",
        amount: { specifiedAmount: { units: String(MONTHLY_BUDGET_USD), currencyCode: "USD" } },
        budgetFilter: {
            // Projects without a filter attribute are billed to the account, so
            // filter explicitly to this project rather than every project that
            // happens to share the account.
            projects: [`projects/${project}`],
        },
        thresholdRules: ALERT_THRESHOLDS.map((fraction) => ({
            thresholdPercent: fraction,
            // CURRENT_SPEND alerts as soon as the threshold is crossed;
            // FORECASTED_SPEND waits until it predicts an overrun.
            spendBasis: "CURRENT_SPEND",
        })),
    });

    // --- Billing export destination ----------------------------------------

    // Must match the region configured in the Cloud Billing export settings.
    const billingExportDataset = new gcp.bigquery.Dataset("billing-export", {
        datasetId: BILLING_DATASET_ID,
        location: BILLING_DATASET_LOCATION,
        description: "Cloud Billing export. Populated by the billing export config, not by this stack.",
        deleteContentsOnDestroy: false,
    });

    const exportSa = new gcp.serviceaccount.Account("billing-export", {
        accountId: "pokedojo-billing-export",
        displayName: "PokeDojo billing export",
    });

    // The export writer needs read access to billing data at the ACCOUNT level,
    // not the project level. Without this the export silently produces nothing —
    // which is exactly the failure mode that left this project blind.
    new gcp.billing.AccountIamBinding("billing-export-data-viewer", {
        billingAccountId,
        role: "roles/billing.dataViewer",
        members: [exportSa.email.apply((e) => `serviceAccount:${e}`)],
    });

    new gcp.billing.AccountIamBinding("billing-export-cost-manager", {
        billingAccountId,
        role: "roles/costmanager",
        members: [exportSa.email.apply((e) => `serviceAccount:${e}`)],
    });

    new gcp.bigquery.DatasetIamMember("billing-export-jobuser", {
        datasetId: BILLING_DATASET_ID,
        role: "roles/bigquery.jobUser",
        member: exportSa.email.apply((e) => `serviceAccount:${e}`),
    });

    return {
        billingExportDatasetId: BILLING_DATASET_ID,
        budgetName: "PokeDojo monthly budget ($20 cap)",
    };
}