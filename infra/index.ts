import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";

import { createAnalytics } from "./analytics";
import { createAuth } from "./auth";
import { createBillingInfra } from "./billing";
import { createCiCd } from "./cicd";
import { createImageCdn } from "./cdn";
import { createIngestInfra } from "./ingest";
import { createIngestMonitoring } from "./ingest-monitoring";
import { createWebServices } from "./web";

const region = gcp.config.region || "us-central1";
const project = gcp.config.project!;
const githubRepo = "cdierkens/pokedojo";

// --- Shared: Firestore ---

const firestoreDb = new gcp.firestore.Database("pokedojo-firestore", {
    name: "(default)",
    locationId: "us-east1",
    type: "FIRESTORE_NATIVE",
});

new gcp.firestore.Index("waitlist-email-index", {
    database: firestoreDb.name,
    collection: "users",
    fields: [
        { fieldPath: "email", order: "ASCENDING" },
        { fieldPath: "createdAt", order: "DESCENDING" },
    ],
});

new gcp.firestore.Index("standings-tournament-division-name-index", {
    database: firestoreDb.name,
    collection: "standings",
    fields: [
        { fieldPath: "tournamentId", order: "ASCENDING" },
        { fieldPath: "division", order: "ASCENDING" },
        { fieldPath: "name", order: "ASCENDING" },
    ],
});

new gcp.firestore.Index("standings-tournament-placing-index", {
    database: firestoreDb.name,
    collection: "standings",
    fields: [
        { fieldPath: "tournamentId", order: "ASCENDING" },
        { fieldPath: "placing", order: "ASCENDING" },
    ],
});

// Dojo: list Katas belonging to a Belt, ordered for progression.
// Query in packages/db/src/queries/dojo-firestore.ts::loadKatasByBelt:
//   collection('katas').where('environment','==',env).where('beltSlug','==',slug).orderBy('order')
new gcp.firestore.Index("katas-belt-order-index", {
    database: firestoreDb.name,
    collection: "katas",
    fields: [
        { fieldPath: "environment", order: "ASCENDING" },
        { fieldPath: "beltSlug", order: "ASCENDING" },
        { fieldPath: "order", order: "ASCENDING" },
    ],
});

// Dojo: list all Belts ordered by their sequence number.
// Query: loadBelts — collection('belts').where('environment','==',env).where('order','>',0).orderBy('order')
new gcp.firestore.Index("belts-order-index", {
    database: firestoreDb.name,
    collection: "belts",
    fields: [
        { fieldPath: "environment", order: "ASCENDING" },
        { fieldPath: "order", order: "ASCENDING" },
    ],
});

// Card Search quota documents expire 24h after write.
new gcp.firestore.Field("card-search-quota-ttl", {
    project,
    database: firestoreDb.name,
    collection: "cardSearchQuota",
    field: "expireAt",
    ttlConfig: {},
});

// Dojo: look up a single Belt by slug.
// Query: loadBelt(slug) — collection('belts').where('environment','==',env).where('slug','==',slug)
new gcp.firestore.Index("belts-slug-index", {
    database: firestoreDb.name,
    collection: "belts",
    fields: [
        { fieldPath: "environment", order: "ASCENDING" },
        { fieldPath: "slug", order: "ASCENDING" },
    ],
});

// Dojo: look up a single Kata by slug.
// Query: loadKata(slug) — collection('katas').where('environment','==',env).where('slug','==',slug)
new gcp.firestore.Index("katas-slug-index", {
    database: firestoreDb.name,
    collection: "katas",
    fields: [
        { fieldPath: "environment", order: "ASCENDING" },
        { fieldPath: "slug", order: "ASCENDING" },
    ],
});

// --- CI/CD ---

const { ciFirestoreSa, deploySa, firebaseRulesAdmin, repository, webRuntimeSa, wifProvider } = createCiCd({ githubRepo, project, region });

// --- GCS: card embeddings blob (dense search modality) ---

const embeddingsBucket = new gcp.storage.Bucket("card-embeddings", {
    name: `${project}-card-embeddings`,
    location: "US",
    uniformBucketLevelAccess: true,
});

// --- GCS: self-hosted card images (public bucket, direct object serving) ---

const { bucketName: cardImagesBucketName } = createImageCdn({ project });

// --- Web ---

const { devService, prodService } = createWebServices({
    webRuntimeSaEmail: webRuntimeSa.email,
    embeddingsBucketName: embeddingsBucket.name,
    project,
    region,
});

// --- Ingest ---

const { ingestService } = createIngestInfra({
    deploySaEmail: deploySa.email,
    embeddingsBucketName: embeddingsBucket.name,
    project,
    region,
});

// --- Analytics ---

const { dataset: analyticsDataset } = createAnalytics({ project, region });

// --- Ingest Monitoring ---

const { emailChannel } = createIngestMonitoring({ project });

// --- Cost Guardrails ---

const infraConfig = new pulumi.Config("pokedojo-infra");
const { billingExportDatasetId, budgetName } = createBillingInfra({
    billingAccountId: infraConfig.require("billingAccountId"),
    budgetEnabled: infraConfig.getBoolean("budgetEnabled") ?? false,
    notificationChannel: emailChannel.name,
    project,
});

// --- Auth (Firebase / Identity Platform) ---

const { webApp, webAppConfig } = createAuth({ devServiceUrl: devService.uri, firebaseRulesAdmin, project });

// --- Outputs ---

export const firestoreDbName = firestoreDb.name;
export const repositoryUrl = pulumi.interpolate`${region}-docker.pkg.dev/${project}/${repository.repositoryId}`;
export const devUrl = devService.uri;
export const prodUrl = prodService.uri;
export const wifProviderName = wifProvider.name;
export const deployServiceAccount = deploySa.email;
export const webRuntimeServiceAccount = webRuntimeSa.email;
export const ciFirestoreServiceAccount = ciFirestoreSa.email;
export const ingestServiceUrl = ingestService.uri;
export const analyticsDatasetId = analyticsDataset.datasetId;
export const billingDatasetId = billingExportDatasetId;
export const billingBudgetName = budgetName ?? "disabled (see infra/billing.ts BUDGET BOOTSTRAP)";
export const firebaseApiKey = webAppConfig.apply((c) => c.apiKey);
export const firebaseAppId = webApp.appId;
export const firebaseAuthDomain = webAppConfig.apply((c) => c.authDomain);
export const firebaseProjectId = project;
export const cardImagesBucket = cardImagesBucketName;
