/*
 * Container manipulation helpers — used by the crash-recovery and
 * provisioning-failure scenarios. We hit the docker socket directly
 * via dockerode rather than shelling out to `docker` so test failures
 * surface as proper exceptions.
 */

import Docker from 'dockerode';

const docker = new Docker();

const NAME_PREFIX = 'turnstyle-';

export async function killService(name: string): Promise<void> {
  const container = docker.getContainer(`${NAME_PREFIX}${name}`);
  await container.kill().catch((err) => {
    // Already dead is fine.
    if (!String(err.message).includes('is not running')) throw err;
  });
}

export async function startService(name: string): Promise<void> {
  const container = docker.getContainer(`${NAME_PREFIX}${name}`);
  await container.start().catch((err) => {
    // Already running is fine.
    if (!String(err.message).includes('already started')) throw err;
  });
  // Give it a moment to bind ports.
  await new Promise((r) => setTimeout(r, 2_000));
}

export async function restartService(name: string): Promise<void> {
  const container = docker.getContainer(`${NAME_PREFIX}${name}`);
  await container.restart();
  await new Promise((r) => setTimeout(r, 2_000));
}

export async function pauseService(name: string): Promise<void> {
  await docker.getContainer(`${NAME_PREFIX}${name}`).pause();
}

export async function unpauseService(name: string): Promise<void> {
  await docker.getContainer(`${NAME_PREFIX}${name}`).unpause().catch((err) => {
    if (!String(err.message).includes('is not paused')) throw err;
  });
}
