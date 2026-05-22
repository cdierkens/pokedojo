import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";

const config = new pulumi.Config();
const region = gcp.config.region || "us-central1";
const project = gcp.config.project!;
const githubRepo = "cdierkens/pokedojo";

// Firestore Database (Scale-to-Zero / Free Tier)
// Note: Google Cloud projects can have multiple Firestore databases, 
// but the 'default' one is often used for the Free Tier.
const firestoreDb = new gcp.firestore.Database("pokedojo-firestore", {
    name: "(default)", // The default database for the project
    locationId: "us-east1", // Firestore locations use different identifiers (e.g. us-east1)
    type: "FIRESTORE_NATIVE",
});

// Firestore Indexes (Optional for basic waitlist, but good to have)
const waitlistIndex = new gcp.firestore.Index("waitlist-email-index", {
    database: firestoreDb.name,
    collection: "users",
    fields: [
        { fieldPath: "email", order: "ASCENDING" },
        { fieldPath: "createdAt", order: "DESCENDING" },
    ],
});

// Artifact Registry for Docker images
const repository = new gcp.artifactregistry.Repository("pokedojo-repo", {
    location: region,
    repositoryId: "pokedojo",
    format: "DOCKER",
});

// --- Workload Identity Federation (GitHub Actions → GCP) ---

const wifPool = new gcp.iam.WorkloadIdentityPool("github-pool", {
    workloadIdentityPoolId: "github",
    displayName: "GitHub Actions",
    description: "WIF pool for GitHub Actions CI/CD",
});

const wifProvider = new gcp.iam.WorkloadIdentityPoolProvider("github-provider", {
    workloadIdentityPoolId: wifPool.workloadIdentityPoolId,
    workloadIdentityPoolProviderId: "github-actions",
    displayName: "GitHub Actions OIDC",
    attributeMapping: {
        "google.subject": "assertion.sub",
        "attribute.repository": "assertion.repository",
    },
    attributeCondition:
        'attribute.repository == "cdierkens/pokedojo"',
    oidc: {
        issuerUri: "https://token.actions.githubusercontent.com",
    },
});

// Service account for GitHub Actions deploys
const deploySa = new gcp.serviceaccount.Account("github-deploy-sa", {
    accountId: "github-deploy",
    displayName: "GitHub Actions Deploy",
});

// IAM: deploy SA can manage Cloud Run
new gcp.projects.IAMMember("deploy-sa-run-admin", {
    project,
    role: "roles/run.admin",
    member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
});

// IAM: deploy SA can push to Artifact Registry
new gcp.projects.IAMMember("deploy-sa-ar-writer", {
    project,
    role: "roles/artifactregistry.writer",
    member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
});

// IAM: deploy SA can act as itself (needed for Cloud Run deploy)
new gcp.projects.IAMMember("deploy-sa-act-as", {
    project,
    role: "roles/iam.serviceAccountUser",
    member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
});

// IAM: allow GitHub Actions to impersonate the deploy SA via WIF
new gcp.serviceaccount.IAMMember("deploy-sa-wif-binding", {
    serviceAccountId: deploySa.name,
    role: "roles/iam.workloadIdentityUser",
    member: pulumi.interpolate`principalSet://iam.googleapis.com/${wifPool.name}/attribute.repository/${githubRepo}`,
});

// --- Cloud Run Services (dev + prod) ---

function createCloudRunService(name: string, env: "dev" | "prod") {
    const service = new gcp.cloudrunv2.Service(name, {
        name,
        location: region,
        deletionProtection: false,
        template: {
            serviceAccount: deploySa.email,
            containers: [{
                image: "us-docker.pkg.dev/cloudrun/container/hello",
                envs: [
                    { name: "GOOGLE_CLOUD_PROJECT", value: project },
                    { name: "FIRESTORE_DATABASE_ID", value: "(default)" },
                    { name: "POKEDOJO_ENV", value: env },
                ],
                ports: { containerPort: 8080 },
            }],
        },
    });

    new gcp.cloudrunv2.ServiceIamMember(`${name}-noauth`, {
        location: service.location,
        name: service.name,
        role: "roles/run.invoker",
        member: "allUsers",
    });

    return service;
}

const devService = createCloudRunService("pokedojo-web-dev", "dev");
const prodService = createCloudRunService("pokedojo-web-prod", "prod");

// --- Outputs ---

export const firestoreDbName = firestoreDb.name;
export const repositoryUrl = pulumi.interpolate`${region}-docker.pkg.dev/${project}/${repository.repositoryId}`;
export const devUrl = devService.uri;
export const prodUrl = prodService.uri;
export const wifProviderName = wifProvider.name;
export const deployServiceAccount = deploySa.email;
