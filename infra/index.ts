import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";

const config = new pulumi.Config();
const region = gcp.config.region || "us-central1";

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

const imageTag = "latest";
const imageUrl = pulumi.interpolate`${region}-docker.pkg.dev/${gcp.config.project}/${repository.repositoryId}/web:${imageTag}`;

// Cloud Run Service
const webService = new gcp.cloudrunv2.Service("pokedojo-web", {
    location: region,
    deletionProtection: false,
    template: {
        containers: [{
            image: imageUrl,
            envs: [
                { name: "GOOGLE_CLOUD_PROJECT", value: gcp.config.project },
                // Note: In production, you'd use a service account with minimal permissions
            ],
            ports: { containerPort: 8080 },
        }],
    },
});

// Allow unauthenticated access to the Cloud Run service
const noauth = new gcp.cloudrunv2.ServiceIamMember("pokedojo-web-noauth", {
    location: webService.location,
    name: webService.name,
    role: "roles/run.invoker",
    member: "allUsers",
});

export const firestoreDbName = firestoreDb.name;
export const repositoryUrl = pulumi.interpolate`${region}-docker.pkg.dev/${gcp.config.project}/${repository.repositoryId}`;
export const webUrl = webService.uri;
