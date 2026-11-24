#!/usr/bin/env bash
# Secret web/watch365-hf (HF_TOKEN = the k3s write token for raywu918daytrade/daytrade) from oracle.k8s/hf-k3s.env
# (variable HF_TOKEN_K3S). Prints key names only, never values.
set -euo pipefail
ENVFILE="${ENVFILE:-$HOME/Library/CloudStorage/Dropbox/oracle.k8s/hf-k3s.env}"
export KUBECONFIG="${KUBECONFIG:-$HOME/.kube/k3s-oracle.yaml}"
umask 077
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
python3 - "$ENVFILE" "$tmp/hf.env" <<'PY'
import sys
values = {}
for line in open(sys.argv[1], encoding="utf-8", errors="ignore"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.removeprefix("export ").split("=", 1)
        values[k.strip()] = v.strip().strip('"').strip("'")
if not values.get("HF_TOKEN_K3S"):
    sys.exit("HF_TOKEN_K3S missing in env file")
open(sys.argv[2], "w").write(f"HF_TOKEN={values['HF_TOKEN_K3S']}\n")
PY
kubectl -n web create secret generic watch365-hf --from-env-file="$tmp/hf.env" \
  --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl -n web get secret watch365-hf -o go-template='{{.metadata.name}}: {{range $k, $v := .data}}{{$k}} {{end}}{{"\n"}}'
