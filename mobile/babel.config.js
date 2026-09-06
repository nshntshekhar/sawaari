module.exports = function (api) {
  api.cache(true);
  // No module-resolver alias on purpose: npm workspaces already symlinks
  // node_modules/@sawaari/shared to ../shared, so Metro resolves it from the
  // built dist. Run `npm run build --workspace @sawaari/shared` once before
  // starting the app (the root `npm run build` does it).
  return { presets: ['babel-preset-expo'] };
};
