#!/usr/bin/env node
/**
 * 微软商店（Microsoft Store）MSIX 打包脚本
 *
 * 功能说明：
 * 1. 从 src-tauri/Cargo.toml 读取统一版本号，并转换为微软商店要求的 4 段式版本号（X.Y.Z.0）。
 * 2. 从 src-tauri/msix/msstore.json 读取 Partner Center 身份信息（支持 MS_STORE_* 环境变量覆盖）。
 * 3. 组装干净的暂存目录（AppxManifest.xml、Assets 商店磁贴图标、无内置更新器的 fileshare.exe）。
 * 4. 在 Windows 环境下自动定位 Windows 10/11 SDK 中的 makeappx.exe 打包产出未签名 .msix
 *    （上传 Microsoft Partner Center 后由微软官方证书自动完成重签名）。
 *
 * 参数支持：
 *   --stage-only          仅生成并校验暂存目录与 AppxManifest.xml，不调用 makeappx.exe（可在 macOS/Linux 自检）
 *   --target <triple>     指定 Rust target 目录（例如 x86_64-pc-windows-msvc）
 *   --exe <path>          显式指定已编译的 fileshare.exe 路径
 *   --out-dir <dir>       指定 .msix 输出目录（默认 release-assets）
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);

function readArgValue(flag) {
  const index = args.indexOf(flag);
  if (index === -1 || index + 1 >= args.length) return '';
  return args[index + 1];
}

const stageOnly = args.includes('--stage-only');
const rustTarget = readArgValue('--target');
const explicitExe = readArgValue('--exe');
const outDir = resolve(root, readArgValue('--out-dir') || 'release-assets');
const stageDir = resolve(root, 'src-tauri/target/msix-stage');

/**
 * XML 属性与文本节点转义，避免名称或描述包含特殊字符导致 MakeAppx 清单校验失败
 */
function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * 读取 src-tauri/Cargo.toml 中的版本号，并转换为微软商店 MSIX 要求的 4 段式格式（第 4 段必须为 0）
 */
function resolveVersions() {
  const cargoTomlPath = resolve(root, 'src-tauri/Cargo.toml');
  const cargoToml = readFileSync(cargoTomlPath, 'utf8');
  const match = cargoToml.match(/^version\s*=\s*"([^"]+)"/m);
  if (!match) {
    throw new Error('无法从 src-tauri/Cargo.toml 解析应用版本号');
  }

  const semver = match[1].trim();
  const coreMatch = semver.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!coreMatch) {
    throw new Error(`版本号格式不合法: ${semver}（期望 X.Y.Z）`);
  }

  const [, major, minor, patch] = coreMatch;
  return {
    semver,
    msixVersion: `${major}.${minor}.${patch}.0`
  };
}

/**
 * 读取微软商店身份配置，支持通过环境变量灵活覆盖
 */
function loadStoreConfig() {
  const configPath = resolve(root, 'src-tauri/msix/msstore.json');
  const fileConfig = JSON.parse(readFileSync(configPath, 'utf8'));

  const pick = (envKey, fallback) => {
    const raw = (process.env[envKey] || '').trim();
    return raw || fallback;
  };

  const config = {
    identityName: pick('MS_STORE_IDENTITY_NAME', fileConfig.identityName),
    publisher: pick('MS_STORE_PUBLISHER', fileConfig.publisher),
    publisherDisplayName: pick('MS_STORE_PUBLISHER_DISPLAY_NAME', fileConfig.publisherDisplayName),
    displayName: pick('MS_STORE_DISPLAY_NAME', fileConfig.displayName),
    description: pick('MS_STORE_DESCRIPTION', fileConfig.description),
    arch: pick('MS_STORE_ARCH', 'x64')
  };

  if (!/^[A-Za-z0-9.-]{3,50}$/.test(config.identityName)) {
    throw new Error(`Package/Identity/Name 格式不合法: "${config.identityName}"`);
  }
  if (!config.publisher.startsWith('CN=')) {
    throw new Error(`Package/Identity/Publisher 必须以 "CN=" 开头: "${config.publisher}"`);
  }
  if (!config.displayName || !config.publisherDisplayName) {
    throw new Error('displayName 和 publisherDisplayName 不能为空');
  }

  return config;
}

