import { determineRuntimeVersion } from '@vizhub/runtime';

export function previewBlocker(
  info,
  files,
  installedVersion,
) {
  if (
    info.runtime.package !== '@vizhub/runtime' ||
    info.runtime.version !== installedVersion
  ) {
    return 'The recorded Runtime version is not installed.';
  }
  if (
    info.runtime.mode !== 'v1' ||
    determineRuntimeVersion(files) !== info.runtime.mode
  ) {
    return 'This release previews only the recorded v1 HTML entry mode.';
  }
  if (info.externalDependencies || info.limitations) {
    return 'Exact external dependency replay is not available.';
  }
  return null;
}

// The compiled local HTML may contain arbitrary script. Do not allow it
// to request network resources, access the editor origin, or submit forms.
export const portablePreviewCSP =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; " +
  "style-src 'unsafe-inline' blob: data:; connect-src blob: data:; " +
  'img-src blob: data:; font-src blob: data:; media-src blob: data:; ' +
  "base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'";

export function isolatedPreviewHTML(html) {
  // This policy precedes all authored markup and intersects the host CSP.
  return (
    '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
    portablePreviewCSP +
    '">' +
    html
  );
}
