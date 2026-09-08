import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/**
 * Card image CDN: a private GCS bucket fronted by Media CDN (no load balancer).
 * Object keys follow `{tcgdexId}/{paddedLocalId}.jpg` (see
 * `packages/logic/src/card-image`). The bucket stays private; Media CDN's fill
 * service account reads objects on cache miss.
 */
export function createImageCdn(args: { project: string }) {
    const { project } = args;

    // --- Private origin bucket ---
    const bucket = new gcp.storage.Bucket("card-images", {
        name: `${project}-card-images`,
        location: "US",
        uniformBucketLevelAccess: true,
    });

    // --- Media CDN origin → GCS bucket ---
    const origin = new gcp.networkservices.EdgeCacheOrigin("card-images-origin", {
        name: "card-images-origin",
        description: "PokeDojo card image origin (GCS)",
        originAddress: pulumi.interpolate`gs://${bucket.name}`,
        protocol: "HTTPS",
        port: 443,
    });

    // --- TLS: DNS authorization + Google-managed certificate for cdn.pokedojo.pro ---
    const dnsAuth = new gcp.certificatemanager.DnsAuthorization("card-images-dns-auth", {
        name: "card-images-dns-auth",
        description: "DNS authorization for cdn.pokedojo.pro card image CDN",
        domain: "cdn.pokedojo.pro",
    });

    const cert = new gcp.certificatemanager.Certificate("card-images-cert", {
        name: "card-images-cert",
        description: "Google-managed TLS certificate for cdn.pokedojo.pro",
        managed: {
            dnsAuthorizations: [dnsAuth.id],
        },
    });

    // --- Media CDN service (client-facing) ---
    const service = new gcp.networkservices.EdgeCacheService("card-images-service", {
        name: "card-images-service",
        description: "PokeDojo card images CDN",
        edgeSslCertificates: [cert.id],
        requireTls: true,
        routing: {
            hostRules: [{
                description: "card images host",
                hosts: ["cdn.pokedojo.pro"],
                pathMatcher: "images",
            }],
            pathMatchers: [{
                name: "images",
                routeRules: [{
                    priority: "1",
                    description: "serve all card image paths",
                    matchRules: [{ prefixMatch: "/" }],
                    origin: origin.name,
                    routeAction: {
                        cdnPolicy: {
                            cacheMode: "FORCE_CACHE_ALL",
                            defaultTtl: "86400s",
                            maxTtl: "31536000s",
                        },
                    },
                }],
            }],
        },
    });

    // --- Allow Media CDN fill SA to read the private bucket ---
    // The fill SA is `service-<PROJECT_NUMBER>@gcp-sa-mediaedgefill`, keyed off
    // the project NUMBER, not the project ID.
    const projectNumber = pulumi.output(
        gcp.organizations.getProject({ projectId: project }).then((p) => p.number),
    );
    new gcp.storage.BucketIAMMember("card-images-cdn-read", {
        bucket: bucket.name,
        role: "roles/storage.objectViewer",
        member: pulumi.interpolate`serviceAccount:service-${projectNumber}@gcp-sa-mediaedgefill.iam.gserviceaccount.com`,
    });

    return {
        bucketName: bucket.name,
        dnsCnameRecord: pulumi.interpolate`${dnsAuth.dnsResourceRecords[0].name} CNAME ${dnsAuth.dnsResourceRecords[0].data}`,
        ipv4Addresses: service.ipv4Addresses,
        ipv6Addresses: service.ipv6Addresses,
    };
}