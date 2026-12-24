import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKSUM_MANIFEST_NAME, verifyChecksumManifest } from './checksums.mjs';
import { findPhoneLikeContent } from './marketplace-phone-content.mjs';
import { hasReleaseHeading } from './release-changelog.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, '..');

const marketplaceMedia = [
  'images/marketplace-native-menu.jpg',
  'images/marketplace-ai-connections.jpg',
];
const required = ['dist/index.js', 'extension.json', 'images/logo.png', ...marketplaceMedia];
const marketplaceSourceFiles = ['README.md', 'CHANGELOG.md'];

function resolvePathWithinRoot(candidate) {
  if (typeof candidate !== 'string' || !candidate || isAbsolute(candidate)) return undefined;
  if (/^[A-Za-z]:[\\/]/.test(candidate) || candidate.startsWith('\\\\')) return undefined;
  const pathSegments = candidate.split(/[\\/]+/);
  if (pathSegments.some((segment) => !segment || segment === '.' || segment === '..'))
    return undefined;
  return `${root}${sep}${pathSegments.join(sep)}`;
}

function resolveTrustedPythonExecutable() {
  if (process.platform === 'win32') {
    const windowsRoot = process.env.SystemRoot ?? String.raw`C:\Windows`;
    const launcher = join(windowsRoot, 'py.exe');
    if (existsSync(launcher)) return launcher;
    throw new Error(`trusted Python launcher not found at ${launcher}`);
  }

  const executable = '/usr/bin/python3';
  if (existsSync(executable)) return executable;
  throw new Error(`trusted Python executable not found at ${executable}`);
}

function trustedPythonArgs(args) {
  return process.platform === 'win32' ? ['-3', ...args] : args;
}

