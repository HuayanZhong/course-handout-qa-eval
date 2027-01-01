/** Electron Forge 打包配置（高风险路径：变更需架构师复核）。 */
module.exports = {
  packagerConfig: {
    asar: true,
  },
  rebuildConfig: {},
  // PR CI 不构建 / 发布安装包；maker 与发布（CD）在后续单独评审。
  makers: [],
};
