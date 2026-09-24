import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/**
 * Web infrastructure: Cloud Run services for dev + prod.
 * MailerSend is used only by the CLI send script (not the web app).
 */
export function createWebServices(args: {
    deploySaEmail: pulumi.Output<string>;
    embeddingsBucketName: pulumi.Output<string>;
    project: string;
    region: string;
}) {
    const { deploySaEmail, embeddingsBucketName, project, region } = args;

    // Verified email that may view the identity-gated /showcase page. Set via
    // `pulumi config set showcaseOwnerEmail <email>`; unset → env omitted.
    const config = new pulumi.Config();
    const showcaseOwnerEmail = config.get("showcaseOwnerEmail");

    // --- Cloud Run Services ---

    function createCloudRunService(name: string, env: "dev" | "prod") {
        const service = new gcp.cloudrunv2.Service(name, {
            name,
            location: region,
            deletionProtection: false,
            template: {
                serviceAccount: deploySaEmail,
                containers: [{
                    image: "us-docker.pkg.dev/cloudrun/container/hello",
                    envs: [
                        { name: "GOOGLE_CLOUD_PROJECT", value: project },
                        { name: "FIRESTORE_DATABASE_ID", value: "(default)" },
                        { name: "POKEDOJO_ENV", value: env },
                        { name: "EMBEDDINGS_BUCKET", value: embeddingsBucketName },
                        ...(showcaseOwnerEmail !== undefined
                            ? [{ name: "SHOWCASE_OWNER_EMAIL", value: showcaseOwnerEmail }]
                            : []),
                    ],
                    ports: { containerPort: 8080 },
                }],
            },
        }, {
            ignoreChanges: ["template.containers[0].image"],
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

    // IAM: web service (runs as the deploy SA) reads the embeddings blob
    new gcp.storage.BucketIAMMember("web-sa-embeddings-read", {
        bucket: embeddingsBucketName,
        role: "roles/storage.objectViewer",
        member: pulumi.interpolate`serviceAccount:${deploySaEmail}`,
    });

    return { devService, prodService };
}
