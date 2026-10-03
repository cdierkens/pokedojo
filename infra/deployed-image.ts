import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/** Image a Cloud Run service is created with before CI deploys a real one. */
export const PLACEHOLDER_IMAGE = "us-docker.pkg.dev/cloudrun/container/hello";

/**
 * The image the service is running right now. CI deploys images out of band
 * (`gcloud run services update`), so Pulumi state never sees them. With
 * `ignoreChanges` on the image, any other template change re-sent the stale
 * image from state and rolled the service back. Sending the live image instead
 * keeps infra-only deploys from touching what is running.
 *
 * Falls back to the placeholder only when the service does not exist yet; any
 * other lookup failure fails the deploy rather than risk a rollback.
 */
export function deployedImage(args: { name: string; location: string; project: string }): pulumi.Output<string> {
    return pulumi.output(
        gcp.cloudrunv2.getService(args).then(
            (service) => {
                const image = service.templates[0]?.containers[0]?.image;
                if (!image) {
                    throw new Error(`Cloud Run service ${args.name} has no container image`);
                }
                return image;
            },
            (error: unknown) => {
                if (String(error).includes(`services/${args.name} not found`)) {
                    return PLACEHOLDER_IMAGE;
                }
                throw error;
            },
        ),
    );
}
