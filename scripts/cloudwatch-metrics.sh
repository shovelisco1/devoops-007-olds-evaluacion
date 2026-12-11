#!/usr/bin/env bash
# Publica en AWS CloudWatch las métricas del pipeline y mantiene dashboard y alarma.
# Uso: bash scripts/cloudwatch-metrics.sh <cobertura-%> <duracion-despliegue-s>
set -euo pipefail

COVERAGE="${1:?Falta la cobertura}"
DURATION="${2:?Falta la duración del despliegue}"
AWS_REGION="${AWS_REGION:-us-east-1}"
NAMESPACE="DevOps/Microservicio"
export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION"

aws cloudwatch put-metric-data --namespace "$NAMESPACE" \
  --metric-name CoberturaPruebas --unit Percent --value "$COVERAGE"
aws cloudwatch put-metric-data --namespace "$NAMESPACE" \
  --metric-name DuracionDespliegue --unit Seconds --value "$DURATION"

widget() {
  printf '{"type":"metric","x":%s,"y":0,"width":12,"height":6,"properties":{"title":"%s","region":"%s","stat":"Average","period":300,"view":"timeSeries","metrics":[["%s","%s"]]}}' \
    "$1" "$2" "$AWS_REGION" "$NAMESPACE" "$3"
}
aws cloudwatch put-dashboard --dashboard-name DevOps-Microservicio --dashboard-body \
  "{\"widgets\":[$(widget 0 'Cobertura de pruebas (%)' CoberturaPruebas),$(widget 12 'Duración del despliegue (s)' DuracionDespliegue)]}"

aws cloudwatch put-metric-alarm --alarm-name Microservicio-CoberturaBaja \
  --alarm-description "La cobertura de pruebas bajó del 75%" \
  --namespace "$NAMESPACE" --metric-name CoberturaPruebas --statistic Average \
  --period 300 --evaluation-periods 1 --threshold 75 \
  --comparison-operator LessThanThreshold --treat-missing-data notBreaching

echo "Métricas, dashboard y alarma actualizados en CloudWatch (${AWS_REGION})."
