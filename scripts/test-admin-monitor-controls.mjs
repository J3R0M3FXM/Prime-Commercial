import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('android/app/src/main/java/ph/primenetwork/prime/smsbridge/ListenerService.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
assert.match(manifest, /android.permission.WAKE_LOCK/);
for (const label of ['PRIME™ Background Monitor Active', 'Admin Alerts | Payment SMS Forwarding', 'Stop Monitor', 'Acquire Wakelock', 'Release Wakelock']) assert.ok(service.includes(`"${label}"`));
assert.match(service, /PowerManager.PARTIAL_WAKE_LOCK/);
assert.match(service, /monitorWakeLock.acquire\(600000L\)/);
assert.match(service, /handler.postDelayed\(this,300000L\)/);
assert.match(service, /setReferenceCounted\(false\)/);
assert.match(service, /"pause"\.equals\(intent.getAction\(\)\)\)\{releaseMonitorWakeLock\(\)/);
assert.match(service, /onDestroy\(\)\{[^}]*releaseMonitorWakeLock\(\)/);
assert.match(service, /handler.removeCallbacks\(wakeLockRenewer\)/);
assert.match(service, /monitorWakeLock.isHeld\(\)\)monitorWakeLock.release\(\)/);
assert.match(service, /setAction\(wakeLockEnabled\?"release-wakelock":"acquire-wakelock"\)/);
assert.match(service, /R.drawable.ic_stat_prime/);
const source = readFileSync('android/artwork/admin-icon.png');
assert.equal(source.subarray(1,4).toString(), 'PNG');
assert.equal(source.readUInt32BE(16), source.readUInt32BE(20));
for (const [density, size] of Object.entries({mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192})) {
  for (const name of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground']) {
    const png = readFileSync(`android/app/src/main/res/mipmap-${density}/${name}.png`);
    assert.equal(png.subarray(1,4).toString(), 'PNG');
    const expected = name === 'ic_launcher_foreground' ? size * 108 / 48 : size;
    assert.equal(png.readUInt32BE(16), expected);
    assert.equal(png.readUInt32BE(20), expected);
  }
}
console.log('PASS: monitor labels, opt-in partial wakelock, timed renewal, release/stop cleanup, notification actions and launcher densities. Device behavior requires Android verification.');
