import {
  templateReleaseSchema,
  templateVersion,
  type TemplateRelease,
} from './platform-contract.ts';

const publicTemplate = 'restaurant-editorial';

export function compareTemplateVersions(left: string, right: string) {
  const b = right.split('.');
  for (const [index, part] of left.split('.').entries()) {
    const difference = BigInt(part) - BigInt(b[index]);
    if (difference) return difference > 0n ? 1 : -1;
  }
  return 0;
}

export function latestStableTemplate(rows: readonly unknown[]): TemplateRelease | undefined {
  let latest: TemplateRelease | undefined;
  for (const row of rows) {
    const parsed = templateReleaseSchema.safeParse(row);
    if (!parsed.success || parsed.data.template_key !== publicTemplate) continue;
    if (!latest || compareTemplateVersions(parsed.data.version, latest.version) > 0)
      latest = parsed.data;
  }
  return latest;
}

export function supportsSemanticPalette(version: string | undefined) {
  return (
    !!version &&
    templateVersion.safeParse(version).success &&
    compareTemplateVersions(version, '0.10.0') >= 0
  );
}

export function supportsExtendedPresets(version: string | undefined) {
  return (
    !!version &&
    templateVersion.safeParse(version).success &&
    compareTemplateVersions(version, '0.11.0') >= 0
  );
}
