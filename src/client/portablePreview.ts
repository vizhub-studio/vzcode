import type { FileCollection } from '@vizhub/viz-types';
import type { PortableVizInfo } from '../server/portableVizSession.js';
import { previewBlocker as portableBlocker } from '../../packages/viz-dev-server/policy.mjs';
export { isolatedPreviewHTML, portablePreviewCSP } from '../../packages/viz-dev-server/policy.mjs';

export function previewBlocker(
  info: PortableVizInfo,
  files: FileCollection,
  installedVersion: string,
): string | null {
  const reason = portableBlocker(info, files, installedVersion);
  return reason ? reason + ' Source can still be edited and saved.' : null;
}
