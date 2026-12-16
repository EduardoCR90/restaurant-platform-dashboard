type SanityTarget = { external_project_id: string; external_dataset: string };

export function sanityBrandingAsset(value: unknown, integration: SanityTarget | undefined) {
  const ref =
    typeof value === 'string'
      ? value
      : (value as { asset?: { _ref?: string } } | undefined)?.asset?._ref;
  const match = ref?.match(/^image-([a-z0-9]+)-(\d+x\d+)-(jpg|png|webp)$/);
  if (
    !match ||
    !integration ||
    !/^[a-z0-9]{1,32}$/.test(integration.external_project_id) ||
    !/^[a-z0-9_-]{1,64}$/.test(integration.external_dataset)
  )
    return null;
  const { external_project_id, external_dataset } = integration;
  return `https://cdn.sanity.io/images/${external_project_id}/${external_dataset}/${match[1]}-${match[2]}.${match[3]}?w=192&h=192&fit=max&fm=png`;
}

export function publicMenuUrl(base: string | undefined) {
  if (!base) return null;
  try {
    const url = new URL(base);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.port ||
      !url.hostname.includes('.') ||
      /^[0-9.]+$/.test(url.hostname) ||
      /\.(localhost|test|invalid|local)$/.test(url.hostname) ||
      url.hostname === 'example.com'
    )
      return null;
    url.pathname = url.pathname.replace(/\/+$/, '') + '/carta/';
    return url.href;
  } catch {
    return null;
  }
}
