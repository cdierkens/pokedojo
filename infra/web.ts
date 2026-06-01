import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/**
 * Web infrastructure: Cloud Run services for dev + prod,
 * plus Secret Manager secrets for email provider.
 */
export function createWebServices(args: {
    deploySaEmail: pulumi.Output<string>;
    project: string;
    region: string;
}) {
    const { deploySaEmail, project, region } = args;

    // --- Secret Manager: MailerSend + Admin ---

    const mailersendApiKey = new gcp.secretmanager.Secret("mailersend-api-key", {
        secretId: "mailersend-api-key",
        replication: { auto: {} },
    });

    new gcp.secretmanager.SecretVersion("mailersend-api-key-v1", {
        secret: mailersendApiKey.id,
        secretData: new pulumi.Config("pokedojo-infra").requireSecret("mailersendApiKey"),
    });

    const adminSecret = new gcp.secretmanager.Secret("admin-secret", {
        secretId: "admin-secret",
        replication: { auto: {} },
    });

    new gcp.secretmanager.SecretVersion("admin-secret-v1", {
        secret: adminSecret.id,
        secretData: new pulumi.Config("pokedojo-infra").requireSecret("adminSecret"),
    });

    // Grant the deploy SA access to read secrets
    new gcp.secretmanager.SecretIamMember("mailersend-api-key-access", {
        secretId: mailersendApiKey.secretId,
        role: "roles/secretmanager.secretAccessor",
        member: pulumi.interpolate`serviceAccount:${deploySaEmail}`,
    });

    new gcp.secretmanager.SecretIamMember("admin-secret-access", {
        secretId: adminSecret.secretId,
        role: "roles/secretmanager.secretAccessor",
        member: pulumi.interpolate`serviceAccount:${deploySaEmail}`,
    });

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
                        { name: "MAILERSEND_FROM_EMAIL", value: "newsletter@mail.pokedojo.pro" },
                        {
                            name: "MAILERSEND_API_KEY",
                            valueSource: {
                                secretKeyRef: {
                                    secret: mailersendApiKey.secretId,
                                    version: "latest",
                                },
                            },
                        },
                        {
                            name: "ADMIN_SECRET",
                            valueSource: {
                                secretKeyRef: {
                                    secret: adminSecret.secretId,
                                    version: "latest",
                                },
                            },
                        },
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

    return { devService, prodService };
}
