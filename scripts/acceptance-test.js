// Pruebas de aceptación: verifican por HTTP el servicio ya desplegado.
const assert = require('node:assert/strict');

const baseUrl = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const expectedCommit = process.env.EXPECTED_COMMIT;
const maxP95Ms = 500;

const get = (path) => fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(5000) });

async function waitUntilReady() {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      if ((await get('/api/ready')).ok) return;
    } catch {
      // Todavía no acepta conexiones; se reintenta.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`El servicio no estuvo listo en ${baseUrl}`);
}

const checks = {
  'el servicio informa que está sano': async () => {
    const response = await get('/api/health');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'success');
  },
  'la versión desplegada corresponde al commit esperado': async () => {
    const { commit } = await (await get('/api/version')).json();
    if (expectedCommit) assert.equal(commit, expectedCommit);
    else assert.ok(commit);
  },
  'una ruta inexistente devuelve 404': async () => {
    assert.equal((await get('/api/no-existe')).status, 404);
  },
  [`100 solicitudes sin errores y p95 menor a ${maxP95Ms} ms`]: async () => {
    const times = [];
    for (let index = 0; index < 100; index += 1) {
      const start = performance.now();
      const response = await get('/api/health');
      await response.text();
      times.push(performance.now() - start);
      assert.equal(response.status, 200);
    }
    const p95 = times.sort((a, b) => a - b)[94];
    assert.ok(p95 < maxP95Ms, `p95 = ${p95.toFixed(1)} ms`);
  }
};

async function main() {
  await waitUntilReady();
  let failures = 0;
  for (const [name, check] of Object.entries(checks)) {
    try {
      await check();
      console.log(`OK    ${name}`);
    } catch (error) {
      failures += 1;
      console.error(`FALLA ${name}: ${error.message}`);
    }
  }
  if (failures > 0) throw new Error(`${failures} prueba(s) de aceptación fallaron.`);
  console.log('Pruebas de aceptación correctas.');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
