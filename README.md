# Microservicio DevOps — Evaluación Final Transversal

Microservicio Node.js + Express con CI/CD, pruebas automatizadas, auditoría de configuración, métricas Prometheus, dashboard Grafana y manifiestos para Kubernetes en Amazon EKS.

## 1. Arquitectura

- **Aplicación:** Node.js 24 y Express 4. Expone `/api/health`, `/api/version`, `/api/live`, `/api/ready` y `/metrics`.
- **Contenedor:** Dockerfile multietapa. La imagen final es *distroless* (sin shell ni gestor de paquetes), corre sin root y lleva el commit en sus etiquetas OCI.
- **Logging:** eventos JSON por salida estándar. En local, Grafana Alloy los recolecta y Loki los centraliza para consultarlos en Grafana. En EKS los centraliza Amazon CloudWatch.
- **Métricas:** contadores de solicitudes y errores HTTP, latencia, memoria RSS, heap, CPU y uptime del proceso Node.js.
- **Monitoreo local:** Prometheus recopila las métricas; Pushgateway recibe cobertura, tiempo de build y duración del despliegue de CI; Grafana presenta métricas, alertas activas y logs en un solo dashboard.
- **Kubernetes:** Deployment, Service, autoescalado (HPA de 2 a 5 Pods), sondas de salud y límites de recursos. Se despliega en un clúster temporal `kind` dentro del pipeline y, opcionalmente, en Amazon EKS.
- **Red:** Istio administra entrada, balanceo, reintentos, mTLS y métricas de tráfico en el clúster simulado.
- **Calidad y cumplimiento:** Jest con umbral de cobertura, `npm audit`, SonarQube Cloud, Snyk, Gitleaks, Trivy (imagen y configuración), SBOM, auditoría de 28 controles alineados con normas, validación de convenciones y protección de ramas en GitHub.

La estrategia de ramas, commits y pull requests está en [`CONTRIBUTING.md`](CONTRIBUTING.md).

## 2. Ejecutar pruebas

Requisitos: Node.js 24 y npm.

```bash
npm ci
npm test
npm run test:ci
npm run audit
```

`npm run test:ci` genera `coverage/coverage-summary.json` y detiene la ejecución si no se cumplen los umbrales definidos en `package.json`.

## 3. Ejecutar microservicio y observabilidad en local

Requisitos: Docker Desktop y Docker Compose.

1. Instala las dependencias y genera la cobertura que el dashboard mostrará:

```bash
npm ci
npm run test:ci
```

2. Opcionalmente, crea un archivo `.env` desde `.env.example` y cambia `GRAFANA_ADMIN_PASSWORD`.
3. Inicia la aplicación, Prometheus, Pushgateway y Grafana. El script espera los healthchecks y publica cobertura/duración al Pushgateway:

```bash
npm run monitoring:up
```

4. Comprueba los servicios:

```bash
docker compose --profile monitoring ps
curl http://localhost:3000/api/health
curl http://localhost:3000/api/ready
curl http://localhost:3000/metrics
```

4. Abre las interfaces:

| Herramienta | Dirección | Uso |
|---|---|---|
| Microservicio | http://localhost:3000/api/health | Disponibilidad |
| Métricas | http://localhost:3000/metrics | Formato Prometheus |
| Prometheus | http://localhost:9090 | Consultas y targets |
| Grafana | http://localhost:3001 | Dashboard de métricas, alertas y logs |
| Pushgateway | http://localhost:9091 | Métricas CI/CD recibidas |
| Loki | http://localhost:3100/ready | Almacén de logs (se consulta desde Grafana) |

Grafana utiliza el usuario `admin`. La contraseña local predeterminada del Compose es `cambiar-esta-clave`; cámbiala en `.env` antes de compartir o publicar el entorno.

El dashboard se provisiona automáticamente en Grafana bajo la carpeta **DevOps EP3**. Contiene disponibilidad, solicitudes por segundo, porcentaje de respuestas 4xx/5xx, latencia p95, CPU, memoria RSS, cobertura de pruebas, tiempo de build, duración del despliegue, alertas activas, cantidad de logs de error y los logs recientes.

Alloy lee los logs de los contenedores con la etiqueta `devops.logs: loki` mediante el socket de Docker, montado en solo lectura, y usa el campo `level` como etiqueta. Así se pueden filtrar en Grafana, por ejemplo con `{service="microservicio", level="error"}`.

Prometheus evalúa las alertas de `monitoring/alerts.yml` (servicio caído, errores 5xx y latencia). Se ven en http://localhost:9090/alerts.

Para revisar logs estructurados:

```bash
docker compose logs -f microservicio
```

Los logs contienen timestamp, nivel, nombre del servicio, ruta, método, código HTTP y duración. No se escriben archivos de log dentro del contenedor.

Para detener el entorno:

```bash
docker compose --profile monitoring down
```

Los volúmenes de Prometheus y Grafana se conservan. Para borrar también los datos locales guardados:

```bash
docker compose --profile monitoring down -v
```

## 4. Pipeline CI/CD

`.github/workflows/ci.yml` se ejecuta en cada `push` y `pull_request` hacia `develop` y `main`:

