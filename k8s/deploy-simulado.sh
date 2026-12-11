#!/usr/bin/env bash
# Despliega en el clúster Kubernetes activo (kind en CI) con Istio y HPA,
# y ejecuta las pruebas de aceptación a través del gateway.
# Uso: bash k8s/deploy-simulado.sh <imagen> [commit-esperado]
set -euo pipefail

IMAGE="${1:?Indica la imagen a desplegar}"
EXPECTED_COMMIT="${2:-}"
ISTIO_VERSION=1.32.1
METRICS_SERVER_VERSION=v0.9.1
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

CONTEXT="$(kubectl config current-context)"
if [[ ! "$CONTEXT" =~ ^(kind-|docker-desktop$|minikube$) ]]; then
  echo "El contexto '$CONTEXT' no es un clúster local. Cancelado por seguridad."
  exit 1
fi

diagnostico() {
  kubectl get pods -A || true
  kubectl describe pods -n microservicio || true
  kubectl logs -l app=microservicio -n microservicio --all-containers --tail=50 || true
}
trap diagnostico ERR

echo "== 1. metrics-server (datos de CPU para el HPA)"
if ! kubectl get apiservice v1beta1.metrics.k8s.io >/dev/null 2>&1; then
  kubectl apply -f "https://github.com/kubernetes-sigs/metrics-server/releases/download/${METRICS_SERVER_VERSION}/components.yaml"
  # Los clústeres locales usan certificados autofirmados en el kubelet.
  kubectl -n kube-system patch deployment metrics-server --type=json \
    -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]'
fi

echo "== 2. Istio y su Prometheus"
kubectl create namespace istio-system --dry-run=client -o yaml | kubectl apply -f -
ISTIO_YAML="$(mktemp)"
docker run --rm "istio/istioctl:${ISTIO_VERSION}" manifest generate \
  --set profile=default \
  --set values.pilot.autoscaleEnabled=false \
  --set values.gateways.istio-ingressgateway.autoscaleEnabled=false \
  --set values.pilot.resources.requests.cpu=100m \
  --set values.pilot.resources.requests.memory=256Mi \
  --set values.global.proxy.resources.requests.cpu=10m \
  --set values.global.proxy.resources.requests.memory=64Mi \
  --set values.gateways.istio-ingressgateway.type=ClusterIP > "$ISTIO_YAML"
# El segundo intento cubre recursos cuyo CRD recién se está registrando.
kubectl apply --server-side --force-conflicts -f "$ISTIO_YAML" ||
  { sleep 10; kubectl apply --server-side --force-conflicts -f "$ISTIO_YAML"; }
rm -f "$ISTIO_YAML"
kubectl rollout status deployment/istiod -n istio-system --timeout=240s
kubectl rollout status deployment/istio-ingressgateway -n istio-system --timeout=240s
kubectl apply -f "https://raw.githubusercontent.com/istio/istio/${ISTIO_VERSION}/samples/addons/prometheus.yaml"

echo "== 3. Microservicio"
kubectl apply -f k8s/namespace.yaml
kubectl label namespace microservicio istio-injection=enabled --overwrite
sed "s|example.invalid/microservicio:placeholder|${IMAGE}|g" k8s/app.yaml | kubectl apply -f -
kubectl apply -f k8s/hpa.yaml -f k8s/istio.yaml
kubectl rollout status deployment/microservicio -n microservicio --timeout=240s
kubectl rollout status deployment/prometheus -n istio-system --timeout=240s

echo "== 4. Pruebas de aceptación a través del gateway de Istio"
kubectl -n istio-system port-forward service/istio-ingressgateway 8080:80 >/dev/null &
PF_GATEWAY=$!
kubectl -n istio-system port-forward service/prometheus 9095:9090 >/dev/null &
PF_PROMETHEUS=$!
trap 'kill "$PF_GATEWAY" "$PF_PROMETHEUS" 2>/dev/null || true' EXIT
BASE_URL=http://127.0.0.1:8080 EXPECTED_COMMIT="$EXPECTED_COMMIT" npm run test:acceptance

echo "== 5. Métricas de red registradas por Istio"
RESULT=""
for _ in $(seq 1 12); do
  RESULT="$(curl --silent --get http://127.0.0.1:9095/api/v1/query \
    --data-urlencode 'query=sum by (destination_workload, response_code) (istio_requests_total)' || true)"
  if [[ "$RESULT" == *response_code* ]]; then break; fi
  sleep 5
done
echo "$RESULT"
if [[ "$RESULT" != *response_code* ]]; then
  echo "Prometheus no recibió métricas de Istio."
  exit 1
fi

echo "== 6. El autoescalado ya recibe datos de CPU"
kubectl wait hpa/microservicio -n microservicio --for=condition=ScalingActive --timeout=180s
kubectl get deployments,pods,services,hpa -n microservicio
kubectl get gateways.networking.istio.io,virtualservices,destinationrules,peerauthentications -n microservicio
