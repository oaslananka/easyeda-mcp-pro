// The Marketplace review rejects a package whose changelog does not name the
// submitted version. Release automation maintains the repository changelog, so
// the packaged one is derived from it instead of being edited by hand.
import { findPhoneLikeContent } from './marketplace-phone-content.mjs';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const RELEASE_HEADING = /^## \[?v?(\d+\.\d+\.\d+)\]?.*\((\d{4})-(\d{2})(?:-(\d{2}))?\)\s*$/;

// Numeric dates read as phone numbers to the review, so months are spelled out.
function releaseHeading([, version, year, month, day]) {
  const date = [day ? Number(day) : undefined, MONTHS[Number(month) - 1], year]
    .filter(Boolean)
    .join(' ');
  return `## ${version} (released ${date})`;
}

function releaseNote(line) {
  const note = /^[*-] (.*)$/.exec(line)?.[1];
  if (!note) return undefined;
  const text = note
    .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/,? closes .*$/, '')
    .replaceAll('**', '')
    .trim();
  return findPhoneLikeContent(text, 'CHANGELOG.md').length ? undefined : `- ${text}`;
}

export function buildPackagedChangelog(extensionNotes, repositoryChangelog) {
  const releases = [];
  for (const line of repositoryChangelog.replace(/\r\n/g, '\n').split('\n')) {
    const heading = RELEASE_HEADING.exec(line);
    if (heading) releases.push([releaseHeading(heading), '']);
    else if (releases.length) {
      const note = releaseNote(line);
      if (note) releases.at(-1).push(note);
    }
  }
  const history = releases.map((release) => release.join('\n').trimEnd()).join('\n\n');
  const notes = extensionNotes
    .replace(/\r\n/g, '\n')
    .replace(/^# Changelog\n+/, '')
    .trim();
  return ['# Changelog', history, notes].filter(Boolean).join('\n\n') + '\n';
}

export function hasReleaseHeading(changelog, version) {
  return changelog.split('\n').some((line) => line.startsWith(`## ${version} (released `));
}