```mermaid
flowchart LR
  A[1. Pruebas y calidad] --> C[3. Imagen, escaneo y monitoreo]
  B[2. Dependencias y secretos] --> C
  C --> D[4. Aceptación en Kubernetes con Istio]
  D -->|solo push| E[5. Publicar en Docker Hub]
  E -->|solo main| F{Aprobación} --> G[6. Producción simulada]
```

| Etapa | Qué hace | Qué la detiene |
|---|---|---|
| 0 | Solo en pull requests: valida que la rama de origen pueda integrarse en el destino y que los commits sigan el formato | Una rama o un commit fuera de las convenciones |
| 1 | Pruebas Jest dentro del contenedor, auditoría de cumplimiento, Trivy sobre Dockerfile y Kubernetes, y SonarQube (pull request a `main` y push a `main`) | Prueba fallida, cobertura baja o quality gate rechazado |
| 2 | Gitleaks en todo el historial, `npm audit` y Snyk | Un secreto o una vulnerabilidad alta o crítica |
| 3 | Construye la imagen, la escanea con Trivy, genera su SBOM y la levanta con Prometheus, Grafana y Loki | Vulnerabilidad alta o crítica con parche disponible |
| 4 | Crea un clúster `kind`, instala Istio, despliega y prueba a través del gateway | Cualquier prueba de aceptación fallida |
| 5 | Publica en Docker Hub la misma imagen probada, con el commit como etiqueta | Falla de una etapa anterior |
| 6 | Espera aprobación, despliega en otro clúster y envía métricas a CloudWatch | Falta de aprobación o prueba fallida |

El clúster de producción es simulado: existe solo mientras dura la ejecución. El despliegue persistente en la nube es `.github/workflows/deploy-eks.yml`, de ejecución manual.

**Trazabilidad:** la imagen lleva el commit en su etiqueta y en `/api/version`. Las pruebas de aceptación comprueban que el commit desplegado sea el que inició el pipeline.

### Secretos y variables

En **Settings → Secrets and variables → Actions**. Si falta uno, su paso se omite y el pipeline muestra una advertencia.

| Secreto | Para qué |
|---|---|
| `SONAR_TOKEN` | Análisis en SonarQube Cloud |
| `SNYK_TOKEN` | Análisis de dependencias |
| `DOCKERHUB_USERNAME` y `DOCKERHUB_TOKEN` | Publicar la imagen |
| `AWS_ROLE_TO_ASSUME` | Métricas en CloudWatch y despliegue en EKS |

## 5. Políticas de calidad y cumplimiento

- **Rama `main`:** pull request obligatorio, una aprobación, etapas 1 a 4 en verde y sin force-push (**Settings → Branches**).
- **Environment `production`:** un revisor debe aprobar cada despliegue (**Settings → Environments**).
- **Auditoría automatizada:** `npm run audit` revisa 28 controles y falla si alguien quita uno. Cada control indica la norma que respalda: CIS Docker Benchmark, Kubernetes Pod Security Standards (nivel *restricted*) u OWASP Top 10 CI/CD Security Risks.
- **Pod Security Admission:** el namespace `microservicio` advierte y registra cualquier Pod que no cumpla el nivel *restricted*. No se usa el modo que bloquea porque el contenedor de inicio de Istio necesita el permiso `NET_ADMIN`.
- **Auditoría semanal:** `.github/workflows/seguridad-programada.yml` repite cada lunes los escaneos de secretos, dependencias, configuración e imagen, porque aparecen vulnerabilidades nuevas aunque el código no cambie. Si falla, GitHub avisa por correo.
- **Evidencia:** cada ejecución guarda como artefactos el reporte de cumplimiento (`reports/cumplimiento.json`), el SBOM y la cobertura.
- **Dependabot:** propone actualizaciones semanales de npm, GitHub Actions y la imagen base hacia `develop`.

## 6. Despliegue en AWS EKS

Los manifiestos y scripts están en `k8s/`. El procedimiento paso a paso, IAM, Amazon ECR, CloudWatch, dashboards, validación y limpieza está documentado en [`k8s/README-AWS.md`](k8s/README-AWS.md).

No ejecutar la creación del clúster sin revisar antes los cargos de AWS. Amazon EKS cobra por hora de clúster y también se pagan los nodos EC2, discos EBS, direcciones IP públicas y otros recursos utilizados. Consulta los precios vigentes en https://aws.amazon.com/eks/pricing/.

## 7. Uso de IA en el trabajo

Para cumplir la indicación de la pauta, el equipo debe declarar y citar las herramientas de IA que realmente utilizó. Borrador que el equipo debe revisar y ajustar a lo que realmente hizo:

> Se usó Claude Code (Anthropic) para proponer y escribir cambios en el pipeline, el Dockerfile, los manifiestos de Kubernetes e Istio, las alertas, las pruebas de aceptación y la documentación. [Agregar otras herramientas usadas en EP1, EP2 y EP3.] [Describir cómo el equipo revisó y validó los cambios.]

Las conclusiones y reflexiones individuales deben ser escritas por cada integrante sin apoyo de IA, tal como exige la pauta de la evaluación.
