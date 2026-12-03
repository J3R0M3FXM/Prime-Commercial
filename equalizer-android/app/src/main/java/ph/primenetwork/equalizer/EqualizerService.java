package ph.primenetwork.equalizer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.audiofx.Equalizer;
import android.media.audiofx.Visualizer;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

public final class EqualizerService extends Service {
    private static final String CHANNEL = "equalizer_service";
    private Equalizer equalizer;
    private Visualizer visualizer;
    private volatile int volumeDb10 = -600;
    private Thread watcher;
    private volatile boolean running;

    public static void sync(Context context) {
        Intent intent = new Intent(context, EqualizerService.class);
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent); else context.startService(intent);
    }
    @Override public void onCreate() { super.onCreate(); createChannel(); startForeground(7, notification()); startVolumeAnalysis(); running = true; watcher = new Thread(() -> { while (running) { update(); try { Thread.sleep(1200); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); } } }); watcher.start(); }
    private void startVolumeAnalysis() { try { visualizer = new Visualizer(0); visualizer.setCaptureSize(Visualizer.getCaptureSizeRange()[0]); visualizer.setDataCaptureListener(new Visualizer.OnDataCaptureListener() { public void onWaveFormDataCapture(Visualizer v, byte[] data, int samplingRate) { double sum = 0; for (byte sample : data) { double centered = sample; sum += centered * centered; } double rms = Math.sqrt(sum / Math.max(1, data.length)); volumeDb10 = (int) (20 * Math.log10(Math.max(1, rms) / 128.0) * 10); } public void onFftDataCapture(Visualizer v, byte[] data, int samplingRate) {} }, Visualizer.getMaxCaptureRate() / 2, true, false); visualizer.setEnabled(true); } catch (RuntimeException error) { Log.e("EqualizerService", "Unable to start volume analysis", error); visualizer = null; } }
    private void update() {
        boolean active = isMusicPlaying();
        if (EqualizerPrefs.auto(this) && active) apply(); else release();
    }
    private boolean isMusicPlaying() {
        AudioManager manager = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) for (android.media.AudioPlaybackConfiguration configuration : manager.getActivePlaybackConfigurations()) if (configuration.getAudioAttributes().getUsage() == android.media.AudioAttributes.USAGE_MEDIA) return true;
        return manager.isMusicActive();
    }
    private void apply() { if (equalizer != null) return; try { equalizer = new Equalizer(1000, 0); equalizer.setEnabled(true); short bands = equalizer.getNumberOfBands(); int preamp = EqualizerPrefs.preamp(this); for (short i = 0; i < bands; i++) { int source = EqualizerPrefs.band(this, Math.min(i, 4)) + preamp; int limited = EqualizerPrefs.limiter(this) ? Math.min(0, source) : source; equalizer.setBandLevel(i, (short) (Math.max(-12, Math.min(12, limited)) * 100)); } } catch (RuntimeException error) { Log.e("EqualizerService", "Unable to create global audio effect", error); release(); } }
    private void release() { if (equalizer != null) { equalizer.release(); equalizer = null; } }
    private void createChannel() { if (Build.VERSION.SDK_INT >= 26) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW)); }
    private Notification notification() { PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this); return builder.setSmallIcon(android.R.drawable.ic_lock_silent_mode).setContentTitle("Equalizer active").setContentText("Volume: " + (volumeDb10 <= -600 ? "waiting" : (volumeDb10 / 10) + " dB")).setContentIntent(open).setOngoing(true).build(); }
    @Override public int onStartCommand(Intent intent, int flags, int startId) { return START_STICKY; }
    @Override public void onDestroy() { running = false; if (watcher != null) watcher.interrupt(); if (visualizer != null) { visualizer.release(); visualizer = null; } release(); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
