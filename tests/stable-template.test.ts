import { describe, expect, it } from 'vitest';
import { latestStableTemplate, supportsSemanticPalette } from '../shared/stable-template';

const release = (version: string, template_key = 'restaurant-editorial') => ({
  template_key,
  version,
  source_commit: 'a'.repeat(40),
  distribution_hash: 'b'.repeat(64),
  configuration_contract: 1,
  content_contract: 'salitre-v1',
  visual_contract: 2,
});

describe('automatic platform release selection', () => {
  it('orders numerically and excludes preview and unrelated entries', () => {
    expect(
      latestStableTemplate([
        release('0.9.9'),
        release('0.10.0'),
        release('0.11.0-rc.1'),
        release('5.0.0', 'unrelated'),
        release('0.10.7'),
      ])?.version,
    ).toBe('0.10.7');
  });
  it('cannot invent a release when none is available', () => {
    expect(latestStableTemplate([release('1.0.0-beta.2')])).toBeUndefined();
    expect(latestStableTemplate([])).toBeUndefined();
    expect(supportsSemanticPalette('0.9.2')).toBe(false);
    expect(supportsSemanticPalette('0.10.0')).toBe(true);
    expect(supportsSemanticPalette('0.11.0-beta')).toBe(false);
  });
});
