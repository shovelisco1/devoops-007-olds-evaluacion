# Cómo trabajamos en este repositorio

## Ramas

| Rama | Propósito | Nace de | Se integra en | Duración |
|---|---|---|---|---|
| `main` | Código en producción. Cada merge inicia el despliegue | — | — | Permanente |
| `develop` | Integración de lo que irá en la próxima versión | `main` | `main` | Permanente |
| `feature/<descripcion>` | Una funcionalidad nueva | `develop` | `develop` | Temporal |
| `hotfix/<descripcion>` | Corrección urgente de producción | `main` | `main` y después `develop` | Temporal |

Nombres en minúscula y con guiones: `feature/endpoint-version`, `hotfix/json-invalido`.

```mermaid
gitGraph
  commit id: "producción"
  branch develop
  branch feature/endpoint-version
  commit id: "feat"
  checkout develop
  merge feature/endpoint-version
  checkout main
  merge develop tag: "release"
  branch hotfix/json-invalido
  commit id: "fix"
  checkout main
  merge hotfix/json-invalido tag: "hotfix"
  checkout develop
  merge hotfix/json-invalido
```

## Modelos de ramificación comparados

| Modelo | Cómo funciona | Conviene cuando |
|---|---|---|
| Git Flow | `main` + `develop` + ramas temporales | Hay versiones y una etapa de integración antes de producción |
| GitHub Flow | Solo `main` + ramas cortas con pull request | Se despliega muchas veces al día |
| Trunk-based | Todos integran en `main` a diario, con feature flags | El equipo es maduro y tiene pruebas muy completas |

Usamos una versión simplificada de Git Flow, sin ramas `release/*`.

### Justificación del equipo

> **Pendiente:** el equipo debe escribir aquí, con sus palabras, por qué eligió este modelo frente a los otros dos.

## Commits

Formato: `tipo: descripción en presente`, y en el cuerpo qué se decidió y por qué.

| Tipo | Uso |
|---|---|
| `feat` | Funcionalidad nueva |
| `fix` | Corrección de un error |
| `ci` | Cambios del pipeline |
| `docs` | Documentación |
| `test` | Pruebas |
| `chore` | Dependencias y mantenimiento |

## Validación automática

En cada pull request, la etapa **0. Convenciones de ramas y commits** del pipeline (`scripts/check-conventions.js`) rechaza:

- Una rama que no puede ir a ese destino. Por ejemplo, una `feature/*` directo a `main`.
- Un commit que no siga el formato `tipo: descripción`.

Dependabot usa el prefijo `chore(deps)` para cumplir la misma regla.

## Pull requests

1. Nadie hace push directo a `main` ni a `develop`.
2. Cada pull request trata un solo tema y completa la plantilla.
3. Debe aprobarlo otra persona y el pipeline debe estar en verde.
4. Se integra con **Create a merge commit**, para conservar el historial de cada rama.
5. La rama temporal se elimina después del merge.
