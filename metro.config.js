const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

module.exports = mergeConfig(getDefaultConfig(__dirname), {
  resolver: {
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
