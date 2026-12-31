import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";
import { deployedImage } from "./deployed-image";

/**
 * Web infrastructure: Cloud Run services for dev + prod.
 * MailerSend is used only by the CLI send script (not the web app).
 */
export function createWebServices(args: {
    deploySaEmail: pulumi.Output<string>;
    webRuntimeSaEmail: pulumi.Output<string>;
    embeddingsBucketName: pulumi.Output<string>;
    project: string;
    region: string;
}) {
    const { deploySaEmail, webRuntimeSaEmail, embeddingsBucketName, project, region } = args;

    // Verified email that may view the identity-gated /showcase page. Set via
    // `pulumi config set showcaseOwnerEmail <email>`; unset → env omitted.
    const config = new pulumi.Config();
    const showcaseOwnerEmail = config.get("showcaseOwnerEmail");
    // Shared HMAC secret for newsletter unsubscribe links. Required before
    // deploying or sending: set via `pulumi config set --secret newsletterUnsubscribeSecret <value>`.
    const newsletterUnsubscribeSecret = config.requireSecret("newsletterUnsubscribeSecret");

    // --- Cloud Run Services ---

    function createCloudRunService(name: string, env: "dev" | "prod") {
        const service = new gcp.cloudrunv2.Service(name, {
            name,
            location: region,
            deletionProtection: false,
            template: {
                serviceAccount: deploySaEmail,
                containers: [{
                    image: deployedImage({ name, location: region, project }),
                    envs: [
                        { name: "GOOGLE_CLOUD_PROJECT", value: project },
                        { name: "FIRESTORE_DATABASE_ID", value: "(default)" },
                        { name: "POKEDOJO_ENV", value: env },
                        { name: "EMBEDDINGS_BUCKET", value: embeddingsBucketName },
                        { name: "NEWSLETTER_UNSUBSCRIBE_SECRET", value: newsletterUnsubscribeSecret },
                        ...(showcaseOwnerEmail !== undefined
                            ? [{ name: "SHOWCASE_OWNER_EMAIL", value: showcaseOwnerEmail }]
                            : []),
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

    // Phase A: keep the deploy-SA binding while granting the new runtime SA
    // access; Phase C removes the old binding after runtime cutover.
    new gcp.storage.BucketIAMMember("web-sa-embeddings-read", {
        bucket: embeddingsBucketName,
        role: "roles/storage.objectViewer",
        member: pulumi.interpolate`serviceAccount:${deploySaEmail}`,
    });

    new gcp.storage.BucketIAMMember("web-runtime-embeddings-read", {
        bucket: embeddingsBucketName,
        role: "roles/storage.objectViewer",
        member: pulumi.interpolate`serviceAccount:${webRuntimeSaEmail}`,
    });

    return { devService, prodService };
}
