export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@devvit/web/server') {
    return {
      shortCircuit: true,
      url: new URL('./preview-devvit-server.mjs', import.meta.url).href,
    };
  }
  return nextResolve(specifier, context);
}
