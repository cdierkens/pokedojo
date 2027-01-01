import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

/**
 * Analytics infrastructure: BigQuery dataset + Cloud Logging sink + Monitoring dashboard.
 * Routes Cloud Run request logs to BigQuery for traffic analysis.
 */
export function createAnalytics(args: {
    project: string;
    region: string;
}) {
    const { project } = args;

    // --- BigQuery Dataset ---

    const dataset = new gcp.bigquery.Dataset("pokedojo-analytics", {
        datasetId: "pokedojo_analytics",
        friendlyName: "PokeDojo Web Analytics",
        description: "Cloud Run request logs for traffic analysis",
        location: "US",
        defaultTableExpirationMs: 90 * 24 * 60 * 60 * 1000, // 90 days
        labels: {
            env: "shared",
        },
    });

    // --- Log Sink: Cloud Run requests → BigQuery ---

    const sink = new gcp.logging.ProjectSink("web-traffic-sink", {
        name: "pokedojo-web-traffic-sink",
        description: "Routes Cloud Run HTTP request logs to BigQuery for analytics",
        destination: pulumi.interpolate`bigquery.googleapis.com/projects/${project}/datasets/${dataset.datasetId}`,
        filter: [
            'resource.type = "cloud_run_revision"',
            '(resource.labels.service_name = "pokedojo-web-prod" OR resource.labels.service_name = "pokedojo-web-dev")',
            'httpRequest.requestUrl != ""',
        ].join("\n AND "),
        uniqueWriterIdentity: true,
    });

    // Grant the sink's writer identity access to the BigQuery dataset
    new gcp.bigquery.DatasetIamMember("sink-bq-writer", {
        datasetId: dataset.datasetId,
        role: "roles/bigquery.dataEditor",
        member: sink.writerIdentity,
    });

    // --- Log-Based Metric: Page Views by URL ---

    const pageViewMetric = new gcp.logging.Metric("page-views-by-url", {
        name: "pokedojo/page_views_by_url",
        description: "Counts page views per URL path, including client-side navigations (.data requests)",
        filter: [
            'resource.type = "cloud_run_revision"',
            '(resource.labels.service_name = "pokedojo-web-prod" OR resource.labels.service_name = "pokedojo-web-dev")',
            'httpRequest.requestMethod = "GET"',
            'httpRequest.status = 200',
            'NOT httpRequest.requestUrl =~ "\\.(js|css|ico|png|jpg|svg|woff2?)$"',
            'NOT httpRequest.requestUrl =~ "/__manifest"',
            'NOT httpRequest.requestUrl =~ "/sw\\.js"',
        ].join("\n AND "),
        labelExtractors: {
            url_path: 'REGEXP_EXTRACT(httpRequest.requestUrl, "https?://[^/]+(/[^?]*?)(?:\\\\.data)?$")',
            service: "EXTRACT(resource.labels.service_name)",
        },
        metricDescriptor: {
            metricKind: "DELTA",
            valueType: "INT64",
            labels: [
                { key: "url_path", valueType: "STRING", description: "URL path" },
                { key: "service", valueType: "STRING", description: "Cloud Run service name" },
            ],
        },
    });

    // --- Cloud Monitoring Dashboard ---

    const dashboardJson = {
        displayName: "PokeDojo Web Traffic",
        mosaicLayout: {
            columns: 12,
            tiles: [
                {
                    xPos: 0,
                    yPos: 0,
                    width: 6,
                    height: 4,
                    widget: {
                        title: "Request Rate (prod)",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-web-prod" AND metric.type = "run.googleapis.com/request_count"',
                                        aggregation: {
                                            alignmentPeriod: "60s",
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
                        title: "Response Latency p50/p95/p99 (prod)",
                        xyChart: {
                            dataSets: [
                                {
                                    timeSeriesQuery: {
                                        timeSeriesFilter: {
                                            filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-web-prod" AND metric.type = "run.googleapis.com/request_latencies"',
                                            aggregation: {
                                                alignmentPeriod: "60s",
                                                perSeriesAligner: "ALIGN_PERCENTILE_50",
                                            },
                                        },
                                    },
                                    plotType: "LINE",
                                },
                                {
                                    timeSeriesQuery: {
                                        timeSeriesFilter: {
                                            filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-web-prod" AND metric.type = "run.googleapis.com/request_latencies"',
                                            aggregation: {
                                                alignmentPeriod: "60s",
                                                perSeriesAligner: "ALIGN_PERCENTILE_95",
                                            },
                                        },
                                    },
                                    plotType: "LINE",
                                },
                                {
                                    timeSeriesQuery: {
                                        timeSeriesFilter: {
                                            filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-web-prod" AND metric.type = "run.googleapis.com/request_latencies"',
                                            aggregation: {
                                                alignmentPeriod: "60s",
                                                perSeriesAligner: "ALIGN_PERCENTILE_99",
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
                    width: 4,
                    height: 4,
                    widget: {
                        title: "4xx Errors (prod)",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-web-prod" AND metric.type = "run.googleapis.com/request_count" AND metric.labels.response_code_class = "4xx"',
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
                    yPos: 4,
                    width: 4,
                    height: 4,
                    widget: {
                        title: "5xx Errors (prod)",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-web-prod" AND metric.type = "run.googleapis.com/request_count" AND metric.labels.response_code_class = "5xx"',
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
                    xPos: 8,
                    yPos: 4,
                    width: 4,
                    height: 4,
                    widget: {
                        title: "Instance Count (prod)",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'resource.type = "cloud_run_revision" AND resource.labels.service_name = "pokedojo-web-prod" AND metric.type = "run.googleapis.com/container/instance_count"',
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
                    xPos: 0,
                    yPos: 8,
                    width: 12,
                    height: 4,
                    widget: {
                        title: "Page Views by URL (prod)",
                        xyChart: {
                            dataSets: [{
                                timeSeriesQuery: {
                                    timeSeriesFilter: {
                                        filter: 'metric.type = "logging.googleapis.com/user/pokedojo/page_views_by_url" AND metric.labels.service = "pokedojo-web-prod"',
                                        aggregation: {
                                            alignmentPeriod: "3600s",
                                            perSeriesAligner: "ALIGN_SUM",
                                            crossSeriesReducer: "REDUCE_SUM",
                                            groupByFields: ["metric.labels.url_path"],
                                        },
                                    },
                                },
                                plotType: "STACKED_BAR",
                            }],
                            yAxis: { label: "views" },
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
    const dashboard = new gcp.monitoring.Dashboard("pokedojo-web-analytics-dashboard", {
        dashboardJson: JSON.stringify(dashboardJson),
    }, { ignoreChanges: ["dashboardJson"] });

    return { dataset, sink, dashboard, pageViewMetric };
}