function readPngDimensions(path) {
  const buffer = readFileSync(path);
  const pngSignature = '89504e470d0a1a0a';
  if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== pngSignature) {
    throw new Error('not a PNG file');
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

let ok = true;
for (const f of required) {
  const p = join(root, f);
  if (!existsSync(p)) {
    console.error(`MISSING: ${f}`);
    ok = false;
  } else {
    const size = statSync(p).size;
    if (size === 0) {
      console.error(`EMPTY FILE: ${f}`);
      ok = false;
    } else {
      console.log(`OK: ${f} (${size} bytes)`);
    }
  }
}

for (const f of marketplaceSourceFiles) {
  const p = join(root, f);
  if (!existsSync(p)) {
    console.error(`MISSING MARKETPLACE SOURCE FILE: ${f}`);
    ok = false;
  } else {
    const size = statSync(p).size;
    if (size === 0) {
      console.error(`EMPTY MARKETPLACE SOURCE FILE: ${f}`);
      ok = false;
    } else {
      console.log(`OK: marketplace source file ${f} (${size} bytes)`);
      const phoneLikeMatches = findPhoneLikeContent(readFileSync(p, 'utf8'));
      if (phoneLikeMatches.length > 0) {
        console.error(`MARKETPLACE SOURCE FILE HAS PHONE-LIKE CONTENT: ${f}`);
        for (const match of phoneLikeMatches.slice(0, 5)) console.error(`  ${match}`);
        ok = false;
      }
    }
  }
}

// All file paths are fixed, packaged review assets, never user input.
function verifyMarketplaceJpeg(bytes, media, readme) {
  if (!readme.includes('](' + media + ')')) {
    console.error('MARKETPLACE README DOES NOT REFERENCE: ' + media);
    return false;
  }
  if (
    bytes.length < 4 ||
    bytes.subarray(0, 2).toString('hex') !== 'ffd8' ||
    bytes.subarray(-2).toString('hex') !== 'ffd9' ||
    bytes.length > 150000
  ) {
    console.error('INVALID MARKETPLACE JPEG: ' + media);
    return false;
  }
  return true;
}
if (ok) {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const nativeMenu = verifyMarketplaceJpeg(
    readFileSync(join(root, 'images/marketplace-native-menu.jpg')),
    'images/marketplace-native-menu.jpg',
    readme,
  );
  const aiConnections = verifyMarketplaceJpeg(
    readFileSync(join(root, 'images/marketplace-ai-connections.jpg')),
    'images/marketplace-ai-connections.jpg',
    readme,
  );
  ok = nativeMenu && aiConnections;
}

const manifestPath = join(root, 'extension.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const entry = typeof manifest.entry === 'string' ? manifest.entry : '';
const normalizedEntry = entry.replace(/^\.\//, '');
const entryCandidates = [normalizedEntry, `${normalizedEntry}.js`];
const entryCandidatePaths = entryCandidates.map(resolvePathWithinRoot);
const entryEscapesRoot = entryCandidatePaths.includes(undefined);
if (
  !entry ||
  entryEscapesRoot ||
  !entryCandidatePaths.some((candidate) => candidate !== undefined && existsSync(candidate))
) {
  console.error(`INVALID ENTRY: ${entry || '<missing>'}`);
  ok = false;
} else {
  console.log(`OK: manifest entry (${entry})`);
}

const marketplaceRequiredManifestFields = [
  'name',
  'uuid',
  'displayName',
  'description',
  'version',
  'publisher',
  'license',
  'categories',
  'keywords',
  'images',
  'entry',
  'repository',
  'homepage',
  'bugs',
];
for (const field of marketplaceRequiredManifestFields) {
  if (manifest[field] === undefined || manifest[field] === null || manifest[field] === '') {
    console.error(`MISSING MARKETPLACE MANIFEST FIELD: ${field}`);
    ok = false;
  }
}

if (typeof manifest.description !== 'string' || manifest.description.length < 80) {
  console.error('MARKETPLACE DESCRIPTION TOO SHORT: expected at least 80 characters');
  ok = false;
} else {
  console.log(`OK: marketplace description (${manifest.description.length} chars)`);
}

if (!Array.isArray(manifest.keywords) || manifest.keywords.length < 5) {
  console.error('MARKETPLACE KEYWORDS TOO SHORT: expected at least 5 keywords');
  ok = false;
} else {
  console.log(`OK: marketplace keywords (${manifest.keywords.length})`);
}

if (typeof manifest.bugs !== 'string' || !/^https?:\/\//.test(manifest.bugs)) {
  console.error('MARKETPLACE BUGS FIELD INVALID: expected an HTTP(S) URL string');
  ok = false;
} else {
  console.log('OK: marketplace bugs URL string');
}

const logoPath = join(root, 'images', 'logo.png');
try {
  const { width, height } = readPngDimensions(logoPath);
  const probe = `${width}x${height}`;
  if (width < 200 || height < 200) {
    console.error(`MARKETPLACE LOGO TOO SMALL: ${probe}; expected at least 200x200`);
    ok = false;
  } else if (width !== height) {
    console.error(`MARKETPLACE LOGO NOT SQUARE: ${probe}`);
    ok = false;
  } else {
    console.log(`OK: marketplace logo size (${probe})`);
  }
} catch (error) {
  console.error(`FAILED TO INSPECT MARKETPLACE LOGO: ${error}`);
  ok = false;
}

const packagePath = join(root, '..', 'easyeda-bridge-extension.eext');
const checksumPath = join(root, '..', CHECKSUM_MANIFEST_NAME);
if (!existsSync(packagePath)) {
  console.error('MISSING: easyeda-bridge-extension.eext');
  ok = false;
}
if (!existsSync(checksumPath)) {
  console.error(`MISSING: ${CHECKSUM_MANIFEST_NAME}`);
  ok = false;
}
if (existsSync(packagePath) && existsSync(checksumPath)) {
  const result = await verifyChecksumManifest({ root, packagePath, manifestPath: checksumPath });
  if (!result.ok) {
    for (const error of result.errors) console.error(`CHECKSUM: ${error}`);
    ok = false;
  } else {
    console.log(`OK: ${CHECKSUM_MANIFEST_NAME}`);
  }
}

if (existsSync(packagePath)) {
  try {
    const pythonExecutable = resolveTrustedPythonExecutable();
    const listing = execFileSync(
      pythonExecutable,
      trustedPythonArgs(['-m', 'zipfile', '-l', packagePath]),
      {
        encoding: 'utf8',
      },
    );
    for (const packagedFile of [
      'README.md',
      'CHANGELOG.md',
      'extension.json',
      'dist/index.js',
      'images/logo.png',
      ...marketplaceMedia,
    ]) {
      if (!listing.includes(packagedFile)) {
        console.error(`PACKAGE MISSING MARKETPLACE FILE: ${packagedFile}`);
        ok = false;
      } else {
        console.log(`OK: packaged marketplace file ${packagedFile}`);
      }
    }

    const packageContent = execFileSync(
      pythonExecutable,
      trustedPythonArgs([
        '-c',
        "import json, sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); files=['README.md','CHANGELOG.md','extension.json','dist/index.js']; print(json.dumps([z.read(f).decode('utf-8') for f in files]))",
        packagePath,
      ]),
      { encoding: 'utf8', maxBuffer: 5 * 1024 * 1024 },
    );
    const members = ['README.md', 'CHANGELOG.md', 'extension.json', 'dist/index.js'];
    const contents = JSON.parse(packageContent);
    if (
      !Array.isArray(contents) ||
      contents.length !== members.length ||
      contents.some((content) => typeof content !== 'string')
    ) {
      throw new Error('Invalid packaged text inventory');
    }
    if (hasReleaseHeading(contents[members.indexOf('CHANGELOG.md')], manifest.version)) {
      console.log(`OK: packaged changelog names ${manifest.version}`);
    } else {
      console.error(`PACKAGED CHANGELOG HAS NO ENTRY FOR VERSION ${manifest.version}`);
      ok = false;
    }
    const packagePhoneLikeMatches = contents.flatMap((content, index) =>
      findPhoneLikeContent(content, members[index]),
    );
    if (packagePhoneLikeMatches.length > 0) {
      console.error('PACKAGE HAS PHONE-LIKE CONTENT');
      for (const match of packagePhoneLikeMatches.slice(0, 10)) console.error(`  ${match}`);
      ok = false;
    } else {
      console.log('OK: package has no phone-like content');
    }
  } catch (error) {
    console.error(`FAILED TO INSPECT EXTENSION PACKAGE: ${error}`);
    ok = false;
  }
}

if (!ok) process.exit(1);
console.log('\nDist verification successful ✓');
