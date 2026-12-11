// SPDX-License-Identifier: AGPL-3.0-or-later

// Soverix: packs the unpacked Windows app (the same tree Velopack packs) into an MSIX for the Microsoft Store.
// The Store signs the package after certification, so this script never signs anything.
//
// Usage:
//   node scripts/soverix-msix.mjs --app-dir <unpacked app> --version <CalVer> --arch x64|arm64 --out <file.msix>
//   add --manifest-only to write the staging folder and AppxManifest.xml without running makeappx (any OS).
//
// The package identity comes from Partner Center (Product management > Product identity):
//   MSIX_IDENTITY_NAME            Package/Identity/Name, e.g. 12345Soverix.Soverix
//   MSIX_PUBLISHER                Package/Identity/Publisher, e.g. CN=ABCDEF01-2345-6789-ABCD-EF0123456789
//   MSIX_PUBLISHER_DISPLAY_NAME   Package/Properties/PublisherDisplayName

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const DESKTOP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS_DIR = path.join(DESKTOP_DIR, 'build_resources', 'msix');
const ASSET_FILES = ['Square44x44Logo.png', 'Square150x150Logo.png', 'Wide310x150Logo.png', 'StoreLogo.png'];
const STAGED_ASSETS_DIR_NAME = 'msix-assets';
const APP_DISPLAY_NAME = 'Soverix';
const APP_DESCRIPTION = 'Soverix chat, voice and communities';
const MAIN_EXE = 'Soverix.exe';
const PROTOCOL_SCHEME = 'soverix';
const MIN_WINDOWS_VERSION = '10.0.17763.0';
const MAX_WINDOWS_VERSION_TESTED = '10.0.26100.0';

function fail(message) {
	console.error(`soverix-msix: ${message}`);
	process.exit(1);
}

function requireEnv(name) {
	const value = process.env[name]?.trim();
	if (!value) fail(`${name} is not set. Copy it from Partner Center > Product identity.`);
	return value;
}

