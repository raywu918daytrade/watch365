#!/usr/bin/env bash
# Build the watch365-data image on k3s-arm and run the job by hand (README.md).
#
#   bash deploy/k3s/build.sh build      # image localhost/watch365-data:<git sha>, imported into k3s
#   bash deploy/k3s/build.sh smoke      # one Job writing staging/watch365/web (no waiting), prints its log
#   bash deploy/k3s/build.sh run        # one Job from the evening CronJob as deployed (waits like the real one)
#   bash deploy/k3s/build.sh now        # same, without waiting for the post-market download
#   bash deploy/k3s/build.sh status
#
# The image is built ON k3s-arm (podman) from `git archive HEAD`, never pushed from the Mac.
# Needs: oracle.k8s cluster/k3s-tunnel.sh running, ssh host k3s-arm.
set -euo pipefail
export KUBECONFIG="${KUBECONFIG:-$HOME/.kube/k3s-oracle.yaml}"
export COPYFILE_DISABLE=1
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TAG="localhost/watch365-data:${IMAGE_TAG:-$(git -C "$REPO" rev-parse --short HEAD)}"
NS=web
SOURCES="package.json package-lock.json src jobs web/dailyData.js deploy/k3s/Dockerfile"

build() {
  if [ -n "$(git -C "$REPO" status --porcelain -- $SOURCES)" ]; then
    echo "uncommitted changes in the image sources: commit first (the tag is the git sha)"; exit 1
  fi
  echo "==> $TAG"
  git -C "$REPO" archive HEAD $SOURCES \
    | ssh k3s-arm "rm -rf ~/build/watch365-data && mkdir -p ~/build/watch365-data && tar -C ~/build/watch365-data -xf -"
  ssh k3s-arm "set -euo pipefail; cd ~/build/watch365-data
    sudo podman build -t $TAG -f deploy/k3s/Dockerfile . >/dev/null
    sudo podman save $TAG | sudo k3s ctr -n k8s.io images import - >/dev/null
    sudo k3s ctr -n k8s.io images ls -q | grep -F $TAG
    rm -rf ~/build/watch365-data"
  echo "pin it: deploy/k3s/kustomization.yaml images newTag: ${TAG##*:}"
}

# One Job from the evening CronJob with some env values replaced: job <name> KEY=VALUE ...
job() {
  local name="$1"; shift
  kubectl -n $NS create job --from=cronjob/watch365-data-evening "$name" --dry-run=client -o json | python3 -c '
import json, sys
job = json.load(sys.stdin)
env = job["spec"]["template"]["spec"]["containers"][0].setdefault("env", [])
for pair in sys.argv[1:]:
    key, value = pair.split("=", 1)
    env[:] = [item for item in env if item["name"] != key] + [{"name": key, "value": value}]
print(json.dumps(job))
' "$@" | kubectl apply -f - >/dev/null
  echo "==> job/$name"
  kubectl -n $NS wait --for=condition=complete --timeout="${JOB_TIMEOUT:-15m}" "job/$name" \
    || kubectl -n $NS wait --for=condition=failed --timeout=10s "job/$name" || true
  kubectl -n $NS logs "job/$name" | grep -v ' d1 20' || true
}

case "${1:-}" in
  build) build ;;
  smoke) job "w365-smoke-$(date +%m%d%H%M)" W365_DATA_PREFIX=staging/watch365/web W365_WAIT_MINUTES=0 W365_FORCE=1 ;;
  run) JOB_TIMEOUT=4h job "w365-data-$(date +%m%d%H%M)" ;;
  now) job "w365-data-$(date +%m%d%H%M)" W365_WAIT_MINUTES=0 ;;
  status) kubectl -n $NS get cronjob,job -l app=watch365-data -o wide ;;
  *) echo "usage: $0 build | smoke | run | now | status"; exit 1 ;;
esac