/**
 * 查找编译产出的 fileshare.exe
 */
function resolveExecutablePath() {
  if (explicitExe) {
    const resolved = resolve(root, explicitExe);
    if (!existsSync(resolved)) {
      throw new Error(`未找到指定的 exe 文件: ${resolved}`);
    }
    return resolved;
  }

  const candidates = [];
  if (rustTarget) {
    candidates.push(resolve(root, `src-tauri/target/${rustTarget}/release/fileshare.exe`));
  }
  candidates.push(
    resolve(root, 'src-tauri/target/x86_64-pc-windows-msvc/release/fileshare.exe'),
    resolve(root, 'src-tauri/target/release/fileshare.exe')
  );

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `未找到编译后的 fileshare.exe，已查找路径:\n  - ${candidates.join('\n  - ')}`
  );
}

/**
 * 在 Windows 环境中自动检索 Windows 10/11 SDK 自带工具（如 makeappx.exe、makepri.exe）
 */
function resolveSdkToolPath(toolName, envKey, preferredDir = '') {
  const fromEnv = (process.env[envKey] || '').trim();
  if (fromEnv && existsSync(fromEnv)) {
    return fromEnv;
  }

  // 优先复用与已定位 SDK 工具相同的目录，保证 makeappx 与 makepri 版本一致
  if (preferredDir) {
    const siblingCandidate = join(preferredDir, toolName);
    if (existsSync(siblingCandidate)) {
      return siblingCandidate;
    }
  }

  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const sdkBinRoot = join(programFilesX86, 'Windows Kits', '10', 'bin');

  if (existsSync(sdkBinRoot)) {
    // 按版本号倒序排列，优先选用最新的 Windows 10/11 SDK
    const versionDirs = readdirSync(sdkBinRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^10\.\d+\.\d+\.\d+$/.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

    for (const versionDir of versionDirs) {
      for (const toolArch of ['x64', 'x86', 'arm64']) {
        const candidate = join(sdkBinRoot, versionDir, toolArch, toolName);
        if (existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  const ackCandidate = join(programFilesX86, 'Windows Kits', '10', 'App Certification Kit', toolName);
  if (existsSync(ackCandidate)) {
    return ackCandidate;
  }

  return toolName;
}

function main() {
  const { semver, msixVersion } = resolveVersions();
  const config = loadStoreConfig();

  // 1. 清理并重建暂存目录，防止旧构建残留文件进入 MSIX 包
  rmSync(stageDir, { recursive: true, force: true });
  const assetsDir = join(stageDir, 'Assets');
  mkdirSync(assetsDir, { recursive: true });

  // 2. 拷贝微软商店磁贴、列表图标及任务栏无底板（unplated）图标资产
  // 说明：Windows 10/11 任务栏展示 MSIX 应用图标时，若缺少 targetsize-*_altform-unplated 变体，
  // 系统会强制在 Square44x44Logo 外层叠加一层跟随系统强调色的方形底板；
  // 同时提供 altform-lightunplated 以适配 Windows 浅色任务栏主题。
  const baseIcons = [
    'StoreLogo.png',
    'Square44x44Logo.png',
    'Square71x71Logo.png',
    'Square150x150Logo.png',
    'Wide310x150Logo.png',
    'Square310x310Logo.png'
  ];
  for (const iconName of baseIcons) {
    const srcIcon = resolve(root, 'src-tauri/icons', iconName);
    if (!existsSync(srcIcon)) {
      throw new Error(`缺少微软商店必需图标文件: ${srcIcon}`);
    }
    copyFileSync(srcIcon, join(assetsDir, iconName));
  }

  // MSIX 专用的任务栏无底板图标独立存放在 src-tauri/msix/Assets/，避免与通用 Tauri 图标混杂
  const unplatedSizes = [16, 24, 32, 48, 256];
  const unplatedIcons = unplatedSizes.flatMap((size) => [
    `Square44x44Logo.targetsize-${size}_altform-unplated.png`,
    `Square44x44Logo.targetsize-${size}_altform-lightunplated.png`
  ]);
  for (const iconName of unplatedIcons) {
    const srcIcon = resolve(root, 'src-tauri/msix/Assets', iconName);
    if (!existsSync(srcIcon)) {
      throw new Error(`缺少微软商店无底板任务栏图标文件: ${srcIcon}`);
    }
    copyFileSync(srcIcon, join(assetsDir, iconName));
  }

  // 3. 渲染 AppxManifest.xml
  const templatePath = resolve(root, 'src-tauri/msix/AppxManifest.xml.template');
  const template = readFileSync(templatePath, 'utf8');
  const manifest = template
    .replaceAll('{{IDENTITY_NAME}}', escapeXml(config.identityName))
    .replaceAll('{{PUBLISHER}}', escapeXml(config.publisher))
    .replaceAll('{{MSIX_VERSION}}', escapeXml(msixVersion))
    .replaceAll('{{ARCH}}', escapeXml(config.arch))
    .replaceAll('{{DISPLAY_NAME}}', escapeXml(config.displayName))
    .replaceAll('{{PUBLISHER_DISPLAY_NAME}}', escapeXml(config.publisherDisplayName))
    .replaceAll('{{DESCRIPTION}}', escapeXml(config.description));

  const manifestOutPath = join(stageDir, 'AppxManifest.xml');
  writeFileSync(manifestOutPath, manifest, 'utf8');

  console.log(`[MSIX] 已生成清单: ${manifestOutPath}`);
  console.log(`[MSIX] Identity Name : ${config.identityName}`);
  console.log(`[MSIX] Publisher     : ${config.publisher}`);
  console.log(`[MSIX] Display Name  : ${config.displayName} (Publisher: ${config.publisherDisplayName})`);
  console.log(`[MSIX] Package Ver   : ${msixVersion} (from Cargo ${semver})`);

  if (stageOnly) {
    console.log(`[MSIX] --stage-only 校验通过，暂存目录就绪: ${stageDir}`);
    return;
  }

  if (process.platform !== 'win32') {
    throw new Error('生成 .msix 安装包需要在 Windows 环境运行 makeappx.exe（非 Windows 环境请使用 --stage-only 校验）');
  }

  // 4. 拷贝主程序可执行文件，生成 resources.pri 资源索引，并调用 MakeAppx 打包
  const exePath = resolveExecutablePath();
  copyFileSync(exePath, join(stageDir, 'fileshare.exe'));

  const outputMsixPath = join(outDir, `FileShare_${semver}_${config.arch}_msstore.msix`);
  mkdirSync(dirname(outputMsixPath), { recursive: true });

  const makeAppx = resolveSdkToolPath('makeappx.exe', 'MAKEAPPX_PATH');
  const makePri = resolveSdkToolPath('makepri.exe', 'MAKEPRI_PATH', dirname(makeAppx));

  // 生成 resources.pri 以便 Windows MRT 识别 Assets 下的 targetsize / altform-unplated 限定符图标；
  // priconfig.xml 放在 stageDir 之外，避免被打包进最终 .msix。
  const priConfigPath = resolve(root, 'src-tauri/target/msix-priconfig.xml');
  const priOutPath = join(stageDir, 'resources.pri');
  console.log(`[MSIX] 使用资源索引工具: ${makePri}`);
  try {
    execFileSync(makePri, ['createconfig', '/cf', priConfigPath, '/dq', 'zh-CN', '/pv', '10.0.0', '/o'], {
      stdio: 'inherit'
    });
    execFileSync(
      makePri,
      ['new', '/pr', stageDir, '/cf', priConfigPath, '/mn', manifestOutPath, '/of', priOutPath, '/o'],
      { stdio: 'inherit' }
    );
  } finally {
    rmSync(priConfigPath, { force: true });
  }

  console.log(`[MSIX] 使用打包工具: ${makeAppx}`);
  execFileSync(makeAppx, ['pack', '/o', '/d', stageDir, '/p', outputMsixPath], {
    stdio: 'inherit'
  });

  console.log(`[MSIX] 微软商店安装包已生成: ${outputMsixPath}`);
}

main();
