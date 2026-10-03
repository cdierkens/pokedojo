#!/usr/bin/env bash
# Prints "<service> <image>" for every Cloud Run service. CI diffs this
# before/after `pulumi up` to prove infra deploys never change a running image.
set -euo pipefail
for s in pokedojo-ingest pokedojo-web-dev pokedojo-web-prod; do
  echo "$s $(gcloud run services describe "$s" --region us-central1 --format='value(spec.template.spec.containers[0].image)')"
done
