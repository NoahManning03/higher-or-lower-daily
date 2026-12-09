/** Menu navigation stays on Reddit. Anything else is dropped. */
export function redditUrl(pathOrUrl: string): string {
  if (
    pathOrUrl.startsWith('https://www.reddit.com/') ||
    pathOrUrl.startsWith('https://reddit.com/') ||
    pathOrUrl.startsWith('https://old.reddit.com/')
  ) {
    return pathOrUrl;
  }
  if (pathOrUrl.startsWith('/')) return `https://www.reddit.com${pathOrUrl}`;
  return '';
}
