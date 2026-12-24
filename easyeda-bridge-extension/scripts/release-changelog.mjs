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

// A release heading is `## [x.y.z](url) (YYYY-MM-DD)` or `## vx.y.z (YYYY-MM)`.
// Numeric dates read as phone numbers to the review, so months are spelled out.
function releaseHeading(line) {
  if (!line.startsWith('## ')) return undefined;
  const title = line.slice(3).replace('[', '').replace(/^v/, '');
  const version = title.split(/[\] (]/, 1)[0];
  const [year, month, day] = title.slice(title.lastIndexOf('(') + 1).split(/[-)]/);
  const monthName = MONTHS[Number(month) - 1];
  if (version.split('.').length !== 3 || !monthName) return undefined;
  const date = [Number(day) || undefined, monthName, year].filter(Boolean).join(' ');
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
  let current;
  for (const line of repositoryChangelog.replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('## ')) {
      const heading = releaseHeading(line);
      current = heading ? [heading, ''] : undefined;
      if (current) releases.push(current);
    } else {
      const note = current && releaseNote(line);
      if (note) current.push(note);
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
