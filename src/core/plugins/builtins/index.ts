import { PluginKernel } from '../kernel';
import { classicRulesetPlugin } from './classicRulesetPlugin';
import { expertRulesetPlugin } from './expertRulesetPlugin';
import { standardPatchesPlugin } from './standardPatchesPlugin';
import { baseRegionsLayersPlugin } from './baseRegionsLayersPlugin';

export const BUILTIN_PLUGINS = [
  classicRulesetPlugin,
  expertRulesetPlugin,
  standardPatchesPlugin,
  baseRegionsLayersPlugin,
];

export function createDefaultPluginKernel(): PluginKernel {
  const kernel = new PluginKernel();
  kernel.registerMany(BUILTIN_PLUGINS);
  return kernel;
}

export {
  classicRulesetPlugin,
  expertRulesetPlugin,
  standardPatchesPlugin,
  baseRegionsLayersPlugin,
};
