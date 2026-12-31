import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";

/**
 * CI/CD infrastructure: WIF, deploy service account, Artifact Registry.
 * Shared by all capabilities (web, ingest, etc.)
 */
export function createCiCd(args: {
    githubRepo: string;
    project: string;
    region: string;
}) {
    const { githubRepo, project, region } = args;

    // Artifact Registry for Docker images. Every merge to main pushes a ~440 MB
    // ingest and ~140 MB web image; with no cleanup that reached ~94 GB.
    // KEEP rules take precedence over DELETE. Updating them needs
    // deploy-sa-ar-admin, granted in an earlier deploy.
    const repository = new gcp.artifactregistry.Repository("pokedojo-repo", {
        location: region,
        repositoryId: "pokedojo",
        format: "DOCKER",
        cleanupPolicyDryRun: false,
        cleanupPolicies: [
            {
                id: "delete-older-than-1d",
                action: "DELETE",
                condition: { tagState: "ANY", olderThan: "86400s" },
            },
            {
                // Rollback window for SHA-tagged ingest and web-dev deploys.
                id: "keep-5-most-recent",
                action: "KEEP",
                mostRecentVersions: { keepCount: 5 },
            },
            {
                // web-prod runs a release tag that can be far older than 5 deploys.
                id: "keep-release-tags",
                action: "KEEP",
                condition: { tagState: "TAGGED", tagPrefixes: ["v"] },
            },
        ],
    });

    // Service account for GitHub Actions deploys
    const deploySa = new gcp.serviceaccount.Account("github-deploy-sa", {
        accountId: "github-deploy",
        displayName: "GitHub Actions Deploy",
    });

    // Phase A: grant these one deploy ahead of Phase B, which updates the WIF
    // provider and creates the custom session-cookie role. IAM propagation needs
    // a separate apply; do not rely on same-apply grants.
    const deploySaWorkloadIdentityAdmin = new gcp.projects.IAMMember("deploy-sa-workload-identity-admin", {
        project,
        role: "roles/iam.workloadIdentityPoolAdmin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    const deploySaRoleAdmin = new gcp.projects.IAMMember("deploy-sa-role-admin", {
        project,
        role: "roles/iam.roleAdmin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // --- Workload Identity Federation (GitHub Actions → GCP) ---

    const wifPool = new gcp.iam.WorkloadIdentityPool("github-pool", {
        workloadIdentityPoolId: "github",
        displayName: "GitHub Actions",
        description: "WIF pool for GitHub Actions CI/CD",
    });

    // Phase B: tighten WIF after the Phase A IAM grants have propagated.
    const wifProvider = new gcp.iam.WorkloadIdentityPoolProvider("github-provider", {
        workloadIdentityPoolId: wifPool.workloadIdentityPoolId,
        workloadIdentityPoolProviderId: "github-actions",
        displayName: "GitHub Actions OIDC",
        attributeMapping: {
            "google.subject": "assertion.sub",
            "attribute.repository": "assertion.repository",
            "attribute.ref": "assertion.ref",
            "attribute.ref_type": "assertion.ref_type",
            "attribute.event_name": "assertion.event_name",
            "attribute.environment": "assertion.environment",
        },
        attributeCondition:
            `attribute.repository == "${githubRepo}" && (` +
            `(attribute.event_name == "push" && attribute.ref == "refs/heads/main") || ` +
            `(attribute.event_name == "push" && attribute.ref_type == "tag" && attribute.ref.startsWith("refs/tags/v") && attribute.environment == "production") || ` +
            `(attribute.event_name == "workflow_dispatch" && attribute.ref == "refs/heads/main"))`,
        oidc: {
            issuerUri: "https://token.actions.githubusercontent.com",
        },
    }, { dependsOn: [deploySaWorkloadIdentityAdmin] });

    // Phase A: dedicated least-privilege runtime identity. Cloud Run services
    // stay on github-deploy until Phase C, after all runtime roles and bindings
    // have propagated.
    const webRuntimeSa = new gcp.serviceaccount.Account("web-runtime-sa", {
        accountId: "web-runtime",
        displayName: "Web Runtime",
    });

    // Phase B: custom role is created after the Phase A roleAdmin grant propagates.
    const webSessionCookieRole = new gcp.projects.IAMCustomRole("web-session-cookie-role", {
        project,
        roleId: "pokedojoWebSession",
        title: "PokeDojo Web Session Cookie",
        permissions: ["firebaseauth.users.createSession"],
    }, { dependsOn: [deploySaRoleAdmin] });

    new gcp.projects.IAMMember("web-runtime-datastore-user", {
        project,
        role: "roles/datastore.user",
        member: pulumi.interpolate`serviceAccount:${webRuntimeSa.email}`,
    });

    new gcp.projects.IAMMember("web-runtime-aiplatform-user", {
        project,
        role: "roles/aiplatform.user",
        member: pulumi.interpolate`serviceAccount:${webRuntimeSa.email}`,
    });

    new gcp.projects.IAMMember("web-runtime-cloudtrace-agent", {
        project,
        role: "roles/cloudtrace.agent",
        member: pulumi.interpolate`serviceAccount:${webRuntimeSa.email}`,
    });

    new gcp.projects.IAMMember("web-runtime-session-cookie", {
        project,
        role: webSessionCookieRole.name,
        member: pulumi.interpolate`serviceAccount:${webRuntimeSa.email}`,
    });

    // Phase A: dedicated least-privilege CI Firestore identity. Key material is
    // created and rotated by an operator, never stored in Pulumi state.
    const ciFirestoreSa = new gcp.serviceaccount.Account("github-ci-firestore-sa", {
        accountId: "github-ci-firestore",
        displayName: "GitHub CI Firestore",
    });

    new gcp.projects.IAMMember("ci-firestore-datastore-user", {
        project,
        role: "roles/datastore.user",
        member: pulumi.interpolate`serviceAccount:${ciFirestoreSa.email}`,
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

    // IAM: deploy SA can update repository config (cleanup policies).
    // Granted one deploy ahead of the policies: IAM takes minutes to propagate.
    new gcp.projects.IAMMember("deploy-sa-ar-admin", {
        project,
        role: "roles/artifactregistry.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can act as itself and runtime service accounts (project-level
    // role covers Cloud Run deploy actAs; no per-SA duplicate binding).
    new gcp.projects.IAMMember("deploy-sa-act-as", {
        project,
        role: "roles/iam.serviceAccountUser",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // --- Additional roles for Pulumi-managed infra ---

    // IAM: deploy SA can manage Cloud Scheduler jobs
    new gcp.projects.IAMMember("deploy-sa-scheduler-admin", {
        project,
        role: "roles/cloudscheduler.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can enable required services (needed for Cloud Scheduler API)
    new gcp.projects.IAMMember("deploy-sa-service-usage", {
        project,
        role: "roles/serviceusage.serviceUsageConsumer",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can manage Cloud Tasks queues
    new gcp.projects.IAMMember("deploy-sa-tasks-admin", {
        project,
        role: "roles/cloudtasks.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can manage BigQuery datasets/tables
    new gcp.projects.IAMMember("deploy-sa-bigquery-admin", {
        project,
        role: "roles/bigquery.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can manage Firestore (indexes, databases)
    new gcp.projects.IAMMember("deploy-sa-datastore-owner", {
        project,
        role: "roles/datastore.owner",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can manage log-based metrics
    new gcp.projects.IAMMember("deploy-sa-logging-admin", {
        project,
        role: "roles/logging.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can manage Identity Platform config (authorizedDomains,
    // sign-in providers) — infra/auth.ts's Config and DefaultSupportedIdpConfig
    // resources need this beyond the read-only roles/firebase.viewer.
    new gcp.projects.IAMMember("deploy-sa-firebaseauth-admin", {
        project,
        role: "roles/firebaseauth.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can publish Firestore security rules (infra/auth.ts
    // Ruleset + Release).
    const firebaseRulesAdmin = new gcp.projects.IAMMember("deploy-sa-firebaserules-admin", {
        project,
        role: "roles/firebaserules.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can manage monitoring dashboards and alert policies
    new gcp.projects.IAMMember("deploy-sa-monitoring-admin", {
        project,
        role: "roles/monitoring.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can manage service accounts and IAM bindings
    new gcp.projects.IAMMember("deploy-sa-iam-admin", {
        project,
        role: "roles/iam.serviceAccountAdmin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can set IAM policies on resources
    new gcp.projects.IAMMember("deploy-sa-project-iam-admin", {
        project,
        role: "roles/resourcemanager.projectIamAdmin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can read/write Pulumi state in GCS bucket
    new gcp.storage.BucketIAMMember("deploy-sa-pulumi-state", {
        bucket: `pokedojo-pulumi-state-${project}`,
        role: "roles/storage.objectAdmin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: deploy SA can create/manage GCS buckets (e.g. card-embeddings)
    new gcp.projects.IAMMember("deploy-sa-storage-admin", {
        project,
        role: "roles/storage.admin",
        member: pulumi.interpolate`serviceAccount:${deploySa.email}`,
    });

    // IAM: allow GitHub Actions to impersonate the deploy SA via WIF
    new gcp.serviceaccount.IAMMember("deploy-sa-wif-binding", {
        serviceAccountId: deploySa.name,
        role: "roles/iam.workloadIdentityUser",
        member: pulumi.interpolate`principalSet://iam.googleapis.com/${wifPool.name}/attribute.repository/${githubRepo}`,
    });

    return {
        ciFirestoreSa,
        deploySa,
        firebaseRulesAdmin,
        repository,
        webRuntimeSa,
        wifPool,
        wifProvider,
    };
}
