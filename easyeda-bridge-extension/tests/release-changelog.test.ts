import { describe, expect, it } from 'vitest';
import { buildPackagedChangelog, hasReleaseHeading } from '../scripts/release-changelog.mjs';
import { findPhoneLikeContent } from '../scripts/marketplace-phone-content.mjs';

const rootChangelog = [
  '# Changelog',
  '',
  '## [1.33.0](https://github.com/o/r/compare/v1.32.0...v1.33.0) (2026-12-28)',
  '',
  '### Features',
  '',
  '* **cloud:** add a thing ([#1360](https://github.com/o/r/issues/1360)) ([45bf123](https://github.com/o/r/commit/45bf123))',
  '* **ci:** pin image 20261228 ([#1361](https://github.com/o/r/issues/1361))',
  '',
  '## [1.1.0-rc.1] - 2026-09-29',
  '',
  '- Candidate only note',
  '',
  '## v0.1.0 (2026-05)',
  '',
  '- First release',
  '',
].join('\r\n');

describe('packaged Marketplace changelog', () => {
  const packaged = buildPackagedChangelog('# Changelog\n\nNotes.\n', rootChangelog);

  it('has a dated entry for every released version', () => {
    expect(packaged).toContain('## 1.33.0 (released 28 December 2026)');
    expect(packaged).toContain('## 0.1.0 (released May 2026)');
    expect(packaged).toContain('- cloud: add a thing\n');
    expect(packaged).toContain('- First release\n');
    expect(packaged.indexOf('Notes.')).toBeGreaterThan(packaged.indexOf('## 0.1.0'));
  });

  it('carries no links, commit hashes or digit runs the review reads as a phone number', () => {
    expect(packaged).not.toContain('](');
    expect(packaged).not.toContain('45bf123');
    expect(findPhoneLikeContent(packaged, 'CHANGELOG.md')).toEqual([]);
  });

  it('does not attribute the notes of an unlisted heading to the release above it', () => {
    expect(packaged).not.toContain('Candidate only note');
  });

  it('finds the heading for the manifest version only', () => {
    expect(hasReleaseHeading(packaged, '1.33.0')).toBe(true);
    expect(hasReleaseHeading(packaged, '1.3.0')).toBe(false);
    expect(hasReleaseHeading(packaged, '1.34.0')).toBe(false);
  });
});
