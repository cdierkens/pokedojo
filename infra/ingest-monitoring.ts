import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/**
 * Ingest monitoring: log-based metrics, alert policies, notification channel, and dashboard.
 *
 * Depends on structured logging (PR #178) which outputs JSON with:
 *   { severity, message, pipeline, source, runId, mode }
 *
 * Alert conditions:
 *   1. Error spike: >5 ERROR-severity logs from ingest in 5 minutes
 *   2. No completions: zero dispatch completions in 24 hours (stalled pipeline)
 */
export function createIngestMonitoring(args: {
    project: string;
}) {
    const { project } = args;
    const config = new pulumi.Config();
    const alertEmail = config.requireSecret("alertEmail");

    // --- Notification Channel ---

    const emailChannel = new gcp.monitoring.NotificationChannel("ingest-alert-email", {
        displayName: "Ingest Pipeline Alerts (Email)",
        type: "email",
        labels: {
            email_address: alertEmail,
        },
    });

    // --- Log-Based Metrics ---

    const ingestErrorMetric = new gcp.logging.Metric("ingest-errors", {
        name: "pokedojo/ingest_errors",
        description: "Count of ERROR+ severity logs from the ingest service",
        filter: [
            'resource.type = "cloud_run_revision"',
            'resource.labels.service_name = "pokedojo-ingest"',
            'severity >= "ERROR"',
        ].join("\n AND "),
        labelExtractors: {
            pipeline: 'EXTRACT(jsonPayload.pipeline)',
            source: 'EXTRACT(jsonPayload.source)',
            mode: 'EXTRACT(jsonPayload.mode)',
        },
        metricDescriptor: {
            metricKind: "DELTA",
            valueType: "INT64",
            labels: [
                { key: "pipeline", valueType: "STRING", description: "Pipeline name" },
                { key: "source", valueType: "STRING", description: "Source name" },
                { key: "mode", valueType: "STRING", description: "Operation mode (dispatch/work/transform)" },
            ],
        },
    });

    // NOTE: This only captures pipeline dispatches (which log "Dispatch complete").
    // Source dispatches don't currently emit a structured completion log.
    // TODO: Add source dispatch completion logging for full coverage.
    const ingestDispatchMetric = new gcp.logging.Metric("ingest-dispatches", {
        name: "pokedojo/ingest_dispatches",
        description: "Count of successful dispatch completions (indicates pipeline is running)",
        filter: [
            'resource.type = "cloud_run_revision"',
            'resource.labels.service_name = "pokedojo-ingest"',
            'jsonPayload.message =~ "Dispatch complete"',
        ].join("\n AND "),
        labelExtractors: {
            pipeline: 'EXTRACT(jsonPayload.pipeline)',
            source: 'EXTRACT(jsonPayload.source)',
        },
        metricDescriptor: {
            metricKind: "DELTA",
            valueType: "INT64",
            labels: [
                { key: "pipeline", valueType: "STRING", description: "Pipeline name" },
                { key: "source", valueType: "STRING", description: "Source name" },
            ],
        },
    });

    // Source dispatch failures: a source's /dispatch call returned an error
    // (e.g. DiscoverError). Distinct from the error-spike metric so a single
    // source failing its daily run — while everything else succeeds — still
    // pages. This is the signal for "cards silently stopped ingesting".
    const ingestDispatchFailureMetric = new gcp.logging.Metric("ingest-dispatch-failures", {
        name: "pokedojo/ingest_dispatch_failures",
        description: "Count of failed source dispatches from the ingest service",
        filter: [
            'resource.type = "cloud_run_revision"',
            'resource.labels.service_name = "pokedojo-ingest"',
            'jsonPayload.message =~ "Dispatch failed"',
        ].join("\n AND "),
        labelExtractors: {
            source: 'EXTRACT(jsonPayload.source)',
        },
        metricDescriptor: {
            metricKind: "DELTA",
            valueType: "INT64",
            labels: [
                { key: "source", valueType: "STRING", description: "Source name" },
            ],
        },
    });

    // Successful raw_items compactions. Only emitted when no duplicates remain,
    // so both "didn't run" and "left duplicates" surface as absence.
    const compactionMetric = new gcp.logging.Metric("raw-items-compactions", {
        name: "pokedojo/raw_items_compactions",
        description: "Count of raw_items compactions that left zero duplicates",
        filter: [
            'resource.type = "cloud_run_revision"',
            'resource.labels.service_name = "pokedojo-ingest"',
            'jsonPayload.message =~ "Compaction complete"',
        ].join("\n AND "),
        metricDescriptor: {
            metricKind: "DELTA",
            valueType: "INT64",
        },
    });

    // Required-output sources log this once their recent-run history shows
    // sustained zero output. Quiet sources (e.g. tcgdex) never emit it.
    const zeroOutputMetric = new gcp.logging.Metric("ingest-zero-output", {
        name: "pokedojo/ingest_zero_output",
        description: "Count of source runs that completed with sustained zero output",
        filter: [
            'resource.type = "cloud_run_revision"',
            'resource.labels.service_name = "pokedojo-ingest"',
            'jsonPayload.message = "Source completed with zero output"',
        ].join("\n AND "),
        labelExtractors: {
            source: 'EXTRACT(jsonPayload.source)',
        },
        metricDescriptor: {
            metricKind: "DELTA",
            valueType: "INT64",
            labels: [
                { key: "source", valueType: "STRING", description: "Source name" },
            ],
        },
    });

    // --- Alert Policies ---

    const errorSpikeAlert = new gcp.monitoring.AlertPolicy("ingest-error-spike", {
        displayName: "Ingest Error Spike (>5 errors in 5min)",
        combiner: "OR",
        conditions: [{
            displayName: "Ingest error rate exceeds threshold",
            conditionThreshold: {
                filter: `metric.type = "logging.googleapis.com/user/pokedojo/ingest_errors" AND resource.type = "cloud_run_revision"`,
                comparison: "COMPARISON_GT",
                thresholdValue: 5,
                duration: "0s",
                aggregations: [{
                    alignmentPeriod: "300s",
                    perSeriesAligner: "ALIGN_SUM",
                    crossSeriesReducer: "REDUCE_SUM",
                }],
            },
        }],
        notificationChannels: [emailChannel.name],
        alertStrategy: {
            autoClose: "1800s", // Auto-close after 30min of silence
        },
        documentation: {
            content: "The ingest pipeline produced more than 5 errors in a 5-minute window.\n\nCheck Cloud Logging with filter:\n```\nresource.labels.service_name = \"pokedojo-ingest\"\nseverity >= ERROR\n```\n\nCommon causes:\n- Firestore permission/quota issues\n- BigQuery read failures\n- LLM API rate limits",
            mimeType: "text/markdown",
        },
    });

    const noDispatchAlert = new gcp.monitoring.AlertPolicy("ingest-no-dispatches", {
        displayName: "Ingest Stalled — No dispatches in 23h",
        combiner: "OR",
        conditions: [{
            displayName: "No dispatch completions in 24 hours",
            conditionAbsent: {
                filter: `metric.type = "logging.googleapis.com/user/pokedojo/ingest_dispatches" AND resource.type = "cloud_run_revision"`,
                duration: "82800s",
                aggregations: [{
                    alignmentPeriod: "3600s",
                    perSeriesAligner: "ALIGN_SUM",
                    crossSeriesReducer: "REDUCE_SUM",
                }],
            },
        }],
        notificationChannels: [emailChannel.name],
        alertStrategy: {
            autoClose: "86400s", // Auto-close after 24h (next cycle should fix it)
        },
        documentation: {
            content: "No ingest dispatch completions detected in the past 24 hours.\n\nThis means Cloud Scheduler jobs may be failing silently, or the ingest service is down.\n\nCheck:\n1. Cloud Scheduler job history in GCP Console\n2. Cloud Run service status for pokedojo-ingest\n3. Cloud Tasks queue for stuck/failed tasks",
            mimeType: "text/markdown",
        },
    });

    new gcp.monitoring.AlertPolicy("raw-items-compaction-missing", {
        displayName: "raw_items compaction missing — duplicates may be accumulating",
        combiner: "OR",
        conditions: [{
            displayName: "No clean raw_items compaction in ~25 hours",
            conditionAbsent: {
                filter: pulumi.interpolate`metric.type = "logging.googleapis.com/user/${compactionMetric.name}" AND resource.type = "cloud_run_revision"`,
                // Monitoring caps duration + alignment at 25h. A 24h sliding window
                // plus 50m absence fires once a daily run is missed (normal gap is
                // ~24h plus up to ~15m of scheduler retries).
                duration: "3000s",
                aggregations: [{
                    alignmentPeriod: "86400s",
                    perSeriesAligner: "ALIGN_SUM",
                    crossSeriesReducer: "REDUCE_SUM",
                }],
            },
        }],
        notificationChannels: [emailChannel.name],
        alertStrategy: {
            autoClose: "86400s",
        },
        documentation: {
            content: "The daily raw_items compaction has not completed cleanly in ~25 hours (a run was missed). raw_items is append-only (ADR 0011), so without compaction superseded rows accumulate (reads still dedupe, but storage and scan bytes grow).\n\nCheck Cloud Logging:\n```\nresource.labels.service_name = \"pokedojo-ingest\"\njsonPayload.mode = \"compact\"\n```\n\nAlso check the `pokedojo-raw-items-compaction` Cloud Scheduler job. Re-run by forcing the scheduler job.",
            mimeType: "text/markdown",
        },
    });

    const sourceZeroOutputAlert = new gcp.monitoring.AlertPolicy("ingest-source-zero-output", {
        displayName: "Ingest source completed with zero output",
        combiner: "OR",
        conditions: [{
            displayName: "A required-output source has sustained zero output",
            conditionThreshold: {
                filter: pulumi.interpolate`metric.type = "logging.googleapis.com/user/${zeroOutputMetric.name}" AND resource.type = "cloud_run_revision"`,
                comparison: "COMPARISON_GT",
                thresholdValue: 0,
                duration: "0s",
                aggregations: [{
                    alignmentPeriod: "3600s",
                    perSeriesAligner: "ALIGN_SUM",
                    groupByFields: ["metric.labels.source"],
                }],
            },
        }],
        notificationChannels: [emailChannel.name],
        alertStrategy: {
            autoClose: "604800s", // Weekly sources re-log on their next run
        },
        documentation: {
            content: "A source with an output expectation has completed runs producing zero items for its cadence window (daily: 3 days, weekly: 14 days), and continued to log zero output.\n\nThe source is in the alert label `metric.labels.source`. Quiet sources such as `tcgdex` do not emit this warning because the classifier policy marks them quiet.\n\nCheck `/showcase` or run `pnpm ops status` to see the source's `Output` and `Last Output` columns, then Cloud Logging:\n```\nresource.labels.service_name = \"pokedojo-ingest\"\njsonPayload.message = \"Source completed with zero output\"\n```",
            mimeType: "text/markdown",
        },
    });

    const dispatchFailureAlert = new gcp.monitoring.AlertPolicy("ingest-source-dispatch-failed", {
        displayName: "Ingest source dispatch failed",
        combiner: "OR",
        conditions: [{
            displayName: "A source's dispatch failed in the last 10 minutes",
            conditionThreshold: {
                filter: `metric.type = "logging.googleapis.com/user/pokedojo/ingest_dispatch_failures" AND resource.type = "cloud_run_revision"`,
                comparison: "COMPARISON_GT",
                thresholdValue: 0,
                duration: "0s",
                aggregations: [{
                    alignmentPeriod: "600s",
                    perSeriesAligner: "ALIGN_SUM",
                    groupByFields: ["metric.labels.source"],
                }],
            },
        }],
        notificationChannels: [emailChannel.name],
        alertStrategy: {
            autoClose: "1800s", // Auto-close after 30min of silence (scheduler retries may self-heal)
        },
        documentation: {
            content: "A source's dispatch returned an error, meaning it did not ingest anything this cycle.\n\nThe failing source is in the alert label `metric.labels.source`.\n\nCheck Cloud Logging:\n```\nresource.labels.service_name = \"pokedojo-ingest\"\njsonPayload.message =~ \"Dispatch failed\"\n```\n\nAlso run `pnpm ops status` to see the source's health and the recorded error on its latest run.",
            mimeType: "text/markdown",
        },
    });

    // --- Dashboard ---

    const dashboardJson = {
        displayName: "PokeDojo Ingest Pipeline",
        mosaicLayout: {
            columns: 12,
            tiles: [
                {
                    xPos: 0,
                    yPos: 0,
                    width: 6,
                    height: 4,
                    widget: {
                        title: "Ingest Request Rate",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-ingest" AND metric.type = "run.googleapis.com/request_count"',
                                        aggregation: {
                                            alignmentPeriod: "300s",
                                            perSeriesAligner: "ALIGN_RATE",
                                        },
                                    },
                                },
                                plotType: "LINE",
                            }],
                            yAxis: { label: "req/s" },
                        },
                    },
                },
                {
                    xPos: 6,
                    yPos: 0,
                    width: 6,
                    height: 4,
                    widget: {
                        title: "Ingest Response Latency p50/p95",
                        xyChart: {
                            dataSets: [
                                {
                                    timeSeriesQuery: {
                                        timeSeriesFilter: {
                                            filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-ingest" AND metric.type = "run.googleapis.com/request_latencies"',
                                            aggregation: {
                                                alignmentPeriod: "300s",
                                                perSeriesAligner: "ALIGN_PERCENTILE_50",
                                            },
                                        },
                                    },
                                    plotType: "LINE",
                                },
                                {
                                    timeSeriesQuery: {
                                        timeSeriesFilter: {
                                            filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-ingest" AND metric.type = "run.googleapis.com/request_latencies"',
                                            aggregation: {
                                                alignmentPeriod: "300s",
                                                perSeriesAligner: "ALIGN_PERCENTILE_95",
                                            },
                                        },
                                    },
                                    plotType: "LINE",
                                },
                            ],
                            yAxis: { label: "ms" },
                        },
                    },
                },
                {
                    xPos: 0,
                    yPos: 4,
                    width: 6,
                    height: 4,
                    widget: {
                        title: "Ingest Errors by Pipeline/Source",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'metric.type = "logging.googleapis.com/user/pokedojo/ingest_errors"',
                                        aggregation: {
                                            alignmentPeriod: "300s",
                                            perSeriesAligner: "ALIGN_SUM",
                                            crossSeriesReducer: "REDUCE_SUM",
                                            groupByFields: ["metric.labels.pipeline", "metric.labels.source"],
                                        },
                                    },
                                },
                                plotType: "STACKED_BAR",
                            }],
                            yAxis: { label: "errors" },
                        },
                    },
                },
                {
                    xPos: 6,
                    yPos: 4,
                    width: 6,
                    height: 4,
                    widget: {
                        title: "Dispatch Completions",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'metric.type = "logging.googleapis.com/user/pokedojo/ingest_dispatches"',
                                        aggregation: {
                                            alignmentPeriod: "3600s",
                                            perSeriesAligner: "ALIGN_SUM",
                                            crossSeriesReducer: "REDUCE_SUM",
                                            groupByFields: ["metric.labels.pipeline", "metric.labels.source"],
                                        },
                                    },
                                },
                                plotType: "STACKED_BAR",
                            }],
                            yAxis: { label: "completions" },
                        },
                    },
                },
                {
                    xPos: 0,
                    yPos: 8,
                    width: 4,
                    height: 4,
                    widget: {
                        title: "5xx Responses",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-ingest" AND metric.type = "run.googleapis.com/request_count" AND metric.labels.response_code_class = "5xx"',
                                        aggregation: {
                                            alignmentPeriod: "300s",
                                            perSeriesAligner: "ALIGN_SUM",
                                        },
                                    },
                                },
                                plotType: "LINE",
                            }],
                            yAxis: { label: "count" },
                        },
                    },
                },
                {
                    xPos: 4,
                    yPos: 8,
                    width: 4,
                    height: 4,
                    widget: {
                        title: "Instance Count",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-ingest" AND metric.type = "run.googleapis.com/container/instance_count"',
                                        aggregation: {
                                            alignmentPeriod: "60s",
                                            perSeriesAligner: "ALIGN_MAX",
                                        },
                                    },
                                },
                                plotType: "LINE",
                            }],
                            yAxis: { label: "instances" },
                        },
                    },
                },
                {
                    xPos: 8,
                    yPos: 8,
                    width: 4,
                    height: 4,
                    widget: {
                        title: "Cloud Tasks Queue Depth",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_tasks_queue" AND resource.labels.queue_id = "pokedojo-ingest-cards" AND metric.type = "cloudtasks.googleapis.com/queue/depth"',
                                        aggregation: {
                                            alignmentPeriod: "60s",
                                            perSeriesAligner: "ALIGN_MAX",
                                        },
                                    },
                                },
                                plotType: "LINE",
                            }],
                            yAxis: { label: "tasks" },
                        },
                    },
                },
            ],
        },
    };

    // Monitoring returns normalized dashboardJson with etag/name and default
    // fields, so Pulumi plans an update on every deploy. Dashboards are
    // console-managed after initial create; drop ignoreChanges to push a code
    // edit deliberately.
    const dashboard = new gcp.monitoring.Dashboard("pokedojo-ingest-dashboard", {
        dashboardJson: JSON.stringify(dashboardJson),
    }, { ignoreChanges: ["dashboardJson"] });

    return {
        dashboard,
        dispatchFailureAlert,
        emailChannel,
        errorSpikeAlert,
        ingestDispatchFailureMetric,
        ingestDispatchMetric,
        ingestErrorMetric,
        noDispatchAlert,
        sourceZeroOutputAlert,
        zeroOutputMetric,
    };
}
