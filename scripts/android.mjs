// Builds the Android app: the web bundle for the app (root base, no service worker),
// copies it into the native project, then runs Gradle.
//   node scripts/android.mjs            debug APK  (installable, for testing)
//   node scripts/android.mjs release    release APK (signed if SILLAGE_KEYSTORE_* are set)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const release = process.argv[2] === 'release';
const env = { ...process.env, SILLAGE_TARGET: 'android' };

// Capacitor 9's plugins ask Gradle for a JDK 21 toolchain (exactly 21). Gradle's own lookup
// doesn't search Android Studio's bundled JDK, so find a 21 and register it explicitly.
function javaMajor(home) {
  try {
    const m = /JAVA_VERSION="(\d+)/.exec(readFileSync(join(home, 'release'), 'utf8'));
    return m ? Number(m[1]) : 0;
  } catch {
    return 0;
  }
}
const jdk21 = [
  env.JDK21_HOME,
  env.JAVA_HOME,
  'C:\\Program Files\\Android\\Android Studio\\jbr',
  '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  '/opt/android-studio/jbr',
].find((c) => c && existsSync(c) && javaMajor(c) === 21);
if (!jdk21) {
  console.error('Building the Android app needs JDK 21. Install it (Android Studio includes one) or set JDK21_HOME.');
  process.exit(1);
}
env.SILLAGE_JDK21 = jdk21;
if (!env.JAVA_HOME || javaMajor(env.JAVA_HOME) < 21) env.JAVA_HOME = jdk21; // Gradle itself also needs 17+
const gradleArgs = ['-Porg.gradle.java.installations.fromEnv=SILLAGE_JDK21'];

function run(cmd, cwd = root) {
  console.log(`\n> ${cmd}`);
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env, cwd });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

run('npx vite build');
run('npx cap sync android');
const gradlew = join(root, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
run(`"${gradlew}" ${release ? 'assembleRelease' : 'assembleDebug'} --no-daemon ${gradleArgs.join(' ')}`, join(root, 'android'));

const type = release ? 'release' : 'debug';
const dir = join(root, 'android', 'app', 'build', 'outputs', 'apk', type);
console.log(`\nAPK written to ${dir}`);
