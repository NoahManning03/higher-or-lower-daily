export { context, reddit, redis, settings } from './preview-fakes.mjs';

export function createServer() {
  throw new Error('The local preview does not start the Devvit server.');
}

export function getServerPort() {
  return 0;
}
