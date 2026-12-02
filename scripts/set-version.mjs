#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const version = (process.argv[2] || '').replace(/^v/, '').trim();
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Usage: node scripts/set-version.mjs <semver, e.g. 1.1.0 or 1.1.0-rc.2>');
  process.exit(1);
}

const root = resolve(import.meta.dirname, '..');

// 1. Update src-tauri/Cargo.toml (single source of truth for Tauri & Rust; tauri.conf.json reads it automatically)
const cargoTomlPath = resolve(root, 'src-tauri/Cargo.toml');
const cargoToml = readFileSync(cargoTomlPath, 'utf8');
const nextCargoToml = cargoToml.replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`);
if (nextCargoToml === cargoToml && !cargoToml.includes(`version = "${version}"`)) {
  console.error('Failed to update version in src-tauri/Cargo.toml');
  process.exit(1);
}
writeFileSync(cargoTomlPath, nextCargoToml, 'utf8');

// 2. Sync package.json & package-lock.json (npm requires literal version fields)
for (const relativePath of ['package.json', 'package-lock.json']) {
  const filePath = resolve(root, relativePath);
  const json = JSON.parse(readFileSync(filePath, 'utf8'));
  json.version = version;
  if (json.packages?.['']) {
    json.packages[''].version = version;
  }
  writeFileSync(filePath, `${JSON.stringify(json, null, 2)}\n`, 'utf8');
}

// 3. Refresh Cargo.lock for the workspace package version
execFileSync('cargo', ['check', '--manifest-path', resolve(root, 'src-tauri/Cargo.toml')], {
  stdio: 'inherit'
});

console.log(`Synced version to ${version}`);
