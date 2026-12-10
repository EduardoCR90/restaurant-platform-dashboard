import type { AdditionalLanguage } from './localization.ts';

export class TranslationError extends Error {
  constructor(
    public readonly category: 'configuration' | 'limit' | 'provider' | 'connection' | 'format',
    public readonly status?: number,
  ) {
    super(category);
  }
}

export function azureTranslator(
  env: (name: string) => string | undefined,
  fetcher: typeof fetch = fetch,
) {
  const credential = env('AZURE_TRANSLATOR_KEY')?.trim();
  const region = env('AZURE_TRANSLATOR_REGION')?.trim();
  let endpoint: URL;
  try {
    endpoint = new URL(env('AZURE_TRANSLATOR_ENDPOINT') ?? '');
  } catch {
    throw new TranslationError('configuration');
  }
  const custom = endpoint.hostname.endsWith('.cognitiveservices.azure.com');
  if (
    !credential ||
    !region ||
    endpoint.protocol !== 'https:' ||
    endpoint.port ||
    endpoint.username ||
    endpoint.password ||
    !(
      custom ||
      endpoint.hostname === 'api.cognitive.microsofttranslator.com' ||
      endpoint.hostname.endsWith('.api.cognitive.microsofttranslator.com')
    )
  )
    throw new TranslationError('configuration');
  endpoint.pathname = custom ? '/translator/text/v3.0/translate' : '/translate';
  endpoint.hash = '';
  return async (sources: string[], language: AdditionalLanguage): Promise<string[]> => {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      'api-version': '3.0',
      from: 'es',
      to: language,
      textType: 'plain',
    }).toString();
    let result: Response;
    try {
      result = await fetcher(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'Ocp-Apim-Subscription-Key': credential,
          'Ocp-Apim-Subscription-Region': region,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(sources.map((Text) => ({ Text }))),
      });
    } catch {
      throw new TranslationError('connection');
    }
    if (!result.ok) throw new TranslationError('provider', result.status);
    const data = await result.json().catch(() => null);
    if (!Array.isArray(data) || data.length !== sources.length)
      throw new TranslationError('format');
    return data.map((item) => {
      const match = item?.translations?.find(
        (translation: { to?: string }) => translation.to === language,
      );
      if (typeof match?.text !== 'string' || !match.text.trim())
        throw new TranslationError('format');
      return match.text;
    });
  };
}
