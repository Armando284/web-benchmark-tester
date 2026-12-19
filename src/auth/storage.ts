import path from 'node:path';
import { fileExists } from '../utils/fs.js';
import type { EnvironmentName } from '../types/index.js';

export function authStatePath(env: EnvironmentName): string {
  return path.resolve(process.cwd(), 'playwright', '.auth', `${env}.json`);
}

export async function hasAuthState(env: EnvironmentName): Promise<boolean> {
  return fileExists(authStatePath(env));
}
