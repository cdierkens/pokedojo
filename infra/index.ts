import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";

import { createAnalytics } from "./analytics";
import { createCiCd } from "./cicd";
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

// --- CI/CD ---

const { deploySa, repository, wifProvider } = createCiCd({ githubRepo, project, region });

// --- Web ---

const { devService, prodService } = createWebServices({
    deploySaEmail: deploySa.email,
    project,
    region,
});

// --- Ingest ---

const { ingestService, ingestQueue } = createIngestInfra({
    deploySaEmail: deploySa.email,
    project,
    region,
});

// --- Analytics ---

const { dataset: analyticsDataset } = createAnalytics({ project, region });

// --- Ingest Monitoring ---

createIngestMonitoring({ project });

// --- Outputs ---

export const firestoreDbName = firestoreDb.name;
export const repositoryUrl = pulumi.interpolate`${region}-docker.pkg.dev/${project}/${repository.repositoryId}`;
export const devUrl = devService.uri;
export const prodUrl = prodService.uri;
export const wifProviderName = wifProvider.name;
export const deployServiceAccount = deploySa.email;
export const ingestServiceUrl = ingestService.uri;
export const ingestQueueName = ingestQueue.name;
export const analyticsDatasetId = analyticsDataset.datasetId;
