const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

module.exports = mergeConfig(getDefaultConfig(__dirname), {
  resolver: {
    // @turnkey/crypto depends on @peculiar/* packages that can only be resolved through their
    // package exports, which this version of Metro leaves off. On for those alone, so that no
    // other package resolves differently.
    resolveRequest: (context, moduleName, platform) =>
      context.resolveRequest(
        moduleName.startsWith('@peculiar/')
          ? {...context, unstable_enablePackageExports: true}
          : context,
        moduleName,
        platform,
      ),
  },
});