function escapeXml(value) {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

// CalVer is YYYY.MDD.MICRO, where MICRO is the UTC time HHMMSS without leading zeroes. MSIX versions are four
// numbers of at most 65535 each, and the Store needs the last one to be 0, so MICRO becomes HHMM: two Store
// builds in the same UTC minute would collide, which never happens in practice.
export function msixVersionFromCalver(calver) {
	const match = /^(\d{4})\.(\d{3,4})\.(\d{1,6})$/.exec(calver);
	if (!match) throw new Error(`Not a CalVer build version (YYYY.MDD.MICRO): ${calver}`);
	const [, year, monthDay, micro] = match;
	const microNumber = Number(micro);
	const hours = Math.floor(microNumber / 10000);
	const minutes = Math.floor(microNumber / 100) % 100;
	if (hours > 23 || minutes > 59) throw new Error(`CalVer micro segment is not a UTC time: ${micro}`);
	const parts = [Number(year), Number(monthDay), hours * 100 + minutes, 0];
	for (const part of parts) {
		if (part > 65535) throw new Error(`MSIX version part ${part} is over 65535 (from ${calver})`);
	}
	return parts.join('.');
}

export function buildAppxManifest({identityName, publisher, publisherDisplayName, version, arch}) {
	return `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap rescap">
  <Identity Name="${escapeXml(identityName)}" Publisher="${escapeXml(publisher)}" Version="${version}" ProcessorArchitecture="${arch}" />
  <Properties>
    <DisplayName>${APP_DISPLAY_NAME}</DisplayName>
    <PublisherDisplayName>${escapeXml(publisherDisplayName)}</PublisherDisplayName>
    <Logo>${STAGED_ASSETS_DIR_NAME}\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="${MIN_WINDOWS_VERSION}" MaxVersionTested="${MAX_WINDOWS_VERSION_TESTED}" />
  </Dependencies>
  <Resources>
    <Resource Language="en-us" />
  </Resources>
  <Applications>
    <Application Id="Soverix" Executable="${MAIN_EXE}" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements
        DisplayName="${APP_DISPLAY_NAME}"
        Description="${APP_DESCRIPTION}"
        BackgroundColor="transparent"
        Square150x150Logo="${STAGED_ASSETS_DIR_NAME}\\Square150x150Logo.png"
        Square44x44Logo="${STAGED_ASSETS_DIR_NAME}\\Square44x44Logo.png">
        <uap:DefaultTile Wide310x150Logo="${STAGED_ASSETS_DIR_NAME}\\Wide310x150Logo.png" />
      </uap:VisualElements>
      <Extensions>
        <uap:Extension Category="windows.protocol">
          <uap:Protocol Name="${PROTOCOL_SCHEME}">
            <uap:DisplayName>${APP_DISPLAY_NAME}</uap:DisplayName>
          </uap:Protocol>
        </uap:Extension>
      </Extensions>
    </Application>
  </Applications>
  <Capabilities>
    <Capability Name="internetClient" />
    <rescap:Capability Name="runFullTrust" />
    <DeviceCapability Name="microphone" />
    <DeviceCapability Name="webcam" />
  </Capabilities>
</Package>
`;
}

function findMakeAppx(arch) {
	const explicit = process.env.MAKEAPPX_PATH?.trim();
	if (explicit) return explicit;
	const kitsBin = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin');
	const hostDir = arch === 'arm64' && process.arch === 'arm64' ? 'arm64' : 'x64';
	const versions = fs.existsSync(kitsBin)
		? fs
				.readdirSync(kitsBin)
				.filter((name) => /^10\.\d+\.\d+\.\d+$/.test(name))
				.sort((a, b) => {
					const left = a.split('.').map(Number);
					const right = b.split('.').map(Number);
					for (let index = 0; index < 4; index += 1) {
						if (left[index] !== right[index]) return right[index] - left[index];
					}
					return 0;
				})
		: [];
	for (const version of versions) {
		const candidate = path.join(kitsBin, version, hostDir, 'makeappx.exe');
		if (fs.existsSync(candidate)) return candidate;
	}
	fail(`makeappx.exe not found under ${kitsBin}. Install the Windows SDK or set MAKEAPPX_PATH.`);
}

function main() {
	const {values} = parseArgs({
		options: {
			'app-dir': {type: 'string'},
			version: {type: 'string'},
			arch: {type: 'string'},
			out: {type: 'string'},
			'staging-dir': {type: 'string'},
			'manifest-only': {type: 'boolean', default: false},
		},
	});
	const appDir = values['app-dir'] && path.resolve(values['app-dir']);
	const arch = values.arch;
	if (!appDir || !values.version || !arch || !values.out) {
		fail('usage: --app-dir <dir> --version <CalVer> --arch x64|arm64 --out <file.msix> [--manifest-only]');
	}
	if (arch !== 'x64' && arch !== 'arm64') fail(`--arch must be x64 or arm64, got ${arch}`);
	if (!fs.existsSync(path.join(appDir, MAIN_EXE))) fail(`${MAIN_EXE} not found in ${appDir}`);
	for (const asset of ASSET_FILES) {
		if (!fs.existsSync(path.join(ASSETS_DIR, asset))) fail(`Missing MSIX asset ${path.join(ASSETS_DIR, asset)}`);
	}

	const outFile = path.resolve(values.out);
	const stagingDir = path.resolve(values['staging-dir'] ?? `${outFile}.staging`);
	const version = msixVersionFromCalver(values.version);
	const manifest = buildAppxManifest({
		identityName: requireEnv('MSIX_IDENTITY_NAME'),
		publisher: requireEnv('MSIX_PUBLISHER'),
		publisherDisplayName: requireEnv('MSIX_PUBLISHER_DISPLAY_NAME'),
		version,
		arch,
	});

	fs.rmSync(stagingDir, {recursive: true, force: true});
	fs.cpSync(appDir, stagingDir, {recursive: true});
	fs.mkdirSync(path.join(stagingDir, STAGED_ASSETS_DIR_NAME), {recursive: true});
	for (const asset of ASSET_FILES) {
		fs.copyFileSync(path.join(ASSETS_DIR, asset), path.join(stagingDir, STAGED_ASSETS_DIR_NAME, asset));
	}
	fs.writeFileSync(path.join(stagingDir, 'AppxManifest.xml'), manifest);
	console.log(`soverix-msix: staged ${appDir} as MSIX version ${version} (${arch}) in ${stagingDir}`);

	if (values['manifest-only']) return;

	fs.mkdirSync(path.dirname(outFile), {recursive: true});
	fs.rmSync(outFile, {force: true});
	const makeAppx = findMakeAppx(arch);
	execFileSync(makeAppx, ['pack', '/o', '/d', stagingDir, '/p', outFile], {stdio: 'inherit'});
	fs.rmSync(stagingDir, {recursive: true, force: true});
	console.log(`soverix-msix: wrote ${outFile}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
