// Auditoría automatizada de cumplimiento. Cada control indica la norma o buena práctica
// que respalda. Escribe reports/cumplimiento.json como evidencia para la auditoría.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => {
  const fullPath = path.join(root, relativePath);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
};
const exists = (relativePath) => fs.existsSync(path.join(root, relativePath));

const dockerfile = read('Dockerfile');
const compose = read('docker-compose.yml');
const gitignore = read('.gitignore');
const workflow = read('.github/workflows/ci.yml');
const kubernetes = read('k8s/app.yaml');
const namespaces = read('k8s/namespace.yaml');
const hpa = read('k8s/hpa.yaml');

const CIS_DOCKER = 'CIS Docker Benchmark';
const PSS = 'Kubernetes Pod Security Standards (restricted)';
const OWASP = 'OWASP Top 10 CI/CD Security Risks';

const controls = [
  ['Imagen ejecutada sin root', CIS_DOCKER, /USER\s+1000:1000/.test(dockerfile)],
  ['Imagen con HEALTHCHECK', CIS_DOCKER, /HEALTHCHECK/.test(dockerfile)],
  ['Imagen base mínima y con versión fija', CIS_DOCKER, /FROM\s+gcr\.io\/distroless\/\S+:\S+\s+AS\s+production/.test(dockerfile)],
  ['Compose: sistema de archivos de solo lectura', CIS_DOCKER, /read_only:\s*true/.test(compose)],
  ['Compose: sin privilegios adicionales', CIS_DOCKER, /no-new-privileges:true/.test(compose)],
  ['Compose: sin capabilities de Linux', CIS_DOCKER, /cap_drop:[\s\S]*?-\s*ALL/.test(compose)],
  ['Compose: límites de memoria, CPU y procesos', CIS_DOCKER, /memory:\s*256M/.test(compose) && /cpus:/.test(compose) && /pids:/.test(compose)],
  ['Kubernetes: contenedor sin root', PSS, /runAsNonRoot:\s*true/.test(kubernetes)],
  ['Kubernetes: sin elevación de privilegios', PSS, /allowPrivilegeEscalation:\s*false/.test(kubernetes)],
  ['Kubernetes: sin capabilities de Linux', PSS, /capabilities:[\s\S]*?drop:[\s\S]*?-\s*ALL/.test(kubernetes)],
  ['Kubernetes: perfil seccomp RuntimeDefault', PSS, /seccompProfile:[\s\S]*?type:\s*RuntimeDefault/.test(kubernetes)],
  ['Kubernetes: sistema de archivos de solo lectura', 'Buena práctica de Kubernetes', /readOnlyRootFilesystem:\s*true/.test(kubernetes)],
  ['Kubernetes: Pod Security Admission activo', PSS, /pod-security\.kubernetes\.io\/warn:\s*restricted/.test(namespaces)],
  ['Kubernetes: límites de recursos y autoescalado', 'Buena práctica de Kubernetes', /limits:/.test(kubernetes) && /kind:\s*HorizontalPodAutoscaler/.test(hpa)],
  ['Archivo .env excluido de Git', `${OWASP}: higiene de credenciales`, /^\.env$/m.test(gitignore)],
  ['Búsqueda de secretos en todo el historial', `${OWASP}: higiene de credenciales`, workflow.includes('gitleaks')],
  ['Dependencias reproducibles (package-lock.json)', `${OWASP}: abuso de la cadena de dependencias`, exists('package-lock.json')],
  ['Vulnerabilidades de dependencias bloqueantes', `${OWASP}: abuso de la cadena de dependencias`, workflow.includes('npm audit --audit-level=high')],
  ['Actualización automática de dependencias', `${OWASP}: abuso de la cadena de dependencias`, exists('.github/dependabot.yml')],
  ['Escaneo de vulnerabilidades de la imagen', `${OWASP}: integridad de artefactos`, /trivy[\s\S]*?image/.test(workflow)],
  ['Escaneo de configuración (Dockerfile y Kubernetes)', CIS_DOCKER, /trivy[\s\S]*?config/.test(workflow)],
  ['Inventario de componentes (SBOM)', `${OWASP}: integridad de artefactos`, workflow.includes('cyclonedx')],
  ['Análisis estático de código (SonarQube)', 'Política de calidad del proyecto', workflow.includes('sonarqube-scan-action')],
  ['Pruebas dentro del contenedor con cobertura mínima', 'Política de calidad del proyecto', workflow.includes('--target test') && /coverageThreshold/.test(read('package.json'))],
  ['Pruebas de aceptación antes de producción', 'Política de calidad del proyecto', workflow.includes('npm run test:acceptance')],
  ['Convenciones de ramas y commits validadas', 'Política de colaboración (CONTRIBUTING.md)', workflow.includes('check-conventions')],
  ['Aprobación obligatoria antes de producción', `${OWASP}: control insuficiente del flujo`, /environment:\s*production/.test(workflow)]
];

const files = ['app.js', 'index.js', 'metrics.js', 'logger.js', 'Dockerfile', 'docker-compose.yml', 'k8s/app.yaml'];
const leakedFiles = files.filter((file) => /\bAKIA[0-9A-Z]{16}\b|-----BEGIN (?:RSA|OPENSSH|EC) PRIVATE KEY-----/.test(read(file)));
controls.push(['Sin credenciales incrustadas en el código', `${OWASP}: higiene de credenciales`, leakedFiles.length === 0]);

const results = controls.map(([control, standard, passed]) => ({ control, standard, passed: Boolean(passed) }));
const failed = results.filter((result) => !result.passed);

fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
fs.writeFileSync(path.join(root, 'reports', 'cumplimiento.json'), `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA || 'local',
  passed: results.length - failed.length,
  total: results.length,
  results
}, null, 2)}\n`);

for (const result of results) {
  console.log(`${result.passed ? 'OK   ' : 'FALLA'} ${result.control} [${result.standard}]`);
}
if (failed.length > 0) {
  console.error(`AUDITORÍA DE CUMPLIMIENTO: FALLIDA (${failed.length} de ${results.length} controles)`);
  process.exit(1);
}
console.log(`AUDITORÍA DE CUMPLIMIENTO: CORRECTA (${results.length} controles)`);
