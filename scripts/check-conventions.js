// Valida en cada pull request que se respete el flujo de ramas y el formato de commits
// descritos en CONTRIBUTING.md. Uso: BASE_REF, HEAD_REF, BASE_SHA y HEAD_SHA como variables.
const { execFileSync } = require('node:child_process');

const { BASE_REF, HEAD_REF, BASE_SHA, HEAD_SHA } = process.env;
if (!BASE_REF || !HEAD_REF || !BASE_SHA || !HEAD_SHA) {
  console.error('Faltan BASE_REF, HEAD_REF, BASE_SHA o HEAD_SHA.');
  process.exit(1);
}

const errors = [];

// Qué ramas pueden integrarse en cada destino (Git Flow simplificado).
const allowedSources = {
  develop: [/^feature\/[a-z0-9][a-z0-9-]*$/, /^hotfix\/[a-z0-9][a-z0-9-]*$/, /^dependabot\//],
  main: [/^develop$/, /^hotfix\/[a-z0-9][a-z0-9-]*$/]
};
const rules = allowedSources[BASE_REF];
if (!rules) {
  errors.push(`No se aceptan pull requests hacia "${BASE_REF}".`);
} else if (!rules.some((rule) => rule.test(HEAD_REF))) {
  errors.push(`La rama "${HEAD_REF}" no puede integrarse en "${BASE_REF}". Revisa CONTRIBUTING.md.`);
}

// Conventional Commits: tipo(alcance opcional): descripción.
const commitFormat = /^(feat|fix|ci|docs|test|chore|build|refactor|perf|style|revert)(\([a-z0-9._-]+\))?!?: \S.{2,}$/;
const log = execFileSync('git', ['log', '--no-merges', '--format=%h%x09%s', `${BASE_SHA}..${HEAD_SHA}`], { encoding: 'utf8' });
const commits = log.split('\n').filter(Boolean).map((line) => line.split('\t'));
for (const [hash, subject] of commits) {
  if (!commitFormat.test(subject) && !subject.startsWith('Revert "')) {
    errors.push(`Commit ${hash} no sigue el formato "tipo: descripción": ${subject}`);
  }
}

if (errors.length > 0) {
  console.error('CONVENCIONES DEL REPOSITORIO: INCUMPLIDAS');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`CONVENCIONES DEL REPOSITORIO: CORRECTAS (${HEAD_REF} -> ${BASE_REF}, ${commits.length} commits revisados)`);
