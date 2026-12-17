export type PageObservation = {
  cname?: string | null;
  https_enforced?: boolean;
  https_certificate?: { state: string } | null;
};

export function describeDomain(
  hostname: string,
  verified: boolean,
  pages: PageObservation | null,
  dns: boolean | null,
) {
  const https = pages?.https_certificate?.state === 'approved';
  if (!pages) return { phase: 'unavailable', https: null } as const;
  if (pages.cname !== hostname) return { phase: 'configuration', https: false } as const;
  if (dns === false) return { phase: 'dns', https } as const;
  if (!https && dns === true) return { phase: 'certificate', https: false } as const;
  if (!https || (dns === null && !verified)) return { phase: 'activation', https } as const;
  if (!pages.https_enforced) return { phase: 'redirect', https: true } as const;
  if (!verified) return { phase: 'ready_to_deploy', https: true } as const;
  return { phase: 'verified', https: true } as const;
}
