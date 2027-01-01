import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";
import { deployedImage } from "./deployed-image";

/**
 * Ingest infrastructure: Cloud Run ingest service, Cloud Tasks queue, ingest SA.
 */
export function createIngestInfra(args: {
    deploySaEmail: pulumi.Output<string>;
    embeddingsBucketName: pulumi.Output<string>;
    project: string;
    region: string;
}) {
    const { deploySaEmail, embeddingsBucketName, project, region } = args;
    const config = new pulumi.Config();

    // Look up project number for deterministic Cloud Run URL
    const projectInfo = gcp.organizations.getProjectOutput({ projectId: project });
    const serviceUrl = pulumi.interpolate`https://pokedojo-ingest-${projectInfo.number}.${region}.run.app`;

    // Service account for the ingest worker
    const ingestSa = new gcp.serviceaccount.Account("ingest-worker-sa", {
        accountId: "ingest-worker",
        displayName: "Ingest Worker",
    });

    // IAM: ingest SA can read/write Firestore
    new gcp.projects.IAMMember("ingest-sa-datastore-user", {
        project,
        role: "roles/datastore.user",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // IAM: ingest SA can invoke Cloud Run (for task callbacks)
    new gcp.projects.IAMMember("ingest-sa-run-invoker", {
        project,
        role: "roles/run.invoker",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // Cloud Tasks queue — the rate limiter
    // --- Per-upstream-website queues ---
    // Each upstream website gets its own queue so rate limiting for one source
    // doesn't starve others. Concurrency/rate tuned per website.

    const queueTcgdex = new gcp.cloudtasks.Queue("pokedojo-ingest-tcgdex", {
        name: "pokedojo-ingest-tcgdex",
        location: region,
        rateLimits: {
            // tcgdex is a free community API — 3/sec is a polite backfill rate
            // that finishes a 20k-card full sync in ~2h, and is well under any
            // implicit fair-use threshold. Daily incrementals only touch new
            // sets (~250 cards) so this ceiling is rarely relevant.
            maxDispatchesPerSecond: 3,
            maxConcurrentDispatches: 6,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    const queueLimitless = new gcp.cloudtasks.Queue("pokedojo-ingest-limitless", {
        name: "pokedojo-ingest-limitless",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 2,
            // Decklist work units take 30–120s each (Limitless fetch + BQ merge +
            // Firestore transaction), so concurrency — not dispatch rate — is the
            // bottleneck. 20 concurrent (vs 3) drains a 12k-unit run ~6× faster,
            // while staying polite to Limitless. Service headroom: maxScale 5.
            maxConcurrentDispatches: 20,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    const queueYoutube = new gcp.cloudtasks.Queue("pokedojo-ingest-youtube", {
        name: "pokedojo-ingest-youtube",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 2,
            maxConcurrentDispatches: 3,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    const queuePokebeach = new gcp.cloudtasks.Queue("pokedojo-ingest-pokebeach", {
        name: "pokedojo-ingest-pokebeach",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 1,
            maxConcurrentDispatches: 2,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    const queuePokegym = new gcp.cloudtasks.Queue("pokedojo-ingest-pokegym", {
        name: "pokedojo-ingest-pokegym",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 1,
            maxConcurrentDispatches: 2,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    const queueReddit = new gcp.cloudtasks.Queue("pokedojo-ingest-reddit", {
        name: "pokedojo-ingest-reddit",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 1,
            maxConcurrentDispatches: 2,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    const queueBrowser = new gcp.cloudtasks.Queue("pokedojo-ingest-browser", {
        name: "pokedojo-ingest-browser",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 1,
            maxConcurrentDispatches: 2,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    const queueRss = new gcp.cloudtasks.Queue("pokedojo-ingest-rss", {
        name: "pokedojo-ingest-rss",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 1,
            maxConcurrentDispatches: 2,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });

    // --- GCS: browser context storage for WAF-protected sites ---

    const contextBucket = new gcp.storage.Bucket("browser-contexts", {
        name: `${project}-browser-contexts`,
        location: "US",
        uniformBucketLevelAccess: true,
        lifecycleRules: [{
            action: { type: "Delete" },
            condition: { age: 90 }, // contexts older than 90 days are stale
        }],
    });

    // IAM: ingest SA can read/write context files
    new gcp.storage.BucketIAMMember("ingest-sa-context-access", {
        bucket: contextBucket.name,
        role: "roles/storage.objectUser",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // IAM: ingest SA writes/rewrites the embeddings blob
    new gcp.storage.BucketIAMMember("ingest-sa-embeddings-access", {
        bucket: embeddingsBucketName,
        role: "roles/storage.objectUser",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // Cloud Run service for ingest workers
    const ingestService = new gcp.cloudrunv2.Service("pokedojo-ingest", {
        name: "pokedojo-ingest",
        location: region,
        deletionProtection: false,
        ingress: "INGRESS_TRAFFIC_ALL",
        template: {
            serviceAccount: ingestSa.email,
            containers: [{
                image: deployedImage({ name: "pokedojo-ingest", location: region, project }),
                envs: [
                    { name: "GOOGLE_CLOUD_PROJECT", value: project },
                    { name: "FIRESTORE_DATABASE_ID", value: "(default)" },
                    { name: "QUEUE_TCGDEX", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queueTcgdex.name}` },
                    { name: "QUEUE_LIMITLESS", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queueLimitless.name}` },
                    { name: "QUEUE_YOUTUBE", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queueYoutube.name}` },
                    { name: "QUEUE_POKEBEACH", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queuePokebeach.name}` },
                    { name: "QUEUE_POKEGYM", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queuePokegym.name}` },
                    { name: "QUEUE_REDDIT", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queueReddit.name}` },
                    { name: "QUEUE_BROWSER", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queueBrowser.name}` },
                    { name: "QUEUE_RSS", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queueRss.name}` },
                    { name: "INGEST_SERVICE_URL", valueSource: undefined, value: serviceUrl },
                    { name: "INGEST_SERVICE_ACCOUNT_EMAIL", valueSource: undefined, value: ingestSa.email },
                    { name: "YOUTUBE_API_KEY", value: config.requireSecret("youtubeApiKey") },
                    { name: "MAILERSEND_API_KEY", value: config.requireSecret("mailerSendApiKey") },
                    { name: "MAILERSEND_FROM_EMAIL", value: config.requireSecret("mailerSendFromEmail") },
                    { name: "NEWSLETTER_APPROVAL_EMAIL", value: config.requireSecret("alertEmail") },
                    { name: "BROWSER_CONTEXT_BUCKET", valueSource: undefined, value: pulumi.interpolate`${contextBucket.name}` },
                    { name: "EMBEDDINGS_BUCKET", valueSource: undefined, value: embeddingsBucketName },
                ],
                ports: { containerPort: 8080 },
                resources: {
                    limits: { cpu: "2", memory: "4Gi" },
                    cpuIdle: true,
                },
            }],
            scaling: {
                minInstanceCount: 0,
                maxInstanceCount: 5,
            },
            // Weekly LLM pipelines (newsletter, archetype profiler) run longer
            // than the 300s default; 900s leaves room for transient retries.
            timeout: "900s",
        },
        // Service-level cap. Cloud Run enforces the lower of this and the
        // template's maxInstanceCount; an out-of-band gcloud deploy left this
        // at 20, so pin it to the same bound.
        scaling: {
            maxInstanceCount: 5,
        },
    });

    // IAM: deploy SA can deploy to this service
    new gcp.cloudrunv2.ServiceIamMember("ingest-deploy-access", {
        location: ingestService.location,
        name: ingestService.name,
        role: "roles/run.admin",
        member: pulumi.interpolate`serviceAccount:${deploySaEmail}`,
    });

    // IAM: deploy SA can invoke the service (for smoke tests)
    new gcp.cloudrunv2.ServiceIamMember("ingest-deploy-invoker", {
        location: ingestService.location,
        name: ingestService.name,
        role: "roles/run.invoker",
        member: pulumi.interpolate`serviceAccount:${deploySaEmail}`,
    });

    // IAM: ingest-worker SA can invoke itself (for Cloud Tasks OIDC dispatch)
    new gcp.cloudrunv2.ServiceIamMember("ingest-worker-invoker", {
        location: ingestService.location,
        name: ingestService.name,
        role: "roles/run.invoker",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // IAM: ingest SA can create Cloud Tasks
    new gcp.projects.IAMMember("ingest-sa-tasks-enqueuer", {
        project,
        role: "roles/cloudtasks.enqueuer",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // IAM: deploy SA can actAs ingest-worker (required for Cloud Run deploy)
    new gcp.serviceaccount.IAMMember("deploy-sa-actas-ingest", {
        serviceAccountId: ingestSa.name,
        role: "roles/iam.serviceAccountUser",
        member: pulumi.interpolate`serviceAccount:${deploySaEmail}`,
    });

    // IAM: ingest-worker can actAs itself (required for Cloud Tasks OIDC token)
    new gcp.serviceaccount.IAMMember("ingest-sa-actas-self", {
        serviceAccountId: ingestSa.name,
        role: "roles/iam.serviceAccountUser",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // --- Firestore: composite indexes for run queries ---

    new gcp.firestore.Index("ingest-runs-source-status-started", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        fields: [
            { fieldPath: "source", order: "ASCENDING" },
            { fieldPath: "status", order: "ASCENDING" },
            { fieldPath: "startedAt", order: "DESCENDING" },
        ],
    });

    new gcp.firestore.Index("ingest-runs-source-status", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        fields: [
            { fieldPath: "source", order: "ASCENDING" },
            { fieldPath: "status", order: "ASCENDING" },
        ],
    });

    new gcp.firestore.Index("ingest-runs-source-started", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        fields: [
            { fieldPath: "source", order: "ASCENDING" },
            { fieldPath: "startedAt", order: "DESCENDING" },
        ],
    });

    // Used by stale-unit-sweeper: status == "failed" AND completedAt >= cutoff
    new gcp.firestore.Index("ingest-runs-status-completed", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        fields: [
            { fieldPath: "status", order: "ASCENDING" },
            { fieldPath: "completedAt", order: "ASCENDING" },
        ],
    });

    // Exempt bloated array fields from single-field auto-indexing.
    // These fields grow to thousands of entries per run (succeededIds can hit
    // 19k+, errors hundreds) and blow past Firestore's 40k index-entries-per-
    // document limit, blocking composite index builds. They are only ever
    // read/written — never queried by array-contains.
    new gcp.firestore.Field("ingest-runs-succeededIds-noindex", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        field: "succeededIds",
        indexConfig: { indexes: [] },
    });

    new gcp.firestore.Field("ingest-runs-errors-noindex", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        field: "errors",
        indexConfig: { indexes: [] },
    });

    // --- BigQuery: raw ingest data store ---

    const ingestDataset = new gcp.bigquery.Dataset("pokedojo-ingest", {
        datasetId: "pokedojo_ingest",
        location: "US",
        description: "Raw ingested content for the PokeDojo data platform",
        project,
    });

    const rawItemsTable = new gcp.bigquery.Table("raw-items", {
        datasetId: ingestDataset.datasetId,
        tableId: "raw_items",
        project,
        timePartitioning: {
            type: "DAY",
            field: "ingested_at",
        },
        clusterings: ["source", "category"],
        deletionProtection: false,
        schema: JSON.stringify([
            // row_id is run-stable ({source}:{source_item_id}), never run-scoped. The description below is stale but left
            // as-is: the live table is all NULLABLE, so any schema update here would fail on NULLABLE -> REQUIRED.
            { name: "row_id", type: "STRING", mode: "REQUIRED", description: "Unique observation ID: {source}:{source_item_id}:{run_id}" },
            { name: "source_item_id", type: "STRING", mode: "REQUIRED", description: "Native ID from source platform" },
            { name: "content_hash", type: "STRING", mode: "REQUIRED", description: "SHA-256 of semantic content fields" },
            { name: "run_id", type: "STRING", mode: "REQUIRED", description: "Pipeline execution ID" },
            { name: "source", type: "STRING", mode: "REQUIRED", description: "Adapter name (reddit, youtube, tcgdex, etc.)" },
            { name: "category", type: "STRING", mode: "REQUIRED", description: "Content category (community, core, news, etc.)" },
            { name: "title", type: "STRING", mode: "REQUIRED", description: "Human-readable title" },
            { name: "published_at", type: "TIMESTAMP", mode: "NULLABLE", description: "Publication date (null if unknown)" },
            { name: "ingested_at", type: "TIMESTAMP", mode: "REQUIRED", description: "When this row was written" },
            { name: "tags", type: "STRING", mode: "REPEATED", description: "Content tags" },
            { name: "content_type", type: "STRING", mode: "NULLABLE", description: "Semantic type: card, deck_list, tournament_result, article, transcript" },
            { name: "metadata", type: "JSON", mode: "NULLABLE", description: "Source-specific data (URLs, engagement, card payload, etc.)" },
        ]),
    });

    // IAM: ingest SA can write to BigQuery
    new gcp.projects.IAMMember("ingest-sa-bigquery-editor", {
        project,
        role: "roles/bigquery.dataEditor",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // IAM: ingest SA can run BigQuery jobs
    new gcp.projects.IAMMember("ingest-sa-bigquery-jobuser", {
        project,
        role: "roles/bigquery.jobUser",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // IAM: ingest SA can call Vertex AI (Gemini) for LLM pipeline passes
    new gcp.projects.IAMMember("ingest-sa-aiplatform-user", {
        project,
        role: "roles/aiplatform.user",
        member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
    });

    // --- Cloud Scheduler: daily card sync check ---

    new gcp.cloudscheduler.Job("card-sync-daily", {
        name: "pokedojo-card-sync-daily",
        description: "Daily TCGdex card sync — ETag check means zero cost when no changes",
        schedule: "0 8 * * *", // 8am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "tcgdex", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    // --- Cloud Scheduler: card projection (Firestore read model) ---

    new gcp.cloudscheduler.Job("card-normalizer-daily", {
        name: "pokedojo-card-normalizer-daily",
        description: "Daily card-normalizer transform — projects tcgdex BQ rows into Firestore cards/sets (30min after card sync)",
        schedule: "30 8 * * *", // 8:30am UTC daily (after card sync completes)
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/transform/card-normalizer`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({})).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 3,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 2,
        },
    });

    // --- Cloud Scheduler: card-function indexer (classify + embed new legal cards) ---

    new gcp.cloudscheduler.Job("card-function-indexer-daily", {
        name: "pokedojo-card-function-indexer-daily",
        description: "Daily incremental card-function indexer — classifies and embeds newly legal Standard cards (after card-normalizer)",
        schedule: "0 9 * * *", // 9:00am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/transform/card-function-indexer`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ ruleset: "standard" })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 1,
            minBackoffDuration: "300s",
            maxBackoffDuration: "300s",
            maxDoublings: 1,
        },
    });

    // --- Cloud Scheduler: daily tournament sync ---

    new gcp.cloudscheduler.Job("tournament-sync-daily", {
        name: "pokedojo-tournament-sync-daily",
        description: "Daily Limitless tournament results sync — watermark skips already-processed events",
        schedule: "15 8 * * *", // 8:15am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "limitless-tournaments", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    // --- Cloud Scheduler: daily deck list sync ---

    new gcp.cloudscheduler.Job("decklist-sync-daily", {
        name: "pokedojo-decklist-sync-daily",
        description: "Daily Limitless deck list sync — discovers new decks from tournament standings",
        schedule: "30 8 * * *", // 8:30am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "limitless-decklists", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("play-decklist-sync-daily", {
        name: "pokedojo-play-decklist-sync-daily",
        description: "Daily Limitless Play deck list sync — discovers completed online and community IRL decklists",
        schedule: "0 8 * * *", // 8:00am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "limitless-play-decklists", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("youtube-vods-daily", {
        name: "pokedojo-youtube-vods-daily",
        description: "Daily YouTube VOD sync — tournament match footage from Play! Pokémon and Top Cut",
        schedule: "45 8 * * *", // 8:45am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "youtube-vods", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("youtube-community-daily", {
        name: "pokedojo-youtube-community-daily",
        description: "Daily YouTube community sync — trending TCG content with 7-day engagement refresh",
        schedule: "45 8 * * *", // 8:45am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "youtube-community", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("youtube-creators-daily", {
        name: "pokedojo-youtube-creators-daily",
        description: "Daily YouTube creator sync — uploads from a fixed channel list (AzulGG, OmniPoke, Tricky Gym, …)",
        schedule: "45 8 * * *", // 8:45am UTC daily (with youtube-community)
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "youtube-creators", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("rss-feeds-daily", {
        name: "pokedojo-rss-feeds-daily",
        description: "Daily RSS feed sync — Substack articles + podcast episodes (Celio's Network, Uncommon Energy, Meta Pod)",
        schedule: "0 13 * * *", // 1:00pm UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "rss-feeds", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("pokebeach-articles-daily", {
        name: "pokedojo-pokebeach-articles-daily",
        description: "Daily PokeBeach article sync — scrapes homepage for new TCG articles",
        schedule: "0 9 * * *", // 9:00am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "pokebeach-articles", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("pokegym-articles-daily", {
        name: "pokedojo-pokegym-articles-daily",
        description: "Daily PokeGym RSS sync — pulls rulings/FAQs/news from /feed/ (HTTP-only, no browser)",
        schedule: "30 9 * * *", // 9:30am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "pokegym-articles", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });


    new gcp.cloudscheduler.Job("pokemon-news-daily", {
        name: "pokedojo-pokemon-news-daily",
        description: "Daily Pokemon.com news sync — scrapes official news listing for TCG announcements",
        schedule: "0 10 * * *", // 10:00am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "pokemon-news", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("reddit-posts-daily", {
        name: "pokedojo-reddit-posts-daily",
        description: "Daily Reddit r/pkmntcg top posts — fetches top/week via browser scraper; watermark dedup gives most-popular-over-week",
        schedule: "0 11 * * *", // 11:00am UTC daily
        timeZone: "Etc/UTC",
        region,
        paused: false,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "reddit-posts", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("limitless-meta-weekly", {
        name: "pokedojo-limitless-meta-weekly",
        description: "Weekly Limitless metagame snapshot — scrapes /decks for archetype rankings",
        schedule: "0 12 * * 3", // 12:00 UTC every Wednesday
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "limitless-meta", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("limitless-matchups-daily", {
        name: "pokedojo-limitless-matchups-daily",
        description: "Daily Limitless matchup baselines — one page per archetype listed on the /decks index",
        schedule: "30 11 * * *", // 11:30am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "limitless-matchups", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    // --- Cloud Scheduler: current Standard format window (after Limitless meta) ---

    new gcp.cloudscheduler.Job("format-window-weekly", {
        name: "pokedojo-format-window-weekly",
        description: "Weekly current Standard format window — projects the latest Limitless meta snapshot into format_windows/standard",
        schedule: "0 13 * * 3", // 13:00 UTC every Wednesday, after the 12:00 Limitless meta run
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/transform/format-window`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({})).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 3,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 2,
        },
    });

    new gcp.cloudscheduler.Job("archetype-profiler-weekly", {
        name: "pokedojo-archetype-profiler-weekly",
        description: "Weekly archetype profile computation — groups decklists by variant, writes to Firestore archetype_profiles",
        schedule: "0 6 * * 0", // 06:00 UTC every Sunday
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/transform/archetype-profiler`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({})).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 3,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 2,
        },
    });

    new gcp.cloudscheduler.Job("newsletter-weekly", {
        name: "pokedojo-newsletter-weekly",
        description: "Weekly newsletter draft: runs after daily source scrapes, writes a draft edition to Firestore newsletter_editions",
        schedule: "0 14 * * 4", // 14:00 UTC every Thursday, after the 13:00 UTC RSS scrape
        timeZone: "Etc/UTC",
        region,
        // The run takes ~3-5 minutes (more with LLM retries). The 180s default
        // cut the 2026-11-19 dispatch off mid-write.
        attemptDeadline: "900s",
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/transform/newsletter`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({})).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 3,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 2,
        },
    });

    new gcp.cloudscheduler.Job("twitter-daily", {
        name: "pokedojo-twitter-daily",
        description: "Paused daily Twitter/X home feed — X account banned; re-enable after a new account/context exists",
        schedule: "0 8 * * *", // 08:00 UTC daily
        timeZone: "Etc/UTC",
        region,
        paused: true,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "twitter", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("pokemoncard-articles-daily", {
        name: "pokedojo-pokemoncard-articles-daily",
        description: "Daily pokemoncard.io article sync — meta reports, tournament results, strategy",
        schedule: "15 9 * * *", // 9:15am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "pokemoncard-articles", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 3,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 2,
        },
    });

    new gcp.cloudscheduler.Job("tcgplayer-articles-daily", {
        name: "pokedojo-tcgplayer-articles-daily",
        description: "Daily TCGplayer Content article sync — deck guides and strategy content",
        schedule: "30 9 * * *", // 9:30am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "tcgplayer-articles", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 3,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 2,
        },
    });

    new gcp.cloudscheduler.Job("decision-trainer-daily", {
        name: "pokedojo-decision-trainer-daily",
        description: "Daily decision trainer transform — processes new VOD transcripts into scenarios",
        // Paused while #657 is open: every run fails on a null metadata stage and
        // re-spends Gemini tokens on the same 47-item backlog.
        paused: true,
        schedule: "0 9 * * *", // 09:00 UTC daily (after scraping completes)
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/transform/decision-trainer`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({})).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 2,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 1,
        },
    });

    // --- Cloud Scheduler: stale unit sweeper ---

    new gcp.cloudscheduler.Job("stale-unit-sweep", {
        name: "pokedojo-stale-unit-sweep",
        description: "Sweeps stale processing units (exhausted Cloud Tasks retries) and completes stuck runs",
        // Hourly, not every 15 minutes. A stale run self-heals via the
        // source-mutex TTL, so the sweeper only matters for units whose Cloud
        // Tasks retries are exhausted — a rare, hours-scale event. At 15 min
        // this was ~680 invocations/week, almost all no-ops, each a cold start
        // on the 2 vCPU / 4 Gi ingest service.
        schedule: "0 * * * *", // Hourly
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/sweep`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({})).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 2,
            minBackoffDuration: "30s",
            maxBackoffDuration: "120s",
            maxDoublings: 1,
        },
    });

    // --- Cloud Scheduler: raw_items compaction ---

    // raw_items is append-only (ADR 0011); this deletes superseded versions so
    // duplicates never accumulate. One DML job per day. 03:00 UTC is clear of
    // every ingest schedule. The absence alert lives in ingest-monitoring.ts.
    new gcp.cloudscheduler.Job("raw-items-compaction", {
        name: "pokedojo-raw-items-compaction",
        description: "Deletes superseded raw_items versions (append-only write path)",
        schedule: "0 3 * * *", // 03:00 UTC daily
        timeZone: "Etc/UTC",
        region,
        attemptDeadline: "320s",
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/compact`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({})).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 2,
            minBackoffDuration: "300s",
            maxBackoffDuration: "600s",
            maxDoublings: 1,
        },
    });

    return { ingestDataset, ingestSa, ingestService, queueBrowser, queueLimitless, queuePokebeach, queueReddit, queueTcgdex, queueYoutube, rawItemsTable };
}
