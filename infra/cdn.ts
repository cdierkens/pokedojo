import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/**
 * Card image origin: a public GCS bucket served directly from
 * `storage.googleapis.com`. GCS serves publicly-cached objects from Google's
 * edge automatically (honoring object Cache-Control), so no Cloud CDN / load
 * balancer is needed at this traffic level.
 *
 * Object keys follow `{tcgdexId}/{paddedLocalId}.jpg` (see
 * `packages/logic/src/card-image`). Media CDN was considered but is
 * allow-list-gated; Cloud CDN adds a ~$18/mo forwarding rule — both unnecessary
 * until egress justifies them.
 */
export function createImageCdn(args: { project: string }) {
    const { project } = args;

    const bucket = new gcp.storage.Bucket("card-images", {
        name: `${project}-card-images`,
        location: "US",
        uniformBucketLevelAccess: true,
    });

    // Public read so objects can be served directly from storage.googleapis.com.
    new gcp.storage.BucketIAMMember("card-images-public-read", {
        bucket: bucket.name,
        role: "roles/storage.objectViewer",
        member: "allUsers",
    });

    return {
        bucketName: bucket.name,
        publicBaseUrl: pulumi.interpolate`https://storage.googleapis.com/${bucket.name}`,
    };
}